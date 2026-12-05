import { id, type DiscordClient, type Member, type Guild } from "./discord.ts";
export function memberIds(raw: string) {
  const ids = raw
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(id);
  if (!ids.length || ids.length > 50 || new Set(ids).size !== ids.length)
    throw Error("1–50 farklı üye kimliği gir.");
  return ids;
}
export type BatchResult = {
  id: string;
  state: "changed" | "unchanged";
  message: string;
};
export async function changeRoles(
  api: Pick<DiscordClient, "get" | "memberRole">,
  guild: string,
  role: string,
  users: string[],
  add: boolean,
  signal: AbortSignal,
  progress: (result: BatchResult) => void,
) {
  id(guild);
  id(role);
  memberIds(users.join(" "));
  // Validate the entire set before the first write.
  for (const user of users) {
    signal.throwIfAborted();
    const m = await api.get<Member>("/guilds/" + guild + "/members/" + user);
    if (m.user?.id !== user || !Array.isArray(m.roles))
      throw Error("Üye ön kontrolü başarısız: " + user);
  }
  const results: BatchResult[] = [];
  for (const user of users) {
    if (signal.aborted) break;
    const current = await api.get<Member>(
      "/guilds/" + guild + "/members/" + user,
    );
    if (current.user?.id !== user || !Array.isArray(current.roles))
      throw Error("Üye durumu doğrulanamadı: " + user);
    const same = current.roles.includes(role) === add;
    if (!same) {
      if (signal.aborted) break;
      await api.memberRole(guild, user, role, add, signal);
    }
    const result: BatchResult = {
      id: user,
      state: same ? "unchanged" : "changed",
      message: same ? "Zaten istenen durumda" : "Rol durumu onaylandı",
    };
    results.push(result);
    progress(result);
  }
  return results;
}
export async function leaveGuilds(
  api: Pick<DiscordClient, "guilds" | "leaveGuild">,
  targets: Guild[],
  signal: AbortSignal,
  progress: (result: BatchResult) => void,
) {
  if (
    !targets.length ||
    targets.length > 1000 ||
    new Set(targets.map((t) => id(t.id))).size !== targets.length
  )
    throw Error("1–1000 farklı sunucu seç.");
  const current = await api.guilds();
  const existing = new Set(current.map((g) => g.id)),
    results: BatchResult[] = [];
  for (const target of targets) {
    if (signal.aborted) break;
    const same = !existing.has(target.id);
    if (!same) await api.leaveGuild(target.id, signal);
    const result: BatchResult = {
      id: target.id,
      state: same ? "unchanged" : "changed",
      message: same
        ? "Hesap zaten sunucuda değil"
        : "Sunucudan ayrılma onaylandı",
    };
    results.push(result);
    progress(result);
  }
  return results;
}
