import test from "node:test";
import assert from "node:assert/strict";
import { nativeFetch } from "../src/network.ts";

test("Masaüstü hesabı Rust IPC kullanır ve HTTP durumunu korur", async () => {
  let calls = 0;
  const reply = await nativeFetch(
    "https://discord.com/api/v10/users/@me",
    { headers: { Authorization: "test-only" } },
    async (command, args) => {
      calls++;
      assert.equal(command, "native_request");
      assert.equal(args.request.method, "GET");
      assert.equal(args.request.headers.authorization, "test-only");
      return {
        status: 401,
        headers: { "content-type": "application/json" },
        body: '{"message":"Unauthorized"}',
      };
    },
  );
  assert.equal(calls, 1);
  assert.equal(reply.status, 401);
  assert.equal(reply.ok, false);
  assert.equal((await reply.json()).message, "Unauthorized");
});
test("Silme isteği tekrar gönderilmez ve boş 204 doğru okunur", async () => {
  let calls = 0;
  const reply = await nativeFetch(
    "https://discord.com/api/v10/channels/1/messages/2",
    { method: "DELETE", headers: { authorization: "test-only" } },
    async () => {
      calls++;
      return { status: 204, headers: {}, body: "" };
    },
  );
  assert.equal(calls, 1);
  assert.equal(reply.status, 204);
  assert.equal(await reply.text(), "");
});
test("Kapatılan oturumun geç gelen yanıtı kullanılmaz", async () => {
  const controller = new AbortController();
  let finish,
    calls = 0;
  const pending = nativeFetch(
    "https://discord.com/api/v10/users/@me",
    { signal: controller.signal },
    () => {
      calls++;
      return new Promise((resolve) => (finish = resolve));
    },
  );
  controller.abort();
  await assert.rejects(pending, (e) => e.name === "AbortError");
  finish({ status: 200, headers: {}, body: "{}" });
  assert.equal(calls, 1);
});
test("Önceden iptal edilen istek Rust tarafına ulaşmaz", async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  await assert.rejects(
    nativeFetch(
      "https://discord.com/api/v10/users/@me",
      { signal: controller.signal },
      async () => {
        calls++;
        return { status: 200, headers: {}, body: "{}" };
      },
    ),
  );
  assert.equal(calls, 0);
});
