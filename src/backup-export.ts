import {transcriptDay, transcriptMessage, transcriptIndex, transcriptCss, transcriptRuntime, transcriptData, type TranscriptPageInfo} from "./transcript-viewer.ts";
import { transcriptAvatars } from "./transcript-avatars.ts";
import { strToU8, zipSync } from "fflate";
import {
  backupComplete,
  type BackupJob,
  type BackupPage,
  type BackupAsset,
} from "./backups.ts";
export async function exportBackup(
  job: BackupJob,
  pages: BackupPage[],
  assets: BackupAsset[],
  options: {signal?: AbortSignal; transport?: typeof fetch} = {},
) {
  for (const channel of job.channels) {
    const stored = pages.filter((p) => p.channel === channel.id);
    if (
      stored.length !== channel.pages ||
      stored.reduce((total, p) => total + p.messages.length, 0) !==
        channel.messages ||
      new Set(stored.map((p) => p.index)).size !== channel.pages ||
      stored.some(
        (p) => p.job !== job.id || p.index < 0 || p.index >= channel.pages,
      )
    )
      throw Error("Yedek sayfaları ilerleme kaydıyla eşleşmiyor.");
  }
  const files: Record<string, Uint8Array> = {};
  const byMessage = new Map<string, BackupAsset[]>();
  for (const asset of assets) {
    if (
      asset.job !== job.id ||
      asset.key.split("/").some((p) => p === "..") ||
      !asset.key.startsWith("attachments/")
    )
      throw Error("Yedek ek dosya yolu geçersiz.");
    const key = asset.channel + ":" + asset.message;
    byMessage.set(key, [...(byMessage.get(key) || []), asset]);
    if (
      asset.status === "saved" &&
      (!asset.data || asset.data.size !== asset.size)
    )
      throw Error("Yedek ek dosya verisi eksik.");
  }
  let size = 0;
  const add = (key: string, value: Uint8Array) => {
    size += value.length;
    if (size > 256 * 1024 * 1024)
      throw Error("ZIP çıktısı 256 MB sınırını aşıyor.");
    files[key] = value;
  };
  const avatars = transcriptAvatars(add, options.signal, options.transport);
  for (const asset of assets) {
    if (asset.status === "saved" && asset.data)
      add(asset.key, new Uint8Array(await asset.data.arrayBuffer()));
  }
  const viewerPages: TranscriptPageInfo[] = [];
  add("viewer/style.css", strToU8(transcriptCss));
  add("viewer/app.js", strToU8(transcriptRuntime));
  for (const channel of job.channels) {
    const channelPages = pages
      .filter((p) => p.channel === channel.id)
      .sort((a, b) => a.index - b.index);
    for (const page of channelPages) {
      const base =
        "messages/" +
        channel.id +
        "/page-" +
        String(page.index + 1).padStart(5, "0");
      add(base + ".json", strToU8(JSON.stringify(page.messages, null, 2)));
      const ordered = [...page.messages].reverse();
      await avatars.prepare(ordered);
      const assetsFor = (message: { id: string }) => byMessage.get(channel.id + ":" + message.id) || [];
      const dataPath = "viewer/data/" + channel.id + "/page-" + String(page.index + 1).padStart(5, "0") + ".js";
      const rows = ordered.map(m => ({
        id: m.id, channel: channel.id, author: m.author.global_name || m.author.username, authorId: m.author.id,
        date: m.timestamp, day: transcriptDay(m.timestamp), text: m.content || "", attachments: assetsFor(m).length,
        embeds: Array.isArray(m.embeds) ? m.embeds.length : 0,
        html: transcriptMessage(m, assetsFor(m), avatars.path(m.author)),
      }));
      add(dataPath, strToU8("window.transcriptPage(" + transcriptData(rows) + ");"));
      viewerPages.push({path: dataPath, channel: channel.id, count: page.messages.length});
    }
  }
  const complete = backupComplete(job, assets);
  const manifest = {
    format: "discordasistan-backup",
    version: 1,
    complete,
    job,
    assets: assets.map(({ data, ...asset }) => asset),
    pages: pages.map(({ messages, ...page }) => ({
      ...page,
      count: messages.length,
    })),
  };
  add("manifest.json", strToU8(JSON.stringify(manifest, null, 2)));
  // Channel pages are stored newest-first by the API. Read older pages first in the viewer.
  viewerPages.sort((a,b) => a.channel.localeCompare(b.channel) || b.path.localeCompare(a.path));
  add("viewer/catalog.js", strToU8("window.transcriptCatalog=" + transcriptData({channels: job.channels.map(c=>({id:c.id,name:c.name})), pages:viewerPages}) + ";"));
  add("index.html", strToU8(transcriptIndex(job, complete)));
  return { bytes: zipSync(files, { level: 0 }), complete };
}
