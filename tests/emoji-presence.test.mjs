import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import {
  buildEmojiArchive,
  emojiUrl,
  emojiFilename,
} from "../src/emoji-archive.ts";
import {
  emptyPresence,
  gamePresencePayload,
  parsePresence,
  presencePayload,
} from "../src/presence.ts";
test("Oyun etkinliği sabit bir başlangıç ve temiz bir Oynuyor yükü gönderir", () => {
  const first = gamePresencePayload(" 123456 ", " Oyunum ", 1770000000);
  assert.equal(first.applicationId, "123456");
  assert.equal(first.activity.name, "Oyunum");
  assert.equal(first.activity.activity_type, 0);
  assert.equal(first.activity.start_timestamp, 1770000000);
  assert.equal(first.activity.end_timestamp, 0);
  assert.equal(first.activity.elapsed, false);
  assert.deepEqual(first.activity.buttons, []);
  assert.deepEqual(gamePresencePayload("123456", "Oyunum", 1770000000), first);
  assert.throws(() => gamePresencePayload("invalid", "Oyunum", 1770000000));
  assert.throws(() => gamePresencePayload("123456", " ", 1770000000));
});
import { nativeFetch } from "../src/network.ts";
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2]);
const gif = new Uint8Array([71, 73, 70, 56, 57, 97, 1, 2]);
const guild = { id: "100", name: "test" };
test("PNG ve animasyonlu GIF ZIP içinde kayıpsız ve raporla saklanır", async () => {
  const calls = [];
  const result = await buildEmojiArchive(
    [
      { id: "1", name: "../../aynı" },
      { id: "2", name: "../../aynı", animated: true },
    ],
    guild,
    new AbortController().signal,
    async (url, init) => {
      calls.push({ url, init });
      return new Response(url.endsWith(".gif") ? gif : png);
    },
  );
  assert.equal(result.manifest.complete, true);
  assert.equal(result.saved, 2);
  const files = unzipSync(result.bytes);
  assert.deepEqual(files[emojiFilename({ id: "1", name: "../../aynı" })], png);
  assert.deepEqual(
    files[emojiFilename({ id: "2", name: "../../aynı", animated: true })],
    gif,
  );
  assert.equal(JSON.parse(strFromU8(files["manifest.json"])).requested, 2);
  assert.ok(
    calls.every(
      (c) =>
        c.init.credentials === "omit" &&
        !c.init.headers &&
        c.init.redirect === "error",
    ),
  );
});
test("Hatalı medya arşivi eksik işaretler, HTTP yanıtı dosya diye kaydedilmez", async () => {
  const result = await buildEmojiArchive(
    [
      { id: "1", name: "ok" },
      { id: "2", name: "bad" },
    ],
    guild,
    new AbortController().signal,
    async (url) => new Response(url.includes("/1.") ? png : "HTML hata"),
  );
  assert.equal(result.saved, 1);
  assert.equal(result.manifest.complete, false);
  assert.match(result.manifest.results[1].error, /PNG/);
});
test("Durdurma yeni indirmeleri keser ve tamamlanan medyayı korur", async () => {
  const controller = new AbortController();
  let calls = 0;
  const result = await buildEmojiArchive(
    [
      { id: "1", name: "one" },
      { id: "2", name: "two" },
    ],
    guild,
    controller.signal,
    async () => {
      calls++;
      return new Response(png);
    },
    () => controller.abort(),
  );
  assert.equal(calls, 1);
  assert.equal(result.saved, 1);
  assert.equal(result.manifest.complete, false);
});
test("Kimlik ve yinelenen emoji kontrolü ağ isteğinden önce yapılır", async () => {
  assert.throws(() => emojiUrl({ id: "../secret", name: "bad" }));
  let calls = 0;
  await assert.rejects(
    buildEmojiArchive(
      [
        { id: "1", name: "a" },
        { id: "1", name: "b" },
      ],
      guild,
      new AbortController().signal,
      async () => {
        calls++;
        return new Response(png);
      },
    ),
    /Tekrarlanan/,
  );
  assert.equal(calls, 0);
});
test("Rust köprüsü ikili medya baytlarını dönüştürmeden korur", async () => {
  const response = await nativeFetch(
    "https://cdn.discordapp.com/emojis/1.png",
    {},
    async () => ({
      status: 200,
      headers: { "content-type": "image/png" },
      body: [...png],
    }),
  );
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), png);
});
test("Presence şablonu sadece taslak alanlarını taşır, iki boş düğmeyi yayınlamaz", () => {
  const draft = { ...structuredClone(emptyPresence), applicationId: "123" };
  const loaded = parsePresence(
    JSON.stringify({ format: "discordasistan-presence", version: 1, draft }),
  );
  assert.deepEqual(loaded, draft);
  const payload = presencePayload(loaded);
  assert.equal(payload.applicationId, "123");
  assert.deepEqual(payload.activity.buttons, []);
  assert.equal("applicationId" in payload.activity, false);
});
test("Presence düğmelerinde geçersiz adres ve eksik başlık engellenir", () => {
  for (const button of [
    { label: "link", url: "javascript:alert(1)" },
    { label: "", url: "https://example.com" },
    { label: "link", url: "https://user:pass@example.com" },
  ]) {
    assert.throws(() =>
      presencePayload({
        ...structuredClone(emptyPresence),
        applicationId: "123",
        buttons: [button],
      }),
    );
  }
  assert.throws(() =>
    parsePresence(
      JSON.stringify({
        format: "discordasistan-presence",
        version: 1,
        draft: { ...emptyPresence, buttons: [{ label: 4, url: "bad" }] },
      }),
    ),
  );
});
