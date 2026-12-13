import { readLinkedMessage } from "./content-tools.ts";
import type { DiscordClient } from "./discord.ts";
import { imageAttachments, imagePreviewUrl, type ImageAttachment, type IncidentMatch } from "./incident-cleanup.ts";
import { appFetch } from "./network.ts";
import { canonical } from "./snapshot-diff.ts";
import { emojiImageType } from "./emoji-file-import.ts";

export type SampleMatch = IncidentMatch & { similarity: "exact" | "similar" | "unverified" };
type Fingerprint = { digest: string; visual: bigint[] };
const minute = 60_000;
const maxAttachmentBytes = 8 * 1024 * 1024;

function unsignedAttachmentUrl(value: unknown) {
  const safe = imagePreviewUrl(value);
  if (!safe) return value;
  const url = new URL(safe);
  for (const key of ["ex", "is", "hm"]) url.searchParams.delete(key);
  return url.href;
}

export function sameIncidentAttachments(current: unknown, original: unknown) {
  const normalize = (value: unknown) => !Array.isArray(value) ? value : value.map(file => {
    if (!file || typeof file !== "object") return file;
    const copy = { ...file };
    if ("url" in copy) copy.url = unsignedAttachmentUrl(copy.url);
    if ("proxy_url" in copy) copy.proxy_url = unsignedAttachmentUrl(copy.proxy_url);
    return copy;
  });
  return canonical(normalize(current)) === canonical(normalize(original));
}

function localDateInput(time: number) {
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * minute).toISOString().slice(0, 16);
}

