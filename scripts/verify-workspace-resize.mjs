import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { default: puppeteer } = await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
const browser = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const compact = { width: 1193, height: 810 };
const wide = { width: 2560, height: 1366 };
const narrow = { width: 390, height: 810 };

try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await page.setRequestInterception(true);
  page.on("request", request => /^https?:/.test(request.url()) ? request.abort() : request.continue());
  await page.evaluateOnNewDocument(() => {
    window.isTauri = true;
    localStorage.setItem("discordasistan.language", "tr");
    const guilds = Array.from({ length: 90 }, (_, i) => ({ id: String(1000 + i), name: `Deneme Sunucusu ${i + 1}`, permissions: "8" }));
    const users = Array.from({ length: 90 }, (_, i) => ({ id: String(2000 + i), username: `Deneme Arkadaşı ${i + 1}` }));
    const roles = [{ id: "1000", name: "@everyone", permissions: "0", position: 0 }];
    const channels = [{ id: "400", name: "genel", type: 0, position: 0, permission_overwrites: [] }];
    const json = body => ({ status: 200, headers: {}, body: JSON.stringify(body) });
    window.__TAURI_INTERNALS__ = { invoke: async (command, args = {}) => {
      if (command === "native_request") {
        if (args.request.method !== "GET") throw Error("Unexpected Discord mutation");
        const path = new URL(args.request.url).pathname;
        if (path.endsWith("/users/@me")) return json({ id: "300", username: "Deneme Hesabı" });
        if (path.endsWith("/users/@me/guilds")) return json(guilds);
        if (path.endsWith("/users/@me/relationships")) return json(users.map(user => ({ id: user.id, type: 1, user })));
        if (path.endsWith("/users/@me/channels")) return json(users.map((user, i) => ({ id: String(3000 + i), type: 1, recipients: [user] })));
        if (path.endsWith("/roles")) return json(roles);
        if (path.endsWith("/channels")) return json(channels);
        return json([]);
      }
      if (command === "manager_context") return { guild: guilds[0], roles, channels, actor: "300", member: { user: { id: "300" }, roles: [] } };
      if (command === "manager_automations") return { active: false, tasks: [] };
      if (command === "security_analyze") return {
        findings: [], coverage: args.snapshot.coverage,
        inventory: { roles: 1, channels: 1, members: 0, webhooks: 0, invites: 0, automod: 0, panels: 0 },
      };
      if (command === "archive_storage") return {
        root: "C:/Fixture/Archives", bytes: 0, savedBytes: 0, freeBytes: null, files: 0,
        settings: { max_file_bytes: 32 * 1024 ** 2, max_bytes: 4 * 1024 ** 3, retention_days: 0 },
      };
      if (command === "archive_capabilities") return { version: 1 };
      if (command === "download_guard_status") return { enabled: false, connected: false, key_set: true, items: [] };
      if (command === "source_workspace") return { root: `C:/Fixture/${args.variant}`, userplugins: "C:/Fixture/userplugins", valid: true, exists: true };
      if (command === "presence_status") return { connected: false, application_id: null };
      if (command === "updater_status") return { configured: false, currentVersion: "1.0.0" };
      if (["library", "vault_list", "archive_index", "manager_report", "source_clients", "source_history", "template_list"].includes(command)) return [];
      throw Error(`Unexpected fixture command: ${command}`);
    } };
  });
  await mkdir("qa-results", { recursive: true });
  await page.setViewport(compact);
  await page.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
  await page.type("#loginToken", "fixture-only");
  await page.$eval(".loginRemember input", checkbox => { if (checkbox.checked) checkbox.click(); });
  await page.click(".loginSubmit");
  await page.waitForSelector(".app:not(.loginGate) .sidebar");

  const routes = [
    ["Genel bakış", ".homeTools"], ["Kütüphane", '[aria-label="Kütüphane bölümü"]'], ["Konuşmalar", ".conversationGrid"],
    ["Sunucu Yönetimi", ".serverManager"], ["Güvenlik", ".securityStudio"], ["İndirme koruması", ".guardStudio"],
    ["Dm Temizleyici", ".friendsPanel"], ["Toplu DM", ".dmStudio"], ["Webhook Studio", ".hookGrid"],
    ["Sunucu çıkıcı", ".batchManager"], ["Metin & Markdown Stüdyosu", ".textStudio"], ["Emojiler", ".emojiStudio"],
    ["Sunucu medyası", '[aria-label="Sunucu medyası bölümü"]'], ["Embed çıkarıcı", ".embedExtractor"],
    ["Kopyalayıcı", ".templateStudio"], ["Profil & ID", ".inspectorStudio"], ["Rich Presence", ".presenceLayout"],
    ["Vencord Studio", ".sourceBuild"], ["AI Asistan", ".assistantConfig"], ["İşlem merkezi", ".liveTasks"], ["Ayarlar", ".settingsStudio"],
  ];
  const open = async name => {
    await page.evaluate(route => {
      const button = [...document.querySelectorAll(".sidebar [data-tool]")].find(el => el.dataset.tool === route);
      const toggle = button?.closest(".navGroup")?.querySelector(".navGroupToggle");
      if (toggle?.getAttribute("aria-expanded") === "false") toggle.click();
      button.click();
    }, name);
    await page.waitForFunction(route => document.querySelector(".sidebar [aria-current=page]")?.dataset.tool === route, {}, name);
  };
  const measure = selector => page.evaluate(query => {
    const el = [...document.querySelectorAll(query)].find(node => node.offsetWidth);
    const shell = el.closest(".content");
    const overflow = document.documentElement.scrollWidth > innerWidth;
    const overflowing = overflow ? [...shell.querySelectorAll("*")].filter(node => node.getBoundingClientRect().right > innerWidth + 1)
      .slice(0, 5).map(node => `${node.tagName}.${node.className}`) : [];
    return { width: el.clientWidth, overflow, overflowing };
  }, selector);
  const grid = selector => page.$eval(selector, el => ({
    columns: getComputedStyle(el).gridTemplateColumns.split(" ").length,
    limit: Number.parseFloat(getComputedStyle(el).maxHeight),
  }));
  const samples = { "Dm Temizleyici": ".friendRecipients", "Toplu DM": ".dmRecipientsPane .dmRecipients" };
  const measured = {};
  for (const [name, selector] of routes) {
    await page.setViewport(compact);
    await open(name);
    await page.waitForSelector(selector, { visible: true, timeout: 6000 });
    const smallSize = await measure(selector);
    const list = samples[name];
    if (list) await page.waitForSelector(`${list} .entityRow`, { timeout: 6000 });
    const smallGrid = list && await grid(list);
    await page.setViewport(wide);
    const wideSize = await measure(selector);
    assert.ok(wideSize.width > 1800 && wideSize.width > smallSize.width * 1.7, `${name} grows: ${JSON.stringify({ smallSize, wideSize })}`);
    assert.ok(!smallSize.overflow && !wideSize.overflow, `${name} fits both desktop sizes`);
    if (list) {
      const wideGrid = await grid(list);
      assert.ok(wideGrid.columns > smallGrid.columns && wideGrid.limit > smallGrid.limit, `${name} list grows: ${JSON.stringify({ smallGrid, wideGrid })}`);
    }
    if (["Toplu DM", "Sunucu Yönetimi", "Ayarlar"].includes(name)) {
      await page.screenshot({ path: `qa-results/genis-${name.replaceAll(" ", "-")}.png` });
    }
    await page.setViewport(narrow);
    const narrowSize = await measure(selector);
    assert.equal(narrowSize.overflow, false, `${name} fits a narrow window: ${narrowSize.overflowing.join(", ")}`);
    measured[name] = [narrowSize.width, smallSize.width, wideSize.width];
  }
  await page.setViewport(compact);
  await open("Güvenlik");
  await page.click(".securityStudio .pickerTrigger");
  const smallPicker = await grid(".securityStudio .pickerOptions");
  await page.setViewport(wide);
  const widePicker = await grid(".securityStudio .pickerOptions");
  assert.ok(widePicker.columns > smallPicker.columns && widePicker.limit > smallPicker.limit,
    `Shared guild picker grows with the window: ${JSON.stringify({ smallPicker, widePicker })}`);
  await page.screenshot({ path: "qa-results/genis-sunucu-secici.png" });
  await page.type(".securityStudio .pickerSearch input", "1002");
  await page.setViewport(compact);
  assert.equal(await page.$eval(".securityStudio .pickerSearch input", input => input.value), "1002");
  assert.equal(await page.$$eval(".securityStudio .pickerOptions button", buttons => buttons.length), 1);
  await open("Konuşmalar");
  await page.click(".conversationSources button:last-child");
  await page.waitForSelector(".dmBackups .conversationRow", { timeout: 6000 });
  assert.equal((await grid(".dmBackups .conversationList")).columns, 1);
  await page.setViewport(wide);
  assert.equal((await grid(".dmBackups .conversationList")).columns, 2);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ pages: measured, picker: { smallPicker, widePicker } }));
} finally {
  await browser.close();
}
