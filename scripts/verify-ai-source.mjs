import {revealTool} from "./ui-navigation.mjs";
import {installLocalLogin,loginLocal} from "./qa-login.mjs";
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
async function setup() {
  const context = await browser.createBrowserContext(),
    p = await context.newPage(),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.setRequestInterception(true);
  p.on("request", (r) => (/^https?:/.test(r.url()) ? r.abort() : r.continue()));
  await p.setViewport({ width: 1280, height: 1000 });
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
  return { context, p, errors, click };
}
try {
  {
    const { context, p, errors, click } = await setup();
    await p.evaluateOnNewDocument(() => {
      window.isTauri = true;
      window.discordWrites = [];
      window.gemini = [];
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd, args = {}) => {
          if (cmd === "library" || cmd === "vault_list") return [];
          if(cmd === "source_clients")return [{id:"stable",installed:true,modification:"Vencord"}];
          if(cmd === "source_workspace")return {root:"",exists:true,valid:true,userplugins:"",git:true,node:true,pnpm:true};
          if (cmd !== "native_request") throw Error("Unknown command");
          const r = args.request,
            u = r.url,
            json = (b) => ({
              status: 200,
              headers: { "content-type": "application/json" },
              body: JSON.stringify(b),
            });
          if (u.includes("generativelanguage.googleapis.com")) {
            const b = JSON.parse(r.body);
            if (JSON.stringify(b).includes("discord-test-token"))
              throw Error("Discord credential leaked to model");
            window.gemini.push(b);
            return json({
              candidates: [
                {
                  finishReason: "STOP",
                  content: {
                    parts:
                      window.gemini.length === 1
                        ? [
                            {
                              functionCall: {
                                name: "send_message",
                                args: { channel: "10", content: "Duyuru" },
                                id: "call-one",
                              },
                              thoughtSignature: "opaque-signature",
                            },
                          ]
                        : [{ text: "Gönderim doğrulandı." }],
                  },
                },
              ],
            });
          }
          if (r.method === "POST") {
            const b = JSON.parse(r.body);
            window.discordWrites.push(b);
            return json({
              id: "50",
              channel_id: "10",
              author: { id: "300" },
              content: b.content,
              nonce: b.nonce,
            });
          }
          if (u.endsWith("/users/@me"))
            return json({ id: "300", username: "Test" });
          if (u.includes("/users/@me/guilds"))
            return json([{ id: "100", name: "Topluluk" }]);
          if (u.endsWith("/channels/10"))
            return json({ id: "10", guild_id: "100", type: 0 });
          throw Error("Unexpected " + u);
        },
      };
    });
    await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
    await p.type(".connectionForm input[type=password]", "discord-test-token");
    await click("Giriş yap");
    await p.waitForSelector(".guildList");
    await click("AI Asistan");
    await p.type(".assistantConfig input[type=password]", "gemini-test-key");
    await p.click(".aiTools input[type=checkbox]");
    await p.select(".aiTools select", "100");
    await p.type('[aria-label="Asistana mesaj"]', "10 kanalına Duyuru yaz");
    await click("Gönder");
    await p.waitForSelector(".aiPlan");
    assert.equal(await p.evaluate(() => window.discordWrites.length), 0);
    await click("Görevi incele");
    await click("Vazgeç");
    assert.equal(await p.evaluate(() => window.discordWrites.length), 0);
    await click("Görevi incele");
    await p.waitForSelector("dialog[open] input");
    await p.type("dialog[open] input", "ONAYLA");
    await click("Onaylanan işlemi uygula");
    await click("Kapat");
    assert.equal(await p.evaluate(() => window.discordWrites.length), 1);
    assert.deepEqual(
      await p.evaluate(() => window.discordWrites[0].allowed_mentions),
      { parse: [] },
    );
    await click("Sonuçları Gemini’ye gönder ve açıkla");
    await p.waitForFunction(() =>
      document
        .querySelector(".assistantThread")
        .textContent.includes("Gönderim doğrulandı."),
    );
    assert.equal(
      await p.evaluate(
        () => window.gemini[1].contents.at(-2).parts[0].thoughtSignature,
      ),
      "opaque-signature",
    );
    assert.equal(
      await p.evaluate(
        () => window.gemini[1].contents.at(-1).parts[0].functionResponse.id,
      ),
      "call-one",
    );
    assert.equal(await p.evaluate(() => window.discordWrites.length), 1);
    assert.doesNotMatch(
      await p.evaluate(() => JSON.stringify(localStorage)),
      /gemini-test-key|discord-test-token/,
    );
    await p.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        document.getAnimations().map((a) => a.finished.catch(() => {})),
      );
    });
    await p.screenshot({ path: "AI-Gorevleri.png", fullPage: true });
    await p.reload();
    await p.type("#loginToken", "discord-test-token");
    await click("Giriş yap");
    await click("AI Asistan");
    await p.waitForSelector(".aiPlan");
    assert.equal(await p.evaluate(() => window.discordWrites.length), 0);
    assert.match(await p.$eval(".aiPlan", (e) => e.textContent), /Doğrulandı/);
    await p.setViewport({ width: 390, height: 844 });
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= 390),
    );
    assert.deepEqual(errors, []);
    await context.close();
    console.log(
      "PASS AI tool proposal makes zero Discord writes, cancel zero writes, reviewed single send, mention isolation, Gemini signature/functionResponse continuity, no key persistence and no replay on reload. Mock services only.",
    );
  }
  {
    const { context, p, errors, click } = await setup();
    await p.evaluateOnNewDocument(() => {
      window.isTauri = true;
      window.executed = 0;
      window.cancelled = false;
      window.polls = 0;
      window.sourceCalls = [];
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd, args = {}) => {
          window.sourceCalls.push(cmd);
          if (cmd === "library" || cmd === "vault_list") return [];
          if(cmd === "source_clients")return [{id:"stable",installed:true,modification:"Vencord"}];
          if(cmd === "source_workspace")return {root:"",exists:true,valid:true,userplugins:"",git:true,node:true,pnpm:true};
          if (cmd === "source_prepare") {
            window.request = args.request;
            return {
              ticket: "ticket",
              root: args.request.root,
              variant: args.request.variant,
              action: args.request.action,
              hash: "a".repeat(64),
              commands: ["pnpm build"],
              plugins: ["Example"],
              files: args.request.files?.length || 0,
              bytes: 0,
              script: "node scripts/build/build.mjs",
              node: "C:/node.exe",
              pnpm: "C:/pnpm.cjs",
              git: "C:/git.exe",
            };
          }
          const receipt = () => ({
            id: "12345",
            root: window.request?.root || "C:/Mock",
            variant: "vencord",
            action: "build",
            plugin: null,
            state: window.cancelled
              ? "cancelled"
              : window.finish
                ? "succeeded"
                : "running",
            phase: "Kaynak derleniyor",
            logs: ["fixture build"],
            message: window.cancelled
              ? "Durduruldu. Önceki etkin eklenti ve derleme çıktısı geri alındı."
              : "Kaynak derlendi.",
            backup: null,
            artifacts: window.finish
              ? [
                  {
                    name: "dist/patcher.js",
                    sha256: "b".repeat(64),
                    bytes: 100,
                  },
                ]
              : [],
          });
          if (cmd === "source_execute") {
            window.executed++;
            localStorage.setItem("fixture-receipt", "yes");
            return "12345";
          }
          if (cmd === "source_cancel") {
            window.cancelled = true;
            return;
          }
          if (cmd === "source_status") {
            window.polls++;
            return receipt();
          }
          if (cmd === "source_history")
            return localStorage.getItem("fixture-receipt") ? [receipt()] : [];
          throw Error("Unexpected " + cmd);
        },
      };
    });
    await installLocalLogin(p);
    await p.goto(pathToFileURL(resolve("DiscordAsistan.html")).href);
    await loginLocal(p);
    await click("Vencord Studio");await click("Özel derleme");await p.click(".sourceAdvanced summary");
    await p.type('[aria-label="Özel derleme kaynak yolu"]', "C:\\Mock Source");
    await click("Kaynağı oku");
    assert.equal(await p.evaluate(() => window.executed), 0);
    await click("Kaynak işlemini incele");
    await click("Vazgeç");
    assert.equal(await p.evaluate(() => window.executed), 0);
    await click("Kaynak işlemini incele");
    await p.waitForSelector("dialog[open] input");
    await p.type("dialog[open] input", "ONAYLA");
    await click("Onaylanan işlemi uygula");
    await p.waitForFunction(() => window.polls > 0);
    await click("İşlem merkezinde izle");
    await click("İşi durdur");
    await p.waitForFunction(() =>
      document
        .querySelector(".liveTasks")
        .textContent.includes("Etkin işler · 0"),
    );
    assert.equal(await p.evaluate(() => window.cancelled), true);
    await p.evaluate(() =>
      [...document.querySelectorAll(".deliveryList article")]
        .find((a) => a.textContent.includes("Önceki etkin eklenti"))
        .querySelector("button")
        .click(),
    );
    await p.waitForSelector(".sourceBuild");
    assert.equal(await p.evaluate(() => window.executed), 1);
    await p.evaluate(() => {
      window.cancelled = false;
      window.finish = true;
    });
    await click("Kaynak işlemini incele");
    await p.waitForSelector("dialog[open] input");
    await p.type("dialog[open] input", "ONAYLA");
    await click("Onaylanan işlemi uygula");
    await click("Kapat");
    await p.waitForFunction(() =>
      document
        .querySelector(".sourceReceipt")
        .textContent.includes("dist/patcher.js"),
    );
    assert.equal(await p.evaluate(() => window.executed), 2);
    await p.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        document.getAnimations().map((a) => a.finished.catch(() => {})),
      );
    });
    await p.screenshot({ path: "Ozel-Kaynak-Derleme.png", fullPage: true });
    await p.reload();
    await loginLocal(p);
    await click("Vencord Studio");await click("Özel derleme");await p.click(".sourceAdvanced summary");
    await click("Derleme geçmişini oku");
    assert.equal(await p.evaluate(() => window.executed), 0);
    await p.setViewport({ width: 390, height: 844 });
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= 390),
    );
    assert.deepEqual(errors, []);
    await context.close();
    console.log(
      "PASS source read and cancel never execute, reviewed build, central cancellation, visible rollback outcome, artifact receipt, history reload without execution and narrow layout. Native bridge mocked; no real source settings changed.",
    );
  }
} finally {
  await browser.close();
}
