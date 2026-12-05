import test from "node:test";
import assert from "node:assert/strict";
import {
  privateChannels,
  activeThreads,
  archivedThreads,
  scanHistory,
} from "../src/discovery.ts";
import { changeRoles, leaveGuilds, memberIds } from "../src/batch.ts";
import { DiscordClient } from "../src/discord.ts";
const signal = () => new AbortController().signal;
test("DM isimleri alıcılardan çıkarılır, aktif konu sunucu kimliği doğrulanır", async () => {
  const rows = await privateChannels({
    get: async () => [
      { id: "1", type: 1, recipients: [{ id: "2", username: "Test" }] },
    ],
  });
  assert.equal(rows[0].name, "Test");
  await assert.rejects(
    activeThreads(
      {
        get: async () => ({
          threads: [{ id: "1", type: 11, name: "X", guild_id: "99" }],
        }),
      },
      "10",
    ),
    /sunucusu/,
  );
});
test("Arşivlenmiş konu sayfaları zaman imleciyle ilerler, döngü reddedilir", async () => {
  const calls = [];
  const api = {
    get: async (path) => {
      calls.push(path);
      return {
        threads: [
          {
            id: calls.length === 1 ? "1" : "2",
            type: 11,
            name: "X",
            guild_id: "10",
            parent_id: "20",
            thread_metadata: { archive_timestamp: "2026-11-04T10:00:00Z" },
          },
        ],
        has_more: calls.length === 1,
      };
    },
  };
  assert.equal(
    (await archivedThreads(api, "20", "10", "public", signal())).length,
    2,
  );
  assert.match(calls[1], /before=2026-11-04T10%3A00%3A00Z/);
  await assert.rejects(
    archivedThreads(
      {
        get: async () => ({
          threads: [
            {
              id: "1",
              type: 11,
              name: "X",
              guild_id: "10",
              parent_id: "20",
              thread_metadata: { archive_timestamp: "2026-11-04T10:00:00Z" },
            },
          ],
          has_more: true,
        }),
      },
      "20",
      "10",
      "private",
      signal(),
    ),
    /ilerlemiyor/,
  );
});
test("Geçmiş taraması son sayfayı koruyarak durur ve imleçten devam eder", async () => {
  const stop = new AbortController(),
    rows = Array.from({ length: 1201 }, (_, i) => ({
      id: String(2000 - i),
      content: "x",
      timestamp: "2026",
      author: { id: "1", username: "A" },
    })),
    received = [];
  const api = {
    messages: async (c, before) =>
      rows
        .filter((m) => !before || BigInt(m.id) < BigInt(before))
        .slice(0, 100),
  };
  const first = await scanHistory(api, "2", stop.signal, (page) => {
    received.push(...page);
    stop.abort();
  });
  assert.equal(first.complete, false);
  assert.equal(received.length, 100);
  const rest = await scanHistory(
    api,
    "2",
    signal(),
    (page) => received.push(...page),
    received.at(-1).id,
  );
  assert.equal(rest.complete, true);
  assert.equal(received.length, 1201);
  assert.equal(new Set(received.map((m) => m.id)).size, 1201);
  await assert.rejects(
    scanHistory(
      { messages: async () => [rows[0]] },
      "2",
      signal(),
      () => {},
      "100",
    ),
    /ilerlemiyor/,
  );
});
test("Yeni okuma rotaları dış hizmete anahtar göndermez ve yanıt korunur", async () => {
  const calls = [];
  const api = new DiscordClient("test-only", async (url, init) => {
    calls.push({ url, init });
    return Response.json([]);
  });
  for (const path of [
    "/users/@me/channels",
    "/channels/1",
    "/guilds/2/threads/active",
    "/channels/1/threads/archived/public?limit=100&before=2026-11-04T10%3A00%3A00Z",
  ])
    await api.get(path);
  assert.equal(calls.length, 4);
  assert.ok(
    calls.every((c) => c.url.startsWith("https://discord.com/api/v10/")),
  );
  await assert.rejects(
    api.get("/channels/1/threads/archived/public?limit=100&other=1"),
  );
});
test("Toplu rol ön kontrolünde bir üye okunamıyorsa hiç yazılmaz", async () => {
  let writes = 0;
  const api = {
    get: async (path) => {
      if (path.endsWith("/3")) throw Error("Yok");
      return { user: { id: "2" }, roles: [] };
    },
    memberRole: async () => {
      writes++;
    },
  };
  await assert.rejects(
    changeRoles(api, "10", "20", ["2", "3"], true, signal(), () => {}),
    /Yok/,
  );
  assert.equal(writes, 0);
  assert.throws(() => memberIds("1,1"));
  assert.throws(() => memberIds("abc"));
});
test("Rol zaten varsa değiştirilmez; durdurma onaylı üyeden sonra sırayı keser", async () => {
  const stop = new AbortController(),
    writes = [],
    results = [];
  const api = {
    get: async (path) => ({ user: { id: path.split("/").at(-1) }, roles: [] }),
    memberRole: async (g, u) => {
      writes.push(u);
      stop.abort();
    },
  };
  await changeRoles(api, "10", "20", ["2", "3"], true, stop.signal, (r) =>
    results.push(r),
  );
  assert.deepEqual(writes, ["2"]);
  assert.equal(results.length, 1);
  const same = await changeRoles(
    {
      get: async () => ({ user: { id: "2" }, roles: ["20"] }),
      memberRole: async () => {
        throw Error("No write");
      },
    },
    "10",
    "20",
    ["2"],
    true,
    signal(),
    () => {},
  );
  assert.equal(same[0].state, "unchanged");
});
test("Toplu ayrılma üyelik listesini doğrular, belirsiz sonuçtan sonra devam etmez", async () => {
  const writes = [];
  const api = {
    guilds: async () => [
      { id: "1", name: "A" },
      { id: "2", name: "B" },
    ],
    leaveGuild: async (id) => {
      writes.push(id);
      throw Error("Belirsiz");
    },
  };
  await assert.rejects(
    leaveGuilds(
      api,
      [
        { id: "1", name: "A" },
        { id: "2", name: "B" },
      ],
      signal(),
      () => {},
    ),
    /Belirsiz/,
  );
  assert.deepEqual(writes, ["1"]);
  const result = await leaveGuilds(
    {
      guilds: async () => [],
      leaveGuild: async () => {
        throw Error("No write");
      },
    },
    [{ id: "1", name: "A" }],
    signal(),
    () => {},
  );
  assert.equal(result[0].state, "unchanged");
});
