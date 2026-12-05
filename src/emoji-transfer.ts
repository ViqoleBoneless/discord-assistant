import { id, DiscordError, type DiscordClient, type Emoji } from "./discord.ts";
import { loadEmojiMedia, type ArchiveEmoji } from "./emoji-archive.ts";
export const emojiTransferKey = "discordasistan.emoji.transfer.v1";
export type EmojiPlan = {
  version: 1;
  actor: string;
  source: string;
  target: string;
  targetName: string;
  items: ArchiveEmoji[];
  created: Record<string, string>;
  pending: string | null;
};
export function makeEmojiPlan(
  actor: string,
  source: string,
  target: string,
  targetName: string,
  items: ArchiveEmoji[],
): EmojiPlan {
  id(actor);
  id(source);
  id(target);
  if (
    source === target ||
    !items.length ||
    items.length > 500 ||
    new Set(items.map((e) => e.id)).size !== items.length
  )
    throw Error("Farklı hedef ve 1–500 emoji seç.");
  for (const item of items) {
    id(item.id);
    if (!/^[A-Za-z0-9_]{2,32}$/.test(item.name))
      throw Error("Emoji adı 2–32 harf, sayı veya alt çizgi olmalı.");
  }
  return {
    version: 1,
    actor,
    source,
    target,
    targetName,
    items: structuredClone(items),
    created: {},
    pending: null,
  };
}
export function parseEmojiPlan(raw: string | null): EmojiPlan | null {
  if (!raw) return null;
  if (raw.length > 256 * 1024) throw Error("Emoji aktarım kaydı çok büyük.");
  const value = JSON.parse(raw) as EmojiPlan;
  if (
    value?.version !== 1 ||
    typeof value.targetName !== "string" ||
    !value.created ||
    typeof value.created !== "object"
  )
    throw Error("Emoji aktarım kaydı geçersiz.");
  const plan = makeEmojiPlan(
    value.actor,
    value.source,
    value.target,
    value.targetName,
    value.items,
  );
  for (const [source, target] of Object.entries(value.created)) {
    id(target);
    if (!plan.items.some((e) => e.id === source))
      throw Error("Emoji eşlemesi geçersiz.");
    plan.created[source] = target;
  }
  if (value.pending !== null && !plan.items.some((e) => e.id === value.pending))
    throw Error("Bekleyen emoji kaydı geçersiz.");
  plan.pending = value.pending;
  return plan;
}
export async function transferEmojis(
  input: EmojiPlan,
  actor: string,
  api: Pick<DiscordClient, "get" | "createEmoji">,
  transport: typeof fetch,
  signal: AbortSignal,
  save: (plan: EmojiPlan) => void,
  media?: (item: ArchiveEmoji, signal: AbortSignal) => Promise<{bytes: Uint8Array; mime: string}>,
) {
  const plan = parseEmojiPlan(JSON.stringify(input))!;
  if (plan.actor !== actor) throw Error("Emoji aktarımı başka hesaba ait.");
  if (plan.pending)
    throw Error(
      "Son oluşturmanın sonucu belirsiz. Hedefi kontrol et; otomatik tekrar yapılamaz.",
    );
  const current = await api.get<Emoji[]>("/guilds/" + plan.target + "/emojis");
  if (
    !Array.isArray(current) ||
    current.some((e) => typeof e.id !== "string" || typeof e.name !== "string")
  )
    throw Error("Hedef emoji listesi okunamadı.");
  for (const e of current) id(e.id);
  for (const [source, target] of Object.entries(plan.created)) {
    const item = plan.items.find((e) => e.id === source)!;
    if (!current.some((e) => e.id === target && e.name === item.name))
      throw Error("Önceki emoji eşlemesi hedefte değişti.");
  }
  save(structuredClone(plan));
  for (const item of plan.items) {
    if (signal.aborted) break;
    if (plan.created[item.id]) continue;
    const existing = current.find((e) => e.name === item.name);
    if (existing) {
      plan.created[item.id] = existing.id;
      save(structuredClone(plan));
      continue;
    }
    const local = media ? await media(item, signal) : null;
    const bytes = local?.bytes ?? await loadEmojiMedia(item, signal, transport);
    signal.throwIfAborted();
    if (bytes.length > 256 * 1024)
      throw Error("Emoji 256 KB yükleme sınırını aşıyor: " + item.name);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const image =
      "data:" +
      (local?.mime || (item.animated ? "image/gif" : "image/png")) +
      ";base64," +
      btoa(binary);
    plan.pending = item.id;
    save(structuredClone(plan));
    let created: Emoji;
    try {
      created = await api.createEmoji(plan.target, item.name, image, signal);
    } catch (error) {
      if (
        error instanceof DiscordError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 408
      ) {
        plan.pending = null;
        save(structuredClone(plan));
      }
      throw error;
    }
    id(created.id);
    if (created.name !== item.name)
      throw Error("Emoji oluşturma yanıtı eşleşmedi; hedefi kontrol et.");
    plan.created[item.id] = created.id;
    plan.pending = null;
    save(structuredClone(plan));
    current.push(created);
  }
  return plan;
}
