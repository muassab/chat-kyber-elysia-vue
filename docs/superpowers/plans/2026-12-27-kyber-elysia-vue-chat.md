# KyberSQL + ElysiaJS + Vue 3 + Vuetify Live Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a multi-room live chat showcasing KyberSQL in PostgreSQL 18 (`sql.watch` incremental diffs, maintained `GROUP BY` aggregates, tracked `UNLOGGED` presence, and 3-second `kyber.expiry()` typing indicators) with an ElysiaJS backend, Vue 3 + Vuetify 4 frontend, collapsible Kyber Inspector, and real-stack Playwright E2E verification.

**Architecture:** Bun monorepo (`apps/api` + `apps/web`) backed by Dockerized `ghcr.io/reylosql/kyber:18-0.3.0`. Elysia manages shared `kybersql` live subscriptions through a `WatchHub` (two global watches for `rooms` and `GROUP BY` `stats`, plus three lazy per-room watches for `messages`, `presence`, and `typing`) fanning serialized diffs out over `/ws` while durable mutations use validated REST endpoints. Vue 3 + Vuetify renders a 3-pane layout (rooms sidebar, live chat pane, collapsible Kyber Inspector) using `sessionStorage` per-tab identities.

**Tech Stack:** Bun 1.5+, Postgres 18 + Kyber 0.3.0 (`ghcr.io/reylosql/kyber:18-0.3.0`), `kybersql@0.3.0`, `elysia@1.4.34`, `@elysiajs/cors@1.4.3`, `vue@3.5.48`, `vuetify@4.4.1`, `@mdi/font@7.4.47`, `vite@8.4.4`, `@vitejs/plugin-vue@6.1.2`, `vite-plugin-vuetify@2.1.3`, `vue-tsc@3.4.4`, `typescript@5.9.3`, `@playwright/test@1.66.1`.

**Spec:** `docs/superpowers/specs/2026-12-27-kyber-elysia-vue-chat-design.md`

## Global Constraints

- Docker container name: `kyber-chat-db`, image `ghcr.io/reylosql/kyber:18-0.3.0`, `POSTGRES_USER=postgres`, `POSTGRES_PASSWORD=postgres`, `POSTGRES_DB=kyber_chat`, port `5432:5432`, volume mounted at `/var/lib/postgresql`, command `["postgres", "-c", "shared_preload_libraries=kyber"]`.
- `apps/api` listens on port `3001` (`PORT` env override, default `3001`); `apps/web` runs Vite on port `5173` proxying `/api` and `/ws` to `http://localhost:3001` (`ws: true`).
- `messages.id` is `integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY` (JSON-safe JS `number`).
- Per-tab user identity (`clientId`, `nickname`) is stored in `sessionStorage` (never `localStorage`) so two tabs in the same browser act as independent users.
- Every `sql.watch` passes a `key` function so in-place `UPDATE`s emit `changed` with `previous` and `row`.
- Root `package.json` exposes `format` (`bun fmt`), `format:check` (`bun fmt --check`), `check` (`bun check`), `test:e2e`, `db:up`, `db:down`, `db:psql`, and `dev`.
- All code must pass `bun fmt --check`, `bun check`, `bun run --filter web typecheck` (`vue-tsc --noEmit`), and `bun run --filter web build`.
- All dependencies are pinned to vetted versions published >= 7 days before 2026-12-27 (exact versions in Tech Stack above).

## Review Focus

1. **Room switch mid-session without cross-room diff leaks:** Switching from room A to room B must unsubscribe from room A's watches, move `room_presence` to room B, delete room A's `typing_indicators` for that client, and replace the UI arrays with room B's snapshot (pinned in Task 5 E2E).
2. **Whitespace-only messages and invalid/duplicate room slugs:** REST endpoints must reject trimmed-empty `body`/`author`/`title` (`400`), malformed slugs (`400`), and duplicate slugs (`409`); UI composer must block blank sends (pinned in Task 3 smoke & Task 5 E2E).
3. **Missing resources (`404`) without crashing the hub:** `PATCH`/`DELETE /api/messages/:id` for a non-existent id and `POST /api/messages` for a non-existent room must return `{ error, code }` with HTTP `404` (pinned in Task 3 smoke).
4. **Abrupt tab close cleans up presence and drops idle Kyber watches:** Closing a tab/socket must immediately delete `room_presence` and `typing_indicators` for that `clientId`, and closing the last socket in a room must close that room's 3 watches so `kyber.server().subscriptions` drops accordingly (pinned in Task 3 smoke & Task 5 E2E).
5. **Index parity on `DESC`-ordered `LIMIT 50` messages:** `messages` is queried `ORDER BY sent_at DESC, id DESC LIMIT 50` (newest at index `0`); `applyKyberDiff` must apply `oldIndex`/`newIndex` directly to the `DESC` array and only reverse in a computed view for chronological rendering (pinned in Task 4 & Task 5 E2E).

