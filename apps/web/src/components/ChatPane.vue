<script setup lang="ts">
import { nextTick, useTemplateRef, watch } from "vue";
import type { MessageRow, PresenceRow, TypingRow } from "../lib/types";
import MessageComposer from "./MessageComposer.vue";
import MessageItem from "./MessageItem.vue";
import TypingIndicator from "./TypingIndicator.vue";

const props = defineProps<{
  roomSlug: string;
  roomTitle: string;
  presence: PresenceRow[];
  messages: MessageRow[];
  typers: TypingRow[];
}>();

const emit = defineEmits<{
  send: [body: string];
  typing: [];
  edit: [id: number, body: string];
  delete: [id: number];
}>();

const list = useTemplateRef<HTMLElement>("list");

watch(
  () => props.messages,
  async () => {
    await nextTick();
    if (list.value) {
      list.value.scrollTop = list.value.scrollHeight;
    }
  },
);
</script>

<template>
  <div class="d-flex flex-column fill-height">
    <div class="px-4 py-3 border-b flex-shrink-0">
      <div class="d-flex align-center ga-2">
        <span class="text-h6">#{{ roomSlug }}</span>
        <span class="text-medium-emphasis">{{ roomTitle }}</span>
      </div>
      <div class="d-flex flex-wrap ga-1 mt-2">
        <v-chip
          v-for="person in presence"
          :key="person.client_id"
          data-testid="presence-chip"
          size="small"
          variant="tonal"
          color="success"
          prepend-icon="mdi-circle"
        >
          {{ person.nickname }}
        </v-chip>
      </div>
    </div>
    <div ref="list" class="chat-list flex-grow-1 overflow-y-auto pa-4 d-flex flex-column ga-3">
      <div v-if="messages.length === 0" class="text-medium-emphasis">Nenhuma mensagem ainda.</div>
      <MessageItem
        v-for="message in messages"
        :key="message.id"
        :message="message"
        @edit="(id, body) => emit('edit', id, body)"
        @delete="(id) => emit('delete', id)"
      />
    </div>
    <TypingIndicator :typers="typers" class="flex-shrink-0" />
    <MessageComposer
      class="flex-shrink-0"
      @send="(body) => emit('send', body)"
      @typing="emit('typing')"
    />
  </div>
</template>

<style scoped>
.chat-list {
  min-height: 0;
}
</style>
