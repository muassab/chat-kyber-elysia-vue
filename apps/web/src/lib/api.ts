import type { KyberServerResponse, MessageRow, RoomRow } from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: init?.body ? { "content-type": "application/json" } : undefined,
  });
  const text = await response.text();
  const json = text ? (JSON.parse(text) as unknown) : undefined;
  if (!response.ok) {
    const message =
      json && typeof json === "object" && "error" in json && typeof json.error === "string"
        ? json.error
        : `HTTP ${response.status}`;
    throw new Error(message);
  }
  return json as T;
}

export function fetchRooms(): Promise<RoomRow[]> {
  return request<RoomRow[]>("/api/rooms");
}

export function postRoom(slug: string, title: string): Promise<RoomRow> {
  return request<RoomRow>("/api/rooms", {
    method: "POST",
    body: JSON.stringify({ slug, title }),
  });
}

export function postMessage(input: {
  room: string;
  author: string;
  body: string;
  clientId: string;
}): Promise<MessageRow> {
  return request<MessageRow>("/api/messages", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function patchMessage(id: number, body: string): Promise<MessageRow> {
  return request<MessageRow>(`/api/messages/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ body }),
  });
}

export function deleteMessage(id: number): Promise<{ deleted: true; id: number }> {
  return request<{ deleted: true; id: number }>(`/api/messages/${id}`, { method: "DELETE" });
}

export function fetchKyberServer(): Promise<KyberServerResponse> {
  return request<KyberServerResponse>("/api/kyber/server");
}
