import type { BackupJob, BackupPage } from "./backups.ts";
import type { Message } from "./discord.ts";
import {indexedSearch} from "./archive-native.ts";

export type BackupHit = { job: string; channel: string; message: Message };
export type BackupFilter = { channel?: string; query?: string; author?: string; from?: string; to?: string };
export type BackupAuthor = { id: string; name: string };
export type BackupSearch = { hits: BackupHit[]; total: number; scanned: number; authors: BackupAuthor[]; indexed?:boolean };
export type ReaderStore = { get(id: string): Promise<BackupJob>; iteratePages(id: string): AsyncIterable<BackupPage> };

// A source revision identifies one export set. Different snapshots must never be mixed.
export function relatedBackups(selected: BackupJob, jobs: BackupJob[]) {
  if (!selected.volume) { const root=selected.incremental?.root||selected.id;const series=jobs.filter(job=>job.id===root||job.incremental?.root===root);if(series.length>1||selected.incremental){const first=series.find(j=>j.id===root);if(!first)throw Error("Artımlı serinin ilk yedeği eksik.");const ordered=[first];while(ordered.length<series.length){const children=series.filter(j=>j.incremental?.previous===ordered.at(-1)!.id);if(children.length!==1||ordered.some(j=>j.id===children[0].id))throw Error("Artımlı seride eksik veya çakışan parça var.");const child=children[0],previous=ordered.at(-1)!;if(child.actor!==first.actor||child.guild.id!==first.guild.id||child.incremental!.lower!==previous.upper||BigInt(child.upper)<=BigInt(previous.upper))throw Error("Artımlı serinin kapsamı uyuşmuyor.");ordered.push(child);}return ordered;} }
  if (!selected.volume) return [selected];
  const volume = selected.volume;
  const original = jobs.find(j => j.id === volume.source && j.revision === volume.revision);
  if (original) return [original];
  const unique = new Map<number, BackupJob>();
  for (const job of jobs) {
    if (job.volume?.source === volume.source && job.volume.revision === volume.revision && job.volume.total === volume.total)
      unique.set(job.volume.index, job);
  }
  unique.set(volume.index, selected);
  return [...unique.values()].sort((a, b) => a.volume!.index - b.volume!.index);
}

export async function searchBackup(
  sources: BackupJob[], store: ReaderStore, filter: BackupFilter,
  offset = 0, limit = 50, signal?: AbortSignal,
  progress: (scanned: number) => void = () => {},
): Promise<BackupSearch> {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 10000)
    throw Error("Arama sayfası geçersiz.");
  const indexed=await indexedSearch(sources,store,filter,offset,limit,signal,progress);if(indexed)return indexed;
  const hits: BackupHit[] = [], authors = new Map<string, BackupAuthor>();
  let total = 0, scanned = 0, pages = 0;
  const query = (filter.query || "").trim().toLocaleLowerCase("tr");
  for (const source of sources) {
    signal?.throwIfAborted();
    const before = await store.get(source.id);
    for await (const page of store.iteratePages(source.id)) {
      signal?.throwIfAborted();
      if (filter.channel && page.channel !== filter.channel) continue;
      for (const message of page.messages) {
        scanned++;
        const name = message.author.global_name || message.author.username;
        // Keep one identity when names change, and separate people with the same name.
        authors.set(message.author.id, { id: message.author.id, name });
        if ((filter.author && message.author.id !== filter.author) ||
            (filter.from && message.timestamp.slice(0, 10) < filter.from) ||
            (filter.to && message.timestamp.slice(0, 10) > filter.to) ||
            !(`${name} ${message.author.username} ${message.author.id} ${message.id} ${message.content}`).toLocaleLowerCase("tr").includes(query)) continue;
        if (total >= offset && hits.length < limit) hits.push({ job: source.id, channel: page.channel, message });
        total++;
      }
      if (++pages % 25 === 0) {
        progress(scanned);
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    const after = await store.get(source.id);
    if (before.revision !== after.revision) throw Error("Yedek arama sırasında değişti. Taramayı durdurup yeniden ara.");
  }
  signal?.throwIfAborted();
  return { hits, total, scanned, authors: [...authors.values()].sort((a, b) => a.name.localeCompare(b.name, "tr") || a.id.localeCompare(b.id)) };
}
