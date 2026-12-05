import test from "node:test";
import assert from "node:assert/strict";
import { DiscordClient } from "../src/discord.ts";
import { audit } from "../src/security.ts";
import { loadJobs } from "../src/jobs.ts";
import { transcript } from "../src/archive-export.ts";

test("Üye rolü ve hesap işlemleri yalnız doğrulanmış rotalara tek istek gönderir", async () => {
  const calls = [];
  const api = new DiscordClient("Bot demo", async (url, opts) => {
    calls.push([url, opts.method]);
    return new Response(null, { status: 204 });
  });
  const signal = new AbortController().signal;
  await api.memberRole("1", "2", "3", true, signal);
  await api.memberRole("1", "2", "3", false, signal);
  await api.leaveGuild("1", signal);
  await api.removeRelationship("2", signal);
  assert.deepEqual(
    calls.map((c) => c[1]),
    ["PUT", "DELETE", "DELETE", "DELETE"],
  );
  assert.equal(
    calls[0][0],
    "https://discord.com/api/v10/guilds/1/members/2/roles/3",
  );
  await assert.rejects(api.memberRole("../1", "2", "3", true, signal));
  assert.equal(calls.length, 4);
});
test("Başarısız veya belirsiz yönetim işlemi tekrar gönderilmez", async () => {
  for (const status of [403, 429, 500]) {
    let calls = 0;
    const api = new DiscordClient("Bot demo", async () => {
      calls++;
      return Response.json({ retry_after: 1 }, { status });
    });
    await assert.rejects(api.leaveGuild("1", new AbortController().signal));
    assert.equal(calls, 1);
  }
});
test("Rol denetimi overwrite reddini ve yönetici geçersiz kılmasını hesaplar", () => {
  const roles = [
    { id: "1", name: "@everyone", permissions: "1024", position: 0, color: 0 },
  ];
  const channels = [
    {
      id: "2",
      name: "özel",
      type: 0,
      permission_overwrites: [{ id: "1", type: 0, allow: "0", deny: "1024" }],
    },
  ];
  assert.equal(audit("1", roles, channels).findings.length, 0);
  roles[0].permissions = "8";
  assert.equal(audit("1", roles, channels).findings.length, 2);
  assert.throws(
    () => audit("1", roles, [{ id: "2", name: "eksik", type: 0 }]),
    /kapsamı eksik/,
  );
});
test("Kesilen işler başarıya çevrilmez ve HTML metni çalıştırılamaz", () => {
  const jobs = loadJobs(
    JSON.stringify([
      {
        key: "a",
        at: 1,
        title: "Ayrılma",
        detail: "Test",
        outcome: "running",
        message: "",
      },
    ]),
  );
  assert.equal(jobs[0].outcome, "failed");
  assert.match(jobs[0].message, /kesildi/);
  assert.deepEqual(loadJobs("bozuk"), []);
  const html = transcript("<script>x</script>", [
    {
      author: '<img src=x onerror="x">',
      text: "<script>alert(1)</script>",
      date: "2026-11-04",
    },
  ]);
  assert.ok(!html.includes("<script>"));
  assert.match(html, /&lt;script&gt;/);
});
