import { Elysia, t } from "elysia";
import { sql } from "../db";
import { HttpError, type RoomRow } from "../kyber/types";

export const roomRoutes = new Elysia()
  .get("/api/rooms", async () => {
    return sql<RoomRow[]>`
      SELECT slug, title, created_at FROM rooms ORDER BY created_at ASC, slug ASC
    `;
  })
  .post(
    "/api/rooms",
    async ({ body, set }) => {
      const title = body.title.trim();
      if (title.length === 0) {
        throw new HttpError(400, "VALIDATION", "title must not be blank");
      }
      const [room] = await sql<RoomRow[]>`
        INSERT INTO rooms (slug, title) VALUES (${body.slug}, ${title})
        RETURNING slug, title, created_at
      `;
      set.status = 201;
      return room;
    },
    {
      body: t.Object({
        slug: t.String({ pattern: "^[a-z0-9][a-z0-9-]{0,31}$" }),
        title: t.String({ minLength: 1, maxLength: 60 }),
      }),
    },
  );
