import type { Role, Channel } from "./discord";
export type AuditChannel = Channel & {
  permission_overwrites?: {
    id: string;
    type: number;
    allow: string;
    deny: string;
  }[];
};
export type Finding = {
  severity: "Yüksek" | "Dikkat";
  target: string;
  id: string;
  description: string;
};
export function audit(guild: string, roles: Role[], channels: AuditChannel[]) {
  const findings: Finding[] = [];
  const perms = (r: Role) => {
    if (!/^\d+$/.test(r.permissions)) throw Error("Rol izin verisi okunamadı.");
    return BigInt(r.permissions);
  };
  const everyone = roles.find((r) => r.id === guild);
  if (!everyone) throw Error("Sunucunun @everyone rolü bulunamadı.");
  const bits = perms(everyone);
  for (const r of roles) {
    const p = perms(r);
    if (p & 8n)
      findings.push({
        severity: "Yüksek",
        target: r.name,
        id: r.id,
        description:
          "Yönetici izni bu role tüm kanal izinlerini aşan erişim verir.",
      });
    if (r.id === guild && p & 268435456n)
      findings.push({
        severity: "Yüksek",
        target: r.name,
        id: r.id,
        description: "@everyone rolünde Rolleri Yönet izni var.",
      });
    if (r.id === guild && p & 32n)
      findings.push({
        severity: "Yüksek",
        target: r.name,
        id: r.id,
        description: "@everyone rolünde Sunucuyu Yönet izni var.",
      });
  }
  for (const c of channels) {
    if (c.permission_overwrites === undefined)
      throw Error("Kanal izin kapsamı eksik. Tam bir rapor üretilemedi.");
    let p = bits;
    if (!(p & 8n)) {
      const ow = c.permission_overwrites.find(
        (o) => o.id === guild && o.type === 0,
      );
      if (ow) {
        if (!/^\d+$/.test(ow.allow) || !/^\d+$/.test(ow.deny))
          throw Error("Kanal izin verisi geçersiz.");
        p = (p & ~BigInt(ow.deny)) | BigInt(ow.allow);
      }
    }
    if (p & 8n || p & 1024n)
      findings.push({
        severity: "Dikkat",
        target: c.name,
        id: c.id,
        description:
          "Bu kanal @everyone için görünür. Kanalın amaçlanan görünürlüğünü kontrol et.",
      });
  }
  return {
    guild,
    created: new Date().toISOString(),
    scope: { roles: roles.length, channels: channels.length },
    coverage:
      "Rol ve @everyone kanal görünürlüğü incelemesi. Üye rolleri, webhooklar, davetler ve mesajlar bu raporda incelenmedi.",
    findings,
  };
}
