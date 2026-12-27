# KyberSQL + ElysiaJS + Vue 3 + Vuetify — Live Chat Design Spec

**Date:** 2026-12-27
**Status:** Draft for user review

## 1. Purpose & Success Criteria

Build a simple, responsive multi-room chat application whose primary goal is to demonstrate **KyberSQL** (`kybersql.com`) working end-to-end inside PostgreSQL with **ElysiaJS** (on Bun), **Vue 3**, and **Vuetify 3**.

**Success criteria:**
1. Sending, editing, and deleting messages across rooms streams incremental diffs (`added`, `changed`, `removed` with `oldIndex`/`newIndex`) from Postgres WAL through Kyber to all connected tabs without polling or `LISTEN/NOTIFY`.
2. Direct SQL mutations executed in `psql` (`INSERT`, `UPDATE`, `DELETE` on `messages`) immediately appear in the chat UI and Kyber Inspector.
3. Room message counts update live via an incrementally maintained `GROUP BY` aggregate query (`SELECT room, count(*)::int, max(sent_at) FROM messages GROUP BY room`).
4. Online room presence and "typing..." indicators run on `UNLOGGED` tables backed by `kyber.track()` and `kyber.expiry()`, with typing rows automatically expiring and emitting `removed` events via Kyber's background sweeper after 3 seconds (no server-side expiry timers).
5. A collapsible **Kyber Inspector** panel displays the live raw diff stream, live `kyber.server()` worker metrics, and copyable `docker exec ... psql` commands.
6. End-to-end Playwright tests verify all Kyber behaviors against the real Dockerized Postgres+Kyber stack, and code passes `bun fmt --check`, `bun check`, `vue-tsc --noEmit`, and `vite build`.

## 2. Project Structure (Bun Workspaces)

```text
TEST-KYBER-ELYSIA-VUE/
├── compose.yaml                         # Postgres 18 + Kyber 0.3.0
├── db/
│   └── init.sql                         # Schema, indexes, kyber.track, kyber.expiry, seed rooms
├── package.json                         # Bun workspaces + root scripts (dev, format, check, test:e2e, db:*)
├── bunfig.toml                          # Bun formatting defaults
├── playwright.config.ts                 # Playwright E2E configuration
├── e2e/
│   └── kyber-chat.spec.ts               # Real-stack E2E tests (multi-tab, diffs, GROUP BY, expiry, psql)
└── apps/
    ├── api/                             # ElysiaJS + kybersql backend (Bun, port 3001)
    │   ├── package.json
    │   ├── tsconfig.json
    │   └── src/
    │       ├── index.ts                 # Elysia bootstrap, CORS, routes, WS, graceful shutdown
    │       ├── db.ts                    # kybersql postgres(DATABASE_URL) client & healthcheck
    │       ├── kyber/
    │       │   ├── types.ts             # Shared row types & WS WireMessage protocol
    │       │   └── watch-hub.ts         # Shared fan-out subscription manager
    │       └── routes/
    │           ├── rooms.ts             # GET /api/rooms, POST /api/rooms
    │           ├── messages.ts          # POST /api/messages, PATCH /api/messages/:id, DELETE /api/messages/:id
    │           ├── kyber.ts             # GET /api/kyber/server
    │           └── ws.ts                # WS /ws (join, typing, heartbeat, close cleanup)
    └── web/                             # Vue 3 + Vuetify 3 SPA (Vite, port 5173)
        ├── package.json
        ├── tsconfig.json
        ├── vite.config.ts               # Vite proxy (/api and /ws -> localhost:3001)
        ├── index.html
        └── src/
            ├── main.ts
            ├── App.vue                  # Thin shell wiring layout & composables
            ├── plugins/vuetify.ts       # Vuetify 3 + MDI icons + dark/light theme
            ├── lib/
            │   ├── api.ts               # Typed REST client
            │   └── apply-diff.ts        # Pure Kyber diff applier (added/changed/removed)
            ├── composables/
            │   ├── useSession.ts        # Per-tab clientId + nickname in sessionStorage
            │   ├── useKyberChat.ts      # WS lifecycle, reconnect, heartbeat, reactive state, diff log
            │   └── useKyberServer.ts    # /api/kyber/server fetcher + optional 2s auto-refresh
            └── components/
                ├── RoomSidebar.vue      # Tab nickname editor, rooms + GROUP BY badge, new room dialog
                ├── ChatPane.vue         # Room header + presence chips, message list, typing, composer
                ├── MessageItem.vue      # Message bubble/row with inline edit & delete actions
                ├── TypingIndicator.vue  # Live typing bar (kyber.expiry 3s demo)
                └── KyberInspector.vue   # Drawer: Live Diffs tab + Worker & SQL tab
```

