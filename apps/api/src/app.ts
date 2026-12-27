import { Elysia } from "elysia";
import { cors } from "@elysiajs/cors";
import { HttpError } from "./kyber/types";
import type { WatchHub } from "./kyber/watch-hub";
import { kyberRoutes } from "./routes/kyber";
import { messageRoutes } from "./routes/messages";
import { roomRoutes } from "./routes/rooms";
import { staticRoutes } from "./routes/static";
import { wsRoutes } from "./routes/ws";

export function createApp(hub: WatchHub) {
  return new Elysia()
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
    .use(staticRoutes(process.env.STATIC_DIR));
}

export type App = ReturnType<typeof createApp>;
