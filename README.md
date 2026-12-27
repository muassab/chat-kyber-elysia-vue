# Kyber Live Chat

Chat em tempo real com várias salas, feito para mostrar o [KyberSQL](https://kybersql.com/) funcionando de ponta a ponta com [ElysiaJS](https://elysiajs.com/), [Vue](https://vuejs.org/) e [Vuetify](https://vuetifyjs.com).

O chat é simples de propósito. O foco são as **live queries**: a API declara um `SELECT`, o Kyber acompanha as mudanças no Postgres e entrega só o que mudou (`added`, `changed`, `removed`). Não há polling nem `LISTEN/NOTIFY`.

Isso vale inclusive para escritas feitas fora da aplicação: um `INSERT` direto no `psql` aparece na hora em todas as abas abertas.

## O que dá para ver funcionando

| Funcionalidade no chat | Recurso do Kyber |
| --- | --- |
| Enviar, editar e apagar mensagens | Diffs incrementais sobre `ORDER BY ... LIMIT 50` |
| Contador de mensagens por sala | Agregação `GROUP BY` mantida incrementalmente |
| Salas novas aparecendo para todos | Live query sobre `rooms` |
| Quem está online | Tabela `UNLOGGED` com `kyber.track()` |
| "Fulano está digitando..." | `kyber.expiry()`: a linha expira em 3 s e gera um `removed` |
| Kyber Inspector | Fluxo de diffs ao vivo e métricas de `kyber.server()` |

O **Kyber Inspector** é o painel lateral direito. A aba *Live Diffs* mostra cada evento recebido, com `oldIndex`, `newIndex` e o conteúdo da linha. A aba *Worker & SQL* mostra o estado do worker e traz comandos `psql` prontos para copiar.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Banco | PostgreSQL 18 + Kyber 0.3.0 (`ghcr.io/reylosql/kyber:18-0.3.0`) |
| API | Bun 1.5, Elysia 1.4, `kybersql` 0.3.0 |
| Web | Vue 3.5, Vuetify 4, VueUse, Vite 8 |
| Contrato REST | `@elysiajs/eden` (Treaty), tipado de ponta a ponta |
| Testes | Playwright, contra o banco real |
| Deploy | Binário Bun AOT em imagem distroless, Fly.io |

## Como funciona

```mermaid
flowchart LR
    W["Vue + Vuetify"] -- "REST (Eden)" --> A["API Elysia"]
    A -- "INSERT / UPDATE / DELETE" --> P[("Postgres + Kyber")]
    P -- "diffs (sql.watch)" --> H["WatchHub"]
    H -- "WebSocket /ws" --> W
    S["psql"] -- "SQL direto" --> P
```

As escritas vão por REST e as leituras chegam por WebSocket.

O [`WatchHub`](apps/api/src/kyber/watch-hub.ts) compartilha as inscrições entre os clientes: `rooms` e `stats` são globais, enquanto `messages`, `presence` e `typing` têm uma inscrição por sala ativa. Quem entra recebe um `snapshot` e, depois, apenas os diffs. O frontend os aplica por índice em [`apply-diff.ts`](apps/web/src/lib/apply-diff.ts).

O essencial do lado do servidor:

```ts
import { postgres } from "kybersql";

const sql = postgres(process.env.DATABASE_URL);

const live = await sql.watch(
  "SELECT id, author, body FROM messages WHERE room = $1 ORDER BY sent_at DESC, id DESC LIMIT 50",
  ["geral"],
  { key: (row) => row.id },
);

for await (const batch of live.batches()) {
  // batch.events: added | changed | removed
}
```

## Rodando localmente

Requisitos: [Bun](https://bun.sh/) 1.5 ou superior e Docker com Compose.

```bash
bun install
bun run db:up   # Postgres + Kyber, com schema e dados iniciais
bun run dev     # API em :3001 e web em :5173
```

Abra http://localhost:5173 em duas abas. Cada aba é um usuário diferente, com apelido próprio.

A API usa `postgres://postgres:postgres@localhost:5432/kyber_chat` por padrão. Para mudar, defina `DATABASE_URL`.

### Teste o SQL direto

Com o chat aberto na sala `geral`:

```bash
docker exec -i kyber-chat-db psql -U postgres -d kyber_chat -c "INSERT INTO messages (room, author, body) VALUES ('geral', 'psql', 'Direto do banco');"
```

A mensagem aparece na tela e o Inspector registra um `added` em `messages`, junto com a atualização do contador em `stats`.

## Scripts

| Comando | O que faz |
| --- | --- |
| `bun run dev` | Sobe API e web em modo desenvolvimento |
| `bun run db:up` / `db:down` | Sobe ou remove o container do banco (os dados ficam no volume) |
| `bun run db:reset` | **Apaga o volume** e recria o banco do zero |
| `bun run db:psql` | Abre um `psql` dentro do container |
| `bun run format` / `format:check` | Formata ou confere o código |
| `bun run check` | Checagem de tipos com `bun check` |
| `bun run typecheck:web` | Checagem dos componentes `.vue` com `vue-tsc` |
| `bun run build:web` | Build de produção do frontend |
| `bun run test:e2e` | Testes Playwright |

O `db/init.sql` só é executado quando o volume está vazio. Depois de alterar o schema, rode `bun run db:reset`.

## API

### REST

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/api/health` | Saúde da API e versão do Kyber |
| `GET` | `/api/rooms` | Lista as salas |
| `POST` | `/api/rooms` | Cria sala: `{ slug, title }` |
| `POST` | `/api/messages` | Envia mensagem: `{ room, author, body, clientId? }` |
| `PATCH` | `/api/messages/:id` | Edita mensagem: `{ body }` |
| `DELETE` | `/api/messages/:id` | Apaga mensagem |
| `GET` | `/api/kyber/server` | Métricas do worker e das inscrições |

### WebSocket `/ws`

| Direção | Mensagem |
| --- | --- |
| Cliente → servidor | `join { clientId, room, nickname }` |
| Cliente → servidor | `typing { room }` |
| Cliente → servidor | `heartbeat { room }`, a cada 15 s (a presença expira em 30 s) |
| Servidor → cliente | `snapshot { source, room?, rows }` |
| Servidor → cliente | `diff { source, room?, event }` |
| Servidor → cliente | `error { message }` |

`source` pode ser `rooms`, `stats`, `messages`, `presence` ou `typing`.

## Testes

```bash
bunx playwright install chromium   # só na primeira vez
bun run db:reset
bun run test:e2e
```

Os testes cobrem presença entre abas, CRUD ao vivo, expiração do "digitando", isolamento entre salas, SQL direto e métricas do worker.

> **Atenção:** a suíte usa o banco local e, ao terminar, apaga as mensagens que não são do `Kyber Bot` e as salas criadas além das três iniciais. Ela também espera partir dos dados iniciais, por isso o `db:reset` antes.

## Produção

O [`Dockerfile`](Dockerfile) faz o build do frontend, compila a API com `bun compile --trim` e copia o resultado para `gcr.io/distroless/base-debian12:nonroot`. A imagem final tem cerca de 39 MB comprimida (107 MB em disco) e não leva Bun, `node_modules` nem shell. A própria API serve o frontend.

Para testar a imagem com o banco local já no ar:

```bash
docker build -t kyber-chat .
docker run --rm -p 8080:8080 \
  -e DATABASE_URL=postgres://postgres:postgres@host.docker.internal:5432/kyber_chat \
  kyber-chat
```

No Linux, acrescente `--add-host=host.docker.internal:host-gateway`.

| Variável | Padrão | Uso |
| --- | --- | --- |
| `DATABASE_URL` | banco local | Conexão com o Postgres |
| `PORT` | `3001` (`8080` na imagem) | Porta HTTP |
| `STATIC_DIR` | vazio (`/app/public` na imagem) | Pasta do frontend compilado |

### Fly.io

São dois apps: o banco ([`fly.db.toml`](fly.db.toml)) e a aplicação ([`fly.toml`](fly.toml)). Os nomes de app no Fly são globais, então troque `kyber-chat-db-test` e `kyber-chat-test` pelos seus.

```bash
fly apps create kyber-chat-db-test
fly secrets set POSTGRES_PASSWORD=<senha> -c fly.db.toml
fly deploy -c fly.db.toml --ha=false

fly apps create kyber-chat-test
fly secrets set DATABASE_URL=postgres://postgres:<senha>@kyber-chat-db-test.internal:5432/kyber_chat -c fly.toml
fly deploy -c fly.toml --ha=false
```

## Estrutura

```text
apps/
  api/src/
    kyber/       WatchHub (live queries e distribuição) e tipos compartilhados
    routes/      REST, WebSocket e arquivos estáticos
  web/src/
    components/  Salas, chat e Kyber Inspector
    composables/ Estado do chat, sessão e métricas
    lib/         Cliente Eden e aplicação dos diffs
db/init.sql      Schema, kyber.track, kyber.expiry e dados iniciais
e2e/             Testes Playwright
docs/            Especificação e plano de implementação
```

## Limitações

Este é um projeto de demonstração. Não há autenticação: qualquer pessoa com acesso pode editar ou apagar qualquer mensagem, o CORS é aberto e `/api/kyber/server` é público. Não exponha com dados reais sem resolver esses pontos.
