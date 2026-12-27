import { useIntervalFn, useThrottleFn, useWebSocket, watchDebounced } from "@vueuse/core";
import { computed, shallowRef, type Ref } from "vue";
import { deleteMessage, patchMessage, postMessage, postRoom } from "../lib/api";
import { applyKyberDiff } from "../lib/apply-diff";
import type {
  ClientMessage,
  DiffLogEntry,
  KyberDiffPayload,
  MessageRow,
  PresenceRow,
  RoomRow,
  RoomStatsRow,
  ServerMessage,
  TypingRow,
  WatchSource,
} from "../lib/types";

interface Session {
  clientId: Readonly<Ref<string>>;
  nickname: Ref<string>;
}

type ConnectionStatus = "connecting" | "open" | "closed";

const ROOM_SCOPED: ReadonlySet<WatchSource> = new Set(["messages", "presence", "typing"]);
const MAX_DIFF_LOG = 100;
const MAX_RETRY_DELAY = 5000;
const HEARTBEAT_MS = 15_000;
const JOIN_DEBOUNCE_MS = 300;
const TYPING_THROTTLE_MS = 800;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function useKyberChat(session: Session) {
  const activeRoom = shallowRef("geral");
  const rooms = shallowRef<RoomRow[]>([]);
  const roomStats = shallowRef<RoomStatsRow[]>([]);
  const messagesDesc = shallowRef<MessageRow[]>([]);
  const presence = shallowRef<PresenceRow[]>([]);
  const typing = shallowRef<TypingRow[]>([]);
  const diffLog = shallowRef<DiffLogEntry[]>([]);
  const errorMessage = shallowRef<string | null>(null);

  const roomStatsMap = computed(
    () => new Map(roomStats.value.map((stats) => [stats.room, stats] as const)),
  );
  const messagesChronological = computed(() => [...messagesDesc.value].reverse());
  const activeTypers = computed(() =>
    typing.value.filter((row) => row.client_id !== session.clientId.value),
  );

  let nextLogId = 1;
  let typingGen = 0;

  const heartbeat = useIntervalFn(
    () => send({ type: "heartbeat", room: activeRoom.value }),
    HEARTBEAT_MS,
    { immediate: false },
  );

  const { status: wsStatus, send: wsSend } = useWebSocket(
    `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/ws`,
    {
      autoClose: true,
      autoReconnect: {
        delay: (retries) => Math.min(500 * 2 ** (retries - 1), MAX_RETRY_DELAY),
      },
      onConnected: () => {
        sendJoin();
        heartbeat.resume();
      },
      onDisconnected: () => heartbeat.pause(),
      onMessage: (_ws, event) => handleMessage(JSON.parse(event.data) as ServerMessage),
    },
  );

  const status = computed<ConnectionStatus>(() => {
    if (wsStatus.value === "OPEN") {
      return "open";
    }
    return wsStatus.value === "CONNECTING" ? "connecting" : "closed";
  });

  function send(message: ClientMessage): void {
    wsSend(JSON.stringify(message), false);
  }

  function sendJoin(): void {
    const nickname = session.nickname.value.trim();
    if (!nickname) {
      return;
    }
    send({
      type: "join",
      clientId: session.clientId.value,
      room: activeRoom.value,
      nickname,
    });
  }

  watchDebounced(() => session.nickname.value, sendJoin, { debounce: JOIN_DEBOUNCE_MS });

  function applySnapshot(msg: Extract<ServerMessage, { type: "snapshot" }>): void {
    switch (msg.source) {
      case "rooms":
        rooms.value = msg.rows as RoomRow[];
        break;
      case "stats":
        roomStats.value = msg.rows as RoomStatsRow[];
        break;
      case "messages":
        messagesDesc.value = msg.rows as MessageRow[];
        break;
      case "presence":
        presence.value = msg.rows as PresenceRow[];
        break;
      case "typing":
        typing.value = msg.rows as TypingRow[];
        break;
    }
  }

  function applyDiff(msg: Extract<ServerMessage, { type: "diff" }>): void {
    const event = msg.event;
    switch (msg.source) {
      case "rooms":
        rooms.value = applyKyberDiff(rooms.value, event as KyberDiffPayload<RoomRow>);
        break;
      case "stats":
        roomStats.value = applyKyberDiff(roomStats.value, event as KyberDiffPayload<RoomStatsRow>);
        break;
      case "messages":
        messagesDesc.value = applyKyberDiff(
          messagesDesc.value,
          event as KyberDiffPayload<MessageRow>,
        );
        break;
      case "presence":
        presence.value = applyKyberDiff(presence.value, event as KyberDiffPayload<PresenceRow>);
        break;
      case "typing":
        typing.value = applyKyberDiff(typing.value, event as KyberDiffPayload<TypingRow>);
        break;
    }
    diffLog.value = [
      { id: nextLogId++, ts: msg.ts, source: msg.source, room: msg.room, event },
      ...diffLog.value,
    ].slice(0, MAX_DIFF_LOG);
  }

  function handleMessage(msg: ServerMessage): void {
    if (msg.type === "error") {
      errorMessage.value = msg.message;
      return;
    }
    if (ROOM_SCOPED.has(msg.source) && msg.room !== activeRoom.value) {
      return;
    }
    if (msg.type === "snapshot") {
      applySnapshot(msg);
    } else {
      applyDiff(msg);
    }
  }

  async function run(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (error) {
      errorMessage.value = errorText(error);
    }
  }

  function selectRoom(slug: string): void {
    if (slug === activeRoom.value) {
      return;
    }
    typingGen += 1;
    activeRoom.value = slug;
    messagesDesc.value = [];
    presence.value = [];
    typing.value = [];
    sendJoin();
  }

  const sendTypingThrottled = useThrottleFn(
    (gen: number, room: string) => {
      if (gen === typingGen && room === activeRoom.value) {
        send({ type: "typing", room });
      }
    },
    TYPING_THROTTLE_MS,
    true,
    true,
  );

  function notifyTyping(): void {
    void sendTypingThrottled(typingGen, activeRoom.value);
  }

  function clearDiffLog(): void {
    diffLog.value = [];
  }

  function sendMessage(body: string): Promise<void> {
    typingGen += 1;
    return run(() =>
      postMessage({
        room: activeRoom.value,
        author: session.nickname.value.trim(),
        body,
        clientId: session.clientId.value,
      }),
    );
  }

  return {
    status,
    activeRoom,
    rooms,
    roomStatsMap,
    messagesChronological,
    presence,
    activeTypers,
    diffLog,
    errorMessage,
    selectRoom,
    createRoom: (slug: string, title: string) => postRoom(slug, title).then(() => undefined),
    sendMessage,
    editMessage: (id: number, body: string) => run(() => patchMessage(id, body)),
    deleteMessage: (id: number) => run(() => deleteMessage(id)),
    notifyTyping,
    clearDiffLog,
  };
}
