import {
  id,
  type Member,
  type Relationship,
  type DiscordClient,
} from "./discord.ts";
export function parseFriendName(raw: string) {
  const name = raw.trim();
  if (name.length > 40) throw Error("Kullanıcı adı çok uzun.");
  const legacy = /^(.{2,32})#(\d{4})$/.exec(name);
  if (legacy && Number(legacy[2]) > 0 && !/[\u0000-\u001f\u007f]/.test(legacy[1]))
    return { username: legacy[1], discriminator: Number(legacy[2]) };
  if (!/^[a-z0-9_.]{2,32}$/i.test(name))
    throw Error("Geçerli kullanıcı adı veya eski ad#1234 biçimi gir.");
  return { username: name, discriminator: null };
}
export function relationships(value: unknown): Relationship[] {
  if (
    !Array.isArray(value) ||
    value.some(
      (r) =>
        !r?.user ||
        r.id !== r.user.id ||
        typeof r.user.username !== "string" ||
        ![1, 2, 3, 4].includes(r.type),
    )
  )
    throw Error("İlişki listesi okunamadı.");
  value.forEach((r) => id(r.id));
  if (new Set(value.map((r) => r.id)).size !== value.length)
    throw Error("Yinelenen ilişki kaydı.");
  return value;
}
export async function relationshipChange(
  api: Pick<DiscordClient, "get" | "setRelationship" | "removeRelationship">,
  target: Relationship,
  action: "block" | "unblock" | "accept" | "remove",
  signal: AbortSignal,
) {
  const found = relationships(await api.get("/users/@me/relationships")).find(
    (r) => r.id === target.id,
  );
  const current =
    found || (target.type === 0 && action === "block" ? target : undefined);
  if (
    !current ||
    current.type !== target.type ||
    current.user.id !== target.user.id
  )
    throw Error("İlişki durumu değişti. Listeyi yenileyip yeniden incele.");
  if (
    (action === "unblock" && current.type !== 2) ||
    (action === "accept" && current.type !== 3) ||
    (action === "block" && current.type === 2) ||
    (action === "remove" && current.type === 2)
  )
    throw Error("Bu ilişki için işlem geçersiz.");
  signal.throwIfAborted();
  if (action === "block" || action === "accept")
    await api.setRelationship(target.id, action === "block", signal);
  else await api.removeRelationship(target.id, signal);
  return "İlişki değişikliği Discord tarafından onaylandı.";
}
export async function memberPage(
  api: Pick<DiscordClient, "get">,
  guild: string,
  after = "",
) {
  const rows = await api.get<Member[]>(
    "/guilds/" +
      id(guild) +
      "/members?limit=1000" +
      (after ? "&after=" + id(after) : ""),
  );
  if (
    !Array.isArray(rows) ||
    rows.length > 1000 ||
    rows.some(
      (m) =>
        !m?.user ||
        typeof m.user.username !== "string" ||
        !Array.isArray(m.roles),
    )
  )
    throw Error("Üye sayfası geçersiz.");
  const seen = new Set<string>();
  for (const m of rows) {
    id(m.user.id);
    m.roles.forEach(id);
    if (seen.has(m.user.id) || (after && BigInt(m.user.id) <= BigInt(after)))
      throw Error("Üye sayfalaması ilerlemiyor.");
    seen.add(m.user.id);
  }
  const sorted = [...rows].sort((a, b) =>
    BigInt(a.user.id) < BigInt(b.user.id) ? -1 : 1,
  );
  return {
    rows: sorted,
    next: sorted.at(-1)?.user.id || after,
    complete: rows.length < 1000,
  };
}
