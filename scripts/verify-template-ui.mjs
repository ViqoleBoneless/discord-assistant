import {revealTool} from "./ui-navigation.mjs";
const { default: puppeteer } = await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const b = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
try {
  const p = await b.newPage(),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setRequestInterception(true);
  p.on("request", (r) => (/^https?:/.test(r.url()) ? r.abort() : r.continue()));
  await p.evaluateOnNewDocument(() => {
    const everyone = {
      id: "100",
      name: "@everyone",
      permissions: "1024",
      color: 0,
      position: 0,
    };
    const srcRoles = [
      everyone,
      { id: "11", name: "Moderatör", permissions: "0", color: 0, position: 1, managed: true },
      { id: "12", name: "Üye", permissions: "0", color: 0, position: 2 },
    ];
    const srcChannels = [
      {
        id: "21",
        name: "Topluluk",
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
          { id: "100", type: 0, allow: "0", deny: "1024" },
          { id: "11", type: 0, allow: "1024", deny: "0" },
          { id: "12", type: 0, allow: "1024", deny: "0" },
        ],
      },
    ];
    window.posts = [];
    window.everyoneWrites = [];
    srcChannels.push(
      ...[5, 13, 15, 16].map((type, i) => ({
        id: String(23 + i),
        name: "kanal_" + type,
        type,
        position: i + 2,
        parent_id: "21",
        permission_overwrites: [],
        ...(type === 13 ? { bitrate: 64000 } : {}),
        ...(type === 15 || type === 16
          ? {
              available_tags: [
                {
                  id: String(40 + i),
                  name: "Haber",
                  moderated: false,
                  emoji_name: "📣",
                  emoji_id: null,
                },
              ],
              default_reaction_emoji: { emoji_id: null, emoji_name: "👍" },
              default_sort_order: 1,
              flags: 16,
            }
          : {}),
        ...(type === 15 ? { default_forum_layout: 2 } : {}),
      })),
      { id: "29", name: "kilitli", type: 0, position: 2, parent_id: "21", permission_overwrites: [] },
      { id: "30", name: "desteklenmeyen_kanal", type: 14, parent_id: "21" },
    );
    const roles = () =>
      JSON.parse(
        localStorage.getItem("fake_roles") ||
          JSON.stringify([
            { ...everyone, id: "200", permissions: "0" },
            { ...everyone, id: "201", name: "Hedef üye", position: 1 },
          ]),
      );
    const channels = () =>
      JSON.parse(
        localStorage.getItem("fake_channels") ||
          '[{"id":"99","type":16,"name":"mevcut_medya","position":0,"permission_overwrites":[]}]',
      );
    window.fetch = async (url, opts = {}) => {
      if (url.endsWith("/200/roles/200") && opts.method === "PATCH") {
        const { permissions } = JSON.parse(opts.body);
        window.everyoneWrites.push(permissions);
        const updated = roles().map((role) => role.id === "200" ? { ...role, permissions } : role);
        localStorage.setItem("fake_roles", JSON.stringify(updated));
        return Response.json(updated[0]);
      }
      if (opts.method === "POST") {
        const payload = JSON.parse(opts.body);
        window.posts.push({ url, payload });
        if (payload.name === "kilitli" && !localStorage.getItem("fake_channel_allowed")) {
          return Response.json({ code: 50013 }, { status: 403 });
        }
        if (url.endsWith("/roles")) {
          const r = { ...payload, id: String(498 + roles().length), position: 1 };
          localStorage.setItem("fake_roles", JSON.stringify([...roles(), r]));
          return Response.json(r);
        }
        const c = {
          ...payload,
          id: String(600 + channels().length),
          parent_id: payload.parent_id ?? null,
        };
        localStorage.setItem(
          "fake_channels",
          JSON.stringify([...channels(), c]),
        );
        return Response.json(c, { status: 201 });
      }
      if (url.endsWith("/users/@me"))
        return Response.json({ id: "300", username: "Deneme hesabı" });
      if (url.includes("/users/@me/guilds"))
        return Response.json([
          { id: "100", name: "Kaynak topluluk" },
          { id: "200", name: "Hedef topluluk" },
        ]);
      if (url.endsWith("/100/roles")) return Response.json(srcRoles);
      if (url.endsWith("/100/channels")) return Response.json(srcChannels);
      if (url.endsWith("/200/roles")) return Response.json(roles());
      if (url.endsWith("/200/channels")) return Response.json(channels());
      if (url.endsWith("/guilds/200"))
        return Response.json({
          id: "200",
          features: ["NEWS", "COMMUNITY"],
          premium_tier: 0,
        });
      throw Error("Unexpected API");
    };
  });
  const click = async (label) => {
    await revealTool(p, label);

    await p.waitForFunction(
      (s) =>
        [...document.querySelectorAll("button")].some(
          (b) => b.offsetWidth && !b.disabled && (b.textContent.trim() === s || b.getAttribute("aria-label") === s),
        ),
      {},
      label,
    );
    await p.evaluate(
      (s) =>
        [...document.querySelectorAll("button")]
          .find(
            (b) => b.offsetWidth && !b.disabled && (b.textContent.trim() === s || b.getAttribute("aria-label") === s),
          )
          .click(),
      label,
    );
  };
  await p.setViewport({ width: 1200, height: 810 });
  await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
  async function login() {
    await p.type(".connectionForm input", "mock-only");
    await click("Giriş yap");
    await p.waitForSelector(".guildList");
  }
  await login();
  await click("Kopyalayıcı");
  await p.click('.guildPicker [aria-label="Kaynak sunucu seç"]');await p.click('.pickerOptions button:first-child');
  await p.waitForSelector(".templateList");
  await click("Kaynağı oku");
  await p.waitForFunction(() => document.querySelector(".templateList") &&
    document.querySelector(".templateStudio").textContent.includes("Desteklenmeyen türler ve bunlara bağlı kanallar atlandı · 1"));
  assert.doesNotMatch(await p.$eval(".templateList", (list) => list.textContent), /desteklenmeyen_kanal/);
  assert.ok(await p.evaluate(()=>document.body.textContent.includes("1 entegrasyon rolünün normal rol kopyası")));
  await p.click(".templateEditor > summary");
  const roleNames = '.templateEditor input[placeholder="Yeni rol adı"]';
  assert.equal((await p.$$(roleNames)).length, 1, "Only the ordinary role is renameable");
  await p.type(roleNames, "Topluluk Üyesi");
  await p.keyboard.press("Enter");
  await p.waitForSelector('.templateEditor input[aria-label="Topluluk Üyesi yeni adı"]');
  await p.type(roleNames, "   ");
  await p.click(".templateEditor > button.textButton");
  assert.ok(await p.$('.templateEditor input[aria-label="Topluluk Üyesi yeni adı"]'));
  await p.click('.guildPicker [aria-label="Hedef sunucu seç"]');await p.click('.pickerOptions button:first-child');
  await click("Aktarımı incele");
  await p.waitForSelector("dialog[aria-labelledby=templateConfirmTitle][open]");
  assert.equal(await p.evaluate(() => window.posts.length), 0);
  assert.deepEqual(await p.evaluate(() => window.everyoneWrites), []);
  assert.match(
    await p.$eval("#templateConfirmTitle", (title) => title.closest("dialog").textContent),
    /Kaynağın @everyone temel izinleri hedefe uygulanır/,
  );
  await p.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document.getAnimations().map((a) => a.finished.catch(() => {})),
    );
  });
  await p.screenshot({ path: "Sablon-Aktarimi.png" });
  await p.evaluate(() =>
    document
      .querySelector(
        "dialog[aria-labelledby=templateConfirmTitle] .deliveryFoot .textButton",
      )
      .click(),
  );
  assert.equal(
    await p.evaluate(() => localStorage.getItem("discordasistan.clone.v1")),
    null,
  );
  await click("Aktarımı incele");
  await p.type(
    "dialog[aria-labelledby=templateConfirmTitle] .hookInput input",
    "AKTAR",
  );
  await click("Şablonu uygula");
  await p.waitForFunction(() =>
    document
      .querySelector(
        "dialog[aria-labelledby=templateConfirmTitle] [role=status]",
      )
      .textContent.includes("Aktarım atlamalarla tamamlandı"),
  );
  const posts = await p.evaluate(() => window.posts);
  assert.equal(posts.length, 9);
  const createdRoles = posts.filter(({ url }) => url.endsWith("/roles"));
  assert.deepEqual(createdRoles.map(({ payload }) => payload.name), ["Topluluk Üyesi", "Moderatör"]);
  assert.deepEqual(await p.evaluate(() => window.everyoneWrites), ["1024"]);
  const data = await p.evaluate(() =>
    JSON.parse(localStorage.getItem("fake_channels")),
  );
  assert.equal(data[2].parent_id, "601");
  assert.deepEqual(
    data[2].permission_overwrites.map((o) => o.id),
    ["200", "501", "500"],
  );
  assert.deepEqual(
    data.slice(3).map((c) => c.type),
    [5, 13, 15, 16],
  );
  assert.equal(data[5].available_tags[0].id, undefined);
  assert.equal(data[5].default_forum_layout, 2);
  assert.equal(data[6].default_reaction_emoji.emoji_name, "👍");
  await p.evaluate(() =>
    document
      .querySelector(
        "dialog[aria-labelledby=templateConfirmTitle] .deliveryFoot .textButton",
      )
      .click(),
  );
  const skipped = await p.$eval(".transferCheckpoint details", (details) => {
    details.open = true;
    return details.querySelector("li").textContent;
  });
  assert.match(skipped, /kilitli.*Discord izin vermedi/);
  await p.evaluate(() => localStorage.setItem("fake_channel_allowed", "1"));
  await p.reload();
  await login();
  await click("Kopyalayıcı");
  await click("Aktarıma devam et");
  await p.type(
    "dialog[aria-labelledby=templateConfirmTitle] .hookInput input",
    "AKTAR",
  );
  await click("Şablonu uygula");
  await p.waitForFunction(() =>
    document
      .querySelector(
        "dialog[aria-labelledby=templateConfirmTitle] [role=status]",
      )
      .textContent.includes("Aktarım tamamlandı"),
  );
  assert.deepEqual(await p.evaluate(() => window.posts.map(({ payload }) => payload.name)), ["kilitli"]);
  assert.deepEqual(await p.evaluate(() => window.everyoneWrites), []);
  await p.setViewport({ width: 390, height: 844 });
  assert.ok(
    await p.$eval(
      "dialog[aria-labelledby=templateConfirmTitle]",
      (d) => d.getBoundingClientRect().right <= 390,
    ),
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS template capture, zero writes on cancel, permission mapping, skip on 403 and retry only missing channels after reload. All API responses mocked.",
  );
} finally {
  await b.close();
}
