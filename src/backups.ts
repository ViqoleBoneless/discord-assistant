import {
  id,
  type Message,
  type Channel,
  type DiscordClient,
} from "./discord.ts";
import { readMessage, type MessageReader } from "./message-reader.ts";
import {diskAvailable,diskDownload} from "./archive-native.ts";
export type BackupChannel = {
  id: string;
  name: string;
  cursor: string;
  pages: number;
  messages: number;
  status: "pending" | "done" | "error";
  error?: string;
};
export type BackupJob = {
  incremental?: { root: string; previous: string; lower: string };
  nativeOnly?: boolean;
  fileLimit?: number;
  totalFileLimit?: number;
  filter?: {from?:string;to?:string;author?:string;keyword?:string};
  discoveryIssues?: string[];
  large?: boolean;
  volume?: {
    source: string;
    revision: number;
    index: number;
    total: number;
    sourceComplete: boolean;
    sourceIssues?: string[];
  };
  imported?: boolean;
  id: string;
  version: 1;
  actor: string;
  guild: { id: string; name: string };
  created: number;
  upper: string;
  channels: BackupChannel[];
  attachments: boolean;
  phase: "messages" | "attachments" | "done";
  revision: number;
  textBytes: number;
  assetBytes: number;
  error: string;
};
export type BackupPage = {
  job: string;
  channel: string;
  index: number;
  messages: Message[];
};
export type BackupAsset = {
  diskHash?: string;
  job: string;
  key: string;
  channel: string;
  message: string;
  id: string;
  name: string;
  url: string;
  size: number;
  status: "pending" | "saved" | "failed" | "skipped";
  error?: string;
  data?: Blob;
};
export interface BackupStore {
  get(job: string): Promise<BackupJob>;
  update(job: BackupJob): Promise<BackupJob>;
  commitPage(
    job: BackupJob,
    channel: string,
    rows: Message[],
  ): Promise<BackupJob>;
  assets(job: string): Promise<BackupAsset[]>;
  commitAsset(job: BackupJob, asset: BackupAsset): Promise<BackupJob>;
  iterateAssets?(job: string): AsyncIterable<BackupAsset>;
}
export function makeBackup(
  actor: string,
  guild: { id: string; name: string },
  channels: Pick<Channel, "id" | "name">[],
  attachments: boolean,
  now = Date.now(),
): BackupJob {
  id(actor);
  id(guild.id);
  if (!channels.length || channels.length > 500)
    throw Error("1–500 kanal seç.");
  const seen = new Set<string>();
  const upper = ((BigInt(now) - 1420070400000n + 1n) << 22n).toString();
  id(upper);
  for (const c of channels) {
    id(c.id);
    if (seen.has(c.id) || typeof c.name !== "string" || c.name.length > 200)
      throw Error("Kanal listesi geçersiz.");
    seen.add(c.id);
  }
  return {
    id: crypto.randomUUID(),
    version: 1,
    actor,
    guild,
    created: now,
    upper,
    channels: channels.map((c) => ({
      ...c,
      cursor: upper,
      pages: 0,
      messages: 0,
      status: "pending",
    })),
    attachments,
    phase: "messages",
    revision: 0,
    textBytes: 0,
    assetBytes: 0,
    error: "",
  };
}
export function attachmentUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw Error("Ek dosya adresi geçersiz.");
  }
  if (
    url.href !== value ||
    url.protocol !== "https:" ||
    url.hostname !== "cdn.discordapp.com" ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    !/^\/attachments\/[1-9]\d{0,19}\/[1-9]\d{0,19}\/[^/]+$/.test(url.pathname)
  )
    throw Error("Desteklenmeyen ek dosya kaynağı.");
  const pairs: [string, string][] = [];
  url.searchParams.forEach((value, key) => pairs.push([key, value]));
  if (
    pairs.length &&
    (pairs.length !== 3 ||
      new Set(pairs.map(([k]) => k)).size !== 3 ||
      pairs.some(
        ([k, v]) =>
          !["ex", "is", "hm"].includes(k) || !/^[0-9a-fA-F]{1,64}$/.test(v),
      ))
  )
    throw Error("Ek dosya imzası geçersiz.");
  return url.href;
}
export function safeAssetName(
  channel: string,
  attachment: string,
  name: string,
) {
  id(channel);
  id(attachment);
  return (
    "attachments/" +
    channel +
    "/" +
    attachment +
    "_" +
    name
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .replace(/^\.+/, "")
      .slice(0, 100)
  );
}
export function pageAssets(
  job: BackupJob,
  channel: string,
  rows: Message[],
): BackupAsset[] {
  const assets: BackupAsset[] = [];
  const seen = new Set<string>();
  for (const message of rows) {
    if (!Array.isArray(message.attachments)) continue;
    if (message.attachments.length > 10)
      throw Error("Mesaj ek dosya listesi geçersiz.");
    for (const item of message.attachments) {
      if (!item || typeof item !== "object")
        throw Error("Ek dosya kaydı geçersiz.");
      const a = item as Record<string, unknown>;
      if (
        typeof a.id !== "string" ||
        typeof a.filename !== "string" ||
        typeof a.url !== "string" ||
        typeof a.size !== "number" ||
        !Number.isSafeInteger(a.size) ||
        a.size < 0
      )
        throw Error("Ek dosya kaydı okunamadı.");
      id(a.id);
      const key = safeAssetName(channel, a.id, a.filename);
      if (seen.has(key)) continue;
      seen.add(key);
      let error = "";
      try {
        attachmentUrl(a.url);
      } catch (e) {
        error = (e as Error).message;
      }
      const skipped = !job.attachments || a.size > (job.fileLimit ?? 8 * 1024 * 1024) || !!error;
      assets.push({
        job: job.id,
        key,
        channel,
        message: message.id,
        id: a.id,
        name: a.filename,
        url: a.url,
        size: a.size,
        status: skipped ? "skipped" : "pending",
        ...(skipped
          ? {
              error:
                error ||
                (job.attachments
                  ? "Dosya " + ((job.fileLimit ?? 8 * 1024 * 1024)/1024/1024) + " MB sınırını aşıyor."
                  : "Yalnızca ek dosya bilgisi seçildi."),
            }
          : {}),
      });
    }
  }
  return assets;
}
export function advancePage(
  job: BackupJob,
  channelId: string,
  rows: Message[],
): { job: BackupJob; page: BackupPage; assets: BackupAsset[] } {
  const next = structuredClone(job),
    channel = next.channels.find((c) => c.id === channelId);
  if (next.phase !== "messages" || !channel || channel.status !== "pending")
    throw Error("Yedek sayfası bu aşamada kaydedilemez.");
  if (!Array.isArray(rows) || rows.length > 100)
    throw Error("Mesaj sayfası geçersiz.");
  const seen = new Set<string>();
  for (const row of rows) {
    id(row.id);
    if (
      seen.has(row.id) ||
      BigInt(row.id) >= BigInt(channel.cursor) ||
      typeof row.content !== "string" ||
      typeof row.timestamp !== "string" ||
      !row.author ||
      typeof row.author.username !== "string"
    )
      throw Error("Mesaj sayfalaması ilerlemiyor veya yanıt geçersiz.");
    seen.add(row.id);
  }
  const eligible = rows.filter(row => !next.incremental || BigInt(row.id) >= BigInt(next.incremental.lower));
  const sorted = [...eligible].sort((a, b) =>
    BigInt(a.id) > BigInt(b.id) ? -1 : 1,
  );
  const stored = sorted.filter(row => (!next.filter?.author || row.author.id===next.filter.author) && (!next.filter?.from || row.timestamp.slice(0,10)>=next.filter.from) && (!next.filter?.to || row.timestamp.slice(0,10)<=next.filter.to) && row.content.toLocaleLowerCase("tr").includes((next.filter?.keyword||"").toLocaleLowerCase("tr")));
  const bytes = new TextEncoder().encode(JSON.stringify(stored)).length;
  if (
    next.textBytes + bytes >
    (next.large ? 8 * 1024 * 1024 * 1024 : 64 * 1024 * 1024)
  )
    throw Error(
      next.large
        ? "Yedek mesaj verisi 8 GB sınırına ulaştı. Kaydedilmiş kapsamı ciltli dışa aktar."
        : "Yedek mesaj verisi 64 MB sınırına ulaştı. Büyük yedek moduna geçirerek devam edebilirsin.",
    );
  const page = {
    job: job.id,
    channel: channelId,
    index: channel.pages,
    messages: stored,
  };
  const assets = pageAssets(job, channelId, stored);
  channel.pages++;
  channel.messages += stored.length;
  if (rows.length) channel.cursor = [...rows].sort((a,b)=>BigInt(a.id)>BigInt(b.id)?-1:1).at(-1)!.id;
  if (rows.length < 100 || eligible.length < rows.length || (next.filter?.from && rows.some(row=>row.timestamp.slice(0,10)<next.filter!.from!))) channel.status = "done";
  next.textBytes += bytes;
  next.revision++;
  next.error = "";
  return { job: next, page, assets };
}
export function makeIncremental(source:BackupJob,now=Date.now()):BackupJob{
 if(source.imported||source.phase!=="done"||source.channels.some(c=>c.status!=="done"))throw Error("Artımlı güncelleme için mesaj taraması tamamlanmış özgün yedeği seç.");
 const next=makeBackup(source.actor,source.guild,source.channels,source.attachments,now);
 if(BigInt(next.upper)<=BigInt(source.upper))throw Error("Yeni yedek zamanı önceki kayıttan sonra olmalı.");
 return {...next,large:source.large,fileLimit:source.fileLimit,totalFileLimit:source.totalFileLimit,filter:source.filter,incremental:{root:source.incremental?.root||source.id,previous:source.id,lower:source.upper}};
}
export function backupComplete(job: BackupJob, assets: BackupAsset[]) {
  return (
    job.phase === "done" &&
    (!job.volume || job.volume.sourceComplete) &&
    job.channels.every((c) => c.status === "done") &&
    (!job.attachments || assets.every((a) => a.status === "saved"))
  );
}
export async function storedBackupComplete(
  job: BackupJob,
  store: Pick<BackupStore, "assets" | "iterateAssets">,
) {
  if (!backupComplete(job, [])) return false;
  if (!job.attachments) return true;
  if (store.iterateAssets) {
    for await (const asset of store.iterateAssets(job.id))
      if (asset.status !== "saved") return false;
    return true;
  }
  return backupComplete(job, await store.assets(job.id));
}

