<script setup lang="ts">
import { computed, shallowRef } from "vue";
import { useTheme } from "vuetify";
import ChatPane from "./components/ChatPane.vue";
import KyberInspector from "./components/KyberInspector.vue";
import RoomSidebar from "./components/RoomSidebar.vue";
import { useKyberChat } from "./composables/useKyberChat";
import { useSession } from "./composables/useSession";

const session = useSession();
const {
  status,
  activeRoom,
  rooms,
  roomStatsMap,
  messagesChronological,
  presence,
  activeTypers,
  diffLog,
  errorMessage,
  selectRoom,
  createRoom,
  sendMessage,
  editMessage,
  deleteMessage,
  notifyTyping,
  clearDiffLog,
} = useKyberChat(session);

const theme = useTheme();
const inspectorOpen = shallowRef(true);

const activeTitle = computed(
  () => rooms.value.find((room) => room.slug === activeRoom.value)?.title ?? "",
);
const themeIcon = computed(() =>
  theme.global.name.value === "dark" ? "mdi-weather-sunny" : "mdi-weather-night",
);
const statusLabel = computed(() => {
  if (status.value === "open") {
    return "Conectado";
  }
  return status.value === "connecting" ? "Conectando..." : "Desconectado";
});
const statusColor = computed(() => (status.value === "open" ? "success" : "warning"));

function toggleTheme(): void {
  theme.global.name.value = theme.global.name.value === "dark" ? "light" : "dark";
}

function dismissError(): void {
  errorMessage.value = null;
}
</script>

<template>
  <v-app>
    <v-app-bar flat border="b" color="surface">
      <v-app-bar-title>Kyber Live Chat</v-app-bar-title>
      <template #append>
        <v-chip :color="statusColor" size="small" variant="tonal" class="mr-2">
          {{ statusLabel }}
        </v-chip>
        <v-btn :icon="themeIcon" variant="text" @click="toggleTheme" />
        <v-btn
          data-testid="inspector-toggle"
          icon="mdi-tune-vertical"
          variant="text"
          @click="inspectorOpen = !inspectorOpen"
        />
      </template>
    </v-app-bar>

    <v-navigation-drawer permanent width="260" border="e">
      <RoomSidebar
        :rooms="rooms"
        :active-room="activeRoom"
        :stats-map="roomStatsMap"
        :nickname="session.nickname.value"
        :create-room="createRoom"
        @select="selectRoom"
        @update:nickname="session.nickname.value = $event"
      />
    </v-navigation-drawer>

    <v-main class="chat-main">
      <ChatPane
        :room-slug="activeRoom"
        :room-title="activeTitle"
        :presence="presence"
        :messages="messagesChronological"
        :typers="activeTypers"
        @send="sendMessage"
        @typing="notifyTyping"
        @edit="editMessage"
        @delete="deleteMessage"
      />
    </v-main>

    <KyberInspector
      v-model="inspectorOpen"
      :diffs="diffLog"
      :active-room="activeRoom"
      @clear="clearDiffLog"
    />

    <v-snackbar
      :model-value="errorMessage !== null"
      color="error"
      timeout="4000"
      @update:model-value="dismissError"
    >
      {{ errorMessage }}
    </v-snackbar>
  </v-app>
</template>

<style>
html,
body,
#app {
  height: 100%;
  margin: 0;
}

.chat-main {
  height: 100dvh;
  overflow: hidden;
}
</style>
