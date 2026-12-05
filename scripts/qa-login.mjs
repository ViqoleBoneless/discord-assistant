// Mock startup authentication for suites that exercise local tools, not Discord.
export async function installLocalLogin(page) {
  await page.evaluateOnNewDocument(() => {
    window.isTauri = true;
    const previous = window.__TAURI_INTERNALS__?.invoke;
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args = {}) => {
        if (cmd === "vault_list") return [];
        if (cmd === "native_request") {
          const url = args.request.url;
          const json = (value) => ({
            status: 200,
            headers: { "content-type": "application/json" },
            body: JSON.stringify(value),
          });
          if (url.endsWith("/users/@me"))
            return json({ id: "300", username: "Local fixture" });
          if (url.includes("/users/@me/guilds")) return json([]);
        }
        if (previous) return previous(cmd, args);
        if (cmd === "library") return [];
        throw Error("Unexpected fixture command " + cmd);
      },
    };
  });
}
export async function loginLocal(page) {
  await page.type("#loginToken", "local-fixture");
  await page.click(".loginSubmit");
  await page.waitForSelector(".sidebar", { visible: true });
}
