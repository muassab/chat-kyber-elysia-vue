import type { LiveBatch, LiveEvent, LiveQuery } from "kybersql";
import { sql } from "../db";
import type {
  KyberDiffPayload,
  MessageRow,
  PresenceRow,
  RoomRow,
  RoomStatsRow,
  ServerMessage,
  TypingRow,
  WatchSource,
} from "./types";

export interface HubSocket {
  id: string;
  send(payload: string): void;
}

type Watch = { live: LiveQuery<any[]>; controller: AbortController };

interface GlobalWatches {
  rooms: Watch;
  stats: Watch;
}

interface RoomWatches {
  messages: Watch;
  presence: Watch;
  typing: Watch;
}

interface RoomState {
  clients: Map<string, HubSocket>;
  watches?: RoomWatches;
  starting?: Promise<void>;
}

function toPayload(event: LiveEvent<any[]>): KyberDiffPayload {
  if (event.kind === "added") {
    return { kind: "added", newIndex: event.newIndex, row: event.row };
  }
  if (event.kind === "removed") {
    return { kind: "removed", oldIndex: event.oldIndex, row: event.row };
  }
  return {
    kind: "changed",
    oldIndex: event.oldIndex,
    newIndex: event.newIndex,
    row: event.row,
    previous: event.previous,
  };
}

async function closeWatch(watch: Watch): Promise<void> {
  watch.controller.abort();
  await watch.live.close().catch(() => {});
}

export class WatchHub {
  private readonly allClients = new Map<string, HubSocket>();
  private readonly roomOf = new Map<string, string>();
  private readonly rooms = new Map<string, RoomState>();
  private globalWatches?: GlobalWatches;
  private globalStarting?: Promise<void>;

  constructor(private readonly db: typeof sql) {}

  async joinRoom(socket: HubSocket, room: string): Promise<void> {
    const { id } = socket;
    if (this.roomOf.get(id) !== room) {
      await this.leaveRoom(id);
    }

    this.allClients.set(id, socket);
    let state = this.rooms.get(room);
    if (!state) {
      state = { clients: new Map() };
      this.rooms.set(room, state);
    }
    state.clients.set(id, socket);
    this.roomOf.set(id, room);

    await Promise.all([this.ensureGlobal(), this.ensureRoomWatches(room, state)]);

    if (this.roomOf.get(id) !== room || !this.globalWatches || !state.watches) {
      return;
    }

    const { rooms, stats } = this.globalWatches;
    const { messages, presence, typing } = state.watches;
    const snapshots: [WatchSource, string | undefined, unknown[]][] = [
      ["rooms", undefined, rooms.live.data],
      ["stats", undefined, stats.live.data],
      ["messages", room, messages.live.data],
      ["presence", room, presence.live.data],
      ["typing", room, typing.live.data],
    ];
    for (const [source, roomName, rows] of snapshots) {
      socket.send(
        JSON.stringify({
          type: "snapshot",
          source,
          room: roomName,
          rows,
          ts: Date.now(),
        } satisfies ServerMessage),
      );
    }
  }

  async leave(socket: HubSocket): Promise<void> {
    await this.leaveRoom(socket.id);
    this.allClients.delete(socket.id);
    await this.closeGlobalIfIdle();
  }

  getMetrics(): { totalClients: number; activeRooms: Record<string, number> } {
    const activeRooms: Record<string, number> = {};
    for (const [room, state] of this.rooms) {
      if (state.clients.size > 0) {
        activeRooms[room] = state.clients.size;
      }
    }
    return { totalClients: this.allClients.size, activeRooms };
  }

  async closeAll(): Promise<void> {
    this.allClients.clear();
    this.roomOf.clear();
    const rooms = [...this.rooms.values()];
    this.rooms.clear();
    await Promise.all(rooms.map((state) => this.closeRoom(state)));
    await this.closeGlobalIfIdle();
  }

  private async leaveRoom(id: string): Promise<void> {
    const room = this.roomOf.get(id);
    if (room === undefined) {
      return;
    }
    this.roomOf.delete(id);
    const state = this.rooms.get(room);
    if (!state) {
      return;
    }
    state.clients.delete(id);
    if (state.clients.size === 0) {
      this.rooms.delete(room);
      await this.closeRoom(state);
    }
  }

  private async closeRoom(state: RoomState): Promise<void> {
    await state.starting?.catch(() => {});
    const watches = state.watches;
    state.watches = undefined;
    if (watches) {
      await Promise.all([
        closeWatch(watches.messages),
        closeWatch(watches.presence),
        closeWatch(watches.typing),
      ]);
    }
  }

