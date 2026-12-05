import test from "node:test";
import assert from "node:assert/strict";
import { DiscordError } from "../src/discord.ts";
import {
  parseSourceTemplate,
  parseTemplate,
  createJournal,
  loadJournal,
  applyTemplate,
  resolvePending,
} from "../src/templates.ts";
function source() {
  return {
    format: "discord-assistant-template",
    version: 1,
    source_guild_id: "100",
    name: "Kaynak",
    roles: [
      {
        id: "100",
        name: "@everyone",
        permissions: "1024",
        color: 0,
        position: 0,
      },
      { id: "11", name: "Moderatör", permissions: "0", color: 0, position: 1 },
    ],
    channels: [
      {
        id: "21",
        name: "Kategori",
        type: 4,
        position: 0,
        parent_id: null,
        permission_overwrites: [],
      },
      {
        id: "22",
        name: "özel",
        type: 0,
        position: 1,
        parent_id: "21",
        permission_overwrites: [
          { id: "11", type: 0, allow: "1024", deny: "0" },
          { id: "100", type: 0, allow: "0", deny: "1024" },
        ],
      },
    ],
  };
}
function fixture() {
  const roles = [
      {
        id: "200",
        name: "@everyone",
        permissions: "1024",
        color: 0,
        position: 0,
      },
    ],
    channels = [],
    calls = [];
  const api = {
    get: async (path) =>
      path.endsWith("/roles")
        ? roles
        : path.endsWith("/channels")
          ? channels
          : Promise.reject(Error("Üye bulunamadı")),
    createRole: async (_g, p) => {
      calls.push(["role", p]);
      const r = { ...p, id: "500", position: 1 };
      roles.push(r);
      return r;
    },
    createChannel: async (_g, p) => {
      calls.push(["channel", p]);
      const c = {
        ...p,
        id: String(600 + channels.length),
        parent_id: p.parent_id ?? null,
      };
      channels.push(c);
      return c;
    },
  };
  return { roles, channels, calls, api };
}
test("Rol, kategori ve özel kanal izinleri hedef kimliklere eşlenir", async () => {
  const f = fixture(),
    j = createJournal(source(), "200", "300"),
    saved = [];
  await applyTemplate(
    f.api,
    j,
    "300",
    new AbortController().signal,
    (j) => saved.push(j),
    () => {},
  );
  assert.deepEqual(
    f.calls.map((c) => c[0]),
    ["role", "channel", "channel"],
  );
  assert.equal(f.channels[1].parent_id, "600");
  assert.deepEqual(
    f.channels[1].permission_overwrites.map((o) => o.id),
    ["500", "200"],
  );
  assert.equal(saved[0].pending.kind, "role");
  assert.equal(j.pending, null);
  assert.deepEqual(loadJournal(JSON.stringify(j)).channels, {
    21: "600",
    22: "601",
  });
});
test("Aynı hedef, eksik izin rolü ve desteklenmeyen tür yazma başlatmaz", () => {
  assert.throws(() => createJournal(source(), "100", "300"));
  const t = source();
  t.channels[1].permission_overwrites[0].id = "999";
  assert.throws(() => parseTemplate(t));
  const unsupported = source();
  unsupported.channels[1].type = 14;
  assert.throws(() => parseTemplate(unsupported));
});
test("Kaynak okuma desteklenmeyen türleri atlar, kalan kanalları ve izinlerini korur", () => {
  const t = source();
  t.channels.push(
    { id: "23", type: 14, parent_id: "21" },
    { id: "24", type: 999, parent_id: null },
    { ...t.channels[1], id: "25", parent_id: "24" },
    { ...t.channels[1], id: "26", flags: 4096 },
  );

  const { template, skippedChannels } = parseSourceTemplate(t);

  assert.equal(skippedChannels, 3);
  assert.deepEqual(template.roles, t.roles);
  assert.deepEqual(template.channels, [t.channels[0], t.channels[1], { ...t.channels[5], flags: 0 }]);
  assert.equal(t.channels[5].flags, 4096);
  assert.throws(() => parseTemplate({ ...template, channels: [...template.channels, {
    ...t.channels[1], id: "27", type: 14,
  }] }), /kanal türü/);
});
test("Kaynak okuma desteklenen kanalların izinlerini doğrular", () => {
  const t = source();
  t.channels[1].permission_overwrites[0].id = "999";
  assert.throws(() => parseSourceTemplate(t), /izin rolü bulunamadı/);
});
test("Üye izinleri uyumsuzsa ve atlama kapalıysa hiçbir nesne oluşturulmaz", async () => {
  const other = fixture(),
    t = source();
  t.channels[1].permission_overwrites.push({
    id: "700",
    type: 1,
    allow: "1024",
    deny: "0",
  });
  await assert.rejects(
    applyTemplate(
      other.api,
      createJournal(t, "200", "300"),
      "300",
      new AbortController().signal,
      () => {},
      () => {},
    ),
    /Üye/,
  );
  assert.equal(other.calls.length, 0);
});
test("Mevcut rolleri ve kanalları koruyarak dolu hedefe klonlar", async () => {
  for (const copyEveryone of [true, false]) {
    const f = fixture(), t = source();
    f.roles[0].permissions = "0";
    const existingRole = { id: "900", name: "Hedef üye", permissions: "1024", color: 0, position: 1 };
    const existingChannel = { id: "901", name: "Mevcut", type: 0, position: 0, permission_overwrites: [] };
    f.roles.push({ ...existingRole });
    f.channels.push({ ...existingChannel });
    f.api.updateEveryone = async (guild, permissions) => {
      f.calls.push(["everyone", guild]);
      return Object.assign(f.roles[0], { permissions });
    };
    t.roles[1].permissions = "2048";
    t.roles[1].colors = { primary_color: 0x6622bb, secondary_color: 0x44cc22, tertiary_color: null };
    const j = createJournal(t, "200", "300", { reuse: true, skipMissingMembers: true, copyEveryone });
    const apply = () => applyTemplate(f.api, j, "300", new AbortController().signal, () => {}, () => {});
    await apply();
    await apply();
    assert.deepEqual(f.calls.map(([kind]) => kind), copyEveryone ? ["everyone", "role", "channel", "channel"] : ["role", "channel", "channel"]);
    assert.equal(f.roles[0].permissions, copyEveryone ? "1024" : "0");
    assert.deepEqual(f.roles[1], existingRole);
    assert.deepEqual(f.roles[2].colors, t.roles[1].colors);
    assert.equal(f.roles[2].permissions, "2048");
    assert.deepEqual(f.channels[0], existingChannel);
    assert.deepEqual(f.channels[2].permission_overwrites, [
      { id: "500", type: 0, allow: "1024", deny: "0" },
      { id: "200", type: 0, allow: "0", deny: "1024" },
    ]);
  }
});
test("Belirsiz POST tekrar gönderilmez; kimlikle doğrulanınca kalan adımlar devam eder", async () => {
  const f = fixture(),
    j = createJournal(source(), "200", "300");
  const create = f.api.createRole;
  f.api.createRole = async (...args) => {
    await create(...args);
    throw Error("Bağlantı koptu");
  };
  await assert.rejects(
    applyTemplate(
      f.api,
      j,
      "300",
      new AbortController().signal,
      () => {},
      () => {},
    ),
  );
  assert.equal(j.pending.source, "11");
  await assert.rejects(
    applyTemplate(
      f.api,
      j,
      "300",
      new AbortController().signal,
      () => {},
      () => {},
    ),
    /belirsiz/,
  );
  assert.equal(f.calls.length, 1);
  await resolvePending(f.api, j, "500", () => {});
  await applyTemplate(
    f.api,
    j,
    "300",
    new AbortController().signal,
    () => {},
    () => {},
  );
  assert.equal(f.calls.filter((c) => c[0] === "role").length, 1);
  assert.equal(f.channels.length, 2);
});
test("403 alan öğeleri ve bağımlı kanalları atlar, devamda eksikleri tamamlar", async () => {
  const f = fixture(), t = source();
  f.roles[0].permissions = "0";
  t.channels.push(
    { ...t.channels[0], id: "23", name: "Kilitli kategori" },
    { ...t.channels[1], id: "24", name: "Kategoriye bağlı", parent_id: "23", permission_overwrites: [] },
    { ...t.channels[1], id: "25", name: "Kilitli kanal", permission_overwrites: [] },
    { ...t.channels[1], id: "26", name: "Bağımsız", permission_overwrites: [{ id: "701", type: 1, allow: "0", deny: "1024" }] },
  );
  const get = f.api.get, createRole = f.api.createRole, createChannel = f.api.createChannel;
  const denied = () => new DiscordError("Yetki yok", 403, 50013);
  let limited = true;
  f.api.updateEveryone = async (_guild, permissions) => {
    if (limited) throw denied();
    return Object.assign(f.roles[0], { permissions });
  };
  f.api.get = async (path) => {
    if (path.endsWith("/members/701")) throw denied();
    return get(path);
  };
  f.api.createRole = async (...args) => {
    if (limited) throw denied();
    return createRole(...args);
  };
  f.api.createChannel = async (guild, payload, signal) => {
    if (limited && ["Kilitli kategori", "Kilitli kanal"].includes(payload.name)) throw denied();
    return createChannel(guild, payload, signal);
  };
  let saved;
  const apply = (journal) => applyTemplate(f.api, journal, "300", new AbortController().signal, (value) => { saved = value; }, () => {});
  const j = createJournal(t, "200", "300", { reuse: false, skipMissingMembers: true, copyEveryone: true });
  assert.match(await apply(j), /6 rol, kanal veya ayar atlandı/);
  assert.equal(j.pending, null);
  assert.deepEqual(j.skipped.map(({ source, reason }) => [source, reason]), [
    ["100", "permission"], ["11", "permission"], ["23", "permission"],
    ["22", "role"], ["24", "category"], ["25", "permission"],
  ]);
  assert.deepEqual(f.channels.map(({ name }) => name), ["Kategori", "Bağımsız"]);
  assert.deepEqual(f.channels[1].permission_overwrites, t.channels[5].permission_overwrites);

  limited = false;
  const resumed = loadJournal(JSON.stringify(saved));
  assert.match(await apply(resumed), /Aktarım tamamlandı/);
  assert.deepEqual(resumed.skipped, []);
  assert.equal(f.channels.length, 6);
  assert.equal(f.roles[0].permissions, "1024");
  assert.deepEqual(f.channels.find((channel) => channel.name === "özel").permission_overwrites,
    [{ id: "500", type: 0, allow: "1024", deny: "0" }, { id: "200", type: 0, allow: "0", deny: "1024" }]);
});

