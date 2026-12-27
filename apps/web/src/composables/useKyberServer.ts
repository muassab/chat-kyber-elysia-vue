import { onScopeDispose, shallowRef, watch } from "vue";
import { fetchKyberServer } from "../lib/api";
import type { KyberServerResponse } from "../lib/types";

const REFRESH_MS = 2000;

export function useKyberServer() {
  const data = shallowRef<KyberServerResponse | null>(null);
  const loading = shallowRef(false);
  const error = shallowRef<string | null>(null);
  const autoRefresh = shallowRef(false);
  let timer: ReturnType<typeof setInterval> | undefined;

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

  watch(autoRefresh, (enabled) => {
    clearInterval(timer);
    timer = enabled ? setInterval(refresh, REFRESH_MS) : undefined;
  });

  onScopeDispose(() => clearInterval(timer));

  void refresh();

  return { data, loading, error, autoRefresh, refresh };
}
