import test from "node:test";
import assert from "node:assert/strict";
import { DiscordClient } from "../src/discord.ts";
import { answer } from "../src/gemini.ts";

test("Discord isteği sabit kaynağa gider; kapanış kuyruktaki işleri durdurur", async () => {
  let calls = 0,
    release;
  const api = new DiscordClient("Bot demo", async (url, opts) => {
    calls++;
    assert.equal(opts.headers.Authorization, "Bot demo");
    assert.ok(url.startsWith("https://discord.com/api/v10/"));
    await new Promise((r) => (release = r));
    return Response.json({ id: "123", username: "demo" });
  });
  const first = api.get("/users/@me");
  await new Promise((r) => setImmediate(r));
  const second = api.get("/users/@me");
  api.close();
  release();
  await assert.rejects(first);
  await assert.rejects(second);
  assert.equal(calls, 1);
  await assert.rejects(api.get("https://evil.test/"));
  assert.equal(calls, 1);
});
test("Hız sınırında aynı yazma tekrarlanmaz; bekleyen sonraki istek oturum kapanınca gönderilmez", async () => {
  let calls = 0;
  const api = new DiscordClient("Bot demo", async () => {
    calls++;
    return Response.json({ retry_after: 10 }, { status: 429 });
  });
  await assert.rejects(api.get("/users/@me"), /hız sınırı/);
  const next = api.get("/users/@me");
  await new Promise(resolve => setImmediate(resolve));
  api.close();
  await assert.rejects(next, {name: "AbortError"});
  assert.equal(calls, 1);
});
test("Mesaj dosyası yazar, zaman ve içerik bilgisi içerir", async () => {
  const row = {
    id: "22",
    content: "Arşiv",
    author: { id: "2", username: "DemoMember" },
    timestamp: "2026-11-04",
  };
  const api = new DiscordClient("Bot demo", async () => Response.json([row]));
  assert.deepEqual(await api.messages("123"), [row]);
  await assert.rejects(api.messages("../1"));
});
test("Gemini gizli düşünceyi yanıta eklemez ve hata cevabını başarı saymaz", async () => {
  const turns = [{ role: "user", parts: [{ text: "Merhaba" }] }];
  const result = await answer(
    "demo",
    "gemini-3.8-flash",
    turns,
    new AbortController().signal,
    async (url, opts) => {
      assert.equal(opts.headers["x-goog-api-key"], "demo");
      assert.ok(!url.includes("demo"));
      assert.deepEqual(JSON.parse(opts.body).contents, turns);
      return Response.json({
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [{ text: "Gizli", thought: true }, { text: "Selam" }],
            },
          },
        ],
      });
    },
  );
  assert.equal(result, "Selam");
  await assert.rejects(
    answer("demo", "../invalid", turns, new AbortController().signal),
  );
  await assert.rejects(
    answer(
      "demo",
      "gemini-3.8-flash",
      turns,
      new AbortController().signal,
      async () => new Response(null, { status: 429 }),
    ),
    /kullanım sınırı/,
  );
});