## 3. Infrastructure & Database Schema

### 3.1 Docker Compose (`compose.yaml`)
- Service `postgres` (container name `kyber-chat-db`):
  - Image: `ghcr.io/reylosql/kyber:18-0.3.0` (includes `wal_level=logical` and runs `CREATE EXTENSION IF NOT EXISTS kyber` via `/docker-entrypoint-initdb.d/10-kyber.sh`).
  - Command: `["postgres", "-c", "shared_preload_libraries=kyber"]` — required for per-row shared-memory matching on tracked `UNLOGGED` tables and the `kyber.expiry()` background sweeper.
  - Environment: `POSTGRES_USER=postgres`, `POSTGRES_PASSWORD=postgres`, `POSTGRES_DB=kyber_chat`.
  - Port: `5432:5432`.
  - Volumes: named volume `kyber_pgdata` mounted at `/var/lib/postgresql` (Postgres 18 convention) + `./db/init.sql:/docker-entrypoint-initdb.d/20-schema.sql:ro`.
  - Healthcheck: `pg_isready -U postgres -d kyber_chat`.

### 3.2 Schema (`db/init.sql`)
1. **`rooms` (logged table):**
   - `slug text PRIMARY KEY` (lowercase alphanumeric + hyphens, 1–32 chars)
   - `title text NOT NULL`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - Seeded with `geral`, `kyber-lab`, and `random`, plus 2 welcome messages in `geral` so initial load immediately renders data and `GROUP BY` stats.
2. **`messages` (logged table):**
   - `id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY` (JSON-safe JS `number`)
   - `room text NOT NULL REFERENCES rooms(slug) ON DELETE CASCADE`
   - `author text NOT NULL`
   - `body text NOT NULL`
   - `sent_at timestamptz NOT NULL DEFAULT now()`
   - `edited_at timestamptz`
   - Index: `CREATE INDEX idx_messages_room_feed ON messages (room, sent_at DESC, id DESC);`
   - Index: `CREATE INDEX idx_messages_room ON messages (room);` (supports grouped aggregate path)
3. **`room_presence` (`UNLOGGED` + `kyber.track` + `kyber.expiry`):**
   - `client_id text PRIMARY KEY`
   - `room text NOT NULL REFERENCES rooms(slug) ON DELETE CASCADE`
   - `nickname text NOT NULL`
   - `expires_at timestamptz NOT NULL`
   - Indexes: `(room, nickname, client_id)` and `(expires_at)`.
   - Registered with `SELECT kyber.track('room_presence');` and `SELECT kyber.expiry('room_presence', 'expires_at');`.
4. **`typing_indicators` (`UNLOGGED` + `kyber.track` + `kyber.expiry`):**
   - `client_id text NOT NULL`
   - `room text NOT NULL REFERENCES rooms(slug) ON DELETE CASCADE`
   - `nickname text NOT NULL`
   - `expires_at timestamptz NOT NULL`
   - Primary key: `(client_id, room)`
   - Indexes: `(room, nickname, client_id)` and `(expires_at)`.
   - Registered with `SELECT kyber.track('typing_indicators');` and `SELECT kyber.expiry('typing_indicators', 'expires_at');`.

### 3.3 The Five Kyber Live Queries
0. **Global Rooms List (shared across all clients):**
   ```sql
   SELECT slug, title, created_at
   FROM rooms
   ORDER BY created_at ASC, slug ASC
   ```
   New rooms created in any tab (or directly via `psql`) appear live in every connected sidebar.
1. **Room Messages Feed (per active room):**
   ```sql
   SELECT id, room, author, body, sent_at, edited_at
   FROM messages
   WHERE room = $1
   ORDER BY sent_at DESC, id DESC
   LIMIT 50
   ```
   Incremental bounded ordered scan via Kyber priority search tree.
2. **Global Room Stats Aggregate (shared across all clients):**
   ```sql
   SELECT room, count(*)::int AS message_count, max(sent_at) AS last_message_at
   FROM messages
   GROUP BY room
   ORDER BY room
   ```
   Incrementally maintained in memory (`kyber.delta_aggregates = maintain`).
3. **Room Presence (per active room):**
   ```sql
   SELECT client_id, room, nickname
   FROM room_presence
   WHERE room = $1
   ORDER BY nickname, client_id
   ```
   Tracked `UNLOGGED` table matched row-by-row from shared memory.
