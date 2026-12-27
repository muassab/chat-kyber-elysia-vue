<script setup lang="ts">
import { shallowRef, watch } from "vue";

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;

const props = defineProps<{
  modelValue: boolean;
  createRoom: (slug: string, title: string) => Promise<void>;
}>();

const emit = defineEmits<{ "update:modelValue": [value: boolean] }>();

const slug = shallowRef("");
const title = shallowRef("");
const error = shallowRef<string | null>(null);
const submitting = shallowRef(false);

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      slug.value = "";
      title.value = "";
      error.value = null;
    }
  },
);

function close(): void {
  emit("update:modelValue", false);
}

async function submit(): Promise<void> {
  const cleanSlug = slug.value.trim();
  const cleanTitle = title.value.trim();
  if (!SLUG_PATTERN.test(cleanSlug)) {
    error.value = "Use 1 a 32 caracteres: letras minúsculas, números e hífens.";
    return;
  }
  if (!cleanTitle) {
    error.value = "Informe um título.";
    return;
  }
  submitting.value = true;
  error.value = null;
  try {
    await props.createRoom(cleanSlug, cleanTitle);
    close();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="420"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card>
      <v-card-title>Nova sala</v-card-title>
      <v-card-text class="d-flex flex-column ga-3">
        <v-text-field
          v-model="slug"
          data-testid="new-room-slug"
          label="Identificador (slug)"
          placeholder="ex: design-time"
          variant="outlined"
          density="comfortable"
          hide-details="auto"
        />
        <v-text-field
          v-model="title"
          data-testid="new-room-title"
          label="Título"
          variant="outlined"
          density="comfortable"
          hide-details="auto"
        />
        <v-alert v-if="error" type="error" variant="tonal" density="compact">{{ error }}</v-alert>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="close">Cancelar</v-btn>
        <v-btn
          data-testid="new-room-submit"
          color="primary"
          variant="flat"
          :loading="submitting"
          @click="submit"
        >
          Criar
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>
