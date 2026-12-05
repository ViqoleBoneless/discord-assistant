import test from "node:test";
import assert from "node:assert/strict";
import {
  channelSettings,
  validateChannelSettings,
  verifyChannelTarget,
  channelSettingsMatch,
} from "../src/channel-settings.ts";
import {
  applyTemplate,
  createJournal,
  resolvePending,
} from "../src/templates.ts";
const channel = (type, extra = {}) => ({
  id: "10",
  name: "test",
  position: 0,
  type,
  permission_overwrites: [],
  ...extra,
});
test("Duyuru/sahne/forum/medya alanları ve Unicode etiketleri korunur, kaynak etiket kimliği kopyalanmaz", () => {
  assert.equal(
    channelSettings(
      channel(5, { topic: "Duyuru", default_auto_archive_duration: 60 }),
    ).topic,
    "Duyuru",
  );
  assert.equal(
    channelSettings(
      channel(13, { bitrate: 64000, rtc_region: null, user_limit: 50 }),
    ).bitrate,
    64000,
  );
  const c = channel(15, {
    topic: "a".repeat(4096),
    available_tags: [
      {
        id: "30",
        name: "Yardım",
        moderated: true,
        emoji_id: null,
        emoji_name: "❓",
      },
    ],
    default_reaction_emoji: { emoji_name: "👍", emoji_id: null },
    default_sort_order: 1,
    default_forum_layout: 2,
    default_thread_rate_limit_per_user: 60,
    flags: 16,
  });
  const p = channelSettings(c);
  assert.equal(p.topic.length, 4096);
  assert.equal(p.available_tags[0].id, undefined);
  assert.equal(p.available_tags[0].emoji_name, "❓");
  assert.equal(p.default_forum_layout, 2);
  assert.equal(channelSettings(channel(16, { flags: 32768 })).flags, 32768);
  assert.ok(
    channelSettingsMatch(c, {
      ...c,
      available_tags: [{ ...c.available_tags[0], id: "999" }],
    }),
  );
  assert.equal(channelSettingsMatch(c, { ...c, flags: 0 }), false);
});
test("Geçersiz alan, bayrak, etiket, kanal türü ve ses sınırları aktarım öncesi reddedilir", () => {
  for (const c of [
    channel(14),
    channel("toString"),
    channel(13, { bitrate: 96000 }),
    channel(0, { rate_limit_per_user: 21601 }),
    channel(15, { default_sort_order: 5 }),
    channel(16, { default_forum_layout: 2 }),
    channel(15, { flags: 16 }),
    channel(15, { flags: 2 }),
    channel(15, {
      available_tags: [
        { name: "x", moderated: false, emoji_id: "30", emoji_name: "👍" },
      ],
    }),
    channel(2, { user_limit: 100 }),
  ])
    assert.throws(() => validateChannelSettings(c));
});
test("Hedef özellikleri ve boost seviyesi, yazmalardan önce kontrol edilir", async () => {
  let info = { id: "200", features: [], premium_tier: 0 };
  const api = { get: async () => info };
  await assert.rejects(
    verifyChannelTarget(api, "200", [channel(5)], []),
    /duyuru/,
  );
  await assert.rejects(
    verifyChannelTarget(api, "200", [channel(13)], []),
    /Topluluk/,
  );
  await assert.rejects(
    verifyChannelTarget(api, "200", [channel(15)], []),
    /Topluluk/,
  );
  await assert.rejects(
    verifyChannelTarget(api, "200", [channel(16)], []),
    /Medya/,
  );
  info = { ...info, features: ["NEWS", "COMMUNITY"], premium_tier: 1 };
  await verifyChannelTarget(
    api,
    "200",
    [channel(5), channel(13), channel(15), channel(16)],
    [channel(16)],
  );
  await assert.rejects(
    verifyChannelTarget(api, "200", [channel(2, { bitrate: 256000 })], []),
    /kapasitesi/,
  );
});
test("Özel forum emojisi hedefte yoksa adım başlamaz", async () => {
  const api = {
    get: async (p) =>
      p.endsWith("/emojis")
        ? []
        : { id: "200", features: ["COMMUNITY"], premium_tier: 0 },
  };
  await assert.rejects(
    verifyChannelTarget(
      api,
      "200",
      [channel(15, { default_reaction_emoji: { emoji_id: "30" } })],
      [],
    ),
    /özel emojileri/,
  );
});
test("Desteklenmeyen hedefte rol dahil sıfır nesne oluşturulur; desteklenen forum tam alanlarıyla oluşturulur", async () => {
  let features = [],
    writes = [];
  const template = {
    format: "discord-assistant-template",
    version: 1,
    source_guild_id: "100",
    name: "Kaynak",
    roles: [
      { id: "100", name: "@everyone", permissions: "0", position: 0, color: 0 },
    ],
    channels: [
      channel(15, {
        available_tags: [{ name: "Etiket", moderated: false }],
        flags: 16,
        default_forum_layout: 2,
      }),
    ],
  };
  const api = {
    get: async (p) =>
      p.endsWith("/roles")
        ? [{ ...template.roles[0], id: "200" }]
        : p.endsWith("/channels")
          ? []
          : { id: "200", features, premium_tier: 0 },
    createRole: async () => {
      throw Error("Unexpected role");
    },
    createChannel: async (g, p) => {
      writes.push(p);
      return { ...p, id: "90" };
    },
  };
  await assert.rejects(
    applyTemplate(
      api,
      createJournal(template, "200", "300"),
      "300",
      new AbortController().signal,
      () => {},
      () => {},
    ),
    /Topluluk/,
  );
  assert.equal(writes.length, 0);
  features = ["COMMUNITY"];
  await applyTemplate(
    api,
    createJournal(template, "200", "300"),
    "300",
    new AbortController().signal,
    () => {},
    () => {},
  );
  assert.equal(writes.length, 1);
  assert.equal(writes[0].flags, 16);
  assert.equal(writes[0].available_tags[0].name, "Etiket");
});
test("Eksik sunucu makbuzu belirsiz kalır, aynı kanal yeniden oluşturulmaz ve yanlış ayarla uzlaştırılmaz", async () => {
  const template = {
    format: "discord-assistant-template",
    version: 1,
    source_guild_id: "100",
    name: "Kaynak",
    roles: [
      { id: "100", name: "@everyone", permissions: "0", position: 0, color: 0 },
    ],
    channels: [
      channel(15, {
        available_tags: [{ name: "Etiket", moderated: false }],
        flags: 16,
      }),
    ],
  };
  const created = channel(15, {
    id: "90",
    available_tags: [{ name: "Etiket", moderated: false }],
    flags: 0,
  });
  let count = 0;
  const api = {
    get: async (p) =>
      p.endsWith("/roles")
        ? [{ ...template.roles[0], id: "200" }]
        : p.endsWith("/channels")
          ? count
            ? [created]
            : []
          : { id: "200", features: ["COMMUNITY"], premium_tier: 0 },
    createRole: async () => {},
    createChannel: async () => {
      count++;
      return created;
    },
  };
  const j = createJournal(template, "200", "300"),
    apply = () =>
      applyTemplate(
        api,
        j,
        "300",
        new AbortController().signal,
        () => {},
        () => {},
      );
  await assert.rejects(apply(), /ayarları veya izinleri eşleşmedi/);
  assert.equal(j.pending.source, "10");
  await assert.rejects(apply(), /belirsiz/);
  assert.equal(count, 1);
  await assert.rejects(
    resolvePending(api, j, "90", () => {}),
    /eşleşmedi/,
  );
  created.flags = 16;
  created.permission_overwrites = [{ id: "200", type: 0, allow: "1024", deny: "0" }];
  await assert.rejects(resolvePending(api, j, "90", () => {}), /eşleşmedi/);
  created.permission_overwrites = [];
  await resolvePending(api, j, "90", () => {});
  assert.equal(j.channels["10"], "90");
  await apply();
  assert.equal(count, 1);
});
