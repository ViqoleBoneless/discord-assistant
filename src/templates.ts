import {
  DiscordError,
  id,
  type DiscordClient,
  type Role,
  type Channel,
} from "./discord.ts";
import {
  channelSettings,
  channelSettingsMatch,
  isTemplateChannelType,
  portableChannel,
  validateChannelSettings,
  verifyChannelTarget,
  type Reaction,
  type ForumTag,
} from "./channel-settings.ts";
export type TemplateRole = Role & {
  colors?: {
    primary_color: number;
    secondary_color?: number | null;
    tertiary_color?: number | null;
  };
  integrationPlaceholder?: boolean;
  managed?: boolean;
  hoist?: boolean;
  mentionable?: boolean;
};
export type Overwrite = {
  id: string;
  type: 0 | 1;
  allow: string;
  deny: string;
};
export type TemplateChannel = Channel & {
  position: number;
  parent_id?: string | null;
  permission_overwrites: Overwrite[];
  nsfw?: boolean;
  bitrate?: number;
  user_limit?: number;
  rate_limit_per_user?: number;
  rtc_region?: string | null;
  video_quality_mode?: number;
  default_auto_archive_duration?: number;
  default_thread_rate_limit_per_user?: number;
  available_tags?: ForumTag[];
  default_reaction_emoji?: Reaction | null;
  default_sort_order?: number | null;
  default_forum_layout?: number;
  flags?: number;
};
export type Template = {
  format: "discord-assistant-template";
  version: 1;
  source_guild_id: string;
  name: string;
  roles: TemplateRole[];
  channels: TemplateChannel[];
};
type TransferStep = { kind: "role" | "channel"; source: string };
export const skipReasons = {
  permission: "Discord izin vermedi.",
  role: "Kanal izninde kullanılan rol atlandı.",
  category: "Üst kategori atlandı.",
};
type SkippedStep = TransferStep & { reason: keyof typeof skipReasons };
export type Journal = {
  version: 1;
  actor: string;
  target: string;
  template: Template;
  roles: Record<string, string>;
  channels: Record<string, string>;
  pending: TransferStep | null;
  updated: number;
  options?: {
    reuse: boolean;
    skipMissingMembers: boolean;
    copyEveryone: boolean;
  };
  skippedMembers?: string[];
  skipped?: SkippedStep[];
};
export const journalKey = "discordasistan.clone.v1";
const bits = (v: unknown) => {
  if (
    typeof v !== "string" ||
    !/^\d{1,20}$/.test(v) ||
    BigInt(v) > 18446744073709551615n
  )
    throw Error("Geçersiz izin değeri.");
  return v;
};
const validColor = (value: number) =>
  Number.isInteger(value) && value >= 0 && value <= 0xffffff;
