import test from "node:test";
import assert from "node:assert/strict";
import { matches, filterError, purge } from "../src/purge.ts";
import { DiscordClient } from "../src/discord.ts";
const msg = (id, part = {}) => ({
  id,
  content: "Merhaba dünya",
  pinned: false,
  timestamp: "2026-11-04T12:00:00Z",
  author: { id: "123", username: "DemoMember" },
  ...part,
});
const filters = {
  author: "123",
  keyword: "",
  from: "",
  to: "",
  kind: "all",
  includePinned: false,
};
test("Filtreler tarih, gönderen, sabitleme ve içerik türünü kapsar", () => {
  assert.ok(matches(msg("10"), filters));
  assert.ok(!matches(msg("10", { pinned: true }), filters));
  assert.ok(!matches(msg("10", { pinned: undefined }), filters));
  assert.ok(
    !matches(msg("10", { author: { id: "99", username: "Başka" } }), filters),
  );
  assert.ok(
    matches(msg("10"), { ...filters, from: "2026-11-04", to: "2026-11-04" }),
  );
  assert.ok(!matches(msg("10"), { ...filters, from: "2026-11-05" }));
  assert.ok(filterError({ ...filters, from: "2026-02-30" }));
  assert.ok(
    matches(msg("10", { content: "https://example.org" }), {
      ...filters,
      kind: "links",
    }),
  );
  assert.ok(
    !matches(msg("10", { attachments: [{ id: "7" }] }), {
      ...filters,
      kind: "text",
    }),
  );
});
test("Kaybolan ve önizlemeden sonra değişen mesajlar silinmez", async () => {
  const deleted = [];
  const api = {
    message: async (_c, id) =>
      id === "11" ? null : id === "12" ? msg(id, { pinned: true }) : msg(id),
    deleteMessage: async (_c, id) => {
      deleted.push(id);
      return "deleted";
    },
  };
  const r = await purge(
    api,
    "9",
    [msg("10"), msg("11"), msg("12")],
    new AbortController().signal,
    () => {},
  );
  assert.deepEqual(deleted, ["10"]);
  assert.deepEqual(r.missing, ["11"]);
  assert.deepEqual(r.changed, ["12"]);
  assert.equal(r.remaining, 0);
});
test("Durdurma devam eden silmeyi sayar, sonraki silmeyi engeller", async () => {
  const controller = new AbortController();
  let calls = 0;
  const api = {
    message: async (_c, id) => msg(id),
    deleteMessage: async () => {
      calls++;
      controller.abort();
      return "deleted";
    },
  };
  const r = await purge(
    api,
    "9",
    [msg("10"), msg("11")],
    controller.signal,
    () => {},
  );
  assert.equal(calls, 1);
  assert.deepEqual(r.deleted, ["10"]);
  assert.equal(r.remaining, 1);
  assert.ok(r.stopped);
});
test("Belirsiz sonuç kuyruğu tekrar göndermeden durdurur", async () => {
  let calls = 0;
  const api = {
    message: async (_c, id) => msg(id),
    deleteMessage: async () => {
      calls++;
      throw Error("Sonuç doğrulanamadı");
    },
  };
  const r = await purge(
    api,
    "9",
    [msg("10"), msg("11")],
    new AbortController().signal,
    () => {},
  );
  assert.equal(calls, 1);
  assert.equal(r.deleted.length, 0);
  assert.equal(r.remaining, 2);
  assert.match(r.error, /doğrulanamadı/);
});
test("Silme yalnızca 204 veya Unknown Message yanıtını kabul eder", async () => {
  const api = new DiscordClient("Bot demo", async (url, opts) => {
    assert.equal(opts.method, "DELETE");
    assert.equal(url, "https://discord.com/api/v10/channels/9/messages/10");
    return new Response(null, { status: 204 });
  });
  assert.equal(
    await api.deleteMessage("9", "10", new AbortController().signal),
    "deleted",
  );
  const missing = new DiscordClient("Bot demo", async () =>
    Response.json({ code: 10008 }, { status: 404 }),
  );
  assert.equal(
    await missing.deleteMessage("9", "10", new AbortController().signal),
    "missing",
  );
  assert.equal(await missing.message("9", "10"), null);
  const denied = new DiscordClient(
    "Bot demo",
    async () => new Response(null, { status: 403 }),
  );
  await assert.rejects(
    denied.deleteMessage("9", "10", new AbortController().signal),
    /izni/,
  );
});
