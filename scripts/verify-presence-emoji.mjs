import {revealTool} from "./ui-navigation.mjs";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
if (!process.env.STUDIO_PUPPETEER)
  throw Error(
    "STUDIO_PUPPETEER değişkeninde puppeteer-core giriş dosyasını belirt.",
  );
const { default: puppeteer } = await import(
  pathToFileURL(process.env.STUDIO_PUPPETEER).href
);
const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
try {
  const page = await browser.newPage(),
    errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on("request", (request) =>
    /^https?:/.test(request.url()) ? request.abort() : request.continue(),
  );
  await page.evaluateOnNewDocument(() => {
    window.isTauri = true;
    window.calls = [];
    window.connected = false;
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        window.calls.push({ command, args });
        if (command === "library") return [];
        if (command === "export_begin") return null;
        if (command === "presence_status")
          return {
            connected: window.connected,
            application_id: window.connected ? "123" : null,
          };
        if (command === "presence_publish") {
          window.connected = true;
          await new Promise((r) => setTimeout(r, 100));
          return;
        }
        if (command === "presence_clear") {
          window.connected = false;
          return;
        }
        if (command === "native_request") {
          const { url } = args.request;
          const reply = (body) => ({
            status: 200,
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          });
          if (url.endsWith("/users/@me"))
            return reply({ id: "300", username: "Deneme hesabı" });
          if (url.includes("/users/@me/guilds"))
            return reply([{ id: "100", name: "Tasarım topluluğu" }]);
          if (url.endsWith("/100/channels")) return reply([]);
          if (url.endsWith("/100/emojis"))
            return reply([
              { id: "1", name: "merhaba" },
              { id: "2", name: "dans", animated: true },
            ]);
          if (url.startsWith("https://cdn.discordapp.com/emojis/")) {
            assertNoCredential(args.request.headers);
            return {
              status: 200,
              headers: {
                "content-type": url.endsWith("gif") ? "image/gif" : "image/png",
              },
              body: [...atob(url.endsWith("gif") ? "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" : "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==")].map(c=>c.charCodeAt(0)),
            };
          }
        }
        throw Error("Unexpected bridge command");
      },
    };
    function assertNoCredential(headers) {
      if (Object.keys(headers).length) throw Error("CDN credential leak");
    }
  });
  const click = async (label) => {
    await revealTool(page, label);

    await page.waitForFunction(
      (label) =>
        [...document.querySelectorAll("button")].some(
          (b) => b.offsetWidth && !b.disabled && (b.textContent.trim() === label || b.getAttribute("aria-label") === label),
        ),
      {},
      label,
    );
    await page.evaluate(
      (label) =>
        [...document.querySelectorAll("button")]
          .find(
            (b) =>
              b.offsetWidth && !b.disabled && (b.textContent.trim() === label || b.getAttribute("aria-label") === label),
          )
          .click(),
      label,
    );
  };
  await page.setViewport({ width: 1200, height: 900 });
  await page.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
  await page.type(".connectionForm input", "mock-only");
  await click("Giriş yap");
  await click("Rich Presence");
  assert.equal(
    await page.evaluate(
      () => window.calls.filter((c) => c.command === "presence_publish").length,
    ),
    0,
  );
  await page.type(".presenceEditor > .hookInput input", "123");
  await click("Discord'da yayınla");
  await page.waitForFunction(
    () => document.querySelector(".presenceState").textContent === "Bağlı",
  );
  assert.equal(
    await page.evaluate(
      () => window.calls.filter((c) => c.command === "presence_publish").length,
    ),
    1,
  );
  await click("Konuşmalar");
  await click("Rich Presence");
  assert.equal(
    await page.$eval(".presenceEditor > .hookInput input", (el) => el.value),
    "123",
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document.getAnimations().map((a) => a.finished.catch(() => {})),
    );
  });
  await page.screenshot({ path: "Rich-Presence.png" });
  await click("Yayını kaldır");
  await page.waitForFunction(
    () =>
      document.querySelector(".presenceState").textContent === "Yayın kapalı",
  );
  assert.equal(
    await page.evaluate(
      () => window.calls.filter((c) => c.command === "presence_clear").length,
    ),
    1,
  );
  await click("Konuşmalar");
  await click("Tasarım topluluğu");
  await click("Emojiler");await click("Emojileri getir");
  await page.waitForSelector(".emojiTile");
  assert.equal(
    await page.$$eval(".emojiTile[aria-pressed=true]", (els) => els.length),
    2,
  );
  await click("Seçimi temizle");
  assert.equal(
    await page.$eval(".emojiArchive .primary", (b) => b.disabled),
    true,
  );
  await click("Görünenleri seç");
  await page.waitForFunction(()=>document.querySelectorAll(".emojiTile img").length===2 && [...document.querySelectorAll(".emojiTile img")].every(img=>img.naturalWidth>0));
  await click("Seçilenleri arşivle");
  await page.waitForFunction(() =>
    document
      .querySelector(".emojiArchive > .workspaceStatus")
      .textContent.includes("Arşiv tamamlandı"),
  );
  assert.equal(
    await page.evaluate(
      () =>
        window.calls.filter(
          (c) =>
            c.command === "native_request" &&
            c.args.request.url.includes("/emojis/"),
        ).length,
    ),
    4,
  );
  await page.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})));});
  await page.screenshot({ path: "Emoji-Arsivi.png" });
  await page.setViewport({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  await page.evaluate(() =>
    document
      .querySelector(".hamburger,button[aria-label='Menüyü aç']")
      ?.click(),
  );
  // Sidebar navigation uses the same mounted components on narrow screens.
  await page.evaluate(() =>
    [...document.querySelectorAll(".sidebar button")]
      .find((b) => b.textContent.trim() === "Rich Presence")
      ?.click(),
  );
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  await page.reload();
  await page.type("#loginToken", "mock-only");
  await click("Giriş yap");
  await page.waitForSelector(".sidebar");
  await page.evaluate(() =>
    [...document.querySelectorAll(".sidebar button")]
      .find((b) => b.textContent.trim() === "Rich Presence")
      ?.click(),
  );
  await page.waitForSelector(".presenceEditor");
  assert.equal(
    await page.$eval(".presenceEditor > .hookInput input", (el) => el.value),
    "123",
  );
  assert.equal(
    await page.evaluate(
      () => window.calls.filter((c) => c.command === "presence_publish").length,
    ),
    0,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS: bridge-mocked publish/clear, no auto publish, draft retention/reload, emoji PNG/GIF archive with credential isolation, narrow layout. All external network blocked.",
  );
} finally {
  await browser.close();
}
