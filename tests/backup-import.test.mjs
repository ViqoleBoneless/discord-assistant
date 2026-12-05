import test from "node:test";
import assert from "node:assert/strict";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { makeBackup, advancePage } from "../src/backups.ts";
import { exportBackup } from "../src/backup-export.ts";
import { importBackupZip } from "../src/backup-import.ts";
import { previewMediaUrl } from "../src/preview-media.ts";
async function fixture() {
  const job = makeBackup(
    "1",
    { id: "2", name: "<Topluluk>" },
    [{ id: "3", name: "genel" }],
    true,
  );
  const row = {
    id: "4",
    content: "<script>metin</script>",
    timestamp: "2026-11-04T10:00:00Z",
    author: { id: "1", username: "test" },
    attachments: [
      {
        id: "5",
        filename: "../dosya.txt",
        url: "https://cdn.discordapp.com/attachments/3/5/f.txt",
        size: 3,
      },
    ],
  };
  const next = advancePage(job, "3", [row]);
  next.job.phase = "done";
  next.job.assetBytes = 3;
  const assets = next.assets.map((a) => ({
    ...a,
    status: "saved",
    data: new Blob(["abc"]),
  }));
  return (await exportBackup(next.job, [next.page], assets)).bytes;
}
function edit(bytes, fn) {
  const files = unzipSync(bytes);
  const manifest = JSON.parse(strFromU8(files["manifest.json"]));
  fn(manifest, files);
  files["manifest.json"] = strToU8(JSON.stringify(manifest));
  return zipSync(files);
}
test("Studio ZIP özgün mesaj ve ekleriyle geri gelir, içe aktarılan kopya salt okunur", async () => {
  const bytes = await fixture(),
    result = importBackupZip(bytes);
  assert.equal(result.job.imported, true);
  assert.equal(result.job.textBytes > 0, true);
  assert.equal(result.pages[0].messages[0].content, "<script>metin</script>");
  assert.equal(await result.assets[0].data.text(), "abc");
  const second = importBackupZip(
    (await exportBackup(result.job, result.pages, result.assets)).bytes,
  );
  assert.equal(second.job.id, result.job.id);
});
test("Eksik veya değiştirilmiş sayfa/sayaç/dosya içe aktarılmaz", async () => {
  const bytes = await fixture();
  for (const mutate of [
    (m, f) => delete f["messages/3/page-00001.json"],
    (m) => m.job.channels[0].messages++,
    (m) => (m.job.channels[0].cursor = "999"),
    (m) => m.pages.push({ ...m.pages[0] }),
    (m) => (m.assets[0].size = 4),
    (m, f) => delete f[m.assets[0].key],
    (m) => (m.assets[0].key = "../escape.txt"),
    (m) => (m.job.actor = "../bad"),
    (m,f) => {const name="messages/3/page-00001.json";const rows=JSON.parse(strFromU8(f[name]));rows[0].author.global_name={bad:true};f[name]=strToU8(JSON.stringify(rows));},
  ])
    assert.throws(() => importBackupZip(edit(bytes, mutate)));
});
test("ZIP yol geçişi, CRC bozulması ve açılmış boyut sınırı reddedilir", async () => {
  const bytes = await fixture();
  assert.throws(
    () => importBackupZip(zipSync({ "../bad": strToU8("x") })),
    /ZIP yolu/,
  );
  const corrupt = new Uint8Array(bytes);
  const view = new DataView(corrupt.buffer);
  let central = -1;
  for (let i = 0; i < bytes.length - 46; i++)
    if (view.getUint32(i, true) === 0x02014b50) {
      central = i;
      break;
    }
  // Corrupt the manifest CRC in its central record.
  for (let i = central; i < bytes.length - 46;) {
    if (view.getUint32(i, true) !== 0x02014b50) break;
    const len = view.getUint16(i + 28, true),
      name = strFromU8(bytes.subarray(i + 46, i + 46 + len));
    if (name === "manifest.json") {
      view.setUint32(i + 16, 123, true);
      break;
    }
    i += 46 + len + view.getUint16(i + 30, true) + view.getUint16(i + 32, true);
  }
  assert.throws(() => importBackupZip(corrupt), /bütünlük/);
  const bomb = new Uint8Array(bytes),
    b = new DataView(bomb.buffer);
  b.setUint32(central + 24, 300 * 1024 * 1024, true);
  assert.throws(() => importBackupZip(bomb), /256 MB/);
});
test("Önizleme URL'si yalnız genel HTTPS kaynaklarını kabul eder", () => {
  assert.equal(
    previewMediaUrl("https://images.example.com/a.png"),
    "https://images.example.com/a.png",
  );
  for (const url of [
    "http://example.com/a",
    "data:image/png;base64,a",
    "https://127.0.0.1/a",
    "https://[::1]/a",
    "https://name:pass@example.com/a",
    "https://a.local/a",
    "https://localhost/a",
  ])
    assert.throws(() => previewMediaUrl(url));
});
