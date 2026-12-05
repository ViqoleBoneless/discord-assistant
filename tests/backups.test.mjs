import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import {
  makeBackup,
  advancePage,
  runBackup,
  attachmentUrl,
  backupComplete,
} from "../src/backups.ts";
import { exportBackup } from "../src/backup-export.ts";
const message = (id) => ({
  id: String(id),
  content: "mesaj " + id,
  timestamp: "2026-11-04T10:00:00Z",
  author: { id: "2", username: "deneme" },
  attachments: [],
});
function memory(job) {
  let current = structuredClone(job);
  const pages = [],
    assets = [];
  const store = {
    async get() {
      return structuredClone(current);
    },
    async update(next) {
      assert.equal(next.revision, current.revision);
      current = { ...structuredClone(next), revision: next.revision + 1 };
      return structuredClone(current);
    },
    async commitPage(next, channel, rows) {
      assert.equal(next.revision, current.revision);
      const update = advancePage(next, channel, rows);
      current = update.job;
      pages.push(update.page);
      assets.push(...update.assets);
      return structuredClone(current);
    },
    async assets() {
      return structuredClone(assets);
    },
    async commitAsset(next, asset) {
      assert.equal(next.revision, current.revision);
      const i = assets.findIndex((a) => a.key === asset.key);
      assert.ok(i >= 0);
      assets[i] = asset;
      current = {
        ...next,
        revision: next.revision + 1,
        assetBytes: next.assetBytes + (asset.data?.size || 0),
      };
      return structuredClone(current);
    },
    pages,
  };
  return store;
}
const job = () =>
  makeBackup(
    "2",
    { id: "3", name: "Topluluk" },
    [
      { id: "4", name: "genel" },
      { id: "5", name: "duyuru" },
    ],
    true,
  );
