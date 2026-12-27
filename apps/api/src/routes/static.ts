import { Elysia } from "elysia";
import { stat } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { HttpError } from "../kyber/types";

export function staticRoutes(staticDir: string | undefined) {
  const rootDir = staticDir ? resolve(staticDir) : undefined;

  return new Elysia().get("/*", async ({ request }) => {
    const { pathname } = new URL(request.url);
    if (!rootDir || pathname === "/ws" || pathname === "/api" || pathname.startsWith("/api/")) {
      throw new HttpError(404, "NOT_FOUND", "route not found");
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      throw new HttpError(400, "VALIDATION", "invalid path");
    }

    const candidate = resolve(rootDir, `.${decoded}`);
    if (candidate !== rootDir && !candidate.startsWith(rootDir + sep)) {
      throw new HttpError(404, "NOT_FOUND", "route not found");
    }

    const info = await stat(candidate).catch(() => null);
    const filePath = info?.isFile() ? candidate : join(rootDir, "index.html");
    return new Response(Bun.file(filePath));
  });
}
