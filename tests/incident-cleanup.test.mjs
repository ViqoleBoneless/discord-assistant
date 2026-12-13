import test from "node:test";
import assert from "node:assert/strict";
import { DiscordClient, DiscordError } from "../src/discord.ts";
import { imagePreviewUrl, incidentRange, scanIncident } from "../src/incident-cleanup.ts";
import { createIncidentFingerprinter, loadIncidentSample, matchIncidentSample, sameIncidentAttachments } from "../src/incident-sample.ts";
import { nativeFetch } from "../src/network.ts";
import { purgeMany } from "../src/purge.ts";

const snowflake = (timestamp, sequence = 0) =>
  ((BigInt(Date.parse(timestamp) - 1_420_070_400_000) << 22n) + BigInt(sequence)).toString();
const image = { filename: "capture.png", content_type: "image/png" };
const message = (channel, timestamp, sequence, extra = {}) => ({
  id: snowflake(timestamp, sequence), channel_id: channel, timestamp,
  author: { id: "123", username: "Me" }, content: "", pinned: false,
  attachments: [image], ...extra,
});

test("incident cleanup searches each server without listing channels or threads and purges only reviewed matches", async () => {
  const from = "2026-12-13T08:15:00Z";
  const to = "2026-12-13T08:19:00Z";
  const range = incidentRange(from, to);
  const dm = message("6", from, 0);
  const hiddenDm = message("12", to, 0);
  const channel = message("7", "2026-12-13T08:19:59.999Z", 0);
  const thread = message("8", from, 1);
  const textOnly = message("7", from, 2, { attachments: [] });
  const fullPage = Array.from({ length: 100 }, (_, index) => message("6", to, index + 1, {
    author: { id: "999", username: "Other" },
  }));
  const before = snowflake("2026-12-13T08:20:00Z");
  const min = (BigInt(dm.id) - 1n).toString();
  const controller = new AbortController();
  const calls = [];
  const opened = [];
  const searchCalls = [];
  const visibleFriend = { id: "41", username: "Visible DM" };
  const hiddenFriend = { id: "42", username: "Hidden DM" };
  const api = {
    guilds: async () => [{ id: "5", name: "Server" }, { id: "9", name: "Private" }, { id: "11", name: "Index pending" }, { id: "10", name: "Empty" }],
    get: async path => {
      if (path === "/users/@me/channels") return [{ id: "6", name: "A DM", type: 1, recipients: [visibleFriend] }];
      if (path === "/users/@me/relationships") return [visibleFriend, hiddenFriend].map(user => ({ id: user.id, type: 1, user }));
      assert.fail(path);
    },
    openDM: async (id, signal) => {
      assert.equal(signal, controller.signal);
      opened.push(id);
      assert.equal(id, hiddenFriend.id);
      return { id: "12", type: 1, recipients: [hiddenFriend] };
    },
    messages: async (id, beforeId, signal) => {
      assert.equal(signal, controller.signal);
      calls.push([id, beforeId]);
      if (id === "12") return [hiddenDm];
      assert.equal(id, "6");
      return beforeId === before ? fullPage : [dm, message("6", "2026-12-13T08:14:59Z", 0)];
    },
    searchGuildImages: async (guild, author, minId, maxId, signal) => {
      assert.equal(signal, controller.signal);
      searchCalls.push([guild, author, minId, maxId]);
      if (guild === "9") throw new DiscordError("No access", 403);
      if (guild === "11") return { indexing: true, retryAfter: 7 };
      const pages = new Map([[before, [channel]], [channel.id, [thread, textOnly, fullPage[0]]]]);
      const messages = guild === "5" ? pages.get(maxId) ?? [] : [];
      return { indexing: false, historicalIndexing: false, messages };
    },
  };
  const stages = [];
  const scan = await scanIncident(api, "123", range, controller.signal, (...stage) => stages.push(stage));
  assert.deepEqual(opened, ["42"]);
  assert.deepEqual(calls, [["6", before], ["6", fullPage[0].id], ["12", before]]);
  assert.deepEqual(searchCalls, [["5", "123", min, before], ["5", "123", min, channel.id], ["5", "123", min, thread.id], ["9", "123", min, before], ["11", "123", min, before], ["10", "123", min, before]]);
  assert.equal(scan.scanned, 2);
  assert.equal(scan.searchedGuilds, 2);
  assert.deepEqual(stages.slice(-3), [["guild", "Empty"], ["friend", "DM · Hidden DM"], ["dm", "DM · Hidden DM"]]);
  assert.match(scan.issues[0], /Private/);
  assert.match(scan.issues[1], /Index pending/);
  assert.deepEqual(scan.matches.map(({ message }) => message.id), [channel.id, hiddenDm.id, dm.id, thread.id]);

  const deleted = [];
  const reviewed = scan.matches.filter(match => match.channel !== "8" && match.channel !== "12");
  const result = await purgeMany({
    message: async channelId => channelId === "7" ? { ...channel, attachments: [] } : dm,
    deleteMessage: async (channelId, messageId) => { deleted.push([channelId, messageId]); return "deleted"; },
  }, reviewed.map(match => match.channel), reviewed.map(match => match.message), controller.signal, () => {}, 0);
  assert.deepEqual(deleted, [["6", dm.id]]);
  assert.deepEqual(result.changed, [channel.id]);
});

