import type { WatchSource, KyberDiffPayload } from "api/types";

export type {
  ClientMessage,
  KyberDiffPayload,
  MessageRow,
  PresenceRow,
  RoomRow,
  RoomStatsRow,
  ServerMessage,
  TypingRow,
  WatchSource,
} from "api/types";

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