4. **Typing Indicators (per active room):**
   ```sql
   SELECT client_id, room, nickname
   FROM typing_indicators
   WHERE room = $1
   ORDER BY nickname, client_id
   ```
   Rows inserted/upserted with `expires_at = now() + interval '3 seconds'`; Kyber's background sweeper deletes expired rows every `100ms` and emits live `removed` events.

## 4. Backend Architecture (`apps/api`)

### 4.1 `WatchHub` (`src/kyber/watch-hub.ts`)
- Holds:
  - `allClients: Set<WsClient>`
  - `roomsWatch` and `statsWatch`: single shared `sql.watch` instances for global `rooms` and `room_stats`, started when `allClients.size` transitions `0 -> 1` and closed when `1 -> 0`.
  - `rooms: Map<string, RoomSubscription>`: per-room object holding `clients: Set<WsClient>` and 3 live watches (`messages`, `presence`, `typing`), started lazily when the first client joins a room and closed immediately when the last client leaves that room.
- **Fan-out:** Each event emitted by a Kyber watch is wrapped into a `WireDiffMessage`, serialized once via `JSON.stringify`, and sent to every subscribed socket in that room (or `allClients` for `stats`).
- **Snapshot on join:** When a socket joins a room, it immediately receives `snapshot` messages for `rooms`, `stats`, `messages`, `presence`, and `typing` from the current `live.data` arrays (no redundant DB round-trips).
- **Resync handling:** When `kybersql` reports a resync after reconnect (`resynced: true` on `live.batches()`), the hub broadcasts a fresh `snapshot` message (`resynced: true`) to all affected sockets.
- **Graceful shutdown:** `closeAll()` closes every active `sql.watch` before `sql.end()`.

### 4.2 WebSocket Protocol (`WS /ws`)
**Client -> Server (`ClientMessage`):**
- `{ type: "join", clientId: string, room: string, nickname: string }` — leaves any previous room, subscribes to `room`, upserts `room_presence` (`expires_at = now() + interval '30 seconds'`), sends initial snapshots.
- `{ type: "typing", room: string }` — upserts `typing_indicators` (`expires_at = now() + interval '3 seconds'`).
- `{ type: "heartbeat", room: string }` — refreshes `room_presence.expires_at = now() + interval '30 seconds'`.

**Server -> Client (`ServerMessage`):**
- `{ type: "snapshot", source: WatchSource, room?: string, rows: unknown[], resynced?: boolean, ts: number }`
- `{ type: "diff", source: WatchSource, room?: string, event: { kind: "added" | "changed" | "removed", oldIndex?: number, newIndex?: number, row?: unknown, previous?: unknown }, ts: number }`
- `{ type: "error", message: string }`

Where `WatchSource = "rooms" | "messages" | "stats" | "presence" | "typing"`.

**Disconnect cleanup:** On WebSocket `close`, remove the socket from `WatchHub` and execute `DELETE FROM room_presence WHERE client_id = $1` and `DELETE FROM typing_indicators WHERE client_id = $1`.

### 4.3 REST Endpoints
- `GET /api/health` — verifies Postgres connectivity and returns `{ ok: true, kyberVersion }`.
- `GET /api/rooms` — lists rooms ordered by `created_at ASC, slug ASC`.
- `POST /api/rooms` — validates `{ slug, title }` (TypeBox), inserts room, returns `201` (or `409` on duplicate slug).
- `POST /api/messages` — validates `{ room, author, body, clientId? }`, inserts into `messages` (returning created row, `201`; `404` if room does not exist), and clears the sender's `typing_indicators` row when `clientId` is provided.
- `PATCH /api/messages/:id` — validates `{ body }`, updates `body` and sets `edited_at = now()`, returns updated row (`404` if missing).
- `DELETE /api/messages/:id` — deletes message by `id`, returns `{ deleted: true, id }` (`404` if missing).
- `GET /api/kyber/server` — executes `SELECT kyber.version() AS version, kyber.server() AS server` and returns `{ version, server, hub: { totalClients, activeRooms } }`.

**Error handling:** Elysia global `onError` maps validation errors (`400`), not found (`404`), Postgres unique violations (`23505 -> 409`), foreign key violations (`23503 -> 404`), and unexpected errors (`500`) into consistent `{ error, code }` JSON responses.

## 5. Frontend Architecture (`apps/web`)

