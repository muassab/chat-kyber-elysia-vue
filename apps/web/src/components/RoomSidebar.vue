<script setup lang="ts">
import { shallowRef, watch } from "vue";
import type { RoomRow, RoomStatsRow } from "../lib/types";
import CreateRoomDialog from "./CreateRoomDialog.vue";

const props = defineProps<{
  rooms: RoomRow[];
  activeRoom: string;
  statsMap: Map<string, RoomStatsRow>;
  nickname: string;
  createRoom: (slug: string, title: string) => Promise<void>;
}>();

const emit = defineEmits<{
  select: [slug: string];
  "update:nickname": [value: string];
}>();

const draft = shallowRef(props.nickname);
const dialogOpen = shallowRef(false);

watch(
  () => props.nickname,
  (value) => {
    draft.value = value;
  },
);

function commitNickname(): void {
  const value = draft.value.trim();
  if (value && value !== props.nickname) {
    emit("update:nickname", value);
  }
}
</script>

<template>
  <div class="d-flex flex-column pa-3 ga-3 fill-height">
    <v-text-field
      v-model="draft"
      data-testid="nickname-input"
      class="flex-grow-0 flex-shrink-0"
      label="Apelido"
      prepend-inner-icon="mdi-account-outline"
      variant="outlined"
      density="compact"
      hide-details
      @focusout="commitNickname"
      @keydown.enter="commitNickname"
    />
    <div class="d-flex align-center justify-space-between flex-shrink-0">
      <span class="text-overline text-medium-emphasis">Salas</span>
      <v-btn
        data-testid="new-room-btn"
        icon="mdi-plus"
        size="small"
        variant="text"
        @click="dialogOpen = true"
      />
    </div>
    <v-list nav density="comfortable" class="pa-0 flex-grow-1 overflow-y-auto">
      <v-list-item
        v-for="room in rooms"
        :key="room.slug"
        :data-testid="`room-item-${room.slug}`"
        :active="room.slug === activeRoom"
        :title="room.title"
        :subtitle="`#${room.slug}`"
        rounded="lg"
        color="primary"
        @click="emit('select', room.slug)"
      >
        <template #append>
          <v-chip :data-testid="`room-count-${room.slug}`" size="x-small" variant="tonal">
            {{ statsMap.get(room.slug)?.message_count ?? 0 }}
          </v-chip>
        </template>
      </v-list-item>
    </v-list>
    <CreateRoomDialog v-model="dialogOpen" :create-room="createRoom" />
  </div>
</template>
