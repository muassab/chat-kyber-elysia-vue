import { Elysia, t } from "elysia";
import { sql } from "../db";
import { HttpError, type MessageRow } from "../kyber/types";

const MAX_INTEGER = 2147483647;

function parseMessageId(raw: string): number {
  const id = Number(raw);
  if (!/^[1-9]\d*$/.test(raw) || id > MAX_INTEGER) {
    throw new HttpError(400, "VALIDATION", "id must be a positive integer");
  }
  return id;
}

function requireText(value: string, field: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new HttpError(400, "VALIDATION", `${field} must not be blank`);
  }
  return trimmed;
}

export const messageRoutes = new Elysia()
  .post(
    "/api/messages",
    async ({ body, set }) => {
      const author = requireText(body.author, "author");
      const text = requireText(body.body, "body");
      const [message] = await sql<MessageRow[]>`
        INSERT INTO messages (room, author, body) VALUES (${body.room}, ${author}, ${text})
        RETURNING id, room, author, body, sent_at, edited_at
      `;
      if (body.clientId) {
        await sql`
          DELETE FROM typing_indicators WHERE client_id = ${body.clientId} AND room = ${body.room}
        `;
      }
      set.status = 201;
      return message;
    },
    {
      body: t.Object({
        room: t.String({ minLength: 1 }),
        author: t.String({ minLength: 1, maxLength: 40 }),
        body: t.String({ minLength: 1, maxLength: 2000 }),
        clientId: t.Optional(t.String()),
      }),
    },
  )
  .patch(
    "/api/messages/:id",
    async ({ params, body }) => {
      const id = parseMessageId(params.id);
      const text = requireText(body.body, "body");
      const [message] = await sql<MessageRow[]>`
        UPDATE messages SET body = ${text}, edited_at = now() WHERE id = ${id}
        RETURNING id, room, author, body, sent_at, edited_at
      `;
      if (!message) {
        throw new HttpError(404, "NOT_FOUND", "message not found");
      }
      return message;
    },
    {
      body: t.Object({
        body: t.String({ minLength: 1, maxLength: 2000 }),
      }),
    },
  )
  .delete("/api/messages/:id", async ({ params }) => {
    const id = parseMessageId(params.id);
    const [deleted] = await sql<{ id: number }[]>`
      DELETE FROM messages WHERE id = ${id} RETURNING id
    `;
    if (!deleted) {
      throw new HttpError(404, "NOT_FOUND", "message not found");
    }
    return { deleted: true as const, id: deleted.id };
  });