test("Eski @everyone kaydı hedef kimliği doğrulanınca yeniden denenebilir", async () => {
  const f = fixture(), j = createJournal(source(), "200", "300");
  f.roles[0].permissions = "0";
  j.pending = { kind: "role", source: "100" };
  await assert.rejects(resolvePending(f.api, j, "999", () => {}), /doğrulanamadı/);
  await resolvePending(f.api, j, "200", () => {});
  assert.equal(j.pending, null);
});

test("Yerel kayıt hatası istekten önce durur", async () => {
  const fresh = fixture();
  await assert.rejects(
    applyTemplate(
      fresh.api,
      createJournal(source(), "200", "300"),
      "300",
      new AbortController().signal,
      () => {
        throw Error("Disk dolu");
      },
      () => {},
    ),
    /Disk dolu/,
  );
  assert.equal(fresh.calls.length, 0);
});
test("Durdurma onaylanan son rolü kaydeder ve sonraki kanalı oluşturmaz", async () => {
  const f = fixture(),
    controller = new AbortController(),
    j = createJournal(source(), "200", "300"),
    create = f.api.createRole;
  f.api.createRole = async (...args) => {
    const r = await create(...args);
    controller.abort();
    return r;
  };
  await assert.rejects(
    applyTemplate(
      f.api,
      j,
      "300",
      controller.signal,
      () => {},
      () => {},
    ),
  );
  assert.equal(j.roles["11"], "500");
  assert.equal(j.pending, null);
  assert.equal(f.channels.length, 0);
});

