import { useSessionStorage } from "@vueuse/core";
import { readonly, type Ref } from "vue";

const CLIENT_ID_KEY = "kyber_chat_client_id";
const NICKNAME_KEY = "kyber_chat_nickname";

export function useSession(): { clientId: Readonly<Ref<string>>; nickname: Ref<string> } {
  const rawClientId = useSessionStorage(CLIENT_ID_KEY, () => crypto.randomUUID());
  const nickname = useSessionStorage(
    NICKNAME_KEY,
    () => `User-${Math.floor(1000 + Math.random() * 9000)}`,
  );

  return { clientId: readonly(rawClientId), nickname };
}