  private async closeGlobalIfIdle(): Promise<void> {
    if (this.allClients.size > 0) {
      return;
    }
    await this.globalStarting?.catch(() => {});
    if (this.allClients.size > 0) {
      return;
    }
    const watches = this.globalWatches;
    this.globalWatches = undefined;
    if (watches) {
      await Promise.all([closeWatch(watches.rooms), closeWatch(watches.stats)]);
    }
  }

  private ensureGlobal(): Promise<void> {
    if (this.globalWatches) {
      return Promise.resolve();
    }
    this.globalStarting ??= this.openGlobal().then(
      (watches) => {
        this.globalWatches = watches;
        this.globalStarting = undefined;
      },
      (error) => {
        this.globalStarting = undefined;
        throw error;
      },
    );
    return this.globalStarting;
  }

  private ensureRoomWatches(room: string, state: RoomState): Promise<void> {
    if (state.watches) {
      return Promise.resolve();
    }
    state.starting ??= this.openRoomWatches(room, state).then(
      (watches) => {
        state.watches = watches;
        state.starting = undefined;
      },
      (error) => {
        state.starting = undefined;
        throw error;
      },
    );
    return state.starting;
  }

  private async openGlobal(): Promise<GlobalWatches> {
    const targets = () => this.allClients.values();
    const [rooms, stats] = await Promise.all([
      this.openWatch<RoomRow>(
        "SELECT slug, title, created_at FROM rooms ORDER BY created_at ASC, slug ASC",
        [],
        (row) => row.slug,
        "rooms",
        undefined,
        targets,
      ),
      this.openWatch<RoomStatsRow>(
        "SELECT room, count(*)::int AS message_count, max(sent_at) AS last_message_at FROM messages GROUP BY room ORDER BY room",
        [],
        (row) => row.room,
        "stats",
        undefined,
        targets,
      ),
    ]);
    return { rooms, stats };
  }

  private async openRoomWatches(room: string, state: RoomState): Promise<RoomWatches> {
    const targets = () => state.clients.values();
    const [messages, presence, typing] = await Promise.all([
      this.openWatch<MessageRow>(
        "SELECT id, room, author, body, sent_at, edited_at FROM messages WHERE room = $1 ORDER BY sent_at DESC, id DESC LIMIT 50",
        [room],
        (row) => row.id,
        "messages",
        room,
        targets,
      ),
      this.openWatch<PresenceRow>(
        "SELECT client_id, room, nickname FROM room_presence WHERE room = $1 ORDER BY nickname, client_id",
        [room],
        (row) => row.client_id,
        "presence",
        room,
        targets,
      ),
      this.openWatch<TypingRow>(
        "SELECT client_id, room, nickname FROM typing_indicators WHERE room = $1 ORDER BY nickname, client_id",
        [room],
        (row) => row.client_id,
        "typing",
        room,
        targets,
      ),
    ]);
    return { messages, presence, typing };
  }

  private async openWatch<R extends object>(
    query: string,
    params: string[],
    key: (row: R) => unknown,
    source: WatchSource,
    room: string | undefined,
    targets: () => Iterable<HubSocket>,
  ): Promise<Watch> {
    const controller = new AbortController();
    const live: LiveQuery<R[]> = await this.db.watch<R[]>(query, params, {
      key,
      signal: controller.signal,
    });
    const watch: Watch = { live, controller };
    void this.pump(watch, source, room, targets);
    return watch;
  }

  private async pump(
    watch: Watch,
    source: WatchSource,
    room: string | undefined,
    targets: () => Iterable<HubSocket>,
  ): Promise<void> {
    try {
      for await (const batch of watch.live.batches()) {
        this.dispatch(batch, source, room, targets);
      }
    } catch (error) {
      if (!watch.controller.signal.aborted) {
        console.error(`watch ${source}${room ? `:${room}` : ""} failed`, error);
      }
    }
  }

  private dispatch(
    batch: LiveBatch<any[]>,
    source: WatchSource,
    room: string | undefined,
    targets: () => Iterable<HubSocket>,
  ): void {
    const frames: string[] = [];
    if (batch.resynced) {
      frames.push(
        JSON.stringify({
          type: "snapshot",
          source,
          room,
          rows: batch.value,
          resynced: true,
          ts: Date.now(),
        } satisfies ServerMessage),
      );
    } else {
      for (const event of batch.events) {
        frames.push(
          JSON.stringify({
            type: "diff",
            source,
            room,
            event: toPayload(event),
            ts: Date.now(),
          } satisfies ServerMessage),
        );
      }
    }
    for (const frame of frames) {
      for (const socket of targets()) {
        try {
          socket.send(frame);
        } catch {
          // The socket is closing; its leave() removes it.
        }
      }
    }
  }
}
