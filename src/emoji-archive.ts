import { saveBlob } from "./file-save.ts";
import { zipSync, strToU8 } from "fflate";
export type ArchiveEmoji = { id: string; name: string; animated?: boolean };
export function emojiUrl(emoji: ArchiveEmoji) {
  if (!/^[1-9][0-9]{0,19}$/.test(emoji.id))
    throw Error("Emoji kimliği geçersiz.");
  return (
    "https://cdn.discordapp.com/emojis/" +
    emoji.id +
    (emoji.animated ? ".gif" : ".png")
  );
}
export function emojiFilename(emoji: ArchiveEmoji) {
  emojiUrl(emoji);
  const name =
    String(emoji.name ?? "emoji")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 64) || "emoji";
  return name + "_" + emoji.id + (emoji.animated ? ".gif" : ".png");
}
async function image(
  response: Response,
  animated: boolean,
  signal: AbortSignal,
) {
  if (!response.ok) throw Error("HTTP " + response.status);
  const reader = response.body?.getReader();
  if (!reader) throw Error("Medya yanıtı boş.");
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 2 * 1024 * 1024) throw Error("Medya 2 MB sınırını aşıyor.");
      parts.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    data.set(part, offset);
    offset += part.length;
  }
  const signature = animated
    ? [71, 73, 70, 56]
    : [137, 80, 78, 71, 13, 10, 26, 10];
  if (!signature.every((byte, i) => data[i] === byte))
    throw Error(
      "Beklenen " + (animated ? "GIF" : "PNG") + " medyası alınamadı.",
    );
  return data;
}
export async function loadEmojiMedia(
  emoji: ArchiveEmoji,
  signal: AbortSignal,
  transport: typeof fetch,
) {
  return image(
    await transport(emojiUrl(emoji), {
      signal,
      credentials: "omit",
      redirect: "error",
    }),
    !!emoji.animated,
    signal,
  );
}
export async function buildEmojiArchive(
  emojis: ArchiveEmoji[],
  guild: { id: string; name: string },
  signal: AbortSignal,
  transport: typeof fetch,
  progress: (done: number, total: number) => void = () => {},
) {
  if (!emojis.length || emojis.length > 500) throw Error("1–500 emoji seç.");
  const unique = new Set<string>();
  for (const emoji of emojis) {
    emojiUrl(emoji);
    if (unique.has(emoji.id)) throw Error("Tekrarlanan emoji kimliği.");
    unique.add(emoji.id);
  }
  const files: Record<string, Uint8Array> = {};
  const results: { id: string; name: string; file?: string; error?: string }[] =
    [];
  let totalBytes = 0,
    stopped = false;
  for (const emoji of emojis) {
    if (signal.aborted) {
      stopped = true;
      break;
    }
    try {
      const data = await loadEmojiMedia(emoji, signal, transport);
      signal.throwIfAborted();
      if (totalBytes + data.length > 32 * 1024 * 1024) {
        stopped = true;
        break;
      }
      const file = emojiFilename(emoji);
      files[file] = data;
      totalBytes += data.length;
      results.push({ id: emoji.id, name: emoji.name, file });
    } catch (error) {
      if (signal.aborted) {
        stopped = true;
        break;
      }
      results.push({
        id: emoji.id,
        name: emoji.name,
        error: error instanceof Error ? error.message : "İndirilemedi",
      });
    }
    progress(results.length, emojis.length);
  }
  const pending = emojis
    .slice(results.length)
    .map((e) => ({ id: e.id, name: e.name }));
  const manifest = {
    format: "discordasistan-emoji-archive",
    version: 1,
    guild,
    created: new Date().toISOString(),
    requested: emojis.length,
    complete:
      !stopped &&
      results.length === emojis.length &&
      results.every((r) => r.file),
    results,
    pending,
  };
  files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2));
  return {
    bytes: zipSync(files, { level: 0 }),
    manifest,
    saved: results.filter((r) => r.file).length,
  };
}
export function downloadZip(bytes: Uint8Array, name: string) {
  return saveBlob(name, new Blob([new Uint8Array(bytes)], { type: "application/zip" }));
}
