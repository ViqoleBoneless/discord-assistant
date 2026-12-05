import { invoke } from "@tauri-apps/api/core";
export type SavedAccount = {
  key: string;
  user_id: string;
  name: string;
  kind: "user" | "bot";
  unavailable: boolean;
};
export type Credential = {
  user_id: string;
  name: string;
  kind: "user" | "bot";
  token: string;
};
export const accounts = {
  list: () => invoke<SavedAccount[]>("vault_list"),
  open: (key: string) => invoke<Credential>("vault_open", { key }),
  save: (credential: Credential) => invoke<void>("vault_save", { credential }),
  remove: (key: string) => invoke<void>("vault_remove", { key }),
};
const sessionKey = "discordasistan.active-account.v1";

export function activeAccount(profiles: SavedAccount[]) {
  const identity = localStorage.getItem(sessionKey);
  return profiles.find(profile => !profile.unavailable && accountIdentity(profile) === identity);
}

function accountIdentity(account: Pick<SavedAccount, "kind" | "user_id">) {
  return `${account.kind}:${account.user_id}`;
}

export function setActiveAccount(account?: Pick<SavedAccount, "kind" | "user_id">) {
  if (account) localStorage.setItem(sessionKey, accountIdentity(account));
  else localStorage.removeItem(sessionKey);
}
export function accountAuthorization(token: string, kind: "user" | "bot") {
  const raw = token.trim().replace(/^Bot\s+/i, "");
  if (!raw || /[\r\n]/.test(raw))
    throw Error("Geçerli bir erişim anahtarı gir.");
  return (kind === "bot" ? "Bot " : "") + raw;
}
