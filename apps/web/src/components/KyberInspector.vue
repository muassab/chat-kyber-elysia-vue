<script setup lang="ts">
import { useClipboard } from "@vueuse/core";
import { computed, shallowRef, watch } from "vue";
import { useKyberServer } from "../composables/useKyberServer";
import type { DiffLogEntry, KyberDiffPayload, WatchSource } from "../lib/types";

const props = defineProps<{
  modelValue: boolean;
  diffs: DiffLogEntry[];
  activeRoom: string;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  clear: [];
}>();

const SOURCE_FILTERS: ("all" | WatchSource)[] = [
  "all",
  "rooms",
  "messages",
  "stats",
  "presence",
  "typing",
];

const { data, loading, error, autoRefresh, refresh } = useKyberServer();

const tab = shallowRef<"diffs" | "worker">("diffs");

watch(tab, (next) => {
  if (next === "worker") {
    void refresh();
  }
});
const filter = shallowRef<"all" | WatchSource>("all");

const visibleDiffs = computed(() =>
  filter.value === "all"
    ? props.diffs
    : props.diffs.filter((entry) => entry.source === filter.value),
);

const workerInfo = computed(() => data.value?.server ?? {});

const workerMetrics = computed(() => {
  const info = workerInfo.value;
  const hub = data.value?.hub;
  const expiry = info.expiry as { sweeper?: unknown } | undefined;
  return [
    { testid: "worker-version", label: "version", value: formatValue(data.value?.version) },
    { testid: "worker-pid", label: "worker pid", value: formatValue(info.worker) },
    { testid: "worker-queries", label: "queries", value: formatValue(info.queries) },
    {
      testid: "worker-subscriptions",
      label: "subscriptions",
      value: formatValue(info.subscriptions),
    },
    {
      testid: "worker-delta-mismatches",
      label: "delta mismatches",
      value: formatValue(info.delta_mismatches),
    },
    { testid: "worker-off-path", label: "off path", value: formatValue(info.off_path) },
    {
      testid: "worker-memory",
      label: "memory / max",
      value: `${formatValue(info.memory)} / ${formatValue(info.max_memory)}`,
    },
    { testid: "worker-tracked", label: "tracked", value: formatValue(info.tracked) },
    { testid: "worker-expiry", label: "expiry sweeper", value: formatValue(expiry?.sweeper) },
    {
      testid: "worker-hub",
      label: "hub clients / active rooms",
      value: `${hub?.totalClients ?? 0} / ${Object.keys(hub?.activeRooms ?? {}).length}`,
    },
  ];
});

const psqlSnippets = computed(() => {
  const room = props.activeRoom;
  return [
    {
      testid: "psql-snippet-insert",
      label: "INSERT",
      sql: `INSERT INTO messages (room, author, body) VALUES ('${room}', 'Direto (psql)', 'Mensagem inserida via SQL');`,
    },
    {
      testid: "psql-snippet-update",
      label: "UPDATE",
      sql: `UPDATE messages SET body = 'Editada via SQL', edited_at = now() WHERE id = (SELECT max(id) FROM messages WHERE room = '${room}');`,
    },
    {
      testid: "psql-snippet-delete",
      label: "DELETE",
      sql: `DELETE FROM messages WHERE id = (SELECT max(id) FROM messages WHERE room = '${room}');`,
    },
  ].map((snippet) => ({
    ...snippet,
    command: `docker exec -i kyber-chat-db psql -U postgres -d kyber_chat -c "${snippet.sql}"`,
  }));
});

