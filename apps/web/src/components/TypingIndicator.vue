<script setup lang="ts">
import { computed } from "vue";
import type { TypingRow } from "../lib/types";

const props = defineProps<{ typers: TypingRow[] }>();

const label = computed(() => {
  const names = props.typers.map((row) => row.nickname);
  if (names.length === 1) {
    return `${names[0]} está digitando...`;
  }
  return `${names.join(", ")} estão digitando...`;
});
</script>

<template>
  <div
    v-if="typers.length > 0"
    data-testid="typing-indicator"
    class="text-caption text-medium-emphasis px-4 py-1"
  >
    {{ label }}
  </div>
</template>
