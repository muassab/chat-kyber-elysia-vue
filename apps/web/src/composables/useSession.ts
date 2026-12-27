import { shallowRef, watch, type Ref } from "vue";

const CLIENT_ID_KEY = "kyber_chat_client_id";
const NICKNAME_KEY = "kyber_chat_nickname";

function loadOrCreate(key: string, create: () => string): string {
  const existing = sessionStorage.getItem(key);
  if (existing) {
    return existing;
  }
  const value = create();
  sessionStorage.setItem(key, value);
  return value;
}

export function useSession(): { clientId: Readonly<Ref<string>>; nickname: Ref<string> } {
  const clientId = shallowRef(loadOrCreate(CLIENT_ID_KEY, () => crypto.randomUUID()));
  const nickname = shallowRef(
    loadOrCreate(NICKNAME_KEY, () => `User-${Math.floor(1000 + Math.random() * 9000)}`),
  );

  watch(nickname, (value) => {
    const trimmed = value.trim();
    if (trimmed) {
      sessionStorage.setItem(NICKNAME_KEY, trimmed);
    }
  });

  return { clientId, nickname };
}
