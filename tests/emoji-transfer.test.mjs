import test from "node:test";
import assert from "node:assert/strict";
import { makeEmojiPlan, transferEmojis } from "../src/emoji-transfer.ts";
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1]);
const plan = () =>
  makeEmojiPlan("1", "2", "3", "Target", [
    { id: "4", name: "hello" },
    { id: "5", name: "wave" },
  ]);
test("Mevcut emoji korunur, yeni emoji makbuzu kaydedilir ve durdurma sonraki POST'u keser", async () => {
  const stop = new AbortController(),
    records = [];
  let creates = 0;
  const result = await transferEmojis(
    plan(),
    "1",
    {
      get: async () => [{ id: "10", name: "hello" }],
      createEmoji: async (g, name, image) => {
        creates++;
        assert.match(image, /^data:image\/png;base64,/);
        stop.abort();
        return { id: "11", name };
      },
    },
    async () => new Response(png),
    stop.signal,
    (p) => records.push(p),
  );
  assert.equal(creates, 1);
  assert.deepEqual(result.created, { 4: "10", 5: "11" });
  assert.ok(records.some((r) => r.pending === "5"));
});
test("Belirsiz oluşturma kayıtlı kalır ve tekrar gönderilmez", async () => {
  let disk,
    calls = 0;
  const api = {
    get: async () => [],
    createEmoji: async () => {
      calls++;
      throw Error("Belirsiz");
    },
  };
  await assert.rejects(
    transferEmojis(
      plan(),
      "1",
      api,
      async () => new Response(png),
      new AbortController().signal,
      (p) => (disk = p),
    ),
    /Belirsiz/,
  );
  assert.equal(disk.pending, "4");
  await assert.rejects(
    transferEmojis(
      disk,
      "1",
      api,
      fetch,
      new AbortController().signal,
      () => {},
    ),
    /belirsiz/,
  );
  assert.equal(calls, 1);
});
test("Kayıt yazılamıyorsa oluşturma başlamaz, yanlış hesap hedefe yazmaz", async () => {
  let writes = 0;
  const api = {
    get: async () => [],
    createEmoji: async () => {
      writes++;
      return { id: "11", name: "hello" };
    },
  };
  await assert.rejects(
    transferEmojis(
      plan(),
      "1",
      api,
      fetch,
      new AbortController().signal,
      () => {
        throw Error("Disk");
      },
    ),
    /Disk/,
  );
  assert.equal(writes, 0);
  await assert.rejects(
    transferEmojis(
      plan(),
      "99",
      api,
      fetch,
      new AbortController().signal,
      () => {},
    ),
    /başka hesaba/,
  );
  assert.equal(writes, 0);
});