### 5.1 Identity & State
- **`useSession.ts`:** Generates a UUID `clientId` and default nickname (e.g. `User-4821`) stored in **`sessionStorage`** so opening two tabs in the same browser automatically creates two independent chat participants. Changing the nickname triggers a fresh `join` frame to update `room_presence`.
- **`apply-diff.ts`:** Pure helper `applyKyberDiff<T>(rows: T[], event)` applying `added` (`splice(newIndex, 0, row)`), `removed` (`splice(oldIndex, 1)`), and `changed` (`splice(oldIndex, 1); splice(newIndex, 0, row)`).
- **`useKyberChat.ts`:**
  - Connects to `/ws` (proxied by Vite to `ws://localhost:3001/ws`), reconnects with exponential backoff (`500ms` -> `5s`), sends `heartbeat` every `15s`, and exposes connection status (`connecting | open | reconnecting`).
  - Maintains reactive arrays for `messages` (stored in query `DESC` order for exact index parity with Kyber diffs, displayed chronologically via a reversed computed view), `roomStats`, `presence`, `typing`, and a bounded ring buffer `diffLog` (last 100 events) for the Inspector.
  - Exposes `sendMessage`, `editMessage`, `deleteMessage`, `notifyTyping` (throttled ~800ms), `selectRoom`, and `createRoom`.
- **`useKyberServer.ts`:** Fetches `GET /api/kyber/server` manually or on a toggleable 2-second interval while the Worker tab is open.

### 5.2 UI Layout & Components (Vuetify 3)
- **App Bar:** Title ("Kyber Live Chat"), live WS connection status chip, theme toggle (dark/light), and toggle button for the Kyber Inspector drawer.
- **Left Drawer (`RoomSidebar.vue`):** Editable tab nickname field, room list with live `GROUP BY` message count badges (`roomStats`), and "Nova sala" dialog.
- **Main Area (`ChatPane.vue`):**
  - Room header showing `#room` and online participant chips (`presence`).
  - Scrollable message feed (`MessageItem.vue`) with author avatar/initials, timestamp, `(editado)` indicator when `edited_at` is non-null, inline edit (`PATCH`), and delete (`DELETE`).
  - `TypingIndicator.vue` showing active typers other than the current `clientId`.
  - Message composer (`v-text-field`, Enter to send, fires throttled `typing` over WS).
- **Right Drawer (`KyberInspector.vue`):**
  - **Tab "Live Diffs":** Filter chips (`all`, `rooms`, `messages`, `stats`, `presence`, `typing`), Clear button, and chronological feed of raw Kyber events color-coded (`added` = success, `changed` = warning showing `previous -> row`, `removed` = error) with `oldIndex -> newIndex` and JSON payload preview.
  - **Tab "Worker & SQL":** Live `kyber.server()` metrics (`version`, `worker` PID, `queries`, `subscriptions`, `memory / max_memory`, `delta_mismatches`, `off_path`, `tracked`, `expiry`), refresh button + auto-refresh switch, and one-click copyable `docker exec -i kyber-chat-db psql -U postgres -d kyber_chat -c "..."` commands (`INSERT`, `UPDATE`, `DELETE`) targeting the active room.

## 6. Verification Strategy

1. **Playwright E2E Suite (`e2e/kyber-chat.spec.ts`):**
   Runs against the live Dockerized Postgres+Kyber container, Elysia API, and Vite/Vue frontend, covering:
   - Two independent browser tabs (`contextA`, `contextB`) joining the same room and seeing each other's presence chips (`UNLOGGED` + `kyber.track()`).
   - Tab A sends a message -> Tab B receives it live without reload, `GROUP BY` message count badge increments, and Inspector logs `added` diffs for `messages` and `stats`.
   - Tab A edits the message -> Tab B updates live and Inspector logs `changed` diff with `previous` and new `row`.
   - Tab A deletes the message -> Tab B removes it live, `GROUP BY` count decrements, and Inspector logs `removed` diff.
   - Tab A types -> Tab B sees "está digitando...", then after >3s without typing Kyber's `kyber.expiry` sweeper removes the row and Tab B's typing indicator disappears while Inspector logs `typing` `removed`.
   - Direct SQL `INSERT` via `docker exec` `psql` into `messages` -> both tabs immediately display the new message and Inspector logs `added`.
   - Inspector "Worker & SQL" tab displays active `kyber.version()` and `kyber.server()` metrics with `worker > 0`, `delta_mismatches === 0`, and `off_path === 0`.
2. **Format, Typecheck & Build:**
   - `bun fmt --check` (with root script `"format": "bun fmt"` so `bun run format` / `bun fmt` both work)
   - `bun check` (Bun native TypeScript typechecking)
   - `bun run --filter web typecheck` (`vue-tsc --noEmit` for `.vue` SFC template typechecking)
   - `bun run --filter web build` (`vite build`)
