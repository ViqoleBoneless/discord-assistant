import assert from "node:assert/strict";
import test from "node:test";
import { targetFrom, deliver } from "../src/delivery.ts";
const source =
  "https://canary.discordapp.com/api/webhooks/123/example-token?thread_id=789&wait=false";
test("Yalnızca tanınan Discord hedefi kullanılır ve konu korunur", () => {
  const target = targetFrom(source);
  assert.equal(
    target.url,
    "https://discord.com/api/v10/webhooks/123/example-token?wait=true&thread_id=789",
  );
  for (const bad of [
    source.replace("canary.discordapp.com", "discord.com.evil.test"),
    source.replace("https:", "http:"),
    source.replace("123", "0"),
    source.replace("example-token", ".."),
    source + "&thread_id=99",
    source + "&other=x",
  ])
    assert.throws(() => targetFrom(bad));
});
test("Gönderim doğrulanmış yanıt bekler, mention tercihini korur", async () => {
  const send = async (_url, opts) => {
    assert.equal(opts.method, "POST");
    assert.equal(opts.redirect, "error");
    assert.equal(opts.credentials, "omit");
    assert.deepEqual(JSON.parse(opts.body).allowed_mentions, { parse: [] });
    return Response.json({ id: "918" });
  };
  assert.deepEqual(await deliver(source, { content: "Merhaba" }, send), {
    kind: "sent",
    messageId: "918",
  });
  const draft = { content: "Test", allowed_mentions: { roles: ["123"] } };
  await deliver(source, draft, async (_url, opts) => {
    assert.deepEqual(JSON.parse(opts.body), draft);
    return Response.json({ id: "919" });
  });
});
test("Hatalarda POST tekrarlanmaz ve belirsiz sonuç başarı sayılmaz", async () => {
  for (const [response, expected] of [
    [
      Response.json(
        { retry_after: 0.25 },
        { status: 429, headers: { "retry-after": "2" } },
      ),
      { kind: "limited", seconds: 2 },
    ],
    [new Response(null, { status: 204 }), { kind: "unknown" }],
    [new Response(null, { status: 500 }), { kind: "unknown" }],
    [new Response(null, { status: 404 }), { kind: "rejected", status: 404 }],
    [null, { kind: "unknown" }],
  ]) {
    let calls = 0;
    assert.deepEqual(
      await deliver(source, { content: "Test" }, async () => {
        calls++;
        if (!response) throw Error("Network");
        return response;
      }),
      expected,
    );
    assert.equal(calls, 1);
  }
});
test("Geçersiz taslak veya hedef ağ isteğini başlatmaz", async () => {
  let calls = 0;
  const transport = async () => {
    calls++;
    throw Error();
  };
  await assert.rejects(deliver(source, {}, transport));
  await assert.rejects(
    deliver("https://example.org/", { content: "Test" }, transport),
  );
  assert.equal(calls, 0);
});
