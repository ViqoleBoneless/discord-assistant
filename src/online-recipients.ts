import type { Relationship } from "./discord.ts";
import { invoke, isTauri } from "@tauri-apps/api/core";

export function parseOnlineMembers(text: string, account: string, guild: string): Relationship[] {
  const invalid = "Eklentiden geçerli bir üye listesi alınamadı.";
  if (!text || text.length > 8_000_000) throw Error(invalid);
  let data;
  try { data = JSON.parse(text); } catch { throw Error(invalid); }
  if (typeof data?.error === "string") throw Error(data.error);
  if (data?.kind !== "DiscordAsistan.online-members.v1" || !Array.isArray(data.users))
    throw Error(invalid);
  if (data.account !== account) throw Error("Liste farklı bir Discord hesabından kopyalanmış.");
  if (data.guild !== guild) throw Error("Liste farklı bir sunucudan kopyalanmış.");

  const rows = new Map<string, Relationship>();
  for (const user of data.users) {
    if (typeof user?.id !== "string" || !/^\d{17,20}$/.test(user.id) ||
        typeof user.username !== "string" || !user.username || user.username.length > 80 ||
        !(user.avatar === null || (typeof user.avatar === "string" && /^(a_)?[a-f0-9]{32}$/.test(user.avatar))))
      throw Error("Kopyalanan listede geçersiz üye bilgisi var.");
    if (user.id !== account)
      rows.set(user.id, { id: user.id, type: 1, user: { id: user.id, username: user.username, avatar: user.avatar } });
  }
  return [...rows.values()];
}

export async function readOnlineMembers(token: string, account: string, guild: string, signal: AbortSignal) {
  if (!isTauri()) throw Error("Discord üye paneli Windows uygulamasından okunabilir.");
  const encoder = new TextEncoder();
  // Only an extension signed in with the same Discord session can open this request.
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode("DiscordAsistan.online-members.v1 " + token));
  const key = await crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
  const id = crypto.randomUUID();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = encoder.encode(JSON.stringify({ id, account, guild, expires: Date.now() + 13_000 }));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode("request") }, key, data);
  const encode = (bytes: Uint8Array) => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""));
  signal.throwIfAborted();
  const [nonce, payload] = (await invoke<string>("plugin_online_members", {
    request: encode(iv) + "." + encode(new Uint8Array(encrypted)),
  })).split(".");
  signal.throwIfAborted();
  const decode = (value: string) => Uint8Array.from(atob(value), char => char.charCodeAt(0));
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decode(nonce), additionalData: encoder.encode("response:" + id) },
    key, decode(payload),
  );
  const rows = parseOnlineMembers(new TextDecoder().decode(plaintext), account, guild);
  return { rows, coverage: rows.length + " çevrim içi üye · Discord paneline yüklenenler" };
}
