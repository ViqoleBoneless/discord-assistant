import test from "node:test";
import assert from "node:assert/strict";
import { DiscordClient } from "../src/discord.ts";
test("Geçersiz token ağ hatası veya normal çıkış gibi gösterilmez", async () => {
  let calls = 0;
  const client = new DiscordClient("test-only", async () => {
    calls++;
    return Response.json({ message: "Unauthorized" }, { status: 401 });
  });
  await assert.rejects(client.get("/users/@me"), /Erişim anahtarı geçersiz/);
  await assert.rejects(client.get("/users/@me"));
  assert.equal(calls, 1);
});