/** Retry recoverable failures, never permanent skips such as the file-size limit. */
export async function storedBackupRetryable(job: BackupJob, store: Pick<BackupStore, "assets" | "iterateAssets">) {
  if (job.imported) return false;
  if (job.channels.some(channel => channel.status === "error")) return true;
  if (store.iterateAssets) {
    for await (const asset of store.iterateAssets(job.id)) if (asset.status === "failed") return true;
    return false;
  }
  return (await store.assets(job.id)).some(asset => asset.status === "failed");
}
export async function readAttachment(response: Response): Promise<Blob> {
  if (!response.ok) throw Error("Ek dosya HTTP " + response.status);
  const reader = response.body?.getReader();
  if (!reader) throw Error("Ek dosya yanıtı boş.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 8 * 1024 * 1024) throw Error("Dosya 8 MB sınırını aşıyor.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return new Blob(
    chunks.map((chunk) => new Uint8Array(chunk)),
    { type: "application/octet-stream" },
  );
}
type BackupAPI = Pick<DiscordClient, "messages"> & MessageReader;
export async function runBackup(
  jobId: string,
  actor: string,
  store: BackupStore,
  api: BackupAPI,
  transport: typeof fetch,
  signal: AbortSignal,
  progress: (job: BackupJob) => void = () => {},
  pause: () => Promise<void> = () =>
    new Promise((resolve) => setTimeout(resolve, 0)),
) {
  let job = await store.get(jobId);
  if (job.imported)
    throw Error(
      "İçe aktarılan yedek çevrimdışı kopyadır; taramaya devam etmez.",
    );
  if (job.actor !== actor)
    throw Error("Bu yedeğe başlatıldığı hesapla devam et.");
  const save = async () => {
    job = await store.update(job);
    progress(job);
  };
  if (job.phase === "messages") {
    for (const channelId of job.channels.map((c) => c.id)) {
      while (!signal.aborted) {
        const channel = job.channels.find((c) => c.id === channelId)!;
        if (channel.status !== "pending") break;
        let rows: Message[];
        try {
          rows = await api.messages(channel.id, channel.cursor);
        } catch (error) {
          if (
            (error as { status?: number }).status === 403 ||
            (error as { status?: number }).status === 404
          ) {
            channel.status = "error";
            channel.error = (error as Error).message;
            await save();
            break;
          }
          throw error;
        }
        // A completed read is committed before honoring Stop, keeping cursor and page atomic.
        job = await store.commitPage(job, channelId, rows);
        progress(job);
        if (!signal.aborted) await pause();
      }
      if (signal.aborted) return job;
    }
    job.phase = "attachments";
    await save();
  }
  if (job.phase === "attachments") {
    async function* storedAssets() {
      if (store.iterateAssets) yield* store.iterateAssets(jobId);
      else yield* await store.assets(jobId);
    }
    const assetLimit = job.totalFileLimit ?? (job.large ? 64 * 1024 * 1024 * 1024 : 64 * 1024 * 1024);
    for await (let asset of storedAssets()) {
      if (signal.aborted) return job;
      if (asset.status !== "pending") continue;
      if (job.assetBytes + asset.size > assetLimit) {
        asset = {
          ...asset,
          status: "skipped",
          error: job.large
            ? "Ek dosya bütçesi 64 GB sınırına ulaştı."
            : "Ek dosya bütçesi 64 MB sınırına ulaştı.",
        };
      } else {
        try {
          if (await diskAvailable()) {
            let result;
            try { result = await diskDownload(asset,signal); }
            catch(error){if(!/HTTP (403|404)/.test(String(error))||signal.aborted)throw error;
              const fresh=await readMessage(api,asset.channel,asset.message,signal);
              const current=Array.isArray(fresh?.attachments)?fresh.attachments.find((a:any)=>a.id===asset.id):null;
              if(!current||typeof current.url!=="string")throw Error("Ek dosya artık kaynak mesajda bulunmuyor.");
              asset={...asset,url:attachmentUrl(current.url)};result=await diskDownload(asset,signal);
            }
            asset={...asset,status:"saved",diskHash:result.diskHash};
            job=await store.commitAsset(job,asset);progress(job);if(!signal.aborted)await pause();continue;
          }
          let response = await transport(attachmentUrl(asset.url), {
            credentials: "omit",
            redirect: "error",
            signal,
          });
          if (response.status === 403 || response.status === 404) {
            const fresh = await readMessage(api, asset.channel, asset.message, signal);
            const current = Array.isArray(fresh?.attachments)
              ? (fresh.attachments.find(
                  (a: unknown) =>
                    a &&
                    typeof a === "object" &&
                    (a as { id?: string }).id === asset.id,
                ) as { url?: string } | undefined)
              : undefined;
            if (!current?.url)
              throw Error("Ek dosya artık kaynak mesajda bulunmuyor.");
            asset = { ...asset, url: attachmentUrl(current.url) };
            signal.throwIfAborted();
            response = await transport(asset.url, {
              credentials: "omit",
              redirect: "error",
              signal,
            });
          }
          const data = await readAttachment(response);
          signal.throwIfAborted();
          if (job.assetBytes + data.size > assetLimit)
            throw Error("Ek dosya bütçesi sınırını aşıyor.");
          if (data.size !== asset.size)
            throw Error("Ek dosyanın boyutu API kaydıyla eşleşmiyor.");
          asset = { ...asset, status: "saved", data };
        } catch (error) {
          if (signal.aborted) return job;
          asset = {
            ...asset,
            status: "failed",
            error: (error as Error).message,
          };
        }
      }
      job = await store.commitAsset(job, asset);
      progress(job);
      if (!signal.aborted) await pause();
    }
    if (signal.aborted) return job;
    job.phase = "done";
    await save();
  }
  return job;
}
