export type WatchSource = "rooms" | "messages" | "stats" | "presence" | "typing";

export interface RoomRow {
  slug: string;
  title: string;
  created_at: string;
}

export interface MessageRow {
  id: number;
  room: string;
  author: string;
  body: string;
  sent_at: string;
  edited_at: string | null;
}

export interface RoomStatsRow {
  room: string;
  message_count: number;
  last_message_at: string | null;
}

export interface PresenceRow {
  client_id: string;
  room: string;
  nickname: string;
}

export interface TypingRow {
  client_id: string;
  room: string;
  nickname: string;
}

export interface KyberDiffPayload<T = unknown> {
  kind: "added" | "changed" | "removed";
  oldIndex?: number;
  newIndex?: number;
  row?: T;
  previous?: T;
}

export type ServerMessage =
  | {
      type: "snapshot";
      source: WatchSource;
      room?: string;
      rows: unknown[];
      resynced?: boolean;
      ts: number;
    }
  | {
      type: "diff";
      source: WatchSource;
      room?: string;
      event: KyberDiffPayload;
      ts: number;
    }
  | { type: "error"; message: string };

export type ClientMessage =
  | { type: "join"; clientId: string; room: string; nickname: string }
  | { type: "typing"; room: string }
  | { type: "heartbeat"; room: string };

export interface DiffLogEntry {
  id: number;
  ts: number;
  source: WatchSource;
  room?: string;
  event: KyberDiffPayload;
}

export interface KyberServerResponse {
  version: string;
  server: Record<string, unknown>;
  hub: { totalClients: number; activeRooms: Record<string, number> };
}
