import { treaty } from "@elysiajs/eden";
import type { App } from "api/app";
import type { KyberServerResponse, MessageRow, RoomRow } from "./types";

export const client = treaty<App>(location.origin);

type ErrorValue = { error?: unknown };

function unwrap<T>(response: {
  data: T | null;
  error: { status: unknown; value: unknown } | null;
}): T {
  if (response.error) {
    const { value, status } = response.error;
    const message =
      value && typeof value === "object" && typeof (value as ErrorValue).error === "string"
        ? (value as { error: string }).error
        : `HTTP ${String(status)}`;
    throw new Error(message);
  }
  return response.data as T;
}

export async function fetchRooms(): Promise<RoomRow[]> {
  return unwrap(await client.api.rooms.get());
}

export async function postRoom(slug: string, title: string): Promise<RoomRow> {
  return unwrap(await client.api.rooms.post({ slug, title }));
}

export async function postMessage(input: {
  room: string;
  author: string;
  body: string;
  clientId: string;
}): Promise<MessageRow> {
  return unwrap(await client.api.messages.post(input));
}

export async function patchMessage(id: number, body: string): Promise<MessageRow> {
  return unwrap(await client.api.messages({ id: String(id) }).patch({ body }));
}

export async function deleteMessage(id: number): Promise<{ deleted: true; id: number }> {
  return unwrap(await client.api.messages({ id: String(id) }).delete());
}

export async function fetchKyberServer(): Promise<KyberServerResponse> {
  return unwrap(await client.api.kyber.server.get());
}