test("automatic hidden DM scans preserve results and stop opening more conversations at a rate limit", async () => {
  const sent = "2026-12-13T08:19:13Z";
  const match = message("100", sent, 1);
  const friends = ["41", "42", "43", "44"].map(id => ({ id, username: `Friend ${id}` }));
  const calls = [];
  const reads = [];
  const api = {
    guilds: async () => [],
    get: async path => path === "/users/@me/channels" ? [] : friends.map(user => ({ id: user.id, type: 1, user })),
    openDM: async id => {
      calls.push(id);
      if (id === "42") return { id: "101", type: 1, recipients: [friends[3]] };
      if (id === "43") throw new DiscordError("Discord rate limit", 429);
      assert.equal(id, "41");
      return { id: "100", type: 1, recipients: [friends[0]] };
    },
    messages: async channel => { reads.push(channel); return [match]; },
  };
  const scan = await scanIncident(api, "123", incidentRange("2026-12-13T08:15Z", "2026-12-13T08:30Z"), new AbortController().signal, () => {});
  assert.deepEqual(calls, ["41", "42", "43"]);
  assert.deepEqual(reads, ["100"]);
  assert.equal(scan.matches[0].message.id, match.id);
  assert.match(scan.issues[0], /Friend 42.*alıcısı doğrulanamadı/);
  assert.match(scan.issues[1], /Friend 43.*2 arkadaş DM’i taranamadı/);
});

test("Discord client requests only bounded indexed image searches and recognizes an indexing response", async () => {
  const sent = "2026-12-13T08:19:13Z";
  const hit = message("7", sent, 1, { guild_id: "5" });
  let calls = 0;
  const client = new DiscordClient("fixture", async (input, init) => {
    const url = new URL(input);
    assert.equal(url.pathname, "/api/v10/guilds/5/messages/search");
    assert.equal(url.search, "?author_id=123&min_id=10&max_id=1000&has=image&sort_by=timestamp&sort_order=desc&limit=25");
    assert.equal(init.method, "GET");
    calls++;
    if (calls === 1) return Response.json({ code: 110000, retry_after: 2 }, { status: 202 });
    return Response.json({ messages: [[{ ...hit, hit: true }, { ...hit, id: "7", hit: false }]], doing_deep_historical_index: true });
  });
  const signal = new AbortController().signal;
  assert.deepEqual(await client.searchGuildImages("5", "123", "10", "1000", signal), { indexing: true, retryAfter: 2 });
  assert.deepEqual(await client.searchGuildImages("5", "123", "10", "1000", signal), { indexing: false, historicalIndexing: true, messages: [{ ...hit, hit: true }] });
  await assert.rejects(client.searchGuildImages("5/6", "123", "10", "1000", signal), /Discord kimliği/);
  assert.equal(calls, 2);
});

test("sample cleanup matches reuploads in any image order and separates similarities", async () => {
  const sent = "2026-12-13T08:19:13Z";
  const range = incidentRange("2026-12-13T08:15Z", "2026-12-13T08:30Z");
  const signal = new AbortController().signal;
  const file = (url) => ({ ...image, url });
  const row = (sequence, urls, extra = {}) => ({
    channel: "6", location: "DM",
    message: message("6", sent, sequence, { attachments: urls.map(file), ...extra }),
  });
  const source = row(1, ["a/1", "b/1"], { content: "<@300>" });
  const link = `https://discord.com/channels/@me/6/${source.message.id}`;
  const sample = await loadIncidentSample({ message: async () => source.message }, "123", link, signal, async () => ({ digest: "fixture", visual: [] }));
  assert.equal(sample.source.message.id, source.message.id);
  assert.deepEqual(incidentRange(sample.from, sample.to), range);
  await assert.rejects(loadIncidentSample({ message: async () => source.message }, "999", link, signal), /bu hesaptan/);

  const copy = row(2, ["b/2", "a/2"], { content: "<@700>" });
  const similar = row(3, ["resized/3", "b/3"]);
  const duplicate = row(4, ["a/4", "a/4"]);
  const unavailable = row(5, ["b/5", "unavailable"]);
  const otherAuthor = row(6, ["a/6", "b/6"], { author: { id: "999", username: "Other" } });
  const withExtra = row(7, ["b/7", "a/7"], { attachments: [file("a/7"), file("b/7"), { filename: "notes.txt" }] });
  const unneeded = new Set(["a/6", "b/6"]);
  const matches = await matchIncidentSample(source, [copy, similar, duplicate, unavailable, otherAuthor, withExtra, source], range, signal, () => {}, async ({ url }) => {
    assert.ok(!unneeded.has(url));
    if (url === "unavailable") throw Error("unavailable");
    const digest = url.split("/")[0];
    const visual = { a: [1n], b: [0xffffn], resized: [3n] }[digest];
    return { digest, visual };
  });
  assert.deepEqual(new Map(matches.map(row => [row.message.id, row.similarity])), new Map([
    [copy.message.id, "exact"], [similar.message.id, "similar"], [unavailable.message.id, "unverified"],
    [withExtra.message.id, "similar"], [source.message.id, "exact"],
  ]));
});