---

## File Map

| Path | Responsibility |
|---|---|
| `.gitignore` | Ignore `node_modules`, `dist`, `.env`, Playwright artifacts |
| `bunfig.toml` | Native `bun fmt` configuration |
| `package.json` | Bun workspaces (`apps/*`) + root scripts (`dev`, `format`, `format:check`, `check`, `test:e2e`, `db:*`) |
| `compose.yaml` | Postgres 18 + Kyber 0.3.0 container with `shared_preload_libraries=kyber` |
| `db/init.sql` | Tables (`rooms`, `messages`, `room_presence`, `typing_indicators`), indexes, `kyber.track()`, `kyber.expiry()`, initial seed |
| `apps/api/package.json`, `apps/api/tsconfig.json` | API workspace manifest & strict TS config |
| `apps/api/src/db.ts` | `kybersql` `postgres()` client, `DATABASE_URL` default, health helper |
| `apps/api/src/kyber/types.ts` | Row interfaces (`RoomRow`, `MessageRow`, `RoomStatsRow`, `PresenceRow`, `TypingRow`) and WS protocol (`ClientMessage`, `ServerMessage`, `WatchSource`) |
| `apps/api/src/kyber/watch-hub.ts` | Shared fan-out hub for global (`rooms`, `stats`) and per-room (`messages`, `presence`, `typing`) `sql.watch` subscriptions |
| `apps/api/src/routes/rooms.ts` | `GET /api/rooms`, `POST /api/rooms` |
| `apps/api/src/routes/messages.ts` | `POST /api/messages`, `PATCH /api/messages/:id`, `DELETE /api/messages/:id` |
| `apps/api/src/routes/kyber.ts` | `GET /api/health`, `GET /api/kyber/server` |
| `apps/api/src/routes/ws.ts` | `WS /ws` lifecycle (`join`, `typing`, `heartbeat`, disconnect cleanup) |
| `apps/api/src/index.ts` | Elysia bootstrap, CORS, global `onError`, route composition, graceful shutdown |
| `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/vite.config.ts`, `apps/web/index.html` | Vue 3 + Vuetify 4 Vite app config & proxy to `:3001` |
| `apps/web/src/plugins/vuetify.ts` | Vuetify 4 setup with MDI iconset & light/dark themes |
| `apps/web/src/lib/types.ts`, `apps/web/src/lib/api.ts`, `apps/web/src/lib/apply-diff.ts` | Shared frontend types, REST client, pure Kyber diff applier |
| `apps/web/src/composables/useSession.ts`, `useKyberChat.ts`, `useKyberServer.ts` | Per-tab session state, WS/reactive chat + diff log, `kyber.server()` polling |
| `apps/web/src/components/RoomSidebar.vue`, `ChatPane.vue`, `MessageItem.vue`, `TypingIndicator.vue`, `KyberInspector.vue`, `apps/web/src/App.vue`, `apps/web/src/main.ts` | Focused Vuetify 4 UI components and thin root shell |
| `playwright.config.ts`, `e2e/kyber-chat.spec.ts` | Real-stack Playwright E2E test suite |

---

### Task 1: Workspace Root, Docker Compose & Postgres/Kyber Schema

**Files:**
- Create: `.gitignore`
- Create: `bunfig.toml`
- Create: `package.json`
- Create: `compose.yaml`
- Create: `db/init.sql`

**Interfaces:**
- Produces:
  - Running Postgres 18 + Kyber 0.3.0 container `kyber-chat-db` at `postgres://postgres:postgres@localhost:5432/kyber_chat`
  - Tables: `rooms(slug, title, created_at)`, `messages(id, room, author, body, sent_at, edited_at)`, `room_presence(client_id, room, nickname, expires_at)`, `typing_indicators(client_id, room, nickname, expires_at)`
  - Kyber registrations: `kyber.track('room_presence')`, `kyber.expiry('room_presence', 'expires_at')`, `kyber.track('typing_indicators')`, `kyber.expiry('typing_indicators', 'expires_at')`
  - Seed rooms: `geral`, `kyber-lab`, `random`, and 2 welcome messages in `geral`

- [ ] **Step 1: Create `.gitignore`, `bunfig.toml`, and root `package.json`**

