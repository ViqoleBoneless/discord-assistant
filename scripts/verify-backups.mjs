import {revealTool} from "./ui-navigation.mjs";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync, strFromU8 } from "fflate";
if (!process.env.STUDIO_PUPPETEER)
  throw Error("STUDIO_PUPPETEER giriş dosyası gerekli.");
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
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on("request", (r) =>
    /^https?:/.test(r.url()) ? r.abort() : r.continue(),
  );
  await page.evaluateOnNewDocument(() => {
    window.isTauri = true;
    window.calls = [];
    const objectURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      window.downloadBlob = blob;
      return objectURL(blob);
    };
    document.addEventListener("click", (event) => {
      if (event.target.closest?.("a[download]")) event.preventDefault();
    });
    window.__TAURI_INTERNALS__ = {
      invoke: async (command, args) => {
        if (command === "library") return [];
        if (command === "export_begin") { window.exportChunks=[]; window.exportName=args.name; return "test-export"; }
        if (command === "export_chunk") { window.exportChunks.push(new Uint8Array(args.bytes)); return; }
        if (command === "export_finish") { window.downloadBlob=new Blob(window.exportChunks,{type:window.exportName.endsWith('.zip')?'application/zip':'application/octet-stream'}); return; }
        if (command === "export_cancel") return;
        if (command !== "native_request") throw Error("Unknown command");
        const request = args.request,
          url = request.url;
        window.calls.push({ url, method: request.method });
        const json = (value) => ({
          status: 200,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(value),
        });
        if (url.endsWith("/users/@me"))
          return json({ id: "300", username: "Deneme" });
        if (url.includes("/users/@me/guilds"))
          return json([{ id: "100", name: "Yedek topluluğu" }]);
        if (url.endsWith("/100/channels"))
          return json([
            { id: "10", name: "genel", type: 0 },
            { id: "20", name: "dosyalar", type: 0 },
          ]);
        if (url.includes("/messages?limit=100")) {
          const parsed = new URL(url),
            channel = parsed.pathname.split("/")[4],
            before = BigInt(parsed.searchParams.get("before"));
          const cursors = JSON.parse(
            localStorage.getItem("qa_cursors") || "[]",
          );
          cursors.push({ channel, before: String(before) });
          localStorage.setItem("qa_cursors", JSON.stringify(cursors));
          if (channel === "10" && before === 401n) await new Promise(resolve => setTimeout(resolve, 800));
          if (channel === "10")
            return json(
              Array.from({ length: 201 }, (_, i) => ({
                id: String(500 - i),
                content: "Mesaj " + (500 - i),
                timestamp: "2026-11-04T10:00:00Z",
                author: { id: "300", username: "Deneme" },
                attachments: [],
              }))
                .filter((m) => BigInt(m.id) < before)
                .slice(0, 100),
            );
          return json([
            {
              id: "1000",
              content: "<img src=x onerror=bad()>",
              timestamp: "2026-11-04T11:00:00Z",
              author: { id: "300", username: "Deneme" },
              attachments: [
                {
                  id: "30",
                  filename: "deneme.txt",
                  size: 3,
                  url: "https://cdn.discordapp.com/attachments/20/30/deneme.txt?ex=a&is=b&hm=c",
                },
              ],
            },
          ]);
        }
        if (url.startsWith("https://cdn.discordapp.com/attachments/")) {
          if (Object.keys(request.headers).length)
            throw Error("CDN credential leak");
          return {
            status: 200,
            headers: { "content-type": "application/octet-stream" },
            body: [97, 98, 99],
          };
        }
        throw Error("Unknown URL");
      },
    };
  });
  const click = async (label) => {
    await revealTool(page, label);

    console.log("UI", label);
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
  async function login() {
    await page.type(".connectionForm input", "mock-only");
    await click("Giriş yap");
    await page.waitForSelector(".guildList");
    await click("Konuşmalar");await click("Yedekler ve devam eden işler");
  }
  await page.setViewport({ width: 1200, height: 1000 });
  await page.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
  await login();
  await click("Kanalları oku");
  await page.waitForSelector(".backupChannels label");
  await page.evaluate(() => {
    const input = [...document.querySelectorAll(".backupSetup label")]
      .find((l) => l.textContent.includes("Büyük sunucular"))
      .querySelector("input");
    if (input.checked) input.click();
  });
  await click("Yedeği başlat");
  await page.waitForFunction(() =>
    document.querySelector(".backupJob p")?.textContent.startsWith("100 mesaj"),
  );
  await click("Durdur");
  await page.waitForFunction(() =>
    document
      .querySelector(".backupStudio [role=status]")
      .textContent.includes("Durduruldu"),
  );
  const firstCursor = await page.evaluate(
    () => JSON.parse(localStorage.getItem("qa_cursors"))[0].before,
  );
  await page.reload();
  await login();
  assert.equal(
    await page.evaluate(
      () => window.calls.filter((c) => c.url.includes("/messages?")).length,
    ),
    0,
  );
  await click("Devam et");
  await page.waitForFunction(() =>
    document
      .querySelector(".backupStudio [role=status]")
      .textContent.includes("Seçilen kapsam tamamlandı"),
  );
  assert.ok(
    await page.$eval(".backupJob p", (p) =>
      p.textContent.startsWith("202 mesaj"),
    ),
  );
  assert.equal(
    await page.evaluate(
      (first) =>
        JSON.parse(localStorage.getItem("qa_cursors")).filter(
          (c) => c.channel === "10" && c.before === first,
        ).length,
      firstCursor,
    ),
    1,
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document.getAnimations().map((a) => a.finished.catch(() => {})),
    );
  });
  await page.screenshot({ path: "Kanal-Yedekleri.png" });
  await click("ZIP indir");
  await page.waitForFunction(
    () => window.downloadBlob?.type === "application/zip",
  );
  const bytes = new Uint8Array(
    await page.evaluate(async () => [
      ...new Uint8Array(await window.downloadBlob.arrayBuffer()),
    ]),
  );
  const files = unzipSync(bytes),
    manifest = JSON.parse(strFromU8(files["manifest.json"]));
  assert.equal(manifest.complete, true);
  assert.equal(manifest.job.channels[0].messages, 201);
  assert.equal(strFromU8(files["attachments/20/30_deneme.txt"]), "abc");
  assert.match(strFromU8(files["viewer/data/20/page-00001.js"]), /&lt;img/);
  await click("Hesap değiştir / Çıkış yap");
  await page.type("#loginToken", "mock-only");
  await click("Giriş yap");
  await click("Yedek kasası");
  await click("Yedeği aç");
  await page.waitForSelector(".backupReaderFilters select", { visible: true });
  assert.equal(
    await page.$eval(".backupReaderFilters select", (s) => s.value),
    "",
  );
  await page.type('input[aria-label="Yedek mesajlarında ara"]', "Mesaj 300");
  await page.waitForFunction(() =>
    document
      .querySelector(".backupReaderMessages")
      .textContent.includes("Mesaj 300"),
  );
  assert.equal(
    await page.$$eval(".backupReaderMessages .message", (els) => els.length),
    1,
  );
  // Selecting another channel retains the search; clear through the keyboard.
  await page.click('input[aria-label="Yedek mesajlarında ara"]');
  await page.keyboard.down("Control");
  await page.keyboard.press("KeyA");
  await page.keyboard.up("Control");
  await page.keyboard.press("Backspace");
  await page.select(".backupReaderFilters select", "20");
  await page.waitForSelector(".backupReaderAsset button");
  await click("İndir");
  await page.waitForFunction(() => window.downloadBlob?.size === 3);
  assert.equal(await page.evaluate(() => window.downloadBlob.text()), "abc");
  assert.equal(
    await page.$$eval(".backupReaderMessages img", (els) => els.length),
    0,
  );
  await page.screenshot({ path: "Yedek-Kasasi.png" });
  await page.setViewport({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS real IndexedDB stop/reload/resume without duplicate reads, 202 messages, binary attachment persistence, ZIP manifest/transcripts, offline library/search/download, escaped content and narrow viewport. External network blocked.",
  );
} finally {
  await browser.close();
}
