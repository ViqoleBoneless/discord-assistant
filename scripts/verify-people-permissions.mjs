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
    window.reads = [];
    window.relations = [
      { id: "401", type: 1, user: { id: "401", username: "friend" } },
      { id: "402", type: 2, user: { id: "402", username: "blocked" } },
      { id: "403", type: 3, user: { id: "403", username: "incoming" } },
      { id: "404", type: 4, user: { id: "404", username: "outgoing" } },
      { id: "405", type: 3, user: { id: "405", username: "reject" } },
    ];
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args = {}) => {
        if (cmd === "library" || cmd === "vault_list") return [];
        if (cmd !== "native_request") throw Error("Unexpected command " + cmd);
        const r = args.request,
          u = new URL(r.url),
          path = u.pathname.replace("/api/v10", "");
        const json = (b) => ({
          status: 200,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(b),
        });
        if (r.method !== "GET") {
          const body = r.body ? JSON.parse(r.body) : null;
          window.writes.push({ path, method: r.method, body });
          if (path === "/users/@me/relationships")
            window.relations.push({
              id: "406",
              type: 4,
              user: { id: "406", username: body.username },
            });
          else if (path.startsWith("/users/@me/relationships/")) {
            const key = path.split("/").at(-1);
            if (r.method === "DELETE")
              window.relations = window.relations.filter((x) => x.id !== key);
            else {
              const found = window.relations.find((x) => x.id === key);
              if (found) found.type = body.type || 1;
              else
                window.relations.push({
                  id: key,
                  type: 2,
                  user: { id: key, username: "stranger" },
                });
            }
          } else throw Error("Unexpected write " + path);
          return { status: 204, headers: {}, body: "" };
        }
        window.reads.push(path + u.search);
        if (path === "/users/@me") return json({ id: "300", username: "Test" });
        if (path === "/users/@me/guilds")
          return json([{ id: "100", name: "Topluluk" }]);
        if (path === "/users/@me/relationships") return json(window.relations);
        if (path === "/users/407")
          return json({ id: "407", username: "stranger" });
        if (path === "/guilds/100") return json({ id: "100", owner_id: "999" });
        if (path === "/guilds/100/channels")
          return json([
            {
              id: "10",
              name: "genel",
              type: 0,
              guild_id: "100",
              permission_overwrites: [],
            },
          ]);
        if (path === "/guilds/100/roles")
          return json([
            {
              id: "100",
              name: "@everyone",
              permissions: "3072",
              position: 0,
              color: 0,
            },
            { id: "20", name: "Üye", permissions: "0", position: 1, color: 0 },
          ]);
        if (path === "/guilds/100/members")
          return json(
            u.searchParams.has("after")
              ? [{ user: { id: "2001", username: "son_uye" }, roles: ["20"] }]
              : Array.from({ length: 1000 }, (_, i) => ({
                  user: { id: String(1000 + i), username: "uye_" + i },
                  roles: [],
                })),
          );
        if (path.startsWith("/guilds/100/members/"))
          return json({
            user: { id: path.split("/").at(-1), username: "son_uye" },
            roles: ["20"],
          });
        throw Error("Unexpected GET " + path + u.search);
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
  const rowAction = async (id, label) => {
    await p.waitForFunction(
      ({ id, label }) =>
        [...document.querySelectorAll(".friendsPanel .resourceRow")].some(
          (r) =>
            r.textContent.includes(id) &&
            [...r.querySelectorAll("button")].some(
              (b) => !b.disabled && b.textContent === label,
            ),
        ),
      {},
      { id, label },
    );
    await p.evaluate(
      ({ id, label }) =>
        [...document.querySelectorAll(".friendsPanel .resourceRow")]
          .find((r) => r.textContent.includes(id))
          .querySelectorAll("button")
          .forEach((b) => {
            if (b.textContent === label) b.click();
          }),
      { id, label },
    );
  };
  const confirm = async () => {
    await p.waitForSelector("dialog[open] input");
    await p.type("dialog[open] input", "ONAYLA");
    await click("Onaylanan işlemi uygula");
    await click("Kapat");
  };
  await p.setViewport({ width: 1280, height: 1000 });
  await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
  await p.type(".connectionForm input[type=password]", "mock-only");
  await click("Giriş yap");
  await click("DM ve Arkadaşlar");
  await click("Listeyi yenile");
  assert.ok(await p.$('[aria-label="DM temizlenecek Discord kullanıcı ID’si"]'));
  assert.equal(await p.$('[aria-label="Engellenecek kullanıcı kimliği"]'), null);
  await p.click('.friendRecipients .entityRow');
  assert.equal(await p.$eval('.friendRecipients input', e => e.checked), true);
  await p.focus('.friendRecipients input'); await p.keyboard.press('Space');
  assert.equal(await p.$eval('.friendRecipients input', e => e.checked), false);
  await click('Arkadaşlık / İstek Yöneticisi');
  await rowAction("401", "Kaldırmayı incele"); await click("Vazgeç");
  assert.equal(await p.evaluate(() => window.writes.length), 0);
  for (const [id, label] of [
    ["401", "Engellemeyi incele"],
    ["402", "Engeli kaldırmayı incele"],
    ["403", "Kabul etmeyi incele"],
    ["404", "İptal etmeyi incele"],
    ["405", "Reddetmeyi incele"],
  ]) {
    await rowAction(id, label);
    await confirm();
  }
  const writes = await p.evaluate(() => window.writes);
  assert.equal(writes.length, 5);
  assert.deepEqual(writes.map(w => w.method), ["PUT", "DELETE", "PUT", "DELETE", "DELETE"]);
  assert.deepEqual(writes[0].body, {type: 2});
  assert.deepEqual(writes[2].body, {});
  await click("Konuşmalar");
  await click("Topluluk");
  await click("Sunucu Yönetimi");await click("Roller ve üyeler");await click("Üye rolleri");
  await click("Üye listesini oku / yenile");
  await click("Sonraki 1.000 üye");
  await p.waitForFunction(() =>
    document
      .querySelector(".memberDirectory")
      .textContent.includes("1001 yüklendi"),
  );
  await p.type('[aria-label="Üye listesinde ara"]', "son_uye");
  await click("Rol yönetiminde aç");
  assert.equal(
    await p.$eval('[aria-label="Rol için üye kimliği"]', (e) => e.value),
    "2001",
  );
  assert.equal(
    await p.$$eval(".memberDirectory .resourceRow", (rows) => rows.length),
    1,
  );
  await click("Güvenlik");
  await p.waitForSelector(".memberAccess summary");
  await p.click(".memberAccess summary");
  await p.type(".memberAccess .hookInput input", "2001");
  await click("İzin raporunu hazırla");
  await p.waitForFunction(() =>
    document
      .querySelector(".memberAccess")
      .textContent.includes("Yazma izni var"),
  );
  assert.match(await p.$eval(".memberAccess", (e) => e.textContent), /Görünür/);
  assert.equal(await p.evaluate(() => window.writes.length), 5);
  await p.screenshot({ path: "people-permissions-qa.png", fullPage: true });
  await p.setViewport({ width: 390, height: 844 });
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS friend card/keyboard selection, removed invitation/ID-block controls, cancel zero writes, block/unblock, accept/reject/cancel, 1000+1 member paging, search/pick, combined permission report and narrow layout; all API responses mocked.",
  );
} finally {
  await browser.close();
}