export async function loadIncidentSample(
  api: Pick<DiscordClient, "message" | "around">,
  actor: string,
  link: string,
  signal: AbortSignal,
  fingerprint = createIncidentFingerprinter(),
) {
  const { target, message } = await readLinkedMessage(api, link, signal);
  if (message.author.id !== actor) throw Error("Örnek mesaj bu hesaptan gönderilmemiş.");
  const images = imageAttachments(message);
  if (!images.length) throw Error("Örnek mesajda görsel eki bulunamadı.");
  const sentAt = Date.parse(message.timestamp);
  if (!Number.isFinite(sentAt)) throw Error("Örnek mesajın gönderim zamanı okunamadı.");
  const rounded = Math.floor(sentAt / minute) * minute;
  for (const [index, image] of images.entries()) {
    try {
      await fingerprint(image, signal);
    } catch (error) {
      signal.throwIfAborted();
      const name = typeof image.filename === "string" && image.filename ? image.filename : `#${index + 1}`;
      throw Error(`Örnek görsel okunamadı (${name}). ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return {
    source: { channel: target.channel, message, location: "Örnek mesaj" } satisfies IncidentMatch,
    from: localDateInput(rounded - 4 * minute),
    to: localDateInput(rounded + 11 * minute),
    fingerprint,
  };
}

async function visualHashes(bytes: ArrayBuffer, attachment: ImageAttachment): Promise<bigint[]> {
  if (typeof createImageBitmap !== "function" || !attachment.width || !attachment.height || attachment.width * attachment.height > 25_000_000)
    return [];
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(new Blob([bytes]), { resizeWidth: 256, resizeHeight: 256 });
    const canvas = document.createElement("canvas");
    canvas.width = 9;
    canvas.height = 8;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return [];
    return [0, 0.10, 0.20].map(inset => {
      const { width, height } = bitmap!;
      const sourceWidth = width * (1 - 2 * inset);
      const sourceHeight = height * (1 - 2 * inset);
      context.clearRect(0, 0, 9, 8);
      context.drawImage(bitmap!, width * inset, height * inset, sourceWidth, sourceHeight, 0, 0, 9, 8);
      const pixels = context.getImageData(0, 0, 9, 8).data;
      const luma = (index: number) => pixels[index] * 299 + pixels[index + 1] * 587 + pixels[index + 2] * 114;
      let hash = 0n;
      for (let row = 0; row < 8; row++) {
        for (let column = 0; column < 8; column++) {
          const index = (row * 9 + column) * 4;
          hash = (hash << 1n) | BigInt(luma(index) > luma(index + 4));
        }
      }
      return hash;
    });
  } catch {
    return [];
  } finally {
    bitmap?.close();
  }
}

async function fingerprintAttachment(attachment: ImageAttachment, signal: AbortSignal, fetchAttachment: typeof fetch): Promise<Fingerprint> {
  const url = imagePreviewUrl(attachment.url);
  if (!url || new URL(url).hostname !== "cdn.discordapp.com" || (attachment.size ?? 0) > maxAttachmentBytes)
    throw Error("Görsel eki indirilemedi veya 8 MB sınırını aşıyor.");
  const response = await fetchAttachment(url, { signal, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
  if (response.status !== 200) throw Error("Görsel eki Discord’dan okunamadı.");
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  if (!bytes.byteLength) throw Error("Discord boş bir görsel döndürdü.");
  if (bytes.byteLength > maxAttachmentBytes) throw Error("Görsel eki 8 MB sınırını aşıyor.");
  const contentType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (!contentType?.startsWith("image/")) {
    const invalidType = "Discord yanıtı bir görsel dosyası içermiyor.";
    if (contentType && contentType !== "application/octet-stream") throw Error(invalidType);
    try { emojiImageType(new Uint8Array(bytes)); } catch { throw Error(invalidType); }
  }
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const digest = Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, "0")).join("");
  const visual = await visualHashes(bytes, attachment);
  signal.throwIfAborted();
  return { digest, visual };
}

export function createIncidentFingerprinter(fetchAttachment: typeof fetch = appFetch) {
  const cache = new Map<string, Fingerprint>();
  return async (image: ImageAttachment, signal: AbortSignal) => {
    signal.throwIfAborted();
    if (typeof image.url !== "string") throw Error("Görsel eki Discord’dan okunamadı.");
    const cached = cache.get(image.url);
    if (cached) return cached;
    const fingerprint = await fingerprintAttachment(image, signal, fetchAttachment);
    cache.set(image.url, fingerprint);
    return fingerprint;
  };
}

function closeHash(a: bigint, b: bigint) {
  let difference = a ^ b;
  for (let bits = 0; difference && bits < 6; bits++) difference &= difference - 1n;
  return difference === 0n;
}

function sameVisualSet(sample: Fingerprint[], candidate: Fingerprint[]) {
  const assigned = new Map<number, number>();
  function assign(index: number, seen: Set<number>): boolean {
    const reference = sample[index];
    return candidate.some((item, match) => {
      if (seen.has(match)) return false;
      if (reference.digest !== item.digest && !reference.visual.some(a => item.visual.some(b => closeHash(a, b)))) return false;
      seen.add(match);
      const previous = assigned.get(match);
      if (previous !== undefined && !assign(previous, seen)) return false;
      assigned.set(match, index);
      return true;
    });
  }
  return sample.every((_, index) => assign(index, new Set()));
}

export async function matchIncidentSample(
  source: IncidentMatch,
  candidates: IncidentMatch[],
  range: { start: number; end: number },
  signal: AbortSignal,
  report: (location: string) => void,
  fingerprint = createIncidentFingerprinter(),
): Promise<SampleMatch[]> {
  const referenceImages = imageAttachments(source.message);
  async function readImages(images: ImageAttachment[]) {
    const values: Fingerprint[] = [];
    for (const image of images) {
      signal.throwIfAborted();
      values.push(await fingerprint(image, signal));
    }
    return values;
  }

  report(source.location);
  const reference = await readImages(referenceImages);
  const referenceDigests = reference.map(image => image.digest).sort();
  const matches: SampleMatch[] = [];
  const seen = new Set<string>();
  for (const row of candidates) {
    signal.throwIfAborted();
    const sentAt = Date.parse(row.message.timestamp);
    const images = imageAttachments(row.message);
    if (seen.has(row.message.id) || row.message.author.id !== source.message.author.id ||
        !Number.isFinite(sentAt) || sentAt < range.start || sentAt >= range.end || images.length !== reference.length) continue;
    seen.add(row.message.id);
    report(row.location);
    try {
      const files = await readImages(images);
      const digests = files.map(file => file.digest).sort();
      if (digests.every((digest, index) => digest === referenceDigests[index])) {
        const imagesOnly = (source.message.attachments as unknown[]).length === reference.length &&
          (row.message.attachments as unknown[]).length === images.length;
        matches.push({ ...row, similarity: imagesOnly || row.message.id === source.message.id ? "exact" : "similar" });
      } else if (sameVisualSet(reference, files)) {
        matches.push({ ...row, similarity: "similar" });
      }
    } catch {
      signal.throwIfAborted();
      matches.push({ ...row, similarity: "unverified" });
    }
  }
  return matches.sort((a, b) => Date.parse(b.message.timestamp) - Date.parse(a.message.timestamp));
}
