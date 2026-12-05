import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { preview } from "vite";

const { default: puppeteer } = await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const server = await preview({ preview: { host: "127.0.0.1", port: 1438, strictPort: true } });
const origin = "http://127.0.0.1:1438";
const output = "qa-results/workspace-polish";
let browser;

try {
  browser = await puppeteer.launch({
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  await mkdir(output, { recursive: true });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on("request", request => /^https?:/.test(request.url()) && new URL(request.url()).origin !== origin ?
    request.abort() : request.continue());
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem("discordasistan.language", "tr");
    window.isTauri = true;
    const entry = { id: "archive", name: "backup_fixture.json", count: 1, imported: 1 };
    const item = { id: "template", name: "Örnek sunucu", roles: 1, channels: 1, source: "studio", removable: false };
    const vaultBackup = {
      id: "vault-backup", version: 1, actor: "100", guild: { id: "200", name: "Yerel sunucu yedeği" },
      created: 2, upper: "400", channels: [{ id: "300", name: "genel", cursor: "400", pages: 0, messages: 0, status: "done" }],
      attachments: false, phase: "done", revision: 0, textBytes: 0, assetBytes: 0, error: "",
    };
    window.fixture = { imports: 0, opens: 0, templates: 0, stored: false, writes: [] };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      async invoke(command, args) {
        const state = window.fixture;
        switch (command) {
          case "library": return state.stored ? [entry] : [];
          case "import_backup": state.imports++; state.stored = true; return entry;
          case "open_archive":
            if (++state.opens === 1) throw Error("Fixture preview failure.");
            return { entry, messages: [{ author: "Test", text: "Örnek mesaj", date: "2026-11-19" }] };
          case "template_list":
            if (++state.templates === 1 || state.failTemplates) throw Error("Fixture list failure.");
            return [item];
          case "vault_list": return [];
          case "source_clients": return state.modification ? [{ id: "stable", installed: true, modification: state.modification }] : [];
          case "client_inventory":
          case "source_history": return [];
          case "download_guard_status":
            return { enabled: false, connected: false, key_set: state.keyConfigured ?? true, items: [] };
          case "native_request": {
            const path = new URL(args.request.url).pathname;
            const body = path.endsWith("/users/@me") ? { id: "300", username: "Studio Test" } : [];
            return { status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
          }
          case "updater_status": return { configured: false, currentVersion: "1.0.0" };
          case "archive_capabilities": return { version: 1 };
          case "archive_index":
            if (args.action === "catalog") return state.showVaultBackup ? [vaultBackup] : [];
            if (args.action === "ready") return true;
            if (args.action === "search") return { hits: [], total: 0, scanned: 0, authors: [] };
            return [];
          case "archive_storage":
            if (args.action === "configure") state.writes.push(args.payload);
            return { root: "C:/Fixture/Archive", bytes: 3, files: 1, savedBytes: 0, freeBytes: null,
              settings: { max_file_bytes: 512 * 1024 ** 2, max_bytes: 64 * 1024 ** 3, retention_days: 0 } };
          case "studio_maintenance":
            if (args.action === "list") return [];
            return { version: "1.0.0", os: "windows", archive: { database: "ok" } };
          default: throw Error("Unexpected fixture command " + command);
        }
      },
    };
  });

  async function button(label) {
    await page.waitForFunction(text => [...document.querySelectorAll("button")].some(
      element => element.offsetWidth && !element.disabled && element.textContent.trim() === text), {}, label);
    await page.evaluate(text => [...document.querySelectorAll("button")].find(
      element => element.offsetWidth && !element.disabled && element.textContent.trim() === text).click(), label);
  }
  const visibleText = text => page.waitForFunction(value => document.body.innerText.includes(value), {}, text);
  async function screenshot(name) {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations().filter(animation => animation.effect.getTiming().iterations !== Infinity)
        .map(animation => animation.finished.catch(() => {})));
    });
    await page.screenshot({ path: output + "/" + name + ".png" });
  }

  await page.setViewport({ width: 1200, height: 810 });
  await page.goto(origin);
  await visibleText("Çalışma alanını aç");
  await screenshot("login");
  await button("Hesap bağlamadan devam et");
  await page.waitForSelector(".homeArchive .primary");
  assert.equal(await page.$$eval(".homeTool:disabled", buttons => buttons.length), 0);
  assert.equal(await page.$eval(".homeArchive .primary", element => element.textContent.trim()), "Yedek içe aktar");
  await screenshot("overview-empty");
  await page.evaluate(() => {
    const input = document.querySelector("input[type=file]");
    const transfer = new DataTransfer();
    transfer.items.add(new File(["[]"], "backup_fixture.json", { type: "application/json" }));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await visibleText("Önizleme açılamadı.");
  await visibleText("Yedek kütüphaneye kaydedildi.");
  await screenshot("archive-preview-error");
  await button("Tekrar aç");
  await visibleText("Örnek mesaj");
  assert.equal(await page.evaluate(() => window.fixture.imports), 1);
  await page.click('.toast button[aria-label="Bildirimi kapat"]');
  await page.click('[data-tool="Genel bakış"]');
  await visibleText("Son arşivin");
  await screenshot("overview-populated");

  await page.click('[data-tool="Kütüphane"]');
  await button("Sunucu yapıları");
  await visibleText("Şablonlar okunamadı.");
  assert.doesNotMatch(await page.$eval(".templateLibrary", element => element.innerText), /Kayıtlı şablon bulunamadı|İlk şablonunu ekle/);
  await button("Tekrar dene");
  await visibleText("Örnek sunucu");
  await page.evaluate(() => { window.fixture.failTemplates = true; });
  await button("Kütüphaneyi yenile");
  await visibleText("Son yüklenen şablonlar gösteriliyor.");
  await visibleText("Örnek sunucu");
  await page.evaluate(() => { window.fixture.failTemplates = false; });
  await button("Tekrar dene");
  await page.waitForSelector(".templateLibrary .snapshotCompare");
  await page.type(".templateLibrary input[placeholder]", "eşleşmeyen");
  await visibleText("Aramana uygun şablon yok.");
  await button("Aramayı temizle");
  await visibleText("Örnek sunucu");

  await page.click('[data-tool="Ayarlar"]');
  await page.waitForSelector(".archiveStorageGrid input");
  const save = () => page.evaluate(() => [...document.querySelectorAll("button")].find(
    element => element.textContent === "Değişiklikleri kaydet").disabled);
  assert.equal(await save(), true);
  await page.$eval(".archiveStorageGrid input", input => input.focus());
  await page.keyboard.down("Control");
  await page.keyboard.press("KeyA");
  await page.keyboard.up("Control");
  await page.keyboard.type("256");
  assert.equal(await save(), false);
  await button("Değişiklikleri kaydet");
  await visibleText("Depo ayarları güncellendi.");
  assert.deepEqual(await page.evaluate(() => window.fixture.writes), [{ maxFileMiB: 256, maxGiB: 64, retentionDays: 0 }]);
  assert.equal(await save(), true);
  await button("Tanılamayı hazırla");
  await visibleText("Arşiv veritabanı kontrol edildi. Sorun bulunamadı.");
  assert.equal(await page.$eval(".diagnosticsDetails", element => element.open), false);
  await page.$eval(".diagnostics", element => element.scrollIntoView({ block: "center" }));
  await screenshot("diagnostics");

  await page.setViewport({ width: 760, height: 740 });
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await page.click(".quick");
  await page.waitForSelector(".commandPalette[open]");
  assert.equal(await page.$eval(".commandPalette", element => getComputedStyle(element).transitionDuration), "0s");
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.classList.contains("quick")), true);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.click(".quick");
  await page.type(".commandPalette input", "genel bakış");
  await page.keyboard.press("Enter");
  await visibleText("Son arşivin");
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "MAIN");
  await screenshot("overview-dark-760");

  await page.evaluate(() => { window.fixture.showVaultBackup = true; });
  await page.$eval('[data-tool="Kütüphane"]', element => element.click());
  await page.$eval('[data-tool="Genel bakış"]', element => element.click());
  await page.waitForFunction(() => document.querySelector(".homeArchive").textContent.includes("Yerel sunucu yedeği"));
  await button("Arşivi aç");
  await visibleText("Sohbet analizi");
  await visibleText("Eşleşen kayıt yok.");

  await page.setViewport({ width: 1200, height: 810 });
  await page.reload();
  await page.waitForSelector("#loginToken");
  await page.evaluate(() => {
    window.fixture.modification = "Tespit edilmedi";
    window.fixture.keyConfigured = false;
    const remember = document.querySelector(".loginRemember input");
    if (remember.checked) remember.click();
  });
  await page.type("#loginToken", "fixture-only");
  await button("Giriş yap");
  await visibleText("Vencord Studio’yu keşfet");
  assert.equal(await page.$eval('[data-tool="Genel bakış"]', element => element.getAttribute("aria-current")), "page");
  await screenshot("overview-vencord");
  await button("Kurulumu incele");
  await page.waitForSelector('.hookTabs [aria-pressed="true"]');
  assert.equal(await page.$eval('.hookTabs [aria-pressed="true"]', element => element.textContent), "Kurulum ve bakım");

  await page.evaluate(() => { window.fixture.modification = "Equicord"; });
  await page.click('[data-tool="Genel bakış"]');
  await visibleText("İndirme korumasını hazırla");
  await screenshot("overview-virustotal");
  await button("API anahtarını ekle");
  await page.waitForFunction(() => document.activeElement.id === "guard-api-key");
  await page.evaluate(() => {
    window.fixture.keyConfigured = true;
    window.dispatchEvent(new Event("focus"));
  });
  await page.click('[data-tool="Genel bakış"]');
  await visibleText("Konuşmalarına dön");
  await button("Konuşmaları aç");
  assert.equal(await page.$eval('[data-tool="Konuşmalar"]', element => element.getAttribute("aria-current")), "page");
  assert.deepEqual(errors, []);
  console.log("PASS Chrome: archive and template recovery, settings, motion, account landing, setup priority, direct API-key focus and configured fallback.");
} finally {
  try { await browser?.close(); }
  finally { await server.close(); }
}
