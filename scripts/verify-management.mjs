import {revealTool} from "./ui-navigation.mjs";
import {installManagerBridge} from "./qa-manager-bridge.mjs";
const { default: puppeteer } = await import(pathToFileURL(process.env.STUDIO_PUPPETEER).href);
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const browser = await puppeteer.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
try {
  const p = await browser.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setRequestInterception(true);
  p.on("request", (r) => (/^https?:/.test(r.url()) ? r.abort() : r.continue()));
  await p.evaluateOnNewDocument(() => {
    window.mutations = [];
    let hasRole = false;
    window.fetch = async (url, opts = {}) => {
      if (opts.method && opts.method !== "GET") {
        window.mutations.push({ url, method: opts.method });
        hasRole = opts.method === "PUT";
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/users/@me"))
        return Response.json({ id: "123", username: "Deneme" });
      if (url.includes("/users/@me/guilds"))
        return Response.json([{ id: "345", name: "Tasarım topluluğu" }]);
      if (url.endsWith("/relationships"))
        return Response.json([
          { id: "555", type: 1, user: { id: "555", username: "Arkadaş" } },
        ]);
      if (url.endsWith("/roles"))
        return Response.json([
          {
            id: "345",
            name: "@everyone",
            color: 0,
            position: 0,
            permissions: "1024",
          },
          {
            id: "567",
            name: "Moderatör",
            color: 0,
            position: 1,
            permissions: "8",
          },
        ]);
      if (url.endsWith("/channels"))
        return Response.json([
          { id: "456", name: "genel", type: 0, permission_overwrites: [] },
        ]);
      if (url.endsWith("/members/555"))
        return Response.json({
          user: { id: "555", username: "Üye" },
          roles: hasRole ? ["567"] : [],
        });
      throw Error("Unexpected request " + url);
    };
  });
await installManagerBridge(p);
  const click = async (label) => {
    await revealTool(p, label);

    await p.waitForFunction(s=>[...document.querySelectorAll("button")].some(b=>b.offsetWidth&&!b.disabled&&(b.textContent.trim() === s || b.getAttribute("aria-label") === s)),{},label);
    return p.evaluate((s) => {
      const el = [...document.querySelectorAll("button")].find(
        (x) => x.offsetWidth && !x.disabled && (x.textContent.trim() === s || x.getAttribute("aria-label") === s),
      );
      if (!el) throw Error(s);
      el.click();
    }, label);
  };
  const approve = async () => {
    await p.waitForSelector("dialog[open]");
    await p.type("dialog[open] .operationConfirm input", "ONAYLA");
    await click("Onaylanan işlemi uygula");
    await p.waitForFunction(
      () =>
        document
          .querySelector("dialog[open] [role=status]")
          ?.textContent.includes("onaylandı") ||
        document
          .querySelector("dialog[open] [role=status]")
          ?.textContent.includes("kaldırıldı"),
    );
    await click("Kapat");
  };
  await p.setViewport({ width: 1200, height: 810 });
  await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
  await p.type(".connectionForm input", "mock-token");
  await click("Giriş yap");
  await p.waitForSelector(".guildList");
  await click("Tasarım topluluğu");
  await p.waitForSelector(".resourceRow");
  await click("Sunucu Yönetimi");await click("Roller ve üyeler");await click("Üye rolleri");
  await p.waitForSelector(".memberRoles");
  await p.type('.memberRoles input[aria-label="Rol için üye kimliği"]', "555");
  await click("Üyeyi bul");
  await p.waitForSelector('[aria-label="Üyenin rolü"]');
  await p.select('[aria-label="Üyenin rolü"]', "567");
  await click("Rol vermeyi incele");
  assert.equal(await p.evaluate(() => window.mutations.length), 0);
  await click("Vazgeç");
  assert.equal(await p.evaluate(() => window.mutations.length), 0);
  await click("Rol vermeyi incele");
  await approve();
  assert.equal(await p.evaluate(() => window.mutations[0].method), "PUT");
  await click("Güvenlik");
  await p.waitForSelector(".securityFindings");await click("Envanter");
  assert.match(await p.$eval(".securityFindings", (x) => x.textContent), /Yönetici/);
  await p.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document.getAnimations().map((a) => a.finished.catch(() => {})),
    );
  });
  await p.screenshot({ path: "Guvenlik-Raporu.png" });
  await click("Arkadaşlar");
  await click("Listeyi yenile");
  await p.waitForSelector(".resourceRow");
  await click("Kaldırmayı incele");
  await approve();
  await click("Konuşmalar");
  await click("Ayrılmayı incele");
  await approve();
  assert.equal(await p.$(".guildList button"), null);
  await click("İşlem merkezi");
  assert.match(
    await p.$eval("main", (x) => x.textContent),
    /Rol durumu Discord tarafından onaylandı/,
  );
  await p.reload();
  await p.type("#loginToken", "mock-token");
  await click("Giriş yap");
  await click("İşlem merkezi");
  assert.match(
    await p.$eval("main", (x) => x.textContent),
    /Arkadaşlık kaldırıldı/,
  );
  assert.doesNotMatch(
    await p.evaluate(() => JSON.stringify(localStorage)),
    /mock-token/,
  );
  await p.setViewport({ width: 390, height: 844 });
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS member role grant with preview/cancel, scoped audit, friend removal, guild leave, persistent history and responsive layout. No remote requests.",
  );
} finally {
  await browser.close();
}
