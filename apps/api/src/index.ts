import { sql } from "./db";
import { createApp } from "./app";
import { WatchHub } from "./kyber/watch-hub";

const hub = new WatchHub(sql);

const app = createApp(hub).listen({
  port: Number(process.env.PORT ?? 3001),
  hostname: "0.0.0.0",
});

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
