import { directory, crc } from "./zip-directory.ts";
import { unzipSync, strFromU8 } from "fflate";
import { id, type Message } from "./discord.ts";
import {
  advancePage,
  pageAssets,
  safeAssetName,
  type BackupJob,
  type BackupPage,
  type BackupAsset,
} from "./backups.ts";
export function importBackupZip(bytes: Uint8Array): {
  job: BackupJob;
  pages: BackupPage[];
  assets: BackupAsset[];
} {
  const entries = directory(bytes),
    metadata = entries.find((e) => e.name === "manifest.json");
  if (!metadata || metadata.size > 8 * 1024 * 1024)
    throw Error("Studio manifest.json bulunamadı veya çok büyük.");
  const metaFiles = unzipSync(bytes, {
    filter: (f) => f.name === "manifest.json",
  });
  const read = (name: string, files: Record<string, Uint8Array>) => {
    const e = entries.find((e) => e.name === name),
      data = files[name];
    if (!e || !data || data.length !== e.size || crc(data) !== e.crc)
      throw Error("ZIP bütünlük kontrolü başarısız: " + name);
    return data;
  };
  const manifest = JSON.parse(strFromU8(read("manifest.json", metaFiles)));
  if (manifest.format !== "discordasistan-backup" || manifest.version !== 1)
    throw Error("Studio kanal yedeği bekleniyor.");
  const raw = manifest.job;
  const volume = raw?.volume;
  if (
    volume?.sourceIssues !== undefined &&
    (!Array.isArray(volume.sourceIssues) ||
      volume.sourceIssues.length > 1000 ||
      volume.sourceIssues.some(
        (s: unknown) => typeof s !== "string" || s.length > 2000,
      ))
  )
    throw Error("Cilt kapsam raporu geçersiz.");
  if (
    volume &&
    (!/^[a-f0-9-]{36}$/.test(volume.source) ||
      !Number.isSafeInteger(volume.revision) ||
      volume.revision < 0 ||
      !Number.isInteger(volume.index) ||
      !Number.isInteger(volume.total) ||
      volume.index < 1 ||
      volume.index > volume.total ||
      volume.total > 10000 ||
      typeof volume.sourceComplete !== "boolean")
  )
    throw Error("Cilt kaynak bilgisi geçersiz.");
  if (
    !raw ||
    raw.version !== 1 ||
    typeof raw.id !== "string" ||
    !/^[a-f0-9-]{36}$/.test(raw.id) ||
    !Number.isSafeInteger(raw.created) ||
    raw.created < 1420070400000 ||
    typeof raw.attachments !== "boolean" ||
    !["messages", "attachments", "done"].includes(raw.phase) ||
    !Array.isArray(raw.channels) ||
    !raw.channels.length ||
    raw.channels.length > 500 ||
    !Array.isArray(manifest.assets) ||
    manifest.assets.length > 20000 ||
    !Array.isArray(manifest.pages) ||
    manifest.pages.length > 20000
  )
    throw Error("Yedek manifest yapısı geçersiz.");
  id(raw.actor);
  id(raw.guild?.id);
  id(raw.upper);
  if (typeof raw.guild.name !== "string" || raw.guild.name.length > 200)
    throw Error("Sunucu adı geçersiz.");
  const integer = (n: unknown) =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const channelIds = new Set<string>();
  for (const c of raw.channels) {
    id(c.id);
    id(c.cursor);
    if (
      channelIds.has(c.id) ||
      typeof c.name !== "string" ||
      c.name.length > 200 ||
      !integer(c.pages) ||
      !integer(c.messages) ||
      !["pending", "done", "error"].includes(c.status)
    )
      throw Error("Kanal kaydı geçersiz.");
    channelIds.add(c.id);
  }
  const wanted = new Set<string>(["manifest.json"]),
    pageNames = new Set<string>(),
    assetNames = new Set<string>();
  for (const p of manifest.pages) {
    if (
      p.job !== raw.id ||
      !channelIds.has(p.channel) ||
      !integer(p.index) ||
      !integer(p.count) ||
      p.count > 100
    )
      throw Error("Sayfa kaydı geçersiz.");
    const name =
      "messages/" +
      p.channel +
      "/page-" +
      String(p.index + 1).padStart(5, "0") +
      ".json";
    if (pageNames.has(name)) throw Error("Yinelenen sayfa.");
    pageNames.add(name);
    wanted.add(name);
  }
  for (const a of manifest.assets) {
    id(a.id);
    id(a.message);
    if (
      a.job !== raw.id ||
      !channelIds.has(a.channel) ||
      typeof a.name !== "string" ||
      a.name.length > 1000 ||
      typeof a.url !== "string" ||
      a.url.length > 4096 ||
      !integer(a.size) ||
      !["pending", "saved", "failed", "skipped"].includes(a.status) ||
      a.key !== safeAssetName(a.channel, a.id, a.name) ||
      assetNames.has(a.key)
    )
      throw Error("Ek dosya kaydı geçersiz.");
    assetNames.add(a.key);
    if (a.status === "saved") {
      if (a.size > 8 * 1024 * 1024)
        throw Error("Ek dosya 8 MB sınırını aşıyor.");
      wanted.add(a.key);
    }
  }
  const files = unzipSync(bytes, { filter: (f) => wanted.has(f.name) });
  const pages: BackupPage[] = manifest.pages.map(
    (p: { channel: string; index: number; count: number }) => {
      const name =
        "messages/" +
        p.channel +
        "/page-" +
        String(p.index + 1).padStart(5, "0") +
        ".json";
      const messages = JSON.parse(strFromU8(read(name, files))) as Message[];
      if (!Array.isArray(messages) || messages.length !== p.count)
        throw Error("Sayfa sayacı eşleşmiyor.");
      if (
        messages.some(
          (m) =>
            m?.author?.global_name !== undefined &&
            m.author.global_name !== null &&
            typeof m.author.global_name !== "string",
        )
      )
        throw Error("Mesaj görünen adı geçersiz.");
      return { job: raw.id, channel: p.channel, index: p.index, messages };
    },
  );
  let textBytes = 0;
  const expectedAssets = new Map<string, BackupAsset>();
  for (const c of raw.channels) {
    let check: BackupJob = {
      ...raw,
      channels: [
        {
          id: c.id,
          name: c.name,
          cursor: raw.upper,
          pages: 0,
          messages: 0,
          status: "pending",
        },
      ],
      phase: "messages",
      textBytes: 0,
      revision: 0,
    };
    const stored = pages
      .filter((p) => p.channel === c.id)
      .sort((a, b) => a.index - b.index);
    for (let i = 0; i < stored.length; i++) {
      if (stored[i].index !== i) throw Error("Sayfa sırası eksik.");
      check = advancePage(check, c.id, stored[i].messages).job;
      for (const a of pageAssets(check, c.id, stored[i].messages))
        if (!expectedAssets.has(a.key)) expectedAssets.set(a.key, a);
    }
    const actual = check.channels[0];
    textBytes += check.textBytes;
    if (
      actual.pages !== c.pages ||
      actual.messages !== c.messages ||
      actual.cursor !== c.cursor ||
      (c.status === "done" && actual.status !== "done")
    )
      throw Error("Kanal ilerlemesi mesajlarla eşleşmiyor.");
  }
  if (
    textBytes > 64 * 1024 * 1024 ||
    expectedAssets.size !== manifest.assets.length
  )
    throw Error("Mesaj verisi veya ek dosya listesi tutarsız.");
  let assetBytes = 0;
  const assets: BackupAsset[] = manifest.assets.map((a: BackupAsset) => {
    const expected = expectedAssets.get(a.key);
    if (!expected || expected.message !== a.message || expected.size !== a.size)
      throw Error("Ek dosya kaynak mesajla eşleşmiyor.");
    const data =
      a.status === "saved"
        ? new Blob([new Uint8Array(read(a.key, files))], {
            type: "application/octet-stream",
          })
        : undefined;
    if (data && data.size !== a.size)
      throw Error("Ek dosya boyutu eşleşmiyor.");
    assetBytes += data?.size || 0;
    return {
      ...expected,
      status: a.status,
      error: typeof a.error === "string" ? a.error.slice(0, 2000) : undefined,
      data,
    };
  });
  if (assetBytes > (volume ? 80 : 64) * 1024 * 1024)
    throw Error("Ek dosyalar 64 MB sınırını aşıyor.");
  const job: BackupJob = {
    id: raw.id,
    version: 1,
    actor: raw.actor,
    guild: { id: raw.guild.id, name: raw.guild.name },
    created: raw.created,
    upper: raw.upper,
    channels: raw.channels.map((c: any) => ({
      id: c.id,
      name: c.name,
      cursor: c.cursor,
      pages: c.pages,
      messages: c.messages,
      status: c.status,
      error: typeof c.error === "string" ? c.error.slice(0, 2000) : undefined,
    })),
    attachments: raw.attachments,
    phase: raw.phase,
    revision: 0,
    textBytes,
    assetBytes,
    error: "",
    imported: true,
    ...(volume
      ? {
          volume: {
            source: volume.source,
            revision: volume.revision,
            index: volume.index,
            total: volume.total,
            sourceComplete: volume.sourceComplete,
            ...(volume.sourceIssues
              ? { sourceIssues: volume.sourceIssues }
              : {}),
          },
        }
      : {}),
  };
  return { job, pages, assets };
}
