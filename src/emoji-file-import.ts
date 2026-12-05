import { unzipSync, strFromU8 } from "fflate";
import { directory, crc } from "./zip-directory.ts";
import type { ArchiveEmoji } from "./emoji-archive.ts";
export type LocalEmoji = ArchiveEmoji & {filename: string; bytes: Uint8Array; mime: string};
const supported = /\.(png|gif|jpe?g|webp|avif)$/i;
export function emojiImageType(bytes: Uint8Array): string {
  const has = (values: number[], offset = 0) => values.every((v, i) => bytes[offset + i] === v);
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (has([137,80,78,71,13,10,26,10])) return "image/png";
  if (["GIF87a","GIF89a"].includes(ascii(0,6))) return "image/gif";
  if (has([255,216,255])) return "image/jpeg";
  if (ascii(0,4) === "RIFF" && ascii(8,12) === "WEBP") return "image/webp";
  if (ascii(4,8) === "ftyp" && /avif|avis/.test(ascii(8,Math.min(bytes.length,32)))) return "image/avif";
  throw Error("Desteklenen bir emoji görseli değil.");
}
export async function readEmojiFiles(files: File[]) {
  if (!files.length || files.length > 500) throw Error("1–500 dosya seç.");
  if (files.reduce((sum, f) => sum + f.size, 0) > 32 * 1024 * 1024) throw Error("Seçilen dosyalar toplam 32 MB sınırını aşıyor.");
  const raw: {filename: string; bytes: Uint8Array; name?: string}[] = [];
  const ignored: string[] = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const entries = directory(bytes);
      const candidates = entries.filter(e => supported.test(e.name) && !e.name.startsWith("__MACOSX/") && !e.name.split("/").at(-1)?.startsWith("._"));
      if (raw.length + candidates.length > 500) throw Error("Bir seferde en fazla 500 emoji içe aktarılabilir.");
      const accepted = candidates.filter(e => {if (!e.size || e.size > 256 * 1024) {ignored.push(e.name + ": 256 KB sınırını aşıyor veya boş."); return false;}return true;});
      if (accepted.reduce((sum,e)=>sum+e.size,0) + raw.reduce((sum,e)=>sum+e.bytes.length,0) > 32 * 1024 * 1024) throw Error("Açılmış emojiler 32 MB sınırını aşıyor.");
      const manifest = entries.find(e=>e.name==="manifest.json" && e.size <= 1024 * 1024);
      const wanted = new Set(accepted.map(e=>e.name));
      const extracted = unzipSync(bytes,{filter: entry=>wanted.has(entry.name) || !!manifest && entry.name==="manifest.json"});
      const names = new Map<string,string>();
      if (manifest && extracted[manifest.name]?.length === manifest.size && crc(extracted[manifest.name]) === manifest.crc) {
        try {const meta=JSON.parse(strFromU8(extracted[manifest.name]));if(meta.format==="discordasistan-emoji-archive" && Array.isArray(meta.results))for(const row of meta.results)if(typeof row.file==="string" && typeof row.name==="string")names.set(row.file,row.name);} catch { /* Generic ZIPs do not require a manifest. */ }
      }
      for (const entry of accepted) {
        const image=extracted[entry.name];
        if (!image || image.length !== entry.size || crc(image)!==entry.crc) throw Error("ZIP bütünlük kontrolü başarısız: " + entry.name);
        raw.push({filename:entry.name,bytes:image,name:names.get(entry.name)});
      }
    } else if (supported.test(file.name)) {
      if (!file.size || file.size > 256 * 1024) {ignored.push(file.name + ": 256 KB sınırını aşıyor veya boş.");continue;}
      raw.push({filename:file.name,bytes:new Uint8Array(await file.arrayBuffer())});
    } else ignored.push(file.name + ": desteklenmeyen dosya.");
  }
  const items: LocalEmoji[] = [], used = new Set<string>(), hashes: string[] = [];
  for (const file of raw) {
    let mime: string;
    try {mime=emojiImageType(file.bytes);} catch {ignored.push(file.filename + ": geçersiz görsel.");continue;}
    const original = file.name || file.filename.split(/[\\/]/).at(-1)!.replace(/\.[^.]+$/, "");
    const base = original.normalize("NFKD").replace(/[^A-Za-z0-9_]/g,"_").slice(0,32);
    let name = base.length >= 2 ? base : "emoji_" + (items.length + 1);
    for (let n=2; used.has(name.toLowerCase()); n++) {const suffix="_"+n;name=base.slice(0,32-suffix.length)+suffix;}
    used.add(name.toLowerCase());
    const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new Uint8Array(file.bytes)));
    hashes.push(name + ":" + Array.from(digest,b=>b.toString(16).padStart(2,"0")).join(""));
    items.push({id:String(items.length+1),name,animated:mime==="image/gif",filename:file.filename,bytes:file.bytes,mime});
  }
  if (!items.length) throw Error("Seçilen dosyalarda geçerli PNG, GIF, JPEG, WebP veya AVIF emojisi bulunamadı. " + ignored.slice(0,3).join(" "));
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(hashes.join("\n"))));
  const source=(BigInt("0x"+Array.from(digest.subarray(0,8),b=>b.toString(16).padStart(2,"0")).join("")) || 1n).toString();
  return {items,ignored,source};
}
