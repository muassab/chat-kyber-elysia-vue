<script setup lang="ts">
import { shallowRef, watch } from "vue";

const emit = defineEmits<{
  send: [body: string];
  typing: [];
}>();

const draft = shallowRef("");

watch(draft, (value) => {
  if (value.trim()) {
    emit("typing");
  }
});

function submit(): void {
  const body = draft.value.trim();
  if (!body) {
    return;
  }
  emit("send", body);
  draft.value = "";
}
</script>

<template>
  <div class="d-flex align-center ga-2 pa-3">
    <v-text-field
      v-model="draft"
      data-testid="message-input"
      placeholder="Escreva uma mensagem..."
      variant="outlined"
      density="comfortable"
      hide-details
      @keydown.enter="submit"
    />
    <v-btn
      data-testid="message-send-btn"
      icon="mdi-send"
      color="primary"
      :disabled="!draft.trim()"
      @click="submit"
    />
  </div>
</template>
