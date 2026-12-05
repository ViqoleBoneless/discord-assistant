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
  await page.setRequestInterception(true);
  page.on("request", request => /^https?:/.test(request.url()) ? request.abort() : request.continue());
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem("discordasistan.language", "tr");
    window.isTauri = true;
    window.reviewed = [];
    window.executions = 0;
    window.batchStatus = { state: "running", message: "", processed: 0 };
    let guilds = Array.from({ length: 197 }, (_, i) => ({
      id: String(1000 + i), name: `Deneme Sunucusu ${i + 1}`, owner: i === 0,
    }));
    const json = body => ({ status: 200, headers: {}, body: JSON.stringify(body) });
    window.__TAURI_INTERNALS__ = { invoke: async (command, args = {}) => {
      if (["library", "vault_list", "source_clients"].includes(command)) return [];
      if (command === "native_request") {
        assertRead(args.request);
        const path = new URL(args.request.url).pathname;
        if (path.endsWith("/users/@me")) return json({ id: "300", username: "Deneme Hesabı" });
        if (path.endsWith("/users/@me/guilds")) return json(guilds);
        return json([]);
      }
      if (command === "account_prepare") {
        window.reviewed = args.targets;
        return {
          ticket: "fixture-review", title: "Seçilen sunuculardan ayrıl",
          steps: guilds.filter(guild => args.targets.includes(guild.id)).map(guild => ({ label: guild.name })),
        };
      }
      if (command === "manager_execute") {
        window.executions++;
        window.batchStatus = { state: "running", message: "", processed: 0 };
        return "fixture-job";
      }
      if (command === "manager_status") {
        if (window.batchStatus.state === "succeeded") {
          guilds = guilds.filter(guild => !window.reviewed.includes(guild.id));
        }
        return window.batchStatus;
      }
      if (command === "updater_status") return { configured: false, currentVersion: "1.0.0" };
      throw Error(`Unexpected fixture command: ${command}`);
    } };
    function assertRead(request) {
      if (request.method !== "GET") throw Error(`Unexpected direct write: ${request.method}`);
    }
  });

  const click = async label => {
    await revealTool(page, label);
    const handle = await page.waitForFunction(name => [...document.querySelectorAll("button")]
      .find(button => button.offsetWidth && !button.disabled && button.textContent.trim() === name), {}, label);
    await handle.asElement().click();
    await handle.dispose();
  };
  const grid = ".batchGuildPicker";
  const size = () => page.$eval(grid, element => ({
    width: element.clientWidth,
    height: element.clientHeight,
    columns: getComputedStyle(element).gridTemplateColumns.split(" ").length,
    overflow: document.documentElement.scrollWidth > innerWidth,
  }));
  const screenshot = async name => {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity)
        .map(animation => animation.finished.catch(() => {})));
    });
    await page.screenshot({ path: `qa-results/${name}.png` });
  };
  await mkdir("qa-results", { recursive: true });
  await page.setViewport({ width: 1193, height: 810 });
  await page.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
  await page.type("#loginToken", "fixture-only");
  await click("Giriş yap");
  await click("Toplu Sunucu İşlemleri");
  await page.waitForSelector(`${grid} .entityRow:nth-child(3)`);
  assert.equal(await page.$eval(`${grid} input`, element => element.disabled), true);
  await page.click(`${grid} .entityRow:nth-child(2) input`);
  await page.click(`${grid} .entityRow:nth-child(3) input`);
  const compact = await size();
  assert.equal(compact.columns, 2);
  assert.equal(compact.overflow, false);
  await screenshot("Toplu-Sunucu-Kucuk");

  await page.setViewport({ width: 2560, height: 1366 });
  const wide = await size();
  assert.ok(wide.width > 2000 && wide.columns > compact.columns && wide.height > 2 * compact.height);
  assert.equal(wide.overflow, false);
  assert.equal(await page.$$eval(`${grid} input:checked`, elements => elements.length), 2);
  await screenshot("Toplu-Sunucu-Genis");

  await page.setViewport({ width: 390, height: 810 });
  const narrow = await size();
  assert.equal(narrow.columns, 1);
  assert.equal(narrow.overflow, false);
  await page.setViewport({ width: 1193, height: 810 });
  const search = 'input[aria-label="Sunucu adı veya kimliği ara"]';
  await page.type(search, "1002");
  assert.equal(await page.$$eval(`${grid} .entityRow`, elements => elements.length), 1);
  assert.equal(await page.$eval(`${grid} input`, element => element.checked), true);
  await page.$eval(search, element => element.select());
  await page.keyboard.press("Backspace");
  await page.$$eval(`${grid} input`, elements => elements.slice(3, 31).forEach(input => input.click()));
  await page.setViewport({ width: 720, height: 610 });
  await click("Ayrılmayı incele · 30");
  await page.waitForSelector("dialog[open] .operationConfirm input");
  assert.deepEqual(await page.evaluate(() => window.reviewed), Array.from({ length: 30 }, (_, i) => String(1001 + i)));
  assert.equal(await page.evaluate(() => window.executions), 0);
  await page.type("dialog[open] .operationConfirm input", "ONAYLA");
  await click("Onaylanan işlemi uygula");
  const counter = "dialog[open] .operationProgress strong";
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent === "0/30", {}, counter);
  await page.evaluate(() => { window.batchStatus.processed = 6; });
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent === "6/30", {}, counter);
  assert.equal(await page.$eval("dialog[open] progress", bar => bar.position), 0.2);
  assert.ok(await page.$eval("dialog[open] .deliveryBody", body => {
    body.scrollTop = body.scrollHeight;
    const progress = body.parentElement.querySelector(".operationProgress");
    return body.scrollTop > 0 && progress.getBoundingClientRect().bottom <= innerHeight;
  }));
  await screenshot("Toplu-Sunucu-Ilerleme");
  await page.evaluate(() => {
    window.batchStatus = { state: "succeeded", message: "30/30 hedefin sonucu doğrulandı.", processed: 30 };
  });
  await page.waitForFunction(() => document.querySelector("dialog[open] [role=status]")?.textContent.includes("30/30 hedefin"));
  await click("Kapat");
  await page.waitForFunction(() => document.querySelectorAll(".batchGuildPicker .entityRow").length === 167);
  assert.equal(await page.evaluate(() => window.executions), 1);

  await page.click(`${grid} .entityRow:nth-child(2) input`);
  await page.click(`${grid} .entityRow:nth-child(3) input`);
  await click("Ayrılmayı incele · 2");
  await page.type("dialog[open] .operationConfirm input", "ONAYLA");
  await click("Onaylanan işlemi uygula");
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent === "0/2", {}, counter);
  await page.evaluate(() => {
    window.batchStatus = { state: "failed", message: "Deneme isteği reddedildi.", processed: 1 };
  });
  await page.waitForFunction(() => document.querySelector("dialog[open] [role=status]")?.textContent.includes("Deneme isteği reddedildi."));
  assert.equal(await page.$eval(counter, text => text.textContent), "1/2");
  await click("Kapat");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ compact, wide, narrow, review: "passed", progress: "0/30, 6/30, 30/30 and partial failure passed with mock services" }));
} finally {
  await browser.close();
}
