import test from "node:test";
import assert from "node:assert/strict";
import {
  makeAiPlan,
  parseAiPlan,
  runAiPlan,
  validateCall,
} from "../src/ai-actions.ts";
import { generate } from "../src/gemini.ts";
import { DiscordError, DiscordClient } from "../src/discord.ts";
const call = (name, args = {}) => ({ name, args }),
  guild = { id: "100", name: "Topluluk" };
function fixture() {
  const writes = [],
    reads = [];
  let memberRoles = [];
  const api = {
    get: async (p) => {
      reads.push(p);
      if (p === "/users/@me") return { id: "300" };
      if (p.startsWith("/channels/"))
        return { id: p.split("/").at(-1), guild_id: "100", type: 0 };
      if (p.endsWith("/roles"))
        return [
          { id: "100", name: "@everyone" },
          { id: "20", name: "Üye", managed: false },
        ];
      if (p.includes("/members/"))
        return { user: { id: p.split("/").at(-1) }, roles: memberRoles };
      if (p.endsWith("/channels"))
        return [{ id: "10", name: "genel", type: 0 }];
      throw Error("Unexpected " + p);
    },
    guilds: async () => [guild],
    sendDM: async (channel, content, nonce) => {
      writes.push(["message", channel, content]);
      return {
        id: "50",
        channel_id: channel,
        content,
        nonce,
        author: { id: "300" },
      };
    },
    memberRole: async (g, u, r, add) => {
      writes.push(["role", g, u, r, add]);
      memberRoles = add ? [r] : [];
    },
    leaveGuild: async (g) => writes.push(["leave", g]),
  };
  return { api, writes, reads };
}
test("AI araçları sabit şema ve kapsam kullanır; ham komut, bilinmeyen alan, çakışan adım ve yinelenen çağrı reddedilir", () => {
  for (const c of [
    call("shell", { cmd: "whoami" }),
    call("send_message", {
      channel: "10",
      content: "x",
      url: "https://evil.test",
    }),
    call("set_member_role", { user: "3", role: "20", add: "yes" }),
    call("inspect_guild", { kind: ["roles"] }),
  ])
    assert.throws(() => validateCall(c));
  assert.throws(() =>
    makeAiPlan("300", guild, [
      call("leave_guild"),
      call("inspect_guild", { kind: "roles" }),
    ]),
  );
  assert.throws(
    () =>
      makeAiPlan("300", guild, [
        call("send_message", { channel: "10", content: "x" }),
        call("send_message", { content: "x", channel: "10" }),
      ]),
    /yinelenen/,
  );
  assert.throws(() =>
    makeAiPlan("300", guild, [
      call("set_member_role", { user: "3", role: "20", add: true }),
      call("set_member_role", { user: "3", role: "20", add: false }),
    ]),
  );
});
test("Tüm adımların ön kontrolü ilk yazmadan önce yapılır; sunucu dışı kanal sıfır yazmayla reddedilir", async () => {
  const f = fixture(),
    original = f.api.get;
  f.api.get = async (p) =>
    p === "/channels/11" ? { id: "11", guild_id: "200", type: 0 } : original(p);
  const p = makeAiPlan("300", guild, [
    call("send_message", { channel: "10", content: "a" }),
    call("send_message", { channel: "11", content: "b" }),
  ]);
  await assert.rejects(
    runAiPlan(f.api, p, "300", new AbortController().signal, () => {}),
    /sunucuya ait/,
  );
  assert.equal(f.writes.length, 0);
});
test("Mesaj makbuzu doğrulanır, rol idempotenttir ve başarılı adımlar yeniden yürütülmez", async () => {
  const f = fixture(),
    p = makeAiPlan("300", guild, [
      call("send_message", { channel: "10", content: "Merhaba" }),
      call("set_member_role", { user: "301", role: "20", add: true }),
    ]),
    saved = [];
  await runAiPlan(f.api, p, "300", new AbortController().signal, (j) =>
    saved.push(j),
  );
  assert.deepEqual(
    p.steps.map((s) => s.state),
    ["done", "done"],
  );
  assert.equal(saved[0].steps[0].state, "running");
  await runAiPlan(f.api, p, "300", new AbortController().signal, () => {});
  assert.equal(f.writes.length, 2);
});
test("Belirsiz POST ve yarım kalan kayıt tekrar gönderime kapatılır; bilinen ret ayrı kaydedilir", async () => {
  for (const [error, state] of [
    [Error("Bağlantı koptu"), "unknown"],
    [new DiscordError("Yetki yok", 403), "failed"],
  ]) {
    const f = fixture(),
      p = makeAiPlan("300", guild, [
        call("send_message", { channel: "10", content: "x" }),
      ]);
    let count = 0;
    f.api.sendDM = async () => {
      count++;
      throw error;
    };
    await assert.rejects(
      runAiPlan(f.api, p, "300", new AbortController().signal, () => {}),
    );
    assert.equal(p.steps[0].state, state);
    await assert.rejects(
      runAiPlan(f.api, p, "300", new AbortController().signal, () => {}),
    );
    assert.equal(count, 1);
  }
  const p = makeAiPlan("300", guild, [call("leave_guild")]);
  p.steps[0].state = "running";
  assert.equal(parseAiPlan(JSON.stringify(p)).steps[0].state, "unknown");
});
test("Durdurma devam eden makbuzu korur ve sonraki adımı başlatmaz; yanlış hesap veya kayıt hatası sıfır yazmadır", async () => {
  const f = fixture(),
    p = makeAiPlan("300", guild, [
      call("send_message", { channel: "10", content: "a" }),
      call("send_message", { channel: "10", content: "b" }),
    ]),
    stop = new AbortController(),
    send = f.api.sendDM;
  f.api.sendDM = async (...args) => {
    const r = await send(...args);
    stop.abort();
    return r;
  };
  await runAiPlan(f.api, p, "300", stop.signal, () => {});
  assert.deepEqual(
    p.steps.map((s) => s.state),
    ["done", "pending"],
  );
  assert.equal(f.writes.length, 1);
  const other = fixture(),
    q = makeAiPlan("300", guild, [call("leave_guild")]);
  await assert.rejects(
    runAiPlan(other.api, q, "301", new AbortController().signal, () => {}),
    /başka/,
  );
  await assert.rejects(
    runAiPlan(other.api, q, "300", new AbortController().signal, () => {
      throw Error("Disk dolu");
    }),
    /Disk dolu/,
  );
  assert.equal(other.writes.length, 0);
});
test("Gemini functionCall ve thoughtSignature korunur; salt sohbet veya kesik yanıtta araç yürütülmez", async () => {
  let request;
  const response = {
    candidates: [
      {
        finishReason: "STOP",
        content: {
          parts: [
            {
              functionCall: {
                name: "inspect_guild",
                args: { kind: "channels" },
                id: "one",
              },
              thoughtSignature: "opaque-signature",
            },
          ],
        },
      },
    ],
  };
  const transport = async (_url, opts) => {
    request = JSON.parse(opts.body);
    assert.equal(opts.headers["x-goog-api-key"], "mock-key");
    return Response.json(response);
  };
  const r = await generate(
    "mock-key",
    "gemini-3.8-flash",
    [{ role: "user", parts: [{ text: "Kanalları listele" }] }],
    new AbortController().signal,
    transport,
    guild,
  );
  assert.equal(r.calls.length, 1);
  assert.equal(r.parts[0].thoughtSignature, "opaque-signature");
  assert.ok(request.tools[0].functionDeclarations.length);
  assert.doesNotMatch(JSON.stringify(request), /mock-key/);
  await assert.rejects(
    generate(
      "mock-key",
      "gemini-3.8-flash",
      [],
      new AbortController().signal,
      transport,
    ),
    /kapsam dışında/,
  );
  response.candidates[0].finishReason = "MAX_TOKENS";
  await assert.rejects(
    generate(
      "mock-key",
      "gemini-3.8-flash",
      [],
      new AbortController().signal,
      transport,
      guild,
    ),
    /eksik/,
  );
});
test("Gerçek Discord istemcisinde mesaj etiketleri kapalı ve nonce tekrarsızdır", async () => {
  let payload;
  const api = new DiscordClient("mock-token", async (_url, opts) => {
    payload = JSON.parse(opts.body);
    return Response.json({
      id: "50",
      channel_id: "10",
      author: { id: "300" },
      content: payload.content,
      nonce: payload.nonce,
    });
  });
  await api.sendDM(
    "10",
    "@everyone duyuru",
    "nonce-test",
    new AbortController().signal,
  );
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  assert.equal(payload.enforce_nonce, true);
});
