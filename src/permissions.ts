import { id, type Member, type Role } from "./discord.ts";
import type { AuditChannel } from "./security.ts";
const all = (1n << 64n) - 1n;
function bits(value: string) {
  if (
    typeof value !== "string" ||
    !/^\d{1,20}$/.test(value) ||
    BigInt(value) > all
  )
    throw Error("İzin bit alanı geçersiz.");
  return BigInt(value);
}
export function effectivePermissions(
  guild: string,
  owner: string,
  member: Member,
  roles: Role[],
  channel: AuditChannel,
) {
  id(guild);
  id(owner);
  id(member.user.id);
  id(channel.id);
  if (!Array.isArray(member.roles)) throw Error("Üye rolleri okunamadı.");
  const everyone = roles.find((r) => r.id === guild);
  if (!everyone) throw Error("@everyone rolü yok.");
  const memberRoles = [...new Set(member.roles)]
    .filter((role) => role !== guild)
    .map((role) => {
      id(role);
      const r = roles.find((r) => r.id === role);
      if (!r) throw Error("Üyenin rolü rapor kapsamında eksik.");
      return r;
    });
  let base = bits(everyone.permissions);
  for (const role of memberRoles) base |= bits(role.permissions);
  const isOwner = member.user.id === owner,
    admin = !!(base & 8n);
  if (isOwner || admin)
    return {
      permissions: all.toString(),
      owner: isOwner,
      administrator: admin,
      view: true,
      send: true,
      connect: true,
      manage: true,
    };
  if (!Array.isArray(channel.permission_overwrites))
    throw Error("Kanal izin matrisi eksik.");
  let deny = 0n,
    allow = 0n;
  const seen = new Set<string>();
  for (const ow of channel.permission_overwrites) {
    id(ow.id);
    bits(ow.allow);
    bits(ow.deny);
    if (![0, 1].includes(ow.type) || seen.has(ow.type + ":" + ow.id))
      throw Error("Kanal izin girdisi geçersiz.");
    seen.add(ow.type + ":" + ow.id);
  }
  const general = channel.permission_overwrites.find(
    (o) => o.type === 0 && o.id === guild,
  );
  if (general) base = (base & ~bits(general.deny)) | bits(general.allow);
  for (const role of memberRoles) {
    const ow = channel.permission_overwrites.find(
      (o) => o.type === 0 && o.id === role.id,
    );
    if (ow) {
      deny |= bits(ow.deny);
      allow |= bits(ow.allow);
    }
  }
  base = (base & ~deny) | allow;
  const own = channel.permission_overwrites.find(
    (o) => o.type === 1 && o.id === member.user.id,
  );
  if (own) base = (base & ~bits(own.deny)) | bits(own.allow);
  const view = !!(base & 1024n);
  return {
    permissions: base.toString(),
    owner: false,
    administrator: false,
    view,
    send: view && !!(base & 2048n),
    connect: view && !!(base & 1048576n),
    manage: view && !!(base & 16n),
  };
}
export function memberAccessReport(
  guild: string,
  owner: string,
  member: Member,
  roles: Role[],
  channels: AuditChannel[],
) {
  return {
    guild,
    member: member.user.id,
    created: new Date().toISOString(),
    coverage:
      "Seçilen üyenin rol birleşimi, sunucu sahibi/Yönetici üstünlüğü ve kanal overwrite matrisi. Konu üyeliği, zaman aşımı ve uygulama kısıtları ayrıca değerlendirilmez.",
    channels: channels.map((channel) => ({
      id: channel.id,
      name: channel.name,
      type: channel.type,
      ...effectivePermissions(guild, owner, member, roles, channel),
    })),
  };
}