function name(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    Array.from(value).length > 100
  )
    throw Error("Ad 1–100 karakter olmalı.");
}
export function parseTemplate(value: unknown): Template {
  if (!value || typeof value !== "object")
    throw Error("Şablon bir JSON nesnesi olmalı.");
  const t = value as Template;
  if (t.format !== "discord-assistant-template" || t.version !== 1)
    throw Error("DiscordAsistan .dtemplate sürüm 1 bekleniyor.");
  id(t.source_guild_id);
  name(t.name);
  if (
    !Array.isArray(t.roles) ||
    !Array.isArray(t.channels) ||
    t.roles.length > 250 ||
    t.channels.length > 500
  )
    throw Error("Şablon rol/kanal sınırı geçersiz.");
  const roles = new Set<string>(),
    channels = new Set<string>(),
    categories = new Set<string>();
  for (const r of t.roles) {
    id(r.id);
    name(r.name);
    bits(r.permissions);
    if (roles.has(r.id)) throw Error("Tekrarlanan rol kimliği.");
    roles.add(r.id);
    if (
      !Number.isInteger(r.position) ||
      r.position < 0 ||
      !validColor(r.color)
    )
      throw Error("Rol sırası veya rengi geçersiz.");
    if (r.colors !== undefined && (
      !r.colors || !validColor(r.colors.primary_color) ||
      [r.colors.secondary_color, r.colors.tertiary_color].some(
        (color) => color != null && !validColor(color),
      )
    )) throw Error("Rol sırası veya rengi geçersiz.");
    for (const key of ["managed", "hoist", "mentionable"] as const)
      if (r[key] !== undefined && typeof r[key] !== "boolean")
        throw Error("Rol seçeneği geçersiz.");
  }
  if (!roles.has(t.source_guild_id)) throw Error("@everyone rolü eksik.");
  for (const c of t.channels) {
    id(c.id);
    name(c.name);
    if (channels.has(c.id)) throw Error("Tekrarlanan kanal kimliği.");
    channels.add(c.id);
    validateChannelSettings(c);
    if (
      !Number.isInteger(c.position) ||
      c.position < 0 ||
      !Array.isArray(c.permission_overwrites) ||
      c.permission_overwrites.length > 1000
    )
      throw Error("Kanal sırası veya izin matrisi geçersiz.");
    if (c.type === 4) {
      if (c.parent_id) throw Error("Kategorinin üst kategorisi olamaz.");
      categories.add(c.id);
    }
    if (c.nsfw !== undefined && typeof c.nsfw !== "boolean")
      throw Error("Kanal seçeneği geçersiz.");
    for (const key of ["bitrate", "user_limit", "rate_limit_per_user"] as const)
      if (c[key] !== undefined && (!Number.isInteger(c[key]) || c[key]! < 0))
        throw Error("Kanal sayısal ayarı geçersiz.");
    const seen = new Set<string>();
    for (const ow of c.permission_overwrites) {
      id(ow.id);
      bits(ow.allow);
      bits(ow.deny);
      if ((ow.type !== 0 && ow.type !== 1) || seen.has(ow.id))
        throw Error("Kanal izin girdisi geçersiz.");
      seen.add(ow.id);
      if (ow.type === 0 && !roles.has(ow.id))
        throw Error("Kanalın izin rolü bulunamadı.");
    }
  }
  for (const c of t.channels)
    if (c.parent_id && !categories.has(c.parent_id))
      throw Error("Üst kategori bulunamadı.");
  for (const category of categories)
    if (t.channels.filter((c) => c.parent_id === category).length > 50)
      throw Error("Bir kategori en fazla 50 kanal içerebilir.");
  return structuredClone(t);
}
export function parseSourceTemplate(source: Omit<Template, "format" | "version">) {
  const skippedIds = new Set(
    source.channels
      .filter((channel) => Number.isInteger(channel.type) && !isTemplateChannelType(channel.type))
      .map((channel) => channel.id),
  );
  // Keep category relationships intact instead of promoting a child to the server root.
  const channels = source.channels
    .filter((channel) => !skippedIds.has(channel.id) &&
      (channel.parent_id == null || !skippedIds.has(channel.parent_id)))
    .map(portableChannel);
  const template = parseTemplate({
    ...source,
    format: "discord-assistant-template",
    version: 1,
    channels,
  });
  return { template, skippedChannels: source.channels.length - channels.length };
}
export function integrationPermissionRoles(t: Template): TemplateRole[] {
  const referenced = new Set(t.channels.flatMap(c => c.permission_overwrites.filter(o => o.type === 0).map(o => o.id)));
  return t.roles.filter(r => r.id !== t.source_guild_id && r.managed && referenced.has(r.id));
}
export function createJournal(
  template: Template,
  target: string,
  actor: string,
  options?: Journal["options"],
): Journal {
  const t = parseTemplate(template);
  // Preserve channel ACLs with fresh, unassigned normal roles. Never bind them
  // to an unrelated target bot or reuse an existing role with members.
  const placeholders = new Set(integrationPermissionRoles(t).map(r => r.id));
  t.roles = t.roles.map(r => placeholders.has(r.id) ? { ...r, managed: false, integrationPlaceholder: true } : r);
  id(target);
  id(actor);
  if (target === t.source_guild_id)
    throw Error("Kaynak ile hedef aynı sunucu olamaz.");
  return {
    ...(options ? { options: { ...options } } : {}),
    version: 1,
    actor,
    target,
    template: t,
    roles: { [t.source_guild_id]: target },
    channels: {},
    pending: null,
    updated: Date.now(),
  };
}
export function loadJournal(raw: string | null): Journal | null {
  if (!raw) return null;
  const j = JSON.parse(raw) as Journal;
  if (j.version !== 1) throw Error("Aktarım kaydı sürümü geçersiz.");
  if (
    j.options &&
    (Object.keys(j.options).some(
      (k) => !["reuse", "skipMissingMembers", "copyEveryone"].includes(k),
    ) ||
      Object.values(j.options).some((v) => typeof v !== "boolean"))
  )
    throw Error("Aktarım seçenekleri geçersiz.");
  if (
    j.skippedMembers &&
    (!Array.isArray(j.skippedMembers) || j.skippedMembers.length > 20000)
  )
    throw Error("Üye izin kapsamı geçersiz.");
  j.skippedMembers?.forEach(id);
  const fresh = createJournal(j.template, j.target, j.actor, j.options);
  if (
    !j.roles ||
    !j.channels ||
    Array.isArray(j.roles) ||
    Array.isArray(j.channels)
  )
    throw Error("Aktarım eşlemesi eksik.");
  for (const [source, target] of Object.entries(j.roles)) {
    id(target);
    if (!fresh.template.roles.some((r) => r.id === source))
      throw Error("Bilinmeyen rol eşlemesi.");
  }
  for (const [source, target] of Object.entries(j.channels)) {
    id(target);
    if (!fresh.template.channels.some((c) => c.id === source))
      throw Error("Bilinmeyen kanal eşlemesi.");
  }
  if (j.roles[fresh.template.source_guild_id] !== j.target)
    throw Error("@everyone eşlemesi geçersiz.");
  if (
    j.pending &&
    (!["role", "channel"].includes(j.pending.kind) ||
      !(
        j.pending.kind === "role" ? j.template.roles : j.template.channels
      ).some((x) => x.id === j.pending!.source))
  )
    throw Error("Bekleyen adım geçersiz.");
  if (j.skipped !== undefined && (
    !Array.isArray(j.skipped) || j.skipped.length > 750 ||
    j.skipped.some((step) => !step || !Object.hasOwn(skipReasons, step.reason) ||
      !(step.kind === "role" ? fresh.template.roles : step.kind === "channel" ? fresh.template.channels : [])
        .some((item) => item.id === step.source))
  )) throw Error("Atlanan aktarım adımları geçersiz.");
  return {
    ...fresh,
    roles: j.roles,
    channels: j.channels,
    pending: j.pending,
    updated: j.updated,
    ...(j.skippedMembers ? { skippedMembers: j.skippedMembers } : {}),
    ...(j.skipped ? { skipped: j.skipped } : {}),
  };
}
export function rolePayload(r: TemplateRole): Record<string, unknown> {
  return {
    name: r.name,
    permissions: r.permissions,
    ...(r.colors ? { colors: roleColors(r) } : { color: r.color }),
    hoist: r.hoist ?? false,
    mentionable: r.mentionable ?? false,
  };
}
function roleColors(r: TemplateRole) {
  return {
    primary_color: r.colors?.primary_color ?? r.color,
    secondary_color: r.colors?.secondary_color ?? null,
    tertiary_color: r.colors?.tertiary_color ?? null,
  };
}
export function channelPayload(
  c: TemplateChannel,
  j: Journal,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: c.name,
    type: c.type,
    position: c.position,
    permission_overwrites: c.permission_overwrites
      .filter((ow) => ow.type !== 1 || !j.skippedMembers?.includes(ow.id))
      .map((ow) => ({
        id: ow.type === 0 ? j.roles[ow.id] : ow.id,
        type: ow.type,
        allow: ow.allow,
        deny: ow.deny,
      })),
  };
  if ((payload.permission_overwrites as Overwrite[]).some((ow) => !ow.id))
    throw Error("Kanal rol eşlemesi eksik.");
  if (c.parent_id) {
    if (!j.channels[c.parent_id]) throw Error("Kategori eşlemesi eksik.");
    payload.parent_id = j.channels[c.parent_id];
  }
  return { ...payload, ...channelSettings(c) };
}
type API = Pick<DiscordClient, "get" | "createRole" | "createChannel"> &
  Partial<Pick<DiscordClient, "updateEveryone">>;