function formatValue(value: unknown): string {
  if (value === undefined || value === null) {
    return "—";
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function kindColor(kind: KyberDiffPayload["kind"]): string {
  if (kind === "added") {
    return "success";
  }
  if (kind === "changed") {
    return "warning";
  }
  return "error";
}

function indexLabel(event: KyberDiffPayload): string {
  if (event.kind === "changed") {
    return `${event.oldIndex} -> ${event.newIndex}`;
  }
  if (event.kind === "added") {
    return `-> ${event.newIndex}`;
  }
  return `${event.oldIndex} ->`;
}

function payloadText(entry: DiffLogEntry): string {
  const { event } = entry;
  const payload =
    event.kind === "changed" ? { previous: event.previous, row: event.row } : event.row;
  return JSON.stringify(payload, null, 2);
}

function clockTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("pt-BR");
}

const { copy, copied, text: copiedText } = useClipboard({ legacy: true });
</script>

<template>
  <v-navigation-drawer
    data-testid="inspector-drawer"
    :model-value="modelValue"
    location="right"
    width="400"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="d-flex flex-column fill-height">
      <div class="d-flex align-center px-3 pt-3 flex-shrink-0">
        <span class="text-subtitle-1 font-weight-bold">Kyber Inspector</span>
      </div>
      <v-tabs v-model="tab" density="comfortable" color="primary" class="flex-shrink-0 border-b">
        <v-tab value="diffs" data-testid="inspector-tab-diffs">Live Diffs</v-tab>
        <v-tab value="worker" data-testid="inspector-tab-worker">Worker &amp; SQL</v-tab>
      </v-tabs>
      <v-window v-model="tab" class="flex-grow-1 overflow-y-auto min-h-0">
        <v-window-item value="diffs" class="pa-3">
          <div class="d-flex flex-wrap ga-1 mb-2">
            <v-chip
              v-for="source in SOURCE_FILTERS"
              :key="source"
              size="small"
              :variant="filter === source ? 'flat' : 'outlined'"
              :color="filter === source ? 'primary' : undefined"
              @click="filter = source"
            >
              {{ source }}
            </v-chip>
          </div>
          <div class="d-flex justify-end mb-2">
            <v-btn data-testid="diff-clear-btn" size="small" variant="text" @click="emit('clear')">
              Limpar
            </v-btn>
          </div>
          <div class="d-flex flex-column ga-2">
            <v-card
              v-for="entry in visibleDiffs"
              :key="entry.id"
              data-testid="diff-item"
              :data-source="entry.source"
              :data-kind="entry.event.kind"
              variant="tonal"
              class="pa-2 flex-shrink-0"
            >
              <div class="d-flex align-center flex-wrap ga-1">
                <v-chip size="x-small" variant="flat" :color="kindColor(entry.event.kind)">
                  {{ entry.event.kind }}
                </v-chip>
                <v-chip size="x-small" variant="outlined">{{ entry.source }}</v-chip>
                <span class="text-caption">{{ indexLabel(entry.event) }}</span>
                <span class="text-caption text-medium-emphasis ml-auto">
                  {{ clockTime(entry.ts) }}
                </span>
              </div>
              <pre class="diff-json">{{ payloadText(entry) }}</pre>
            </v-card>
          </div>
        </v-window-item>
        <v-window-item value="worker" class="pa-3">
          <div class="d-flex align-center justify-space-between mb-2">
            <v-btn
              data-testid="worker-refresh-btn"
              size="small"
              variant="tonal"
              prepend-icon="mdi-refresh"
              :loading="loading"
              @click="refresh"
            >
              Atualizar
            </v-btn>
            <v-switch
              v-model="autoRefresh"
              label="auto (2s)"
              color="primary"
              density="compact"
              hide-details
              inset
            />
          </div>
          <div v-if="error" class="text-error text-caption mb-2">{{ error }}</div>
          <v-table density="compact">
            <tbody>
              <tr v-for="metric in workerMetrics" :key="metric.testid">
                <td class="text-medium-emphasis">{{ metric.label }}</td>
                <td :data-testid="metric.testid" class="metric-value">{{ metric.value }}</td>
              </tr>
            </tbody>
          </v-table>
          <div class="mt-4 d-flex flex-column ga-3">
            <div
              v-for="snippet in psqlSnippets"
              :key="snippet.testid"
              :data-testid="snippet.testid"
            >
              <div class="d-flex align-center justify-space-between">
                <span class="text-caption text-medium-emphasis">{{ snippet.label }}</span>
                <v-btn
                  size="x-small"
                  variant="text"
                  :icon="
                    copied && copiedText === snippet.command ? 'mdi-check' : 'mdi-content-copy'
                  "
                  :color="copied && copiedText === snippet.command ? 'success' : undefined"
                  @click="copy(snippet.command)"
                />
              </div>
              <pre class="diff-json">{{ snippet.command }}</pre>
            </div>
          </div>
        </v-window-item>
      </v-window>
    </div>
  </v-navigation-drawer>
</template>

<style scoped>
.diff-json {
  white-space: pre-wrap;
  word-break: break-all;
  font-size: 0.75rem;
  margin-top: 4px;
}

.metric-value {
  font-family: monospace;
  word-break: break-all;
}

.min-h-0 {
  min-height: 0;
}
</style>
