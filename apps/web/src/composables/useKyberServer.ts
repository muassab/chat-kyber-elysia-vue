import { useIntervalFn } from "@vueuse/core";
import { computed, shallowRef } from "vue";
import { fetchKyberServer } from "../lib/api";
import type { KyberServerResponse } from "../lib/types";

const REFRESH_MS = 2000;

export function useKyberServer() {
  const data = shallowRef<KyberServerResponse | null>(null);
  const loading = shallowRef(false);
  const error = shallowRef<string | null>(null);

  async function refresh(): Promise<void> {
    loading.value = true;
    try {
      data.value = await fetchKyberServer();
      error.value = null;
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause);
    } finally {
      loading.value = false;
    }
  }

  const { isActive, pause, resume } = useIntervalFn(refresh, REFRESH_MS, { immediate: false });
  const autoRefresh = computed<boolean>({
    get: () => isActive.value,
    set: (enabled) => (enabled ? resume() : pause()),
  });

  void refresh();

  return { data, loading, error, autoRefresh, refresh };
}