const sameRole = (a: TemplateRole, b: TemplateRole) =>
  a.name === b.name && a.permissions === b.permissions &&
  (a.hoist ?? false) === (b.hoist ?? false) &&
  (a.mentionable ?? false) === (b.mentionable ?? false) &&
  JSON.stringify(roleColors(a)) === JSON.stringify(roleColors(b));
const permissionDenied = (error: unknown) =>
  error instanceof DiscordError && error.status === 403;
function sameChannel(a: TemplateChannel, b: TemplateChannel, j: Journal) {
  if (a.name !== b.name || a.type !== b.type || !channelSettingsMatch(a, b))
    return false;
  let payload: Record<string, unknown>;
  try {
    payload = channelPayload(a, j);
  } catch {
    return false;
  }
  const signature = (ows: Overwrite[]) =>
    JSON.stringify(
      ows
        .map((o) => [o.id, o.type, o.allow, o.deny])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
  return (
    (payload.parent_id ?? null) === (b.parent_id ?? null) &&
    signature(payload.permission_overwrites as Overwrite[]) ===
      signature(b.permission_overwrites ?? [])
  );
}
async function verify(api: API, j: Journal, signal: AbortSignal) {
  const roles = await api.get<TemplateRole[]>("/guilds/" + j.target + "/roles");
  signal.throwIfAborted();
  const channels = await api.get<TemplateChannel[]>(
    "/guilds/" + j.target + "/channels",
  );
  signal.throwIfAborted();
  if (!Array.isArray(roles) || !Array.isArray(channels))
    throw Error("Hedef sunucu verisi okunamadı.");
  await verifyChannelTarget(api, j.target, j.template.channels, channels);
  signal.throwIfAborted();
  if (j.options?.reuse) {
    for (const r of j.template.roles.filter(
      (r) =>
        r.id !== j.template.source_guild_id && !r.managed && !r.integrationPlaceholder && !j.roles[r.id],
    )) {
      const matches = roles.filter(
        (x) =>
          !x.managed &&
          !Object.values(j.roles).includes(x.id) &&
          r.position === x.position &&
          sameRole(r, x),
      );
      if (matches.length === 1) j.roles[r.id] = matches[0].id;
    }
  }
  if (
    roles.length +
      j.template.roles.filter(
        (r) =>
          r.id !== j.template.source_guild_id && !r.managed && !j.roles[r.id],
      ).length >
      250 ||
    channels.length +
      j.template.channels.filter((c) => !j.channels[c.id]).length >
      500
  )
    throw Error("Hedef sunucunun rol veya kanal kapasitesi yetersiz.");
  const everyone = roles.find((r) => r.id === j.target);
  const sourceEveryone = j.template.roles.find(
    (r) => r.id === j.template.source_guild_id,
  )!;
  if (!everyone) throw Error("@everyone rolü eksik.");
  if (
    BigInt(sourceEveryone.permissions) & 8n ||
    BigInt(bits(everyone.permissions)) & 8n
  )
    throw Error("@everyone Yönetici izni bu aktarımda desteklenmiyor.");
  for (const [source, target] of Object.entries(j.roles)) {
    if (source === j.template.source_guild_id) continue;
    const r = roles.find((r) => r.id === target),
      expected = j.template.roles.find((r) => r.id === source)!;
    if (!r || !sameRole(r, expected))
      throw Error("Önceki aktarımın rol eşlemesi değişmiş. Hedefi kontrol et.");
  }
  for (const [source, target] of Object.entries(j.channels)) {
    const c = channels.find((c) => c.id === target),
      expected = j.template.channels.find((c) => c.id === source)!;
    if (!c || !sameChannel(expected, c, j))
      throw Error(
        "Önceki aktarımın kanal eşlemesi değişmiş. Hedefi kontrol et.",
      );
  }
  const members = new Set(
    j.template.channels.flatMap((c) =>
      c.permission_overwrites.filter((o) => o.type === 1).map((o) => o.id),
    ),
  );
  for (const member of members) {
    signal.throwIfAborted();
    try {
      await api.get("/guilds/" + j.target + "/members/" + member);
    } catch (e) {
      // Leave the overwrite intact and let Discord validate it on channel creation.
      if (permissionDenied(e)) continue;
      if (
        j.options?.skipMissingMembers &&
        e instanceof DiscordError &&
        e.status === 404
      ) {
        j.skippedMembers = [...new Set([...(j.skippedMembers || []), member])];
      } else throw e;
    }
  }
  return { channels, everyone, sourceEveryone };
}
export async function applyTemplate(
  api: API,
  j: Journal,
  actor: string,
  signal: AbortSignal,
  save: (j: Journal) => void,
  progress: (text: string) => void,
) {
  if (actor !== j.actor)
    throw Error("Bu aktarım başka bir hesap tarafından başlatılmış.");
  parseTemplate(j.template);
  if (j.pending)
    throw Error(
      "Önceki adımın sonucu belirsiz. Oluşan nesne kimliğini doğrulamadan devam edilemez.",
    );
  const existing = await verify(api, j, signal);
  signal.throwIfAborted();
  const everyoneMatches = BigInt(existing.everyone.permissions) === BigInt(existing.sourceEveryone.permissions);
  const skipped = new Map((j.skipped ?? []).map((step) => [step.kind + step.source, step]));
  function saveStep(step: TransferStep, reason?: SkippedStep["reason"]) {
    const key = step.kind + step.source;
    if (reason) skipped.set(key, { ...step, reason });
    else skipped.delete(key);
    j.skipped = [...skipped.values()];
    j.pending = null;
    j.updated = Date.now();
    save(structuredClone(j));
  }
  function skipStep(step: TransferStep, title: string, reason: SkippedStep["reason"]) {
    saveStep(step, reason);
    progress(title + " · " + skipReasons[reason]);
  }
  const everyoneStep = { kind: "role" as const, source: j.template.source_guild_id };
  if (j.options?.copyEveryone && !everyoneMatches) {
    if (!api.updateEveryone)
      throw Error("Temel izin aktarımı bu ortamda desteklenmiyor.");
    j.pending = everyoneStep;
    save(structuredClone(j));
    try {
      const r = await api.updateEveryone(j.target, existing.sourceEveryone.permissions, signal);
      if (r.id !== j.target || r.permissions !== existing.sourceEveryone.permissions)
        throw Error("Temel izin makbuzu doğrulanamadı.");
      saveStep(everyoneStep);
      progress("@everyone temel izinleri aktarıldı.");
    } catch (e) {
      if (!permissionDenied(e)) throw e;
      skipStep(everyoneStep, "@everyone", "permission");
    }
  } else if (skipped.has(everyoneStep.kind + everyoneStep.source)) {
    saveStep(everyoneStep);
  }
  const steps = [
    ...j.template.roles
      .filter((r) => r.id !== j.template.source_guild_id && !r.managed)
      .sort((a, b) => b.position - a.position)
      .map((r) => ({ kind: "role" as const, item: r })),
    ...[...j.template.channels]
      .sort(
        (a, b) =>
          (a.type === 4 ? 0 : 1) - (b.type === 4 ? 0 : 1) ||
          a.position - b.position,
      )
      .map((c) => ({ kind: "channel" as const, item: c })),
  ];
  for (const step of steps) {
    signal.throwIfAborted();
    const map = step.kind === "role" ? j.roles : j.channels;
    const checkpoint = { kind: step.kind, source: step.item.id };
    if (map[step.item.id]) {
      if (skipped.has(checkpoint.kind + checkpoint.source)) saveStep(checkpoint);
      continue;
    }
    if (step.kind === "channel") {
      const channel = step.item;
      if (channel.parent_id && !j.channels[channel.parent_id]) {
        skipStep(checkpoint, channel.name, "category");
        continue;
      }
      if (channel.permission_overwrites.some((ow) => ow.type === 0 && !j.roles[ow.id])) {
        skipStep(checkpoint, channel.name, "role");
        continue;
      }
    }
    if (step.kind === "channel" && j.options?.reuse) {
      const matches = existing.channels.filter(
        (c) =>
          !Object.values(j.channels).includes(c.id) &&
          (step.item as TemplateChannel).position === c.position &&
          sameChannel(step.item as TemplateChannel, c, j),
      );
      if (matches.length === 1) {
        map[step.item.id] = matches[0].id;
        saveStep(checkpoint);
        progress(step.item.name + " mevcut nesneyle eşlendi.");
        continue;
      }
    }
    j.pending = checkpoint;
    j.updated = Date.now();
    save(structuredClone(j));
    try {
      const created =
        step.kind === "role"
          ? await api.createRole(
              j.target,
              rolePayload(step.item as TemplateRole),
              signal,
            )
          : await api.createChannel(
              j.target,
              channelPayload(step.item as TemplateChannel, j),
              signal,
            );
      id(created.id);
      if (created.name !== step.item.name)
        throw Error(
          "Oluşturulan nesnenin adı beklenenle eşleşmedi. Hedefi kontrol et.",
        );
      if (
        step.kind === "role" &&
        !sameRole(step.item as TemplateRole, created as TemplateRole)
      )
        throw Error(
          "Oluşturulan rolün izinleri veya görünümü eşleşmedi. Hedefi kontrol et.",
        );
      if (
        step.kind === "channel" &&
        !sameChannel(step.item as TemplateChannel, created as TemplateChannel, j)
      )
        throw Error(
          "Oluşturulan kanalın ayarları veya izinleri eşleşmedi. Hedefi kontrol et.",
        );
      map[step.item.id] = created.id;
      saveStep(checkpoint);
      progress(step.item.name + " oluşturuldu.");
    } catch (e) {
      if (permissionDenied(e)) {
        skipStep(checkpoint, step.item.name, "permission");
        continue;
      }
      if (
        (e instanceof DiscordError &&
          e.status >= 400 &&
          e.status < 500 &&
          e.status !== 408) ||
        (e instanceof Error && e.name === "AbortError")
      ) {
        j.pending = null;
        save(structuredClone(j));
      }
      throw e;
    }
  }
  return (
    (skipped.size ? "Aktarım atlamalarla tamamlandı." : "Aktarım tamamlandı.") + " " +
    (Object.keys(j.roles).length - 1) +
    " rol ve " +
    Object.keys(j.channels).length +
    " kanal eşlendi." +
    (skipped.size ? " " + skipped.size + " rol, kanal veya ayar atlandı." : "") +
    (j.skippedMembers?.length
      ? " " +
        j.skippedMembers.length +
        " bulunmayan üyenin özel izin girdisi atlandı."
      : "")
  );
}
export async function resolvePending(
  api: API,
  j: Journal,
  targetId: string,
  save: (j: Journal) => void,
) {
  id(targetId);
  if (!j.pending) throw Error("Doğrulanacak bekleyen adım yok.");
  const kind = j.pending.kind,
    source = j.pending.source;
  if (kind === "role") {
    const r = (
      await api.get<TemplateRole[]>("/guilds/" + j.target + "/roles")
    ).find((r) => r.id === targetId);
    const expected = j.template.roles.find((r) => r.id === source)!;
    if (source === j.template.source_guild_id) {
      if (!r || targetId !== j.target)
        throw Error("Temel izin değişikliği doğrulanamadı.");
      // A retry of this PATCH updates the same role to the same permissions.
      bits(r.permissions);
      j.pending = null;
      save(structuredClone(j));
      return;
    }
    if (
      !r ||
      !sameRole(r, expected) ||
      r.managed ||
      Object.values(j.roles).includes(targetId)
    )
      throw Error("Rol bu adımla eşleşmedi.");
    j.roles[source] = targetId;
  } else {
    const c = (
      await api.get<TemplateChannel[]>("/guilds/" + j.target + "/channels")
    ).find((c) => c.id === targetId);
    const expected = j.template.channels.find((c) => c.id === source)!;
    if (
      !c ||
      !sameChannel(expected, c, j) ||
      Object.values(j.channels).includes(targetId)
    )
      throw Error("Kanal bu adımla eşleşmedi.");
    j.channels[source] = targetId;
  }
  j.pending = null;
  j.updated = Date.now();
  save(structuredClone(j));
}
