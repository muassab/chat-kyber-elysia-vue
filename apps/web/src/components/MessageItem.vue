<script setup lang="ts">
import { computed, shallowRef } from "vue";
import type { MessageRow } from "../lib/types";

const props = defineProps<{ message: MessageRow }>();
const emit = defineEmits<{
  edit: [id: number, body: string];
  delete: [id: number];
}>();

const editing = shallowRef(false);
const draft = shallowRef("");

const time = computed(() =>
  new Date(props.message.sent_at).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  }),
);

function startEdit(): void {
  draft.value = props.message.body;
  editing.value = true;
}

function save(): void {
  const body = draft.value.trim();
  editing.value = false;
  if (body && body !== props.message.body) {
    emit("edit", props.message.id, body);
  }
}
</script>

<template>
  <v-card data-testid="message-item" variant="tonal" rounded="lg" class="pa-3 flex-shrink-0">
    <div class="d-flex align-center ga-2 mb-1">
      <span class="text-subtitle-2 font-weight-bold">{{ message.author }}</span>
      <span class="text-caption text-medium-emphasis">{{ time }}</span>
      <v-chip v-if="message.edited_at" size="x-small" variant="outlined">editado</v-chip>
      <v-spacer />
      <template v-if="!editing">
        <v-btn
          data-testid="message-edit-btn"
          icon="mdi-pencil-outline"
          size="x-small"
          variant="text"
          @click="startEdit"
        />
        <v-btn
          data-testid="message-delete-btn"
          icon="mdi-delete-outline"
          size="x-small"
          variant="text"
          color="error"
          @click="emit('delete', message.id)"
        />
      </template>
    </div>
    <p v-if="!editing" class="message-body">{{ message.body }}</p>
    <div v-else class="d-flex align-center ga-2">
      <v-text-field
        v-model="draft"
        data-testid="message-edit-input"
        density="compact"
        variant="outlined"
        hide-details
        @keydown.enter="save"
      />
      <v-btn
        data-testid="message-edit-save"
        icon="mdi-check"
        color="primary"
        size="small"
        @click="save"
      />
      <v-btn icon="mdi-close" size="small" variant="text" @click="editing = false" />
    </div>
  </v-card>
</template>

<style scoped>
.message-body {
  white-space: pre-wrap;
  word-break: break-word;
  margin: 0;
}
</style>
