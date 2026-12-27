import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { sql } from "./db";
import { HttpError } from "./kyber/types";
import { WatchHub } from "./kyber/watch-hub";
import { kyberRoutes } from "./routes/kyber";
import { messageRoutes } from "./routes/messages";
import { roomRoutes } from "./routes/rooms";
import { wsRoutes } from "./routes/ws";

const hub = new WatchHub(sql);

const app = new Elysia()
  .use(cors())
  .onError(({ code, error, set }) => {
    if (error instanceof HttpError) {
      set.status = error.status;
      return { error: error.message, code: error.code };
    }
    if (code === "VALIDATION") {
      set.status = 400;
      return { error: "invalid request", code: "VALIDATION" };
    }
    if (code === "NOT_FOUND") {
      set.status = 404;
      return { error: "route not found", code: "NOT_FOUND" };
    }
    const pgCode = (error as { code?: unknown }).code;
    if (pgCode === "23505") {
      set.status = 409;
      return { error: "resource already exists", code: "CONFLICT" };
    }
    if (pgCode === "23503") {
      set.status = 404;
      return { error: "referenced resource not found", code: "NOT_FOUND" };
    }
    console.error(error);
    set.status = 500;
    return { error: "internal server error", code: "INTERNAL" };
  })
  .use(roomRoutes)
  .use(messageRoutes)
  .use(kyberRoutes(hub))
  .use(wsRoutes(hub))
  .listen(Number(process.env.PORT ?? 3001));

console.log(`api listening on http://localhost:${app.server?.port}`);

let shuttingDown = false;

async function shutdown(): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  await hub.closeAll();
  await app.stop();
  await sql.end();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
