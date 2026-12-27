import { computed, onScopeDispose, shallowRef, watch, type Ref } from "vue";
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
  const status = shallowRef<ConnectionStatus>("connecting");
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

  let socket: WebSocket | null = null;
  let retryDelay = 500;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  let joinTimer: ReturnType<typeof setTimeout> | undefined;
  let typingTimer: ReturnType<typeof setTimeout> | undefined;
  let lastTypingAt = 0;
  let nextLogId = 1;
  let disposed = false;

  function send(message: ClientMessage): void {
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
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

  function scheduleJoin(): void {
    clearTimeout(joinTimer);
    joinTimer = setTimeout(sendJoin, JOIN_DEBOUNCE_MS);
  }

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

  function scheduleReconnect(): void {
    if (disposed) {
      return;
    }
    retryTimer = setTimeout(connect, retryDelay);
    retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY);
  }

  function connect(): void {
    status.value = "connecting";
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${protocol}//${location.host}/ws`);
    socket = ws;
    ws.onopen = () => {
      status.value = "open";
      retryDelay = 500;
      sendJoin();
      heartbeatTimer = setInterval(
        () => send({ type: "heartbeat", room: activeRoom.value }),
        HEARTBEAT_MS,
      );
    };
    ws.onmessage = (event: MessageEvent<string>) => {
      handleMessage(JSON.parse(event.data) as ServerMessage);
    };
    ws.onclose = () => {
      clearInterval(heartbeatTimer);
      socket = null;
      status.value = "closed";
      scheduleReconnect();
    };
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
    clearTimeout(typingTimer);
    activeRoom.value = slug;
    messagesDesc.value = [];
    presence.value = [];
    typing.value = [];
    sendJoin();
  }

  function notifyTyping(): void {
    const elapsed = Date.now() - lastTypingAt;
    if (elapsed < TYPING_THROTTLE_MS) {
      clearTimeout(typingTimer);
      typingTimer = setTimeout(notifyTyping, TYPING_THROTTLE_MS - elapsed);
      return;
    }
    lastTypingAt = Date.now();
    send({ type: "typing", room: activeRoom.value });
  }

  function clearDiffLog(): void {
    diffLog.value = [];
  }

  watch(() => session.nickname.value, scheduleJoin);

  onScopeDispose(() => {
    disposed = true;
    clearTimeout(retryTimer);
    clearTimeout(joinTimer);
    clearTimeout(typingTimer);
    clearInterval(heartbeatTimer);
    socket?.close();
  });

  connect();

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
    sendMessage: (body: string) => {
      clearTimeout(typingTimer);
      return run(() =>
        postMessage({
          room: activeRoom.value,
          author: session.nickname.value.trim(),
          body,
          clientId: session.clientId.value,
        }),
      );
    },
    editMessage: (id: number, body: string) => run(() => patchMessage(id, body)),
    deleteMessage: (id: number) => run(() => deleteMessage(id)),
    notifyTyping,
    clearDiffLog,
  };
}
