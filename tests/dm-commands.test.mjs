import test from "node:test";
import assert from "node:assert/strict";
import { makeDM, parseDM, runDM } from "../src/dm.ts";
import { executeCommand } from "../src/commands.ts";
import { DiscordClient } from "../src/discord.ts";
const fresh = () =>
  makeDM("1", "Merhaba", [
    { id: "2", name: "İki" },
    { id: "3", name: "Üç" },
  ]);
function fixture() {
  let disk = null,
    posts = 0;
  const api = {
    get: async () => [
      { id: "2", type: 1, user: { id: "2" } },
      { id: "3", type: 1, user: { id: "3" } },
    ],
    openDM: async (id) => {
      posts++;
      return { id: "10" + id, type: 1, recipients: [{ id }] };
    },
    sendDM: async (channel, content, nonce) => {
      posts++;
      return { id: "1000", channel_id: channel, author: { id: "1" }, nonce };
    },
  };
  return {
    api,
    save: (p) => {
      disk = structuredClone(p);
    },
    get disk() {
      return disk;
    },
    get posts() {
      return posts;
    },
  };
}
test("Durdurma makbuzu korur; devam yalnız bekleyen alıcıyı gönderir", async () => {
  const f = fixture(),
    stop = new AbortController();
  const result = await runDM(
    fresh(),
    "1",
    f.api,
    f.save,
    stop.signal,
    () => {},
    async () => stop.abort(),
  );
  assert.deepEqual(
    result.targets.map((t) => t.state),
    ["sent", "pending"],
  );
  assert.equal(f.posts, 2);
  const resumed = await runDM(
    parseDM(JSON.stringify(f.disk)),
    "1",
    f.api,
    f.save,
    new AbortController().signal,
    () => {},
    async () => {},
  );
  assert.deepEqual(
    resumed.targets.map((t) => t.state),
    ["sent", "sent"],
  );
  assert.equal(f.posts, 4);
});
test("Belirsiz POST tekrar gönderilmez, kesilen kayıt bilinmeyene dönüşür", async () => {
  const f = fixture();
  f.api.sendDM = async () => {
    throw Error("bağlantı koptu");
  };
  const result = await runDM(
    fresh(),
    "1",
    f.api,
    f.save,
    new AbortController().signal,
  );
  assert.equal(result.targets[0].state, "unknown");
  assert.equal(result.targets[1].state, "pending");
  await assert.rejects(
    runDM(result, "1", f.api, f.save, new AbortController().signal),
    /Belirsiz/,
  );
  const p = fresh();
  p.targets[0].state = "sending";
  assert.equal(parseDM(JSON.stringify(p)).targets[0].state, "unknown");
});
test("Disk kaydı başarısızsa POST başlamaz; yanlış hesap ve ilişki değişimi yazmaz", async () => {
  const f = fixture();
  await assert.rejects(
    runDM(
      fresh(),
      "1",
      f.api,
      () => {
        throw Error("disk");
      },
      new AbortController().signal,
    ),
    /disk/,
  );
  assert.equal(f.posts, 0);
  await assert.rejects(
    runDM(fresh(), "9", f.api, f.save, new AbortController().signal),
    /başka hesaba/,
  );
  f.api.get = async () => [];
  await assert.rejects(
    runDM(fresh(), "1", f.api, f.save, new AbortController().signal),
    /arkadaşlık/,
  );
  assert.equal(f.posts, 0);
});
test("Makbuz kayıt hatası tekrar göndermeye izin vermez", async () => {
  const f = fixture();
  await assert.rejects(
    runDM(
      fresh(),
      "1",
      f.api,
      (p) => {
        if (p.targets[0].state === "sent") throw Error("disk");
        f.save(p);
      },
      new AbortController().signal,
    ),
    /disk/,
  );
  assert.equal(parseDM(JSON.stringify(f.disk)).targets[0].state, "unknown");
  assert.equal(f.posts, 2);
});
test("Alıcı eşleşmeden mesaj gönderilmez; yanlış makbuz başarı sayılmaz", async () => {
  const f = fixture();
  f.api.openDM = async () => ({ id: "10", type: 3, recipients: [{ id: "2" }] });
  const result = await runDM(
    fresh(),
    "1",
    f.api,
    f.save,
    new AbortController().signal,
  );
  assert.equal(result.targets[0].state, "unknown");
  assert.equal(f.posts, 0);
  const g = fixture();
  g.api.sendDM = async () => ({
    id: "77",
    channel_id: "99",
    author: { id: "1" },
  });
  assert.equal(
    (await runDM(fresh(), "1", g.api, g.save, new AbortController().signal))
      .targets[0].state,
    "unknown",
  );
});
test("DM taşıması nonce ve etiket tercihini korur, tekrar POST yapmaz", async () => {
  const calls = [];
  const client = new DiscordClient("test-only", async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return Response.json({ id: "12" });
  });
  await client.openDM("2", new AbortController().signal);
  await client.sendDM("12", "Merhaba", "nonce", new AbortController().signal);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.recipient_id, "2");
  assert.equal(calls[1].body.enforce_nonce, true);
  assert.deepEqual(calls[1].body.allowed_mentions, { parse: [] });
});
const services = {
  archives: async () => [{ name: "A", count: 4 }],
  backups: async () => [{ guild: { name: "G" }, channels: [{ messages: 7 }] }],
  jobs: () => [{ title: "X", outcome: "failed", message: "Durdu" }],
  rpc: async () => ({ connected: false, application_id: null }),
};
test("Terminal komutları gerçek servis sonuçlarını ve gezinmeyi döndürür", async () => {
  assert.match(
    (await executeCommand("durum", services)).text,
    /1 metin arşivi/,
  );
  assert.match((await executeCommand("arşivler", services)).text, /4 mesaj/);
  assert.match((await executeCommand("yedekler", services)).text, /7 mesaj/);
  assert.match(
    (await executeCommand("işler", services)).text,
    /Kontrol gerekli/,
  );
  assert.match((await executeCommand("rpc", services)).text, /kapalı/);
  assert.equal(
    (await executeCommand("git yedekler", services)).navigate,
    "Yedek kasası",
  );
  assert.equal((await executeCommand("temizle", services)).clear, true);
  await assert.rejects(executeCommand("powershell.exe", services), /tanınmadı/);
});
