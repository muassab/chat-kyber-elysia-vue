import { postgres } from "kybersql";

export const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/kyber_chat";

export const sql = postgres(DATABASE_URL);

export async function getKyberStatus(): Promise<{
  version: string;
  server: Record<string, unknown>;
}> {
  const [row] = await sql<{ version: string; server: Record<string, unknown> | string }[]>`
    SELECT kyber.version() AS version, kyber.server()::jsonb AS server
  `;
  const server = typeof row.server === "string" ? JSON.parse(row.server) : row.server;
  return { version: row.version, server };
}
