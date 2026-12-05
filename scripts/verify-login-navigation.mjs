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
    window.calls = [];
    window.hold = false;
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args = {}) => {
        window.calls.push({ cmd, args });
        if (cmd === "vault_list" || cmd === "library") return [];
        if (cmd === "native_request") {
          const r = args.request,
            json = (value) => ({
              status: 200,
              headers: { "content-type": "application/json" },
              body: JSON.stringify(value),
            });
          if (r.url.endsWith("/users/@me")) {
            if (r.headers.authorization === "invalid")
              return {
                status: 401,
                headers: {},
                body: '{"message":"Invalid token"}',
              };
            if (window.hold)
              await new Promise((resolve) => {
                window.finish = resolve;
              });
            return json({ id: "300", username: "Studio Test" });
          }
          if (r.url.includes("/users/@me/guilds"))
            return json([{ id: "100", name: "Test alanı" }]);
          if (r.url.endsWith("/roles"))
            return json([
              { id: "100", name: "@everyone", permissions: "0", position: 0 },
            ]);
          if (r.url.endsWith("/channels"))
            return json([
              {
                id: "200",
                name: "genel",
                type: 0,
                position: 0,
                permission_overwrites: [],
              },
            ]);
          if (r.url.endsWith("/emojis")) return json([]);
          throw Error("Unexpected API route " + r.url);
        }
        throw Error("Unexpected command " + cmd);
      },
    };
  });
  await installManagerBridge(p);
  const click = async (text) => {
    await revealTool(p, text);

    await p.waitForFunction(
      (t) =>
        [...document.querySelectorAll("button")].some(
          (b) =>
            b.offsetWidth &&
            !b.disabled &&
            ((b.textContent.trim() === t || b.getAttribute("aria-label") === t) || b.getAttribute("aria-label") === t),
        ),
      {},
      text,
    );
    await p.evaluate(
      (t) =>
        [...document.querySelectorAll("button")]
          .find(
            (b) =>
              b.offsetWidth &&
              !b.disabled &&
              ((b.textContent.trim() === t || b.getAttribute("aria-label") === t) ||
                b.getAttribute("aria-label") === t),
          )
          .click(),
      text,
    );
  };
  const login = async (token) => {
    await p.type("#loginToken", token);
    await p.click(".loginRemember input");
    await click("Giriş yap");
    await p.waitForSelector(".sidebar", { visible: true });
  };
  await p.setViewport({ width: 1200, height: 810 });
  await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
  assert.equal(await p.$(".sidebar"), null);
  assert.equal(await p.$("main>header"), null);
  assert.equal(await p.$eval(".loginRemember input", (e) => e.checked), true);
  await p.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    );
  });
  await p.screenshot({ path: "V2-Giris-Ekrani.png" });
  await p.setViewport({ width: 390, height: 844 });
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  await p.screenshot({ path: "V2-Giris-Dar-Ekran.png", fullPage: true });
  await p.setViewport({ width: 1200, height: 810 });
  await p.type("#loginToken", "invalid");
  await click("Tokeni göster");
  assert.equal(await p.$eval("#loginToken", (e) => e.type), "text");
  await click("Tokeni gizle");
  await click("Giriş yap");
  await p.waitForFunction(
    () => document.querySelector(".loginStatus").textContent.length > 0,
  );
  assert.equal(await p.$(".sidebar"), null);
  await p.evaluate(() => (window.hold = true));
  await p.type("#loginToken", "mock-only");
  await click("Giriş yap");
  await p.waitForFunction(() => window.finish);
  await click("İptal");
  const reads = await p.evaluate(
    () => window.calls.filter((c) => c.cmd === "native_request").length,
  );
  await p.evaluate(() => {
    window.hold = false;
    window.finish();
  });
  await p.waitForFunction(
    () => !document.querySelector("#loginToken").disabled,
  );
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(
    await p.evaluate(
      () => window.calls.filter((c) => c.cmd === "native_request").length,
    ),
    reads,
  );
  assert.equal(await p.$(".sidebar"), null);
  await login("mock-only");
  const labels = await p.$$eval(".sidebar nav button", (bs) =>
    bs.map((b) => b.textContent.trim()),
  );
  for (const label of [
    "Toplu DM",
    "Toplu Sunucu İşlemleri",
    "Kopyalayıcı",
    "Konuşmalar",
    "Sunucu Yönetimi",
    "Embed çıkarıcı",
    "Emojiler",
    "Güvenlik",
  ])
    assert.ok(labels.includes(label), label);
  assert.ok(!labels.includes("Sunucu şablonları"));
  assert.ok(!labels.includes("Discord"));
  assert.ok(!labels.includes("Kanal yedekleri"));
  assert.equal(await p.$(".loginScreen"), null);
  await click("Toplu DM");
  assert.ok(await p.$(".dmStudio"));
  await click("Toplu Sunucu İşlemleri");
  assert.equal(await p.$$eval(".batchManager details", (d) => d.length), 1);
  assert.match(
    await p.$eval(".batchManager", (e) => e.textContent),
    /Sunucudan ayrıl/,
  );
  assert.doesNotMatch(
    await p.$eval(".batchManager", (e) => e.textContent),
    /Üye kimlikleri/,
  );
  await click("Sunucu Yönetimi");await click("Roller ve üyeler");await click("Seçili kişilere toplu rol");
  assert.equal(await p.$$eval(".batchManager details", (d) => d.length), 1);
  assert.match(
    await p.$eval(".batchManager", (e) => e.textContent),
    /Üye kimlikleri/,
  );
  await click("Kopyalayıcı");
  assert.ok(await p.$(".templateStudio"));
  await click("Konuşmalar");
  await click("Test alanı");
  await p.waitForSelector(".resourceRow");
  await click("Sunucu Yönetimi");await click("Roller ve üyeler");await click("Rolleri karşılaştır");await p.waitForFunction(()=>[...document.querySelectorAll(".managerForm option")].some(o=>o.textContent.includes("@everyone")));
  await click("Emojiler");
  await click("Emojileri getir");
  await p.waitForSelector(".emojiArchive");
  await click("Güvenlik");
  await p.waitForSelector(".securityFindings");
  await click("Toplu Sunucu İşlemleri");
  await p.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    );
  });
  await p.screenshot({ path: "V2-Sol-Menu.png" });
  await click("Genel bakış");
  await click("Hesap değiştir / Çıkış yap");
  await p.waitForSelector(".loginScreen");
  assert.equal(await p.$(".sidebar"), null);
  assert.equal(await p.$eval("#loginToken", (e) => e.value), "");
  await login("mock-only");
  await p.reload();
  await p.waitForSelector(".loginScreen");
  assert.equal(await p.$(".sidebar"), null);
  assert.equal(
    await p.evaluate(() => window.calls.some((c) => c.cmd === "vault_save")),
    false,
  );
  assert.equal(
    await p.evaluate(() =>
      Object.values(localStorage).some((v) => v.includes("mock-only")),
    ),
    false,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS standalone login, failed login, show/hide, cancel ignores late authentication, opt-out leaves no saved token, direct tool navigation/resource views, separate leave/roles, logout from shell, reload gate, responsive layout. Mock API only.",
  );
} finally {
  await browser.close();
}
