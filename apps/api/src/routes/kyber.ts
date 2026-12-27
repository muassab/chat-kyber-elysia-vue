import { Elysia } from "elysia";
import { getKyberStatus } from "../db";
import type { WatchHub } from "../kyber/watch-hub";

export function kyberRoutes(hub: WatchHub) {
  return new Elysia()
    .get("/api/health", async () => {
      const { version } = await getKyberStatus();
      return { ok: true, kyberVersion: version };
    })
    .get("/api/kyber/server", async () => {
      const { version, server } = await getKyberStatus();
      return { version, server, hub: hub.getMetrics() };
    });
}