Configure Bun workspaces `["apps/*"]`, devDependency `@playwright/test@1.66.1`, and scripts:
- `dev`: `"bun --parallel --filter '*' dev"`
- `format`: `"bun fmt"`
- `format:check`: `"bun fmt --check"`
- `check`: `"bun check"`
- `typecheck:web`: `"bun run --filter web typecheck"`
- `build:web`: `"bun run --filter web build"`
- `test:e2e`: `"bunx playwright test"`
- `db:up`: `"docker compose up -d --wait"`
- `db:down`: `"docker compose down"`
- `db:reset`: `"docker compose down -v && docker compose up -d --wait"`
- `db:psql`: `"docker exec -it kyber-chat-db psql -U postgres -d kyber_chat"`

- [ ] **Step 2: Create `compose.yaml` and `db/init.sql`**

`compose.yaml`:
- Service `postgres` with `container_name: kyber-chat-db`, `image: ghcr.io/reylosql/kyber:18-0.3.0`, `command: ["postgres", "-c", "shared_preload_libraries=kyber"]`, env `POSTGRES_USER=postgres`, `POSTGRES_PASSWORD=postgres`, `POSTGRES_DB=kyber_chat`, port `5432:5432`, volume `kyber_pgdata:/var/lib/postgresql`, bind `./db/init.sql:/docker-entrypoint-initdb.d/20-schema.sql:ro`, healthcheck `pg_isready -U postgres -d kyber_chat`.

`db/init.sql`:
- `CREATE EXTENSION IF NOT EXISTS kyber;` (idempotent safety)
- Create `rooms`, `messages` (`id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY`), `UNLOGGED TABLE room_presence`, `UNLOGGED TABLE typing_indicators` with exact columns, FKs (`ON DELETE CASCADE`), and composite indexes from Spec §3.2.
- Call `SELECT kyber.track('room_presence');`, `SELECT kyber.expiry('room_presence', 'expires_at');`, `SELECT kyber.track('typing_indicators');`, `SELECT kyber.expiry('typing_indicators', 'expires_at');`.
- Seed rooms `('geral', 'Geral')`, `('kyber-lab', 'Kyber Lab')`, `('random', 'Random')` and 2 welcome rows in `messages` for `geral`.

- [ ] **Step 3: Boot Docker Postgres+Kyber and verify schema + Kyber preload**

Ensure Docker daemon is running (start Docker Desktop if needed), run `docker compose up -d --wait`, and verify:
```bash
docker exec kyber-chat-db psql -U postgres -d kyber_chat -c "SELECT kyber.version();" -c "SHOW wal_level;" -c "SHOW shared_preload_libraries;" -c "SELECT slug, title FROM rooms ORDER BY slug;" -c "SELECT count(*) FROM messages;" -c "SELECT jsonb_pretty(kyber.server()::jsonb);"
```
Expected: `kyber.version()` = `0.3.0`, `wal_level` = `logical`, `shared_preload_libraries` contains `kyber`, 3 seeded rooms, 2 seeded messages, and `kyber.server()` returns valid JSON showing `tracked` and `expiry` counters.

- [ ] **Step 4: Commit**

```bash
git add .gitignore bunfig.toml package.json compose.yaml db/init.sql
git commit -m "chore: scaffold workspace, Docker Compose, and Kyber Postgres schema"
```

---

### Task 2: Backend Elysia Core — DB Client, Wire Types & `WatchHub`

**Files:**
- Create: `apps/api/package.json`
- Create: `apps/api/tsconfig.json`
- Create: `apps/api/src/db.ts`
- Create: `apps/api/src/kyber/types.ts`
- Create: `apps/api/src/kyber/watch-hub.ts`

