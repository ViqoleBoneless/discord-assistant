import test from "node:test";
import assert from "node:assert/strict";
import { RateLimits } from "../src/rate-limit.ts";
import { DiscordClient } from "../src/discord.ts";

test("Mesaj ID'leri aynı kovayı kullanır; kanal ve yöntem kapsamları korunur", () => {
  let now = 1000;
  const limits = new RateLimits(() => now);
  limits.observe("DELETE", "/channels/10/messages/20", 204, new Headers({"x-ratelimit-bucket":"delete", "x-ratelimit-remaining":"0", "x-ratelimit-reset-after":"1.5"}));
  assert.equal(limits.delay("DELETE", "/channels/10/messages/21"), 1550);
  assert.equal(limits.delay("DELETE", "/channels/11/messages/21"), 0);
  assert.equal(limits.delay("GET", "/channels/10/messages/21"), 0);
  assert.equal(new RateLimits(() => now).delay("DELETE", "/channels/10/messages/21"), 0);
  now += 2000;
  assert.equal(limits.delay("DELETE", "/channels/10/messages/21"), 0);
});

test("Paylaşılan bucket yöntemleri birleştirir, yalnız global 429 bütün yolları bekletir", () => {
  const limits = new RateLimits(() => 1000);
  limits.observe("GET", "/channels/10/messages?limit=100", 200, new Headers({"x-ratelimit-bucket":"shared"}));
  limits.observe("DELETE", "/channels/10/messages/20", 429, new Headers({"x-ratelimit-bucket":"shared", "retry-after":"3"}), {retry_after:1});
  assert.equal(limits.delay("GET", "/channels/10/messages?limit=100&before=30"), 3050);
  assert.equal(limits.delay("GET", "/users/@me"), 0);
  limits.observe("GET", "/users/@me", 429, new Headers({"x-ratelimit-scope":"global"}), {retry_after:5});
  assert.equal(limits.delay("GET", "/guilds/99/channels"), 5050);
});

test("Gerçek istemci ikinci mesaj silmede bekler, bekleyen yazma iptal edilince gönderilmez", async () => {
  let calls = 0;
  const api = new DiscordClient("fixture", async () => {
    calls++;
    return new Response(null, {status:204, headers:{"x-ratelimit-bucket":"delete", "x-ratelimit-remaining":"0", "x-ratelimit-reset-after":"0.05"}});
  });
  await api.deleteMessage("10", "20", new AbortController().signal);
  const at = performance.now();
  await api.deleteMessage("10", "21", new AbortController().signal);
  assert.ok(performance.now() - at >= 75);
  const stop = new AbortController();
  const next = api.deleteMessage("10", "22", stop.signal);
  await new Promise(resolve => setImmediate(resolve)); stop.abort();
  await assert.rejects(next, {name:"AbortError"});
  assert.equal(calls, 2);
});