test("sample images use the downloaded bytes despite a different metadata size and are cached before scanning", async () => {
  const sent = "2026-12-13T08:19:13Z";
  const sourceUrl = "https://cdn.discordapp.com/attachments/6/777/capture.png";
  const copyUrl = "https://cdn.discordapp.com/attachments/6/778/copy.png";
  const source = message("6", sent, 1, { attachments: [{ ...image, size: 543, url: sourceUrl }] });
  const copy = message("6", sent, 2, { attachments: [{ ...image, size: 567, url: copyUrl }] });
  const body = Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+l9sAAAAASUVORK5CYII=", "base64"));
  const requested = [];
  const fingerprint = createIncidentFingerprinter((input, init) => nativeFetch(input, init, async (_command, { request }) => {
    requested.push(request.url);
    assert.deepEqual(request.headers, {});
    return { status: 200, headers: { "content-type": "application/octet-stream" }, body };
  }));
  const result = row => ({ message: row, location: "DM", channel: "6" });
  const signal = new AbortController().signal;
  const link = `https://discord.com/channels/@me/6/${source.id}`;
  const sample = await loadIncidentSample({ message: async () => source }, "123", link, signal, fingerprint);
  assert.deepEqual(requested, [sourceUrl]);
  const matches = await matchIncidentSample(sample.source, [result(source), result(copy)], incidentRange(sample.from, sample.to), signal, () => {}, sample.fingerprint);
  assert.deepEqual(matches.map(row => row.similarity), ["exact", "exact"]);
  assert.deepEqual(requested, [sourceUrl, copyUrl]);

  for (const [response, expected] of [
    [new Response("<html>unavailable</html>", { headers: { "content-type": "text/html" } }), /capture\.png.*görsel dosyası/],
    [new Response(Uint8Array.from(body), { status: 206, headers: { "content-type": "image/png" } }), /capture\.png.*Discord’dan okunamadı/],
    [new Response(null, { headers: { "content-type": "image/png" } }), /capture\.png.*boş bir görsel/],
  ]) {
    await assert.rejects(loadIncidentSample({ message: async () => source }, "123", link, signal, createIncidentFingerprinter(async () => response)), expected);
  }
});

test("incident cleanup accepts a one-minute window and restricts image previews to Discord attachments", () => {
  const minute = "2026-12-13T08:19";
  const range = incidentRange(minute, minute);
  assert.equal(range.end - range.start, 60_000);
  assert.equal(incidentRange(minute, "2026-12-13T08:18"), null);
  assert.equal(imagePreviewUrl("https://example.org/attachments/a.png"), undefined);
  assert.equal(imagePreviewUrl("https://cdn.discordapp.com/attachments/a.png"), "https://cdn.discordapp.com/attachments/a.png");
});

test("cleanup accepts refreshed CDN signatures and rejects changed files", async () => {
  const url = "https://cdn.discordapp.com/attachments/6/777/capture.png";
  const time = "2026-12-13T08:19:13Z";
  const old = message("6", time, 20, { attachments: [{ ...image, id: "777", url: `${url}?ex=a&is=b&hm=c` }] });
  const rotated = { ...old, attachments: [{ ...old.attachments[0], url: `${url}?ex=d&is=e&hm=f` }] };
  assert.ok(sameIncidentAttachments(rotated.attachments, old.attachments));
  assert.equal(sameIncidentAttachments([{ ...rotated.attachments[0], url: url.replace("777", "778") }], old.attachments), false);
  const api = { message: async () => rotated, deleteMessage: async () => "deleted" };
  const result = await purgeMany(api, ["6"], [old], new AbortController().signal, () => {}, 0, sameIncidentAttachments);
  assert.deepEqual(result.deleted, [old.id]);
});
