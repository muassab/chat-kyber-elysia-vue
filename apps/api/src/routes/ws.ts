import { Elysia } from "elysia";
import { sql } from "../db";
import type { HubSocket, WatchHub } from "../kyber/watch-hub";
import type { ClientMessage, ServerMessage } from "../kyber/types";

interface Session {
  clientId: string;
  nickname: string;
  room: string;
  socket: HubSocket;
}

function requireText(value: unknown, field: string): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length === 0) {
    throw new Error(`${field} is required`);
  }
  return text;
}

function parseClientMessage(raw: unknown): ClientMessage {
  const message = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (typeof message !== "object" || message === null || !("type" in message)) {
    throw new Error("invalid message");
  }
  return message as ClientMessage;
}

function sendError(send: (payload: string) => void, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  send(JSON.stringify({ type: "error", message } satisfies ServerMessage));
}

export function wsRoutes(hub: WatchHub) {
  const sessions = new Map<string, Session>();

  return new Elysia().ws("/ws", {
    async message(ws, raw) {
      const send = (payload: string) => ws.send(payload);
      try {
        const msg = parseClientMessage(raw);
        const session = sessions.get(ws.id);

        if (msg.type === "join") {
          const clientId = requireText(msg.clientId, "clientId");
          const room = requireText(msg.room, "room");
          const nickname = requireText(msg.nickname, "nickname");

          if (session && session.room !== room) {
            await sql`
              DELETE FROM typing_indicators WHERE client_id = ${session.clientId} AND room = ${session.room}
            `;
          }
          await sql`
            INSERT INTO room_presence (client_id, room, nickname, expires_at)
            VALUES (${clientId}, ${room}, ${nickname}, now() + interval '30 seconds')
            ON CONFLICT (client_id) DO UPDATE SET
              room = EXCLUDED.room,
              nickname = EXCLUDED.nickname,
              expires_at = EXCLUDED.expires_at
          `;

          const socket = session?.socket ?? { id: ws.id, send };
          sessions.set(ws.id, { clientId, nickname, room, socket });
          await hub.joinRoom(socket, room);
          return;
        }

        if (!session) {
          throw new Error("join a room first");
        }

        if (msg.type === "typing") {
          if (msg.room !== session.room) {
            throw new Error("not joined to that room");
          }
          await sql`
            INSERT INTO typing_indicators (client_id, room, nickname, expires_at)
            VALUES (${session.clientId}, ${session.room}, ${session.nickname}, now() + interval '3 seconds')
            ON CONFLICT (client_id, room) DO UPDATE SET
              nickname = EXCLUDED.nickname,
              expires_at = EXCLUDED.expires_at
          `;
          return;
        }

        if (msg.type === "heartbeat") {
          if (msg.room !== session.room) {
            throw new Error("not joined to that room");
          }
          await sql`
            INSERT INTO room_presence (client_id, room, nickname, expires_at)
            VALUES (${session.clientId}, ${session.room}, ${session.nickname}, now() + interval '30 seconds')
            ON CONFLICT (client_id) DO UPDATE SET
              room = EXCLUDED.room,
              nickname = EXCLUDED.nickname,
              expires_at = EXCLUDED.expires_at
          `;
          return;
        }

        throw new Error("unknown message type");
      } catch (error) {
        sendError(send, error);
      }
    },
    async close(ws) {
      const session = sessions.get(ws.id);
      sessions.delete(ws.id);
      if (!session) {
        return;
      }
      try {
        await hub.leave(session.socket);
        await sql`DELETE FROM room_presence WHERE client_id = ${session.clientId}`;
        await sql`DELETE FROM typing_indicators WHERE client_id = ${session.clientId}`;
      } catch (error) {
        console.error("ws cleanup failed", error);
      }
    },
  });
}
