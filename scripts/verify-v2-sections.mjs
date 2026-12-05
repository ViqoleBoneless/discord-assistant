import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { revealTool } from "./ui-navigation.mjs";

const { default: puppeteer } = await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewport({ width: 1200, height: 900 });
  await page.setRequestInterception(true);
  page.on("request", request => /^https?:/.test(request.url()) ? request.abort() : request.continue());
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem("discordasistan.language", "tr");
    window.isTauri = true;
    window.calls = [];
    let applicationId = null, game = null;
    window.__TAURI_INTERNALS__ = { invoke: async (command, args = {}) => {
      window.calls.push({ command, args });
      if (["library", "vault_list", "client_inventory", "vencord_profiles"].includes(command)) return [];
      if (command === "updater_status") return { configured: false, currentVersion: "1.0.0" };
      if (command === "native_request") {
        const path = new URL(args.request.url).pathname;
        const body = path.endsWith("/users/@me") ? { id: "300", username: "Fixture" } : [];
        return { status: 200, headers: {}, body: JSON.stringify(body) };
      }
      if (command === "presence_status") return { connected: !!applicationId, application_id: applicationId, game };
      if (command === "presence_publish") {
        applicationId = args.applicationId;
        game = args.asGame ? { applicationId, name: args.activity.name, startedAt: args.activity.start_timestamp } : null;
        return;
      }
      if (command === "presence_clear") { applicationId = null; game = null; return; }
      if (command === "source_clients") return [{ id: "stable", installed: true, modification: "Vencord" }];
      if (command === "source_workspace") {
        await new Promise(resolve => setTimeout(resolve, 1200));
        return { root: `C:/Fixture/${args.variant}`, valid: true, exists: true, node: true, git: true, pnpm: true };
      }
      if (command === "source_history") {
        await new Promise(resolve => { window.finishHistory = resolve; });
        return [];
      }
      if (command === "source_plugins") return ["FixturePlugin"];
      if (command === "source_prepare") {
        return { ...args.request, ticket: "fixture", hash: "a".repeat(64), commands: [], plugins: [], files: 0, bytes: 0, script: "" };
      }
      throw Error(`Unexpected fixture command: ${command}`);
    } };
  });
  const click = async label => {
    await revealTool(page, label);
    const handle = await page.waitForFunction(name => [...document.querySelectorAll("button")]
      .find(button => button.offsetWidth && !button.disabled && button.textContent.trim() === name), {}, label);
    await handle.asElement().click();
    await handle.dispose();
  };
  const count = command => page.evaluate(name => window.calls.filter(call => call.command === name).length, command);
  const clock = () => page.$eval(".presenceClock", element => element.textContent);
  const screenshot = async name => {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity)
        .map(animation => animation.finished.catch(() => {})));
    });
    await page.screenshot({ path: `qa-results/${name}.png` });
  };
  await mkdir("qa-results", { recursive: true });
  await page.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
  await page.type("#loginToken", "fixture-only");
  await click("Giriş yap");
  await click("Profil & ID");
  await page.waitForSelector(".inspectorStudio .managerTabs button");
  assert.deepEqual(await page.$$eval(".inspectorStudio .managerTabs button", buttons => buttons.map(button => button.textContent)), ["Kullanıcı", "Sunucu", "Davet & sunucu"]);

  await click("Rich Presence");
  await page.waitForFunction(() => window.calls.some(call => call.command === "presence_status"));
  await click("Oyun");
  await page.select(".presenceEditor select:has(option[value=custom])", "1158877933042143272");
  await click("Oyunu Discord’da yayınla");
  await page.waitForSelector(".presenceClock", { visible: true });
  const published = await page.evaluate(() => window.calls.find(call => call.command === "presence_publish").args);
  assert.equal(published.applicationId, "1158877933042143272");
  assert.equal(published.activity.activity_type, 0);
  assert.ok(Math.abs(Date.now() / 1000 - published.activity.start_timestamp) < 4);
  const firstTime = await clock();
  await click("Konuşmalar");
  await new Promise(resolve => setTimeout(resolve, 1200));
  await click("Rich Presence");
  await page.waitForFunction(time => document.querySelector(".presenceClock")?.textContent !== time, {}, firstTime);
  assert.equal(await count("presence_publish"), 1);
  await screenshot("Rich-Presence-Oyun");
  await page.setViewport({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390));
  await page.setViewport({ width: 1200, height: 900 });
  await click("Yayını kaldır");
  await page.waitForSelector(".presenceClock", { hidden: true });
  assert.equal(await count("presence_clear"), 1);
  await page.select(".presenceEditor select:has(option[value=custom])", "custom");
  await page.type(".presenceEditor:has(option[value=custom]) input[maxlength='128']", "Özel Oyun");
  await page.type(".presenceEditor:has(option[value=custom]) input[inputmode=numeric]", "123456789");
  await click("Oyunu Discord’da yayınla");
  await page.waitForFunction(() => document.querySelector(".presenceClock") && document.querySelector(".presenceEditor:has(option[value=custom]) .primary").disabled);
  await click("Yayını kaldır");

  const clientReadsBeforeVencord = await count("source_clients");
  await click("Vencord Studio");
  await click("Özel derleme");
  await click("Yeni eklenti kur");
  assert.equal(await count("source_history"), 0);
  const sourcePath = '[aria-label="Özel derleme kaynak yolu"]';
  await page.waitForFunction(selector => document.querySelector(selector)?.value === "C:/Fixture/vencord", {}, sourcePath);
  await click("Eklenti kaldır");
  await page.waitForSelector('[aria-label="Kurulu özel eklenti"] option[value="FixturePlugin"]');
  assert.equal(await count("source_prepare"), 0);
  await page.click(".sourceAdvanced summary");
  await click("Derleme geçmişini oku");
  await page.waitForFunction(() => typeof window.finishHistory === "function");
  await click("Kurulum ve bakım");
  await click("Özel derleme");
  await page.evaluate(() => window.finishHistory());
  assert.equal(await count("source_history"), 1);
  assert.equal(await count("source_prepare"), 0);
  assert.equal(await count("client_inventory"), 0);
  assert.equal(await count("source_clients") - clientReadsBeforeVencord, 1);
  assert.equal(await page.evaluate(() => window.calls.filter(call => call.command === "source_workspace" && call.args.includeLoginDetails === false).length), 2);
  await screenshot("Vencord-Ozel-Derleme");
  await click("Kaynak işlemini incele");
  await page.waitForSelector("dialog[open]");
  await click("Vazgeç");
  assert.equal(await count("source_prepare"), 1);
  assert.deepEqual(errors, []);
  console.log("PASS: profile tabs, game publish/elapsed/stop/custom ID, responsive build tabs, demand-only history and source scan.");
} finally {
  await browser.close();
}