const noWait = async () => {};
test("1.000 üzeri geçmiş iki kanalda sayfalanır; durdurma ve tekrar açılış kimlik çoğaltmaz", async () => {
  const source = Array.from({ length: 1201 }, (_, i) => message(2000 - i));
  const store = memory(job());
  const stop = new AbortController();
  let calls = 0;
  const api = {
    messages: async (channel, before) => {
      calls++;
      return channel === "4"
        ? source.filter((m) => BigInt(m.id) < BigInt(before)).slice(0, 100)
        : [];
    },
    message: async () => null,
  };
  const first = await runBackup(
    (await store.get()).id,
    "2",
    store,
    api,
    fetch,
    stop.signal,
    () => stop.abort(),
    noWait,
  );
  assert.equal(first.channels[0].messages, 100);
  assert.equal(calls, 1);
  const result = await runBackup(
    first.id,
    "2",
    store,
    api,
    fetch,
    new AbortController().signal,
    () => {},
    noWait,
  );
  assert.equal(result.channels[0].messages, 1201);
  assert.equal(result.channels[1].messages, 0);
  const ids = store.pages.flatMap((p) => p.messages.map((m) => m.id));
  assert.equal(new Set(ids).size, 1201);
  assert.equal(backupComplete(result, []), true);
  const before = calls;
  await runBackup(
    result.id,
    "2",
    store,
    api,
    fetch,
    new AbortController().signal,
    () => {},
    noWait,
  );
  assert.equal(calls, before);
});
test("Yanlış hesap ve ilerlemeyen sayfa kaydı ilerletemez", async () => {
  const j = job(),
    store = memory(j);
  let reads = 0;
  await assert.rejects(
    runBackup(
      j.id,
      "99",
      store,
      {
        messages: async () => {
          reads++;
          return [];
        },
      },
      fetch,
      new AbortController().signal,
      () => {},
      noWait,
    ),
    /başlatıldığı hesap/,
  );
  assert.equal(reads, 0);
  assert.throws(() => advancePage(j, "4", [message(j.upper)]), /ilerlemiyor/);
  assert.throws(
    () => advancePage(j, "4", [message("10"), message("10")]),
    /ilerlemiyor/,
  );
  assert.equal((await store.get()).revision, 0);
});
test("Sayfa kaydı başarısızsa sonraki sayfaya geçilmez; tekrar aynı imleçle başlar", async () => {
  const j = job(),
    store = memory(j),
    saved = store.commitPage;
  let cursor;
  store.commitPage = async () => {
    throw Error("disk dolu");
  };
  const api = {
    messages: async (c, before) => {
      cursor = before;
      return [message("10")];
    },
  };
  await assert.rejects(
    runBackup(
      j.id,
      "2",
      store,
      api,
      fetch,
      new AbortController().signal,
      () => {},
      noWait,
    ),
    /disk dolu/,
  );
  assert.equal((await store.get()).channels[0].cursor, j.upper);
  store.commitPage = saved;
  await runBackup(
    j.id,
    "2",
    store,
    api,
    fetch,
    new AbortController().signal,
    () => {},
    noWait,
  );
  assert.equal(cursor, j.upper);
});
test("Süresi dolan ek bağlantısı mesajdan yenilenir, CDN'ye anahtar gönderilmez", async () => {
  const j = makeBackup(
      "2",
      { id: "3", name: "G" },
      [{ id: "4", name: "kanal" }],
      true,
    ),
    store = memory(j);
  const row = {
    ...message("10"),
    attachments: [
      {
        id: "6",
        filename: "../dosya.txt",
        size: 3,
        url: "https://cdn.discordapp.com/attachments/4/6/file.txt?ex=a&is=b&hm=c",
      },
    ],
  };
  let reads = 0,
    downloads = 0;
  const api = {
    messages: async () => [row],
    message: async () => {
      reads++;
      return {
        ...row,
        attachments: [
          {
            ...row.attachments[0],
            url: "https://cdn.discordapp.com/attachments/4/6/file.txt?ex=d&is=e&hm=f",
          },
        ],
      };
    },
  };
  const result = await runBackup(
    j.id,
    "2",
    store,
    api,
    async (url, init) => {
      downloads++;
      assert.equal(init.credentials, "omit");
      assert.equal(init.headers, undefined);
      return downloads === 1
        ? new Response("", { status: 403 })
        : new Response("abc");
    },
    new AbortController().signal,
    () => {},
    noWait,
  );
  assert.equal(downloads, 2);
  assert.equal(reads, 1);
  assert.equal(result.assetBytes, 3);
  const assets = await store.assets(j.id);
  assert.equal(assets[0].status, "saved");
  assert.equal(assets[0].key.includes(".."), false);
  assert.equal(await assets[0].data.text(), "abc");
});
test("İzin veya medya hataları tam yedek sayılmaz; ZIP çevrimdışı ve kaçışlanmış içerik sunar", async () => {
  const j = makeBackup(
      "2",
      { id: "3", name: "<script>bad</script>" },
      [
        { id: "4", name: "kanal" },
        { id: "5", name: "kapalı" },
      ],
      true,
    ),
    store = memory(j);
  const row = {
    ...message("10"),
    content: '<img src=x onerror="bad()">',
    attachments: [
      {
        id: "6",
        filename: "f.txt",
        size: 3,
        url: "https://cdn.discordapp.com/attachments/4/6/f.txt",
      },
    ],
  };
  const api = {
    messages: async (channel) => {
      if (channel === "5") {
        const err = new Error("İzin yok");
        err.status = 403;
        throw err;
      }
      return [row];
    },
    message: async () => null,
  };
  const result = await runBackup(
    j.id,
    "2",
    store,
    api,
    async () => new Response("", { status: 500 }),
    new AbortController().signal,
    () => {},
    noWait,
  );
  const assets = await store.assets(j.id);
  assert.equal(backupComplete(result, assets), false);
  const output = await exportBackup(result, store.pages, assets);
  assert.equal(output.complete, false);
  const files = unzipSync(output.bytes);
  assert.match(strFromU8(files["index.html"]), /Eksik yedek/);
  const messageData = strFromU8(files["viewer/data/4/page-00001.js"]);
  assert.ok(messageData.includes("&lt;img"));
  assert.ok(!messageData.includes("<img src=x"));
  assert.equal(
    JSON.parse(strFromU8(files["messages/4/page-00001.json"]))[0].content,
    row.content,
  );
  await assert.rejects(exportBackup(result, [], assets), /eşleşmiyor/);
});
test("CDN adresi ve imza sınırları başka kaynağa geçişi engeller", () => {
  for (const value of [
    "http://cdn.discordapp.com/attachments/4/6/f",
    "https://cdn.discordapp.com.evil.test/attachments/4/6/f",
    "https://cdn.discordapp.com/attachments/4/6/f?ex=a&is=b&hm=c&hm=d",
    "https://cdn.discordapp.com/attachments/4/6/f?other=1",
    "https://user@cdn.discordapp.com/attachments/4/6/f",
  ]) {
    assert.throws(() => attachmentUrl(value));
  }
});
