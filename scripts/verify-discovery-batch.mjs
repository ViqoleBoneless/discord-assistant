import {revealTool} from "./ui-navigation.mjs";
import {installManagerBridge} from "./qa-manager-bridge.mjs";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const { default: puppeteer } = await import(
  pathToFileURL(process.env.STUDIO_PUPPETEER).href
);
const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
try {
  const p = await browser.newPage(),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setRequestInterception(true);
  p.on("request", (r) => (/^https?:/.test(r.url()) ? r.abort() : r.continue()));
  await p.evaluateOnNewDocument(() => {
    window.isTauri = true;
    window.writes = [];
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args = {}) => {
        if (cmd === "library" || cmd === "vault_list") return [];
        if (cmd !== "native_request") throw Error("Unknown command");
        const { url, method } = args.request;
        const json = (value) => ({
          status: 200,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(value),
        });
        if (method === "PUT") {
          window.writes.push(url);
          return new Promise(
            (resolve) =>
              (window.finishRole = () =>
                resolve({ status: 204, headers: {}, body: "" })),
          );
        }
        if (url.endsWith("/users/@me"))
          return json({ id: "300", username: "Test" });
        if (url.includes("/users/@me/guilds"))
          return json([{ id: "100", name: "Topluluk" }]);
        if (url.endsWith("/users/@me/channels"))
          return json([
            {
              id: "500",
              type: 1,
              recipients: [{ id: "400", username: "Arkadaş" }],
            },
          ]);
        if (url.endsWith("/100/channels"))
          return json([{ id: "10", name: "genel", type: 0, guild_id: "100" }]);
        if (url.endsWith("/threads/active"))
          return json({
            threads: [
              {
                id: "50",
                name: "Aktif konu",
                type: 11,
                guild_id: "100",
                parent_id: "10",
              },
            ],
          });
        if (url.includes("/threads/archived/public"))
          return json({
            threads: [
              {
                id: "51",
                name: "Arşiv konusu",
                type: 11,
                guild_id: "100",
                parent_id: "10",
                thread_metadata: { archive_timestamp: "2026-11-05T10:00:00Z" },
              },
            ],
            has_more: false,
          });
        if (url.endsWith("/100/roles"))
          return json([
            {
              id: "100",
              name: "@everyone",
              permissions: "1024",
              position: 0,
              color: 0,
            },
            { id: "20", name: "Üye", permissions: "0", position: 1, color: 0 },
          ]);
        if (url.includes("/members/"))
          return json({
            user: { id: url.split("/").at(-1), username: "Üye" },
            roles: [],
          });
        if (url.includes("/messages?")) {
          const before = new URL(url).searchParams.get("before");
          return json(
            Array.from({ length: 105 }, (_, i) => ({
              id: String(1200 - i),
              content: "Mesaj " + i,
              timestamp: "2026-11-05T10:00:00Z",
              author: { id: "300", username: "Test" },
              attachments: [],
            }))
              .filter((m) => !before || BigInt(m.id) < BigInt(before))
              .slice(0, 100),
          );
        }
        throw Error("Unknown fixture URL");
      },
    };
  });
await installManagerBridge(p);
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
  await p.setViewport({ width: 1200, height: 1000 });
  await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
  await p.type(".connectionForm input[type=password]", "mock-only");
  await click("Giriş yap");
  await p.waitForSelector(".guildList");
  await p.click('.conversationSources button:last-child');
  await click("Konuşmaları oku");
  await p.waitForFunction(()=>document.querySelector('.dmBackups')?.textContent.includes('Arkadaş'));
  assert.equal(await p.evaluate(() => window.writes.length), 0);
  await p.click('.conversationSources button:first-child');
  await p.click('.guildList button[aria-label="Topluluk"]');
  await click("Konuları keşfet");
  await click("Konuşmaları oku");
  await p.waitForFunction(()=>document.querySelector('.conversationStudio')?.textContent.includes('Aktif konu'));
  await click("Mesajları aç");await click("Geçmişi tara / devam et");
  await p.waitForFunction(()=>document.querySelector('.conversationStudio')?.textContent.includes('105 mesaj.'));
  assert.equal(await p.$$eval('.conversationStudio .message',r=>r.length),105);
  assert.equal(await p.evaluate(()=>window.writes.length),0);
  await click("Listeye dön");
  await p.select(".conversationStudio .archiveFilters select", "public");
  await click("Üst kanalları oku");
  await p.select(
    ".conversationStudio .archiveFilters label:last-child select",
    "10",
  );
  await click("Konuşmaları oku");
  await p.waitForFunction(() =>
    document
      .querySelector(".conversationStudio")
      .textContent.includes("Arşiv konusu"),
  );
  await click("Konuşmalar");await p.click('.conversationSources button:last-child');
  await p.waitForFunction(()=>document.querySelector('.dmBackups')?.textContent.includes('Arkadaş'));
  assert.ok(await p.$('.dmBackups .resourceRow .primary'));
  await click("Sunucu Yönetimi");await click("Roller ve üyeler");await click("Seçili kişilere toplu rol");
  await click("Rolleri oku");
  await p.waitForFunction(() =>
    document.querySelector(
      '.batchManager details:last-of-type > .hookInput select option[value="20"]',
    ),
  );
  await p.select(
    ".batchManager details:last-of-type > .hookInput select",
    "20",
  );
  await p.type(".batchManager textarea", "300\n301");
  await click("Rol değişikliğini incele");
  await p.waitForSelector("dialog[open]");
  assert.equal(await p.evaluate(() => window.writes.length), 0);
  await click("Vazgeç");
  await click("Rol değişikliğini incele");
  await p.waitForSelector("dialog[open] input");
  await p.type("dialog[open] input", "ONAYLA");
  await click("Onaylanan işlemi uygula");
  await p.waitForFunction(() => window.finishRole);
  await click("İşlem merkezinde izle");
  await click("İşlemi aç");
  await p.waitForSelector("dialog[open]");
  assert.equal(await p.evaluate(() => window.writes.length), 1);
  await click("İşlem merkezinde izle");
  await click("İşi durdur");
  await p.evaluate(() => window.finishRole());
  await p.waitForFunction(() =>
    document
      .querySelector(".liveTasks")
      .textContent.includes("Etkin işler · 0"),
  );
  assert.equal(await p.evaluate(() => window.writes.length), 1);
  await p.evaluate(() =>
    [...document.querySelectorAll(".deliveryList article")]
      .find((a) => a.textContent.includes("Durduruldu"))
      .querySelector("button")
      .click(),
  );
  await p.waitForSelector(".batchManager");
  assert.equal(await p.evaluate(() => window.writes.length), 1);
  await p.screenshot({ path: "Toplu-Islemler.png" });
  await p.setViewport({ width: 390, height: 844 });
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS DM backup discovery and 105-message thread scan, active/archived thread browsing, DM backup source, zero-write batch cancel, in-flight role stop preserves first result and blocks second, narrow viewport. API mocked; no real writes.",
  );
} finally {
  await browser.close();
}
