import { id, type DiscordClient, type Emoji } from "./discord.ts";
import type { TemplateChannel } from "./templates.ts";
export type Reaction = { emoji_id?: string | null; emoji_name?: string | null };
export type ForumTag = Reaction & {
  id?: string;
  name: string;
  moderated: boolean;
};
export const channelTypeNames: Record<number, string> = {
  0: "Metin",
  2: "Ses",
  4: "Kategori",
  5: "Duyuru",
  13: "Sahne",
  15: "Forum",
  16: "Medya",
};
export function isTemplateChannelType(type: unknown): type is number {
  return typeof type === "number" && Object.hasOwn(channelTypeNames, type);
}
function integer(value: unknown, min: number, max: number, label: string) {
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max)
    throw Error(label + " geçersiz.");
}
function reaction(value: Reaction, required = false) {
  if (!value || typeof value !== "object")
    throw Error("Forum emoji ayarı geçersiz.");
  if (value.emoji_id != null) id(value.emoji_id);
  if (
    value.emoji_name != null &&
    (typeof value.emoji_name !== "string" ||
      !value.emoji_name ||
      Array.from(value.emoji_name).length > 32)
  )
    throw Error("Unicode emoji geçersiz.");
  const count =
    Number(value.emoji_id != null) + Number(value.emoji_name != null);
  if (count > 1 || (required && count !== 1))
    throw Error("Emoji alanları çakışıyor veya eksik.");
}
// API channel objects include server-owned state bits that are not creation settings.
export function portableChannel(c:TemplateChannel):TemplateChannel {
  if(c.flags===undefined)return {...c};
  integer(c.flags,0,0x7fffffff,"Kanal bayrakları");
  if(c.flags & 131072)throw Error("Görünürlüğü gizlenmiş kanal kopyalanamaz. Kanalı görüntüleme iznini kontrol et.");
  const allowed=([15,16].includes(c.type)?16:0)|(c.type===16?32768:0)|([0,2,5,15,16].includes(c.type)?2097152:0);
  return {...c,flags:c.flags & allowed};
}
export function validateChannelSettings(c: TemplateChannel) {
  const forum = c.type === 15 || c.type === 16,
    text = [0, 5, 15, 16].includes(c.type),
    voice = c.type === 2 || c.type === 13;
  if (!isTemplateChannelType(c.type))
    throw Error("Bu kanal türü şablonla oluşturulamaz.");
  if (
    c.topic != null &&
    (typeof c.topic !== "string" ||
      Array.from(c.topic).length > (forum ? 4096 : 1024))
  )
    throw Error("Kanal açıklaması geçersiz.");
  for (const key of [
    "rate_limit_per_user",
    "default_thread_rate_limit_per_user",
  ] as const)
    if (c[key] !== undefined) integer(c[key], 0, 21600, "Yavaş mod");
  if (
    c.default_auto_archive_duration !== undefined &&
    (!text ||
      ![60, 1440, 4320, 10080].includes(c.default_auto_archive_duration))
  )
    throw Error("Konu arşiv süresi geçersiz.");
  if (c.bitrate !== undefined) {
    integer(c.bitrate, 8000, c.type === 13 ? 64000 : 384000, "Ses bit hızı");
    if (!voice) throw Error("Ses ayarı bu kanala ait değil.");
  }
  if (c.user_limit !== undefined)
    integer(c.user_limit, 0, c.type === 13 ? 10000 : 99, "Kullanıcı sınırı");
  if (
    c.rtc_region != null &&
    (typeof c.rtc_region !== "string" ||
      !/^[a-z0-9-]{1,64}$/.test(c.rtc_region))
  )
    throw Error("Ses bölgesi geçersiz.");
  if (
    c.video_quality_mode !== undefined &&
    ![1, 2].includes(c.video_quality_mode)
  )
    throw Error("Video kalitesi geçersiz.");
  if (c.flags !== undefined) {
    integer(c.flags, 0, 0x7fffffff, "Kanal bayrakları");
    const allowed =
      (forum ? 16 : 0) |
      (c.type === 16 ? 32768 : 0) |
      ([0, 2, 5, 15, 16].includes(c.type) ? 2097152 : 0);
    if ((c.flags & ~allowed) !== 0 || (c.nsfw && c.flags & 2097152))
      throw Error("Bu kanalın bayrakları güvenle aktarılamıyor.");
  }
  if (c.available_tags !== undefined) {
    if (
      !forum ||
      !Array.isArray(c.available_tags) ||
      c.available_tags.length > 20
    )
      throw Error("Forum etiket listesi geçersiz.");
    const names = new Set<string>();
    for (const tag of c.available_tags) {
      if (
        !tag ||
        typeof tag.name !== "string" ||
        !tag.name.trim() ||
        Array.from(tag.name).length > 20 ||
        typeof tag.moderated !== "boolean" ||
        names.has(tag.name)
      )
        throw Error("Forum etiketi geçersiz veya yinelenmiş.");
      names.add(tag.name);
      if (tag.id !== undefined) id(tag.id);
      reaction(tag);
    }
  }
  if (c.default_reaction_emoji != null) {
    if (!forum) throw Error("Varsayılan tepki bu kanal türüne ait değil.");
    reaction(c.default_reaction_emoji, true);
  }
  if (
    c.default_sort_order != null &&
    (!forum || ![0, 1].includes(c.default_sort_order))
  )
    throw Error("Forum sıralaması geçersiz.");
  if (
    c.default_forum_layout !== undefined &&
    (c.type !== 15 || ![0, 1, 2].includes(c.default_forum_layout))
  )
    throw Error("Forum görünümü geçersiz.");
  if (c.flags && c.flags & 16 && !c.available_tags?.length)
    throw Error("Zorunlu etiket ayarı için en az bir etiket gerekli.");
}
export function channelSettings(c: TemplateChannel): Record<string, unknown> {
  validateChannelSettings(c);
  const out: Record<string, unknown> = {};
  if (c.type !== 4) out.nsfw = c.nsfw ?? false;
  if ([0, 5, 15, 16].includes(c.type)) {
    out.topic = c.topic ?? null;
    for (const key of [
      "default_auto_archive_duration",
      "default_thread_rate_limit_per_user",
    ] as const)
      if (c[key] !== undefined) out[key] = c[key];
  }
  if ([0, 2, 13, 15, 16].includes(c.type))
    out.rate_limit_per_user = c.rate_limit_per_user ?? 0;
  if (c.type === 2 || c.type === 13) {
    out.bitrate = c.bitrate ?? 64000;
    out.user_limit = c.user_limit ?? 0;
    if (c.rtc_region !== undefined) out.rtc_region = c.rtc_region;
    if (c.video_quality_mode !== undefined)
      out.video_quality_mode = c.video_quality_mode;
  }
  if (c.flags !== undefined && c.type !== 13 && c.type !== 4)
    out.flags = c.flags;
  if (c.type === 15 || c.type === 16) {
    if (c.available_tags)
      out.available_tags = c.available_tags.map(
        ({ name, moderated, emoji_id, emoji_name }) => ({
          name,
          moderated,
          emoji_id: emoji_id ?? null,
          emoji_name: emoji_name ?? null,
        }),
      );
    if (c.default_reaction_emoji !== undefined)
      out.default_reaction_emoji = c.default_reaction_emoji;
    if (c.default_sort_order !== undefined)
      out.default_sort_order = c.default_sort_order;
    if (c.type === 15 && c.default_forum_layout !== undefined)
      out.default_forum_layout = c.default_forum_layout;
  }
  return out;
}
export function channelSettingsMatch(
  expected: TemplateChannel,
  actual: TemplateChannel,
) {
  const want = channelSettings(expected),
    have = channelSettings(portableChannel(actual));
  const defaults: Record<string, unknown> = {
    nsfw: false,
    topic: null,
    rate_limit_per_user: 0,
    bitrate: 64000,
    user_limit: 0,
    rtc_region: null,
    video_quality_mode: 1,
    flags: 0,
    available_tags: [],
    default_reaction_emoji: null,
    default_sort_order: null,
    default_forum_layout: 0,
    default_auto_archive_duration: 1440,
    default_thread_rate_limit_per_user: 0,
  };
  const canonical = (v: unknown): string =>
    JSON.stringify(v, (_key, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value).sort(([a], [b]) => a.localeCompare(b)),
          )
        : value,
    );
  return Object.entries(want).every(
    ([key, value]) =>
      canonical(have[key] ?? defaults[key]) ===
      canonical(value ?? defaults[key]),
  );
}
export async function verifyChannelTarget(
  api: Pick<DiscordClient, "get">,
  target: string,
  source: TemplateChannel[],
  existing: TemplateChannel[],
) {
  if (
    !source.some(
      (c) => [5, 13, 15, 16].includes(c.type) || (c.bitrate ?? 64000) > 96000,
    )
  )
    return;
  const info = await api.get<{
    id: string;
    features: string[];
    premium_tier: number;
  }>("/guilds/" + id(target));
  if (
    info.id !== target ||
    !Array.isArray(info.features) ||
    info.features.some((f) => typeof f !== "string") ||
    !Number.isInteger(info.premium_tier) ||
    info.premium_tier < 0 ||
    info.premium_tier > 3
  )
    throw Error("Hedef sunucu özellikleri okunamadı.");
  for (const c of source) {
    if (
      c.type === 5 &&
      !info.features.includes("NEWS") &&
      !existing.some((x) => x.type === 5)
    )
      throw Error(
        "Hedefte duyuru kanalı özelliği yok. Önce Discord'dan etkinleştir.",
      );
    if (
      [13, 15].includes(c.type) &&
      !info.features.includes("COMMUNITY") &&
      !existing.some((x) => x.type === c.type)
    )
      throw Error(
        "Hedef sunucu sahne/forum kanalı için Topluluk özelliğini desteklemiyor.",
      );
    if (c.type === 16 && !existing.some((x) => x.type === 16))
      throw Error(
        "Medya kanalı desteği hedefte doğrulanamadı. Hedefte Discord üzerinden oluşturulmuş bir medya kanalı olmalı.",
      );
    const max =
      c.type === 13
        ? 64000
        : info.features.includes("VIP_REGIONS")
          ? 384000
          : [96000, 128000, 256000, 384000][info.premium_tier];
    if ((c.type === 2 || c.type === 13) && (c.bitrate ?? 64000) > max)
      throw Error(c.name + ": hedefin ses bit hızı kapasitesi yetersiz.");
  }
  const custom = new Set(
    source
      .flatMap((c) => [
        c.default_reaction_emoji?.emoji_id,
        ...(c.available_tags ?? []).map((t) => t.emoji_id),
      ])
      .filter((v): v is string => !!v),
  );
  if (custom.size) {
    const emojis = await api.get<Emoji[]>("/guilds/" + target + "/emojis");
    if (
      !Array.isArray(emojis) ||
      [...custom].some((key) => !emojis.some((e) => e.id === key))
    )
      throw Error(
        "Forumun özel emojileri hedefte bulunmuyor. Şablonda hedef emoji kimliklerini kullan veya Unicode emoji seç.",
      );
  }
}