test("Entegrasyon izinleri yeni ve atanmamış normal rollere eşlenir; mevcut roller kullanılmaz", async () => {
  const t = source();
  t.roles[1].managed = true;
  t.roles.push({id:"12",name:"İzinsiz bot",managed:true,permissions:"0",color:0,position:2});
  const original = structuredClone(t), f = fixture();
  f.roles.push({...t.roles[1], id:"501", managed:false});
  const j = createJournal(t,"200","300",{reuse:true,skipMissingMembers:false,copyEveryone:false});
  assert.deepEqual(parseTemplate(t),original);
  assert.deepEqual(t,original);
  assert.equal(j.template.roles[1].managed,false);
  assert.equal(j.template.roles[1].integrationPlaceholder,true);
  assert.equal(loadJournal(JSON.stringify(j)).template.roles[1].integrationPlaceholder,true);
  await applyTemplate(f.api,j,"300",new AbortController().signal,()=>{},()=>{});
  assert.equal(j.roles["11"],"500");
  assert.equal(j.roles["12"],undefined);
  assert.equal(f.calls.filter(c=>c[0]==="role").length,1);
  assert.deepEqual(f.channels[1].permission_overwrites,[{id:"500",type:0,allow:"1024",deny:"0"},{id:"200",type:0,allow:"0",deny:"1024"}]);
  assert.equal(f.calls[0][1].managed,undefined);
});
