import {
  pageAssets,
  type BackupJob,
  type BackupPage,
  type BackupAsset,
} from "./backups.ts";
import type { Message } from "./discord.ts";
import { exportBackup } from "./backup-export.ts";
export type VolumePoint = { channel: string; page: number; offset: number };
export type VolumePart = {
  index: number;
  start: VolumePoint | null;
  end: VolumePoint | null;
  messages: number;
  textBytes: number;
  assetBytes: number;
  files: number;
};
export type VolumePlan = {
  source: string;
  revision: number;
  sourceComplete: boolean;
  issues: string[];
  parts: VolumePart[];
};
export type VolumeStore = {
  get(id: string): Promise<BackupJob>;
  iteratePages(id: string, start?: [string, number]): AsyncIterable<BackupPage>;
  pageAssets(id: string, keys: string[]): Promise<BackupAsset[]>;
};
export const volumeLimits = {
  text: 8 * 1024 * 1024,
  assets: 64 * 1024 * 1024,
  files: 8000,
};
type Limits = typeof volumeLimits;
function cancelled(signal?: AbortSignal) {
  signal?.throwIfAborted();
}
function estimate(message: Message) {
  return new TextEncoder().encode(JSON.stringify(message)).length + 1;
}
function checkRevision(job: BackupJob, current: BackupJob) {
  if (current.id !== job.id || current.revision !== job.revision)
    throw Error("Yedek ciltleme sırasında değişti. Planı yeniden hazırla.");
}
export async function prepareVolumes(
  job: BackupJob,
  store: VolumeStore,
  signal?: AbortSignal,
  progress: (n: number) => void = () => {},
  limits: Limits = volumeLimits,
): Promise<VolumePlan> {
  if (
    ![limits.text, limits.assets, limits.files].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) ||
    limits.text > volumeLimits.text ||
    limits.assets > volumeLimits.assets ||
    limits.files > volumeLimits.files
  )
    throw Error("Cilt bütçesi geçersiz.");
  checkRevision(job, await store.get(job.id));
  const parts: VolumePart[] = [];
  const issues = job.channels
    .filter((c) => c.status !== "done")
    .map((c) =>
      (c.name + ": " + (c.error || "Tarama henüz tamamlanmadı.")).slice(
        0,
        2000,
      ),
    );
  if (job.phase !== "done")
    issues.unshift("Kaynak yedeğin tarama aşaması tamamlanmadı.");
  let unsaved = 0;
  let part: VolumePart | null = null,
    complete =
      job.phase === "done" && job.channels.every((c) => c.status === "done"),
    textBytes = 0,
    assetBytes = 0,
    pageCount = 0;
  const counts = new Map(
    job.channels.map((c) => [
      c.id,
      { pages: 0, messages: 0, cursor: job.upper },
    ]),
  );
  const flush = () => {
    if (part) {
      parts.push(part);
      part = null;
      if (parts.length > 10000)
        throw Error("Cilt sayısı 10.000 sınırını aşıyor.");
    }
  };
  for await (const page of store.iteratePages(job.id)) {
    cancelled(signal);
    const counter = counts.get(page.channel);
    if (
      !counter ||
      page.job !== job.id ||
      page.index !== counter.pages ||
      !Array.isArray(page.messages) ||
      page.messages.length > 100
    )
      throw Error("Ciltlenecek sayfa kaydı tutarsız.");
    counter.pages++;
    counter.messages += page.messages.length;
    textBytes += new TextEncoder().encode(JSON.stringify(page.messages)).length;
    const expected = pageAssets(job, page.channel, page.messages),
      assets = await store.pageAssets(
        job.id,
        expected.map((a) => a.key),
      );
    for (const expectedAsset of expected) {
      const a = assets.find((a) => a.key === expectedAsset.key);
      if (
        !a ||
        a.job !== job.id ||
        a.channel !== page.channel ||
        a.message !== expectedAsset.message ||
        a.size !== expectedAsset.size ||
        (a.status === "saved" && (!a.data || a.data.size !== a.size))
      )
        throw Error("Ciltlenecek ek dosya kaydı tutarsız.");
    }
    for (let i = 0; i < page.messages.length; i++) {
      const m = page.messages[i];
      if (BigInt(m.id) >= BigInt(counter.cursor))
        throw Error("Yedek mesaj imleci ilerlemiyor.");
      counter.cursor = m.id;
      const associated = assets.filter((a) => a.message === m.id),
        size = associated.reduce(
          (n, a) => n + (a.status === "saved" ? a.size : 0),
          0,
        ),
        text = estimate(m),
        files = associated.filter((a) => a.status === "saved").length + 2;
      if (text > 16 * 1024 * 1024 || size > 80 * 1024 * 1024)
        throw Error("Tek mesaj cilt bütçesini aşıyor.");
      if (job.attachments) {
        unsaved += associated.filter((a) => a.status !== "saved").length;
        if (associated.some((a) => a.status !== "saved")) complete = false;
      }
      assetBytes += size;
      if (
        part &&
        (part.textBytes + text > limits.text ||
          part.assetBytes + size > limits.assets ||
          part.files + files > limits.files)
      )
        flush();
      if (!part)
        part = {
          index: parts.length + 1,
          start: { channel: page.channel, page: page.index, offset: i },
          end: null,
          messages: 0,
          textBytes: 0,
          assetBytes: 0,
          files: 0,
        };
      part.end = { channel: page.channel, page: page.index, offset: i + 1 };
      part.messages++;
      part.textBytes += text;
      part.assetBytes += size;
      part.files += files;
    }
    if (++pageCount % 25 === 0) {
      progress(pageCount);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  flush();
  cancelled(signal);
  if (
    textBytes !== job.textBytes ||
    assetBytes !== job.assetBytes ||
    job.channels.some((c) => {
      const n = counts.get(c.id)!;
      return (
        n.pages !== c.pages ||
        n.messages !== c.messages ||
        n.cursor !== c.cursor
      );
    })
  )
    throw Error("Yedek sayfaları veya dosyaları ilerleme kaydıyla eşleşmiyor.");
  checkRevision(job, await store.get(job.id));
  if (unsaved)
    issues.push(
      unsaved +
        " ek dosya kaydedilmedi. Dosya bazındaki sonuçlar ilgili cildin manifestinde bulunur.",
    );
  if (!parts.length)
    parts.push({
      index: 1,
      start: null,
      end: null,
      messages: 0,
      textBytes: 0,
      assetBytes: 0,
      files: 0,
    });
  return {
    source: job.id,
    revision: job.revision,
    sourceComplete: complete,
    issues,
    parts,
  };
}
async function volumeId(job: BackupJob, plan: VolumePlan, part: VolumePart) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        JSON.stringify([
          job.id,
          plan.revision,
          part.index,
          part.start,
          part.end,
        ]),
      ),
    ),
  );
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = [...bytes.slice(0, 16)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    h.slice(12, 16),
    h.slice(16, 20),
    h.slice(20),
  ].join("-");
}
export async function readVolume(
  job: BackupJob,
  plan: VolumePlan,
  index: number,
  store: VolumeStore,
  signal?: AbortSignal,
) {
  if (
    plan.source !== job.id ||
    plan.revision !== job.revision ||
    !Number.isInteger(index) ||
    index < 1 ||
    index > plan.parts.length
  )
    throw Error("Cilt planı bu yedeğe ait değil.");
  checkRevision(job, await store.get(job.id));
  cancelled(signal);
  const part = plan.parts[index - 1],
    selected = new Map<string, Message[]>(),
    sourceAssets = new Map<string, BackupAsset>();
  if (part.start && part.end) {
    let ended = false;
    for await (const page of store.iteratePages(job.id, [
      part.start.channel,
      part.start.page,
    ])) {
      cancelled(signal);
      const first =
          page.channel === part.start.channel && page.index === part.start.page,
        last =
          page.channel === part.end.channel && page.index === part.end.page;
      const rows = page.messages.slice(
        first ? part.start.offset : 0,
        last ? part.end.offset : undefined,
      );
      if (rows.length) {
        selected.set(page.channel, [
          ...(selected.get(page.channel) ?? []),
          ...rows,
        ]);
        for (const a of await store.pageAssets(
          job.id,
          pageAssets(job, page.channel, rows).map((a) => a.key),
        ))
          sourceAssets.set(a.key, a);
      }
      if (last) {
        ended = true;
        break;
      }
    }
    if (!ended) throw Error("Cildin son sayfası bulunamadı.");
  }
  const newId = await volumeId(job, plan, part),
    pages: BackupPage[] = [],
    channels: BackupJob["channels"] = [];
  for (const [channel, rows] of selected) {
    const source = job.channels.find((c) => c.id === channel);
    if (!source) throw Error("Cilt kanalı yok.");
    for (let offset = 0; offset < rows.length; offset += 100)
      pages.push({
        job: newId,
        channel,
        index: Math.floor(offset / 100),
        messages: rows.slice(offset, offset + 100),
      });
    if (rows.length % 100 === 0)
      pages.push({
        job: newId,
        channel,
        index: rows.length / 100,
        messages: [],
      });
    channels.push({
      id: channel,
      name: source.name,
      cursor: rows.at(-1)!.id,
      pages: Math.floor(rows.length / 100) + 1,
      messages: rows.length,
      status: "done",
    });
  }
  if (!channels.length) {
    const c = job.channels[0];
    channels.push({
      id: c.id,
      name: c.name,
      cursor: job.upper,
      pages: 1,
      messages: 0,
      status: "done",
    });
    pages.push({ job: newId, channel: c.id, index: 0, messages: [] });
  }
  const assets = [...sourceAssets.values()].map((a) => ({ ...a, job: newId }));
  const snapshot: BackupJob = {
    ...job,
    id: newId,
    large: undefined,
    imported: true,
    revision: 0,
    guild: {
      ...job.guild,
      name:
        job.guild.name.slice(0, 170) +
        " · Cilt " +
        index +
        "/" +
        plan.parts.length,
    },
    channels,
    phase: "done",
    error: "",
    textBytes: pages.reduce(
      (n, p) => n + new TextEncoder().encode(JSON.stringify(p.messages)).length,
      0,
    ),
    assetBytes: assets.reduce(
      (n, a) => n + (a.status === "saved" ? a.size : 0),
      0,
    ),
    volume: {
      source: job.id,
      revision: job.revision,
      index,
      total: plan.parts.length,
      sourceComplete: plan.sourceComplete,
      sourceIssues: plan.issues,
    },
  };
  if (
    channels.reduce((n, c) => n + c.messages, 0) !== part.messages ||
    snapshot.assetBytes !== part.assetBytes
  )
    throw Error("Cilt içeriği planla eşleşmiyor.");
  cancelled(signal);
  checkRevision(job, await store.get(job.id));
  return { job: snapshot, pages, assets };
}
export async function exportVolume(
  job: BackupJob,
  plan: VolumePlan,
  index: number,
  store: VolumeStore,
  signal?: AbortSignal,
) {
  const snapshot = await readVolume(job, plan, index, store, signal);
  cancelled(signal);
  return exportBackup(snapshot.job, snapshot.pages, snapshot.assets, {signal});
}
