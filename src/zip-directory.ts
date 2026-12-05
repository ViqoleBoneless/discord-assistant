import { strFromU8 } from "fflate";
type Entry = { name: string; size: number; crc: number };
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc(bytes: Uint8Array) {
  let n = 0xffffffff;
  for (const b of bytes) n = crcTable[(n ^ b) & 255] ^ (n >>> 8);
  return (n ^ 0xffffffff) >>> 0;
}
export function directory(bytes: Uint8Array): Entry[] {
  if (bytes.length > 256 * 1024 * 1024 || bytes.length < 22)
    throw Error("ZIP boyutu geçersiz (en fazla 256 MB).");
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 65557); p--)
    if (
      v.getUint32(p, true) === 0x06054b50 &&
      p + 22 + v.getUint16(p + 20, true) === bytes.length
    ) {
      end = p;
      break;
    }
  if (
    end < 0 ||
    v.getUint16(end + 4, true) ||
    v.getUint16(end + 6, true) ||
    v.getUint16(end + 8, true) !== v.getUint16(end + 10, true)
  )
    throw Error("Tek parçalı ZIP bekleniyor.");
  const count = v.getUint16(end + 10, true),
    length = v.getUint32(end + 12, true),
    start = v.getUint32(end + 16, true);
  if (count > 20000 || count === 65535 || start + length !== end)
    throw Error("ZIP dizini veya dosya sayısı geçersiz.");
  const entries: Entry[] = [],
    seen = new Set<string>();
  let p = start,
    total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > end || v.getUint32(p, true) !== 0x02014b50)
      throw Error("ZIP dizini bozuk.");
    const flags = v.getUint16(p + 8, true),
      method = v.getUint16(p + 10, true),
      size = v.getUint32(p + 24, true),
      nameLength = v.getUint16(p + 28, true),
      extra = v.getUint16(p + 30, true),
      comment = v.getUint16(p + 32, true);
    if (
      flags & 1 ||
      ![0, 8].includes(method) ||
      size === 0xffffffff ||
      p + 46 + nameLength + extra + comment > end
    )
      throw Error("Desteklenmeyen ZIP kaydı.");
    const name = strFromU8(bytes.subarray(p + 46, p + 46 + nameLength));
    if (
      !name ||
      name.startsWith("/") ||
      name.includes("\\") ||
      name.includes(":") ||
      name.includes("\0") ||
      name.split("/").some((s) => s === ".." || s === ".") ||
      seen.has(name) ||
      ["__proto__", "constructor", "prototype"].includes(name)
    )
      throw Error("Geçersiz veya yinelenen ZIP yolu.");
    seen.add(name);
    total += size;
    if (total > 256 * 1024 * 1024)
      throw Error("Açılmış ZIP 256 MB sınırını aşıyor.");
    entries.push({ name, size, crc: v.getUint32(p + 16, true) });
    p += 46 + nameLength + extra + comment;
  }
  if (p !== end) throw Error("ZIP dizini tutarsız.");
  return entries;
}