**Interfaces:**
- Consumes: Postgres schema from Task 1 (`DATABASE_URL`, default `postgres://postgres:postgres@localhost:5432/kyber_chat`).
- Produces:
  - `apps/api/src/db.ts`: `export const sql: ReturnType<typeof postgres>` and `export async function getKyberStatus(): Promise<{ version: string; server: Record<string, unknown> }>`
  - `apps/api/src/kyber/types.ts`:
    - `export type WatchSource = "rooms" | "messages" | "stats" | "presence" | "typing"`
    - `export interface RoomRow { slug: string; title: string; created_at: string }`
    - `export interface MessageRow { id: number; room: string; author: string; body: string; sent_at: string; edited_at: string | null }`
    - `export interface RoomStatsRow { room: string; message_count: number; last_message_at: string | null }`
    - `export interface PresenceRow { client_id: string; room: string; nickname: string }`
    - `export interface TypingRow { client_id: string; room: string; nickname: string }`
    - `export interface KyberDiffPayload<T = unknown> { kind: "added" | "changed" | "removed"; oldIndex?: number; newIndex?: number; row?: T; previous?: T }`
    - `export type ServerMessage = { type: "snapshot"; source: WatchSource; room?: string; rows: unknown[]; resynced?: boolean; ts: number } | { type: "diff"; source: WatchSource; room?: string; event: KyberDiffPayload; ts: number } | { type: "error"; message: string }`
    - `export type ClientMessage = { type: "join"; clientId: string; room: string; nickname: string } | { type: "typing"; room: string } | { type: "heartbeat"; room: string }`
  - `apps/api/src/kyber/watch-hub.ts`:
    - `export interface HubSocket { id: string; send(payload: string): void }`
    - `export class WatchHub`:
      - `constructor(db: typeof sql)`
      - `async joinRoom(socket: HubSocket, room: string): Promise<void>` — ensures global watches (`rooms`, `stats`) and room watches (`messages`, `presence`, `typing`) are active, removes `socket` from any previous room (closing that room's watches if empty), adds `socket` to `room`, and sends initial `snapshot` messages for all 5 sources from each watch's `live.data`.
      - `async leave(socket: HubSocket): Promise<void>` — removes `socket` from its current room and `allClients`, closing empty room watches and closing global watches when `allClients.size === 0`.
      - `getMetrics(): { totalClients: number; activeRooms: Record<string, number> }`
      - `async closeAll(): Promise<void>`

- [ ] **Step 1: Create `apps/api/package.json` and `apps/api/tsconfig.json`, and install dependencies**

`apps/api/package.json`: name `"api"`, `"type": "module"`, scripts `dev: "bun --hot src/index.ts"`, `start: "bun src/index.ts"`, dependencies `elysia: "1.4.34"`, `@elysiajs/cors: "1.4.3"`, `kybersql: "0.3.0"`, devDependencies `typescript: "5.9.3"`, `@types/bun: "1.5.0"`. Run `bun install` from repo root.

- [ ] **Step 2: Implement `apps/api/src/db.ts` and `apps/api/src/kyber/types.ts`**

- `db.ts`: initialize `postgres(process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/kyber_chat")`; implement `getKyberStatus()` running `SELECT kyber.version() AS version, kyber.server()::jsonb AS server`.
- `types.ts`: define all exported interfaces and union types listed in Interfaces above.

- [ ] **Step 3: Implement `WatchHub` in `apps/api/src/kyber/watch-hub.ts`**

Key implementation details pinned by the spec:
- Guard concurrent first-joins to the same room (or global watches) with an in-flight `Promise` so two simultaneous connections never open duplicate watches for the same room.
- Pass `key` and `signal: abortController.signal` to every `sql.watch`:
  - `rooms`: `key: (r) => r.slug`
  - `stats`: `key: (r) => r.room`
  - `messages`: `key: (r) => r.id`
  - `presence`: `key: (r) => r.client_id`
  - `typing`: `key: (r) => r.client_id`
- Consume `for await (const batch of live.batches())`:
  - If `batch.resynced`, serialize one `snapshot` message (`resynced: true`, `rows: live.data`) and send to all target sockets.
  - Otherwise, for each event in `batch.events`, serialize one `diff` message once (`JSON.stringify`) and broadcast to all target sockets (catching/ignoring send errors on closing sockets).
- When closing a watch, abort its `AbortController` and call `live.close()` (ignoring expected abort errors).

- [ ] **Step 4: Verify with `bun check` and a live Kyber watch smoke script**

Run:
```bash
bun check apps/api/src/db.ts apps/api/src/kyber/types.ts apps/api/src/kyber/watch-hub.ts
```
And verify `WatchHub` live against `kyber-chat-db` using a one-shot `bun -e` command that joins a mock `HubSocket` to `geral`, inserts/updates/deletes a test row, confirms `snapshot` + `added` + `changed` (with `previous`) + `removed` messages arrive, then calls `leave()` and `closeAll()` cleanly.
Expected: zero type errors; all 4 event kinds received; `closeAll()` exits cleanly.

- [ ] **Step 5: Commit**

```bash
git add apps/api/package.json apps/api/tsconfig.json apps/api/src/db.ts apps/api/src/kyber/types.ts apps/api/src/kyber/watch-hub.ts bun.lock
git commit -m "feat(api): add kybersql db client, wire types, and shared WatchHub"
```

---

### Task 3: Backend Elysia Routes, WebSocket `/ws` & Error Handling

**Files:**
- Create: `apps/api/src/routes/rooms.ts`
- Create: `apps/api/src/routes/messages.ts`
- Create: `apps/api/src/routes/kyber.ts`
- Create: `apps/api/src/routes/ws.ts`
- Create: `apps/api/src/index.ts`

**Interfaces:**
- Consumes: `sql`, `getKyberStatus` from `apps/api/src/db.ts`; `WatchHub`, `HubSocket` from `apps/api/src/kyber/watch-hub.ts`; types from `apps/api/src/kyber/types.ts`.
- Produces:
  - HTTP API on `http://localhost:3001`:
    - `GET /api/health` -> `200 { ok: true, kyberVersion: string }`
    - `GET /api/rooms` -> `200 RoomRow[]`
    - `POST /api/rooms` body `{ slug: string, title: string }` -> `201 RoomRow` | `400` | `409`
    - `POST /api/messages` body `{ room: string, author: string, body: string, clientId?: string }` -> `201 MessageRow` | `400` | `404`
    - `PATCH /api/messages/:id` body `{ body: string }` -> `200 MessageRow` | `400` | `404`
    - `DELETE /api/messages/:id` -> `200 { deleted: true, id: number }` | `404`
    - `GET /api/kyber/server` -> `200 { version: string, server: Record<string, unknown>, hub: { totalClients: number, activeRooms: Record<string, number> } }`
  - WebSocket at `ws://localhost:3001/ws` handling `ClientMessage` (`join`, `typing`, `heartbeat`) and emitting `ServerMessage` (`snapshot`, `diff`, `error`).

- [ ] **Step 1: Implement REST route plugins (`rooms.ts`, `messages.ts`, `kyber.ts`)**

- `rooms.ts`:
  - `GET /api/rooms`: `SELECT slug, title, created_at FROM rooms ORDER BY created_at ASC, slug ASC`.
  - `POST /api/rooms`: TypeBox validates `slug` (`pattern: "^[a-z0-9][a-z0-9-]{0,31}$"`) and `title` (`minLength: 1, maxLength: 60`); trims `title` and rejects empty trimmed string with `400`. Inserts and returns `201` (Postgres `23505` -> `409`).
- `messages.ts`:
  - `POST /api/messages`: TypeBox validates `room`, `author` (`1..40`), `body` (`1..2000`), optional `clientId`. Trims `author` and `body` and rejects whitespace-only with `400`. Inserts into `messages RETURNING *`; if `clientId` is provided, also deletes that client's `typing_indicators` row for `room`. Postgres `23503` -> `404`.
  - `PATCH /api/messages/:id`: parses numeric `id`, trims `body` (reject whitespace-only `400`), updates `SET body = $1, edited_at = now() WHERE id = $2 RETURNING *`; returns `404` if no row updated.
  - `DELETE /api/messages/:id`: parses numeric `id`, executes `DELETE FROM messages WHERE id = $1 RETURNING id`; returns `404` if no row deleted.
- `kyber.ts`:
  - `GET /api/health`: returns `{ ok: true, kyberVersion }`.
  - `GET /api/kyber/server`: returns `{ version, server, hub: hub.getMetrics() }`.

- [ ] **Step 2: Implement `apps/api/src/routes/ws.ts` (`WS /ws`)**

Maintain per-socket metadata (`clientId`, `room`, `nickname`, `hubSocket`) in a `WeakMap` or `Map<string, SessionState>` keyed by `ws.id`:
- On `join`: validate non-empty `clientId`, `room`, `nickname`; if switching rooms, delete old `typing_indicators` row for `(clientId, previousRoom)`; upsert `room_presence` (`ON CONFLICT (client_id) DO UPDATE SET room = EXCLUDED.room, nickname = EXCLUDED.nickname, expires_at = now() + interval '30 seconds'`); call `hub.joinRoom(hubSocket, room)`.
- On `typing`: require joined state; upsert `typing_indicators` (`ON CONFLICT (client_id, room) DO UPDATE SET nickname = EXCLUDED.nickname, expires_at = now() + interval '3 seconds'`).
- On `heartbeat`: require joined state; refresh `room_presence.expires_at = now() + interval '30 seconds'`.
- On `close`: call `hub.leave(hubSocket)` and delete `room_presence` + `typing_indicators` rows for `clientId`.
- Wrap async handlers in `try/catch` sending `{ type: "error", message }` on failure without crashing the server.

- [ ] **Step 3: Implement `apps/api/src/index.ts`**

Wire `@elysiajs/cors`, a shared `WatchHub` instance, global `onError` mapping `VALIDATION -> 400`, Postgres `23505 -> 409`, Postgres `23503 -> 404`, custom `HttpError` statuses, and fallback `500` into `{ error, code }` JSON. Mount all routes, listen on `Number(process.env.PORT ?? 3001)`, and handle `SIGINT`/`SIGTERM` by calling `hub.closeAll()`, `app.stop()`, and `sql.end()`.

- [ ] **Step 4: Run `bun check`, `bun fmt --check`, and API smoke tests (Review Focus #2, #3, #4)**

Run `bun fmt && bun check apps/api/src/index.ts`, start the API briefly, and verify via `curl` / `bun -e`:
- `GET /api/health` -> `200` with `kyberVersion: "0.3.0"`
- `POST /api/messages` with `{ room: "geral", author: "Tester", body: "   " }` -> `400`
- `POST /api/messages` with `{ room: "nao-existe", author: "Tester", body: "oi" }` -> `404`
- `PATCH /api/messages/999999` and `DELETE /api/messages/999999` -> `404`
- `POST /api/rooms` with duplicate slug `"geral"` -> `409`
- Connect a WebSocket, send `join`, verify `GET /api/kyber/server` shows `hub.totalClients === 1` and `server.subscriptions >= 5`; close the WebSocket, verify `room_presence` is empty and `hub.totalClients === 0`.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/routes/ apps/api/src/index.ts
git commit -m "feat(api): add REST routes, WebSocket fan-out handler, and error mapping"
```

---

### Task 4: Frontend Vue 3 + Vuetify 4 App (`apps/web`)

**Files:**
- Create: `apps/web/package.json`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/vite.config.ts`
- Create: `apps/web/index.html`
- Create: `apps/web/src/main.ts`
- Create: `apps/web/src/plugins/vuetify.ts`
- Create: `apps/web/src/lib/types.ts`
- Create: `apps/web/src/lib/api.ts`
- Create: `apps/web/src/lib/apply-diff.ts`
- Create: `apps/web/src/composables/useSession.ts`
- Create: `apps/web/src/composables/useKyberChat.ts`
- Create: `apps/web/src/composables/useKyberServer.ts`
- Create: `apps/web/src/components/RoomSidebar.vue`
- Create: `apps/web/src/components/MessageItem.vue`
- Create: `apps/web/src/components/TypingIndicator.vue`
- Create: `apps/web/src/components/ChatPane.vue`
- Create: `apps/web/src/components/KyberInspector.vue`
- Create: `apps/web/src/App.vue`

**Interfaces:**
- Consumes: HTTP `/api/*` and WebSocket `/ws` endpoints from Task 3 (proxied through Vite at port `5173`).
- Produces:
  - `applyKyberDiff<T>(rows: T[], event: KyberDiffPayload<T>): T[]` — pure immutable applier for `added`, `removed`, `changed` on the query-ordered backing array (`DESC` for `messages`).
  - `useSession()` -> `{ clientId: Readonly<Ref<string>>, nickname: Ref<string> }` persisted in `sessionStorage`.
  - `useKyberChat(session)` -> `{ status, activeRoom, rooms, roomStatsMap, messagesChronological, presence, activeTypers, diffLog, errorMessage, selectRoom, createRoom, sendMessage, editMessage, deleteMessage, notifyTyping, clearDiffLog }`.
  - `useKyberServer()` -> `{ data, loading, error, autoRefresh, refresh }`.
  - Full Vuetify 4 SPA with stable `data-testid` attributes on interactive/observable elements for Playwright E2E tests:
    - `nickname-input`, `room-item-<slug>`, `room-count-<slug>`, `new-room-btn`, `new-room-slug`, `new-room-title`, `new-room-submit`
    - `presence-chip`, `message-item`, `message-edit-btn`, `message-edit-input`, `message-edit-save`, `message-delete-btn`, `typing-indicator`, `message-input`, `message-send-btn`
    - `inspector-toggle`, `inspector-drawer`, `inspector-tab-diffs`, `inspector-tab-worker`, `diff-item`, `diff-clear-btn`, `worker-version`, `worker-pid`, `worker-queries`, `worker-subscriptions`, `worker-delta-mismatches`, `worker-off-path`, `worker-refresh-btn`, `psql-snippet-insert`

- [ ] **Step 1: Scaffold `apps/web` config & install dependencies**

Create `apps/web/package.json` (`vue@3.5.48`, `vuetify@4.4.1`, `@mdi/font@7.4.47`, devDeps `vite@8.4.4`, `@vitejs/plugin-vue@6.1.2`, `vite-plugin-vuetify@2.1.3`, `vue-tsc@3.4.4`, `typescript@5.9.3`), scripts `dev: "vite --port 5173"`, `build: "vite build"`, `typecheck: "vue-tsc --noEmit"`.
Create `apps/web/tsconfig.json`, `apps/web/vite.config.ts` (with `@vitejs/plugin-vue`, `vite-plugin-vuetify({ autoImport: true })`, and `server.proxy` forwarding `/api` -> `http://localhost:3001` and `/ws` -> `ws://localhost:3001`), `apps/web/index.html`, `apps/web/src/plugins/vuetify.ts` (dark default + light toggle, MDI iconset, clean slate/emerald/cyan palette), and `apps/web/src/main.ts`. Run `bun install` from root.

- [ ] **Step 2: Implement `lib/types.ts`, `lib/api.ts`, and `lib/apply-diff.ts`**

- `lib/types.ts`: mirror the `apps/api` row & WS wire types plus `DiffLogEntry` (`id`, `ts`, `source`, `room`, `event`) and `KyberServerResponse`.
- `lib/api.ts`: typed wrappers around `fetch` for `fetchRooms`, `postRoom`, `postMessage`, `patchMessage`, `deleteMessage`, `fetchKyberServer`, surfacing server `{ error }` messages cleanly.
- `lib/apply-diff.ts`: implement `applyKyberDiff<T>(rows: T[], event: KyberDiffPayload<T>): T[]` using exact splice semantics (`added` at `newIndex`, `removed` at `oldIndex`, `changed` removing `oldIndex` then inserting at `newIndex`).

- [ ] **Step 3: Implement composables (`useSession.ts`, `useKyberChat.ts`, `useKyberServer.ts`)**

- `useSession.ts`: reads/writes `kyber_chat_client_id` (UUID via `crypto.randomUUID()`) and `kyber_chat_nickname` (`User-XXXX`) in `sessionStorage`.
- `useKyberChat.ts`:
  - Opens WS to `${protocol}//${location.host}/ws`, sends `join` on open, reconnects with exponential backoff (`500ms` -> `5s`), sends `heartbeat` every `15s`, re-sends `join` when `activeRoom` or `session.nickname` changes.
  - Ignores room-scoped `snapshot`/`diff` frames whose `room !== activeRoom.value` (prevents stale cross-room frames during rapid switches — Review Focus #1).
  - Keeps `messagesDesc` in exact Postgres `ORDER BY sent_at DESC, id DESC LIMIT 50` order and exposes `messagesChronological = computed(() => [...messagesDesc.value].reverse())` (Review Focus #5).
  - Computes `activeTypers = computed(() => typing.value.filter((t) => t.client_id !== session.clientId.value))`.
  - Appends every incoming `diff` event to `diffLog` (newest first, capped at 100 entries).
  - Throttles `notifyTyping()` to at most once every `800ms`.
- `useKyberServer.ts`: fetches `/api/kyber/server`, supports manual refresh and toggleable 2-second `setInterval` cleaned up via `onScopeDispose`.

- [ ] **Step 4: Implement Vue/Vuetify components and `App.vue`**

- `RoomSidebar.vue`: editable tab nickname (`data-testid="nickname-input"`), list of rooms with live `GROUP BY` count badges (`room-count-<slug>`), and a `v-dialog` to create new rooms (slug auto-normalized or editable, displays API validation/conflict error inline).
- `MessageItem.vue`: clean message card with author badge, timestamp, `(editado)` label when `edited_at` is set, hover/inline edit mode (`PATCH`), and delete button (`DELETE`).
- `TypingIndicator.vue`: compact animated bar showing `"<names> está digitando..."` / `"estão digitando..."` when `activeTypers.length > 0`.
- `ChatPane.vue`: room header (`#<activeRoom>`) + live presence chips (`presence-chip`), auto-scrolling message list (`MessageItem`), `TypingIndicator`, and composer (`message-input`, Enter to send, disabled when trimmed text is empty, calls `notifyTyping` on input).
- `KyberInspector.vue`: right `v-navigation-drawer` with two Vuetify tabs:
  - **Live Diffs:** source filter chips (`all`, `rooms`, `messages`, `stats`, `presence`, `typing`), Clear button, color-coded event cards (`added` success, `changed` warning with `previous -> row` diff, `removed` error) showing `oldIndex -> newIndex` and compact JSON.
  - **Worker & SQL:** live `kyber.version()` and `kyber.server()` metric cards (`worker` PID, `queries`, `subscriptions`, `memory / max_memory`, `delta_mismatches`, `off_path`, `tracked`, `expiry`), refresh button + auto-refresh switch, and one-click copyable `docker exec -i kyber-chat-db psql -U postgres -d kyber_chat -c "..."` commands (`INSERT`, `UPDATE`, `DELETE`) targeting `activeRoom`.
- `App.vue`: thin shell wiring `v-app`, `v-app-bar` (title, WS status chip, theme toggle, Inspector toggle), `RoomSidebar`, `v-main` (`ChatPane`), `KyberInspector`, and error snackbar.

- [ ] **Step 5: Run formatting, typecheck, and production build**

Run:
```bash
bun fmt
bun fmt --check
bun check
bun run --filter web typecheck
bun run --filter web build
```
Expected: all 4 verification commands exit `0` with zero errors.

- [ ] **Step 6: Commit**

```bash
git add apps/web/ bun.lock
git commit -m "feat(web): build Vue 3 + Vuetify 4 live chat and Kyber Inspector"
```

---

### Task 5: Real-Stack Playwright E2E Suite & Final Verification Gate

**Files:**
- Create: `playwright.config.ts`
- Create: `e2e/kyber-chat.spec.ts`

**Interfaces:**
- Consumes: Running Postgres+Kyber container `kyber-chat-db` (Task 1), `apps/api` on `:3001` (Task 3), `apps/web` on `:5173` (Task 4), and `data-testid` hooks from Task 4.
- Produces: Reproducible Playwright E2E suite runnable via `bun run test:e2e`.

- [ ] **Step 1: Create `playwright.config.ts` and install Chromium browser if missing**

Configure `testDir: "./e2e"`, `fullyParallel: false`, `workers: 1` (shared live DB), `timeout: 30_000`, `use.baseURL: "http://localhost:5173"`, and `webServer` array starting both `apps/api` (`http://localhost:3001/api/health`, `reuseExistingServer: true`) and `apps/web` (`http://localhost:5173`, `reuseExistingServer: true`). Ensure Chromium binary is installed (`bunx playwright install chromium`).

- [ ] **Step 2: Write `e2e/kyber-chat.spec.ts` covering all spec criteria & Review Focus items**

Implement end-to-end tests using two separate `BrowserContext`s (`tabA`, `tabB`) so `sessionStorage` yields two distinct users:
1. **Multi-tab presence + live CRUD diffs (`added` / `changed` / `removed`) + `GROUP BY` incremental stats:**
   - Open `tabA` (rename to `Alice`) and `tabB` (rename to `Bob`) in `#geral`.
   - Assert both tabs render presence chips for `Alice` and `Bob`.
   - Assert whitespace-only message cannot be sent (Review Focus #2).
   - `tabA` sends `"Hello Kyber"` -> assert `tabB` displays `"Hello Kyber"`, `#geral` count badge increments by 1, and `tabB` Inspector logs `messages` `added` and `stats` `changed`/`added`.
   - `tabA` edits message to `"Hello Kyber Edited"` -> assert `tabB` updates live with `(editado)` and Inspector logs `messages` `changed` showing `previous` and updated `row`.
   - `tabA` deletes message -> assert `tabB` removes it live, `#geral` count badge decrements back, and Inspector logs `messages` `removed`.
2. **Ephemeral typing indicator auto-expiry via `kyber.expiry()` (3s sweeper):**
   - `tabA` types into composer without sending -> assert `tabB` displays `typing-indicator` containing `Alice`.
   - Wait up to 6s without further typing -> assert `tabB`'s `typing-indicator` disappears automatically and Inspector logs a `typing` `removed` diff.
3. **Room switching without cross-room diff leaks & live room creation (Review Focus #1):**
   - `tabA` creates a new room via dialog -> assert `tabB` sidebar receives the new room live via Kyber `rooms` watch.
   - `tabB` switches to `#kyber-lab`, `tabA` sends a message in `#geral` -> assert `tabB` does NOT display `#geral`'s message in `#kyber-lab`, while `#geral`'s `GROUP BY` badge updates in `tabB`'s sidebar.
4. **Direct Postgres SQL mutation via `docker exec kyber-chat-db psql`:**
   - Run `docker exec kyber-chat-db psql -U postgres -d kyber_chat -c "INSERT INTO messages (room, author, body) VALUES ('geral', 'psql-cli', 'Direct from WAL');"`
   - Assert `tabA` immediately displays `"Direct from WAL"` and Inspector logs `messages` `added`.
   - Clean up the inserted test row via `DELETE` in `psql` and assert `tabA` removes it live.
5. **Inspector `kyber.server()` metrics & abrupt tab close cleanup (Review Focus #4):**
   - Open Inspector "Worker & SQL" tab on `tabA` -> assert `worker-version` = `0.3.0`, `worker-pid` > `0`, `worker-delta-mismatches` = `0`, `worker-off-path` = `0`.
   - Close `tabB` abruptly -> assert `Bob` presence chip disappears from `tabA` within 2s.

- [ ] **Step 3: Run full verification gate**

Run:
```bash
bun fmt --check
bun check
bun run --filter web typecheck
bun run --filter web build
bun run test:e2e
```
Expected: formatting clean, zero TypeScript / Vue template errors, clean Vite production build, and all Playwright E2E tests pass against the live Dockerized Postgres+Kyber stack.

- [ ] **Step 4: Commit**

```bash
git add playwright.config.ts e2e/kyber-chat.spec.ts
git commit -m "test(e2e): add real-stack Playwright verification for KyberSQL chat"
```
