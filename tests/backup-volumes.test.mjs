import test from "node:test";
import assert from "node:assert/strict";
import { makeBackup, advancePage, runBackup } from "../src/backups.ts";
import {
  prepareVolumes,
  readVolume,
  exportVolume,
} from "../src/backup-volumes.ts";
import { importBackupZip } from "../src/backup-import.ts";
const message = (id, content = "mesaj") => ({
  id: String(id),
  content,
  timestamp: "2026-11-05T10:00:00Z",
  author: { id: "2", username: "deneme" },
  attachments: [],
});
function fixture(
  rows = Array.from({ length: 205 }, (_, i) => message(1000 - i)),
) {
  let job = makeBackup(
    "2",
    { id: "3", name: "Kaynak" },
    [{ id: "4", name: "genel" }],
    true,
  );
  job.large = true;
  const pages = [],
    assets = [];
  for (let i = 0; i < rows.length; i += 100) {
    const step = advancePage(job, "4", rows.slice(i, i + 100));
    job = step.job;
    pages.push(step.page);
    assets.push(
      ...step.assets.map((a) => ({
        ...a,
        status: "saved",
        data: new Blob([new Uint8Array(a.size)]),
      })),
    );
  }
  if (rows.length % 100 === 0) {
    const step = advancePage(job, "4", []);
    job = step.job;
    pages.push(step.page);
  }
  job.phase = "done";
  job.assetBytes = assets.reduce((n, a) => n + a.size, 0);
  const store = {
    get: async () => structuredClone(job),
    async *iteratePages(_id, start) {
      for (const p of pages) {
        if (
          !start ||
          p.channel > start[0] ||
          (p.channel === start[0] && p.index >= start[1])
        )
          yield structuredClone(p);
      }
    },
    pageAssets: async (_id, keys) =>
      keys.map((k) => assets.find((a) => a.key === k)),
  };
  return {
    get job() {
      return job;
    },
    set job(v) {
      job = v;
    },
    pages,
    assets,
    store,
  };
}
test("Ciltler tek bir sayfa içinde bölünür; bütün mesajlar bir kez korunur ve her ZIP yeniden içe aktarılır", async () => {
  const f = fixture(),
    plan = await prepareVolumes(f.job, f.store, undefined, () => {}, {
      text: 3500,
      assets: 64 * 1024 * 1024,
      files: 8000,
    });
  assert.ok(plan.parts.length > 2);
  const ids = [],
    keys = [];
  for (const p of plan.parts) {
    const snapshot = await readVolume(f.job, plan, p.index, f.store);
    ids.push(...snapshot.pages.flatMap((p) => p.messages.map((m) => m.id)));
    keys.push(snapshot.job.id);
    const zip = await exportVolume(f.job, plan, p.index, f.store);
    const imported = importBackupZip(zip.bytes);
    assert.equal(imported.job.volume.index, p.index);
    assert.equal(imported.job.volume.source, f.job.id);
    assert.equal(imported.job.imported, true);
    assert.equal(imported.job.channels[0].messages, p.messages);
    const again = await readVolume(f.job, plan, p.index, f.store);
    assert.equal(again.job.id, snapshot.job.id);
  }
  assert.equal(ids.length, 205);
  assert.equal(new Set(ids).size, 205);
  assert.equal(new Set(keys).size, plan.parts.length);
  assert.equal(f.job.channels[0].messages, 205);
});
test("Ekler mesajlarıyla aynı cilde gider; ikili veri ZIP gidiş/dönüşünde korunur", async () => {
  const rows = [message(30), message(29)];
  for (let i = 0; i < 2; i++)
    rows[i].attachments = [
      {
        id: String(60 + i),
        filename: "test.bin",
        size: 32,
        url:
          "https://cdn.discordapp.com/attachments/4/" + (60 + i) + "/test.bin",
      },
    ];
  const f = fixture(rows),
    plan = await prepareVolumes(f.job, f.store, undefined, () => {}, {
      text: 8192,
      assets: 40,
      files: 8000,
    });
  assert.equal(plan.parts.length, 2);
  for (const p of plan.parts) {
    const zip = await exportVolume(f.job, plan, p.index, f.store);
    const a = importBackupZip(zip.bytes);
    assert.equal(a.assets.length, 1);
    assert.equal(a.assets[0].data.size, 32);
    assert.equal(a.assets[0].message, a.pages[0].messages[0].id);
  }
});
test("Değişen kayıt, eksik sayfa ve iptal hiçbir cilt döndürmez", async () => {
  const f = fixture(),
    plan = await prepareVolumes(f.job, f.store);
  f.job = { ...f.job, revision: f.job.revision + 1 };
  await assert.rejects(readVolume(f.job, plan, 1, f.store), /ait değil/);
  const broken = fixture();
  broken.pages.pop();
  await assert.rejects(prepareVolumes(broken.job, broken.store), /eşleşmiyor/);
  const c = new AbortController();
  c.abort();
  await assert.rejects(prepareVolumes(f.job, f.store, c.signal), {
    name: "AbortError",
  });
});
test("Boş yedek ve tam 100 mesajlık cilt geçerli çevrimdışı ZIP oluşturur", async () => {
  for (const rows of [
    [],
    Array.from({ length: 100 }, (_, i) => message(300 - i)),
  ]) {
    const f = fixture(rows),
      plan = await prepareVolumes(f.job, f.store),
      zip = await exportVolume(f.job, plan, 1, f.store),
      archive = importBackupZip(zip.bytes);
    assert.equal(archive.job.channels[0].messages, rows.length);
    assert.equal(archive.job.channels[0].status, "done");
  }
});
test("Eksik kaynak kapsamı ciltte ve geri yüklemede eksik kalır; kanal hata bilgisi korunur", async () => {
  const f = fixture([message(30)]);
  f.job = {
    ...f.job,
    channels: [{ ...f.job.channels[0], status: "error", error: "Erişim yok" }],
  };
  const plan = await prepareVolumes(f.job, f.store);
  assert.equal(plan.sourceComplete, false);
  const output = await exportVolume(f.job, plan, 1, f.store);
  assert.equal(output.complete, false);
  const archive = importBackupZip(output.bytes);
  assert.equal(archive.job.volume.sourceComplete, false);
  assert.match(archive.job.volume.sourceIssues.join(" "), /Erişim yok/);
});
test("Büyük mod 64 MB eşiğinden sonra sayfayı ilerletir, standart mod kayıt bırakmadan durur", () => {
  const f = fixture([message(10)]),
    job = {
      ...f.job,
      phase: "messages",
      textBytes: 64 * 1024 * 1024,
      channels: [{ ...f.job.channels[0], status: "pending" }],
    };
  assert.ok(
    advancePage(job, "4", [message(9)]).job.textBytes > 64 * 1024 * 1024,
  );
  assert.throws(
    () => advancePage({ ...job, large: false }, "4", [message(9)]),
    /64 MB/,
  );
  assert.equal(job.channels[0].cursor, "10");
});
test("Büyük mod ek indirmesini 64 MB toplamdan sonra da saklar ve akışlı listeyi kullanır", async () => {
  const f = fixture([message(10)]);
  let j = { ...f.job, phase: "attachments", assetBytes: 64 * 1024 * 1024 },
    commits = 0;
  const asset = {
    job: j.id,
    key: "attachments/4/60_test.bin",
    id: "60",
    name: "test.bin",
    size: 3,
    url: "https://cdn.discordapp.com/attachments/4/60/test.bin",
    message: "10",
    channel: "4",
    status: "pending",
  };
  const store = {
    get: async () => j,
    update: async (n) => (j = { ...n, revision: n.revision + 1 }),
    assets: async () => {
      throw Error("Full asset list must not be read");
    },
    async *iterateAssets() {
      yield asset;
    },
    commitAsset: async (n, a) => {
      commits++;
      assert.equal(a.status, "saved");
      return (j = {
        ...n,
        revision: n.revision + 1,
        assetBytes: n.assetBytes + a.data.size,
      });
    },
  };
  const result = await runBackup(
    j.id,
    "2",
    store,
    { message: async () => null },
    async () => new Response(new Uint8Array([1, 2, 3])),
    new AbortController().signal,
    () => {},
    async () => {},
  );
  assert.equal(commits, 1);
  assert.equal(result.assetBytes, 64 * 1024 * 1024 + 3);
  assert.equal(result.phase, "done");
});
