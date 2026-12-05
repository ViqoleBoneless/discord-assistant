import {revealTool} from "./ui-navigation.mjs";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { writeFile, unlink } from "node:fs/promises";
import { importBackupZip } from "../src/backup-import.ts";
const { default: puppeteer } = await import(
  pathToFileURL(process.env.STUDIO_PUPPETEER).href
);
const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
const zipPath = resolve(".qa-volume.zip");
try {
  const p = await browser.newPage(),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setRequestInterception(true);
  p.on("request", (r) => (/^https?:/.test(r.url()) ? r.abort() : r.continue()));
  await p.evaluateOnNewDocument(() => {
    window.isTauri = true;
    window.reads = [];
    window.hold = true;
    window.writes = 0;
    const original = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      window.downloadBlob = blob;
      return original(blob);
    };
    document.addEventListener("click", (e) => {
      if (e.target.closest?.("a[download]")) e.preventDefault();
    });
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args = {}) => {
        if (cmd === "library" || cmd === "vault_list") return [];
        if (cmd === "export_begin") { window.exportChunks=[]; window.exportName=args.name; return "test-export"; }
        if (cmd === "export_chunk") { window.exportChunks.push(new Uint8Array(args.bytes)); return; }
        if (cmd === "export_finish") { window.downloadBlob=new Blob(window.exportChunks,{type:window.exportName.endsWith('.zip')?'application/zip':'application/octet-stream'}); return; }
        if (cmd === "export_cancel") return;
        if (cmd !== "native_request") throw Error("Unexpected command");
        const r = args.request,
          u = r.url,
          json = (b) => ({
            status: 200,
            headers: { "content-type": "application/json" },
            body: JSON.stringify(b),
          });
        if (r.method !== "GET") {
          window.writes++;
          throw Error("No mutations allowed");
        }
        if (u.endsWith("/users/@me"))
          return json({ id: "300", username: "Deneme" });
        if (u.includes("/users/@me/guilds"))
          return json([{ id: "100", name: "Büyük yedek testi" }]);
        if (u.endsWith("/100/channels"))
          return json([{ id: "10", name: "genel", type: 0 }]);
        if (u.includes("/messages?")) {
          const before = BigInt(new URL(u).searchParams.get("before"));
          window.reads.push(String(before));
          if (window.hold) {
            window.hold = false;
            await new Promise((resolve) => (window.releasePage = resolve));
          }
          const rows = [];
          for (let i = 0; i < 700; i++) {
            const id = String(10000 - i);
            if (BigInt(id) < before && rows.length < 100)
              rows.push({
                id,
                content: "row_" + i + " " + "x".repeat(100000),
                timestamp: "2026-11-05T10:00:00Z",
                author: { id: "300", username: "Test" },
                attachments: [],
              });
          }
          return json(rows);
        }
        throw Error("Unexpected GET " + u);
      },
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
  await p.setViewport({ width: 1280, height: 900 });
  await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
  await p.type(".connectionForm input[type=password]", "mock-only");
  await click("Giriş yap");
  await click("Konuşmalar");await click("Yedekler ve devam eden işler");
  await click("Kanalları oku");
  await click("Yedeği başlat");
  await p.waitForFunction(() => window.releasePage);
  await click("İşlem merkezi");
  await click("İşi durdur");
  await p.evaluate(() => window.releasePage());
  await p.waitForFunction(() =>
    document
      .querySelector(".liveTasks")
      .textContent.includes("Etkin işler · 0"),
  );
  assert.equal(await p.evaluate(() => window.reads.length), 1);
  await click("İlgili bölümü aç / devamı incele");
  await p.waitForSelector(".backupStudio");
  await click("Devam et");
  await p.waitForFunction(
    () =>
      document
        .querySelector(".backupStudio > [role=status]")
        ?.textContent.includes("Seçilen kapsam tamamlandı"),
    { timeout: 60000 },
  );
  assert.equal(await p.evaluate(() => window.reads.length), 8);
  assert.equal(await p.evaluate(() => window.writes), 0);
  await click("Yedek kasası");
  await click("Yedeği aç");
  await p.waitForSelector(".backupReaderMessages .message");
  assert.equal(await p.$eval('.backupReaderFilters select', e=>e.value), '');
  await click("ZIP indir");
  await click("Cilt planını hazırla");
  await p.waitForFunction(
    () => document.querySelectorAll(".backupVolumes .resourceRow").length > 1,
    { timeout: 60000 },
  );
  const parts = await p.$$eval(
    ".backupVolumes .resourceRow",
    (rows) => rows.length,
  );
  assert.ok(parts >= 9);
  await p.evaluate(() =>
    document.querySelector(".backupVolumes .resourceRow button").click(),
  );
  await p.waitForSelector(".backupReaderMessages .message");
  assert.match(
    await p.$eval("main", (e) => e.innerText),
    /Cilt 1/,
  );
  assert.equal(await p.evaluate(() => window.reads.length), 8);
  await p.evaluate(() =>
    [...document.querySelectorAll(".backupVolumes .resourceRow")]
      .at(-1)
      .querySelectorAll("button")[1]
      .click(),
  );
  await p.waitForFunction(() => window.downloadBlob, { timeout: 30000 });
  const base64 = await p.evaluate(
    () =>
      new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.readAsDataURL(window.downloadBlob);
      }),
  );
  const bytes = Buffer.from(base64, "base64"),
    archive = importBackupZip(bytes);
  assert.equal(archive.job.volume.index, parts);
  assert.ok(archive.job.channels[0].messages > 0);
  await writeFile(zipPath, bytes);
  await click("Tüm yedekler");
  await p.waitForSelector('input[type=file][accept=".zip"]');
  await (await p.$('input[type=file][accept=".zip"]')).uploadFile(zipPath);
  await p.waitForFunction(() =>
    document
      .querySelector("main")
      .textContent.includes("Yedekler ekleriyle içe aktarıldı"),
  );
  assert.equal(await p.$$(".backupVaultRow").then((x) => x.length), 2);
  await p.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("discordasistan-backups-v1", 1);
        open.onerror = reject;
        open.onsuccess = () => {
          const db = open.result,
            tx = db.transaction(["jobs", "pages", "assets"], "readwrite"),
            get = tx.objectStore("jobs").getAll();
          get.onsuccess = () => {
            const base = get.result.find((j) => !j.imported),
              id = crypto.randomUUID(),
              m = {
                id: "30",
                content: "Eski kayıt",
                timestamp: "2026-11-05T10:00:00Z",
                author: { id: "300", username: "Test" },
                attachments: [
                  {
                    id: "60",
                    filename: "test.bin",
                    size: 3,
                    url: "https://cdn.discordapp.com/attachments/10/60/test.bin",
                  },
                ],
              };
            window.legacyId = id;
            tx.objectStore("jobs").add({
              ...base,
              id,
              large: false,
              revision: 1,
              textBytes: new TextEncoder().encode(JSON.stringify([m])).length,
              assetBytes: 0,
              channels: [
                {
                  id: "10",
                  name: "genel",
                  cursor: "30",
                  pages: 1,
                  messages: 1,
                  status: "done",
                },
              ],
            });
            tx.objectStore("pages").add({
              job: id,
              channel: "10",
              index: 0,
              messages: [m],
            });
            tx.objectStore("assets").add({
              job: id,
              key: "attachments/10/60_test.bin",
              id: "60",
              name: "test.bin",
              size: 3,
              url: m.attachments[0].url,
              message: "30",
              channel: "10",
              status: "skipped",
              error: "Ek dosya bütçesi 64 MB sınırına ulaştı.",
            });
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = reject;
        };
      }),
  );
  await click("Konuşmalar");await click("Yedekler ve devam eden işler");
  await p.click('[aria-label="Yedek listesini yenile"]');
  await click("Büyük yedek moduna geçir");
  await p.waitForSelector("dialog[open] input");
  await p.type("dialog[open] input", "ONAYLA");
  await click("Onaylanan işlemi uygula");
  await click("Kapat");
  await p.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("discordasistan-backups-v1", 1);
        open.onerror = reject;
        open.onsuccess = () => {
          const db = open.result,
            tx = db.transaction(["jobs", "pages", "assets"], "readwrite"),
            job = tx.objectStore("jobs").get(window.legacyId),
            asset = tx
              .objectStore("assets")
              .get([window.legacyId, "attachments/10/60_test.bin"]);
          job.onsuccess = () => {
            if (!job.result.large || job.result.phase !== "messages")
              throw Error("Upgrade failed");
          };
          asset.onsuccess = () => {
            if (asset.result.status !== "pending")
              throw Error("Budget skip was not reset");
          };
          tx.objectStore("jobs").delete(window.legacyId);
          tx.objectStore("pages").delete([window.legacyId, "10", 0]);
          tx.objectStore("assets").delete([
            window.legacyId,
            "attachments/10/60_test.bin",
          ]);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = reject;
        };
      }),
  );
  assert.equal(await p.evaluate(() => window.reads.length), 8);
  await p.reload();
  await p.type("#loginToken", "mock-only");
  await click("Giriş yap");
  await click("Yedek kasası");
  await p.waitForFunction(
    () => document.querySelectorAll(".backupVaultRow").length === 2,
  );
  assert.equal(await p.evaluate(() => window.writes), 0);
  await click("İşlem merkezi");
  await p.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document.getAnimations().map((a) => a.finished.catch(() => {})),
    );
  });
  await p.screenshot({ path: "Buyuk-Yedek-Islem-Merkezi.png" });
  await p.setViewport({ width: 390, height: 844 });
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS actual 70 MB IndexedDB backup, central stop commits in-flight page, history navigation and duplicate-free resume, bounded volume plan/read/export/import, stable reload, zero Discord mutations. API mocked.",
  );
} finally {
  await browser.close();
  await unlink(zipPath).catch(() => {});
}
