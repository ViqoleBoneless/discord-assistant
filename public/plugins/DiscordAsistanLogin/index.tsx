/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { Button } from "@components/Button";
import ErrorBoundary from "@components/ErrorBoundary";
import { Paragraph } from "@components/Paragraph";
import { getIntlMessage } from "@utils/discord";
import definePlugin, { type PluginNative } from "@utils/types";
import { AuthenticationStore, ChannelMemberStore, ConfirmModal, GuildStore, NavigationRouter, PresenceStore, SelectedChannelStore, SelectedGuildStore, UserStore, openModal, closeModal, showToast } from "@webpack/common";

let readingMembers = false;
let lastMembersRequest = "";

async function pollOnlineMembers() {
    if (readingMembers || stopped) return;
    readingMembers = true;
    try {
        const response = await Native.bridgeRequest("/online-members");
        if (stopped || response.status !== 200) return;
        const auth = AuthenticationStore as typeof AuthenticationStore & { getToken?: () => string };
        const token = auth.getToken?.();
        if (!token) return;
        const encoder = new TextEncoder();
        const digest = await crypto.subtle.digest("SHA-256", encoder.encode("DiscordAsistan.online-members.v1 " + token));
        const key = await crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["decrypt", "encrypt"]);
        const [nonce, payload] = response.body.split(".");
        const decode = (value: string) => Uint8Array.from(atob(value), char => char.charCodeAt(0));
        const request = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: decode(nonce), additionalData: encoder.encode("request") },
            key, decode(payload)
        )));
        const account = UserStore.getCurrentUser();
        if (stopped || !account || request.account !== account.id ||
            !/^[0-9a-f-]{36}$/.test(request.id) || request.id === lastMembersRequest ||
            !/^\d{17,20}$/.test(request.guild) || !Number.isFinite(request.expires) ||
            request.expires < Date.now() || request.expires > Date.now() + 15_000) return;
        lastMembersRequest = request.id;
        const guild: string = request.guild;
        const result = await readOnlineMembers(guild, account.id, request.expires);
        if (stopped || UserStore.getCurrentUser()?.id !== account.id || Date.now() >= request.expires) return;
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const encrypted = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv, additionalData: encoder.encode("response:" + request.id) },
            key, encoder.encode(JSON.stringify(result))
        );
        const encode = (bytes: Uint8Array) => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(""));
        await Native.bridgeRequest("/online-members", encode(iv) + "." + encode(new Uint8Array(encrypted)));
    } catch { /* Studio may be closed or signed in to another account. */ }
    finally { readingMembers = false; }
}

async function readOnlineMembers(guild: string, account: string, expires: number) {
    if (!GuildStore.getGuild(guild)) return { error: "Bu Discord hesabı seçilen sunucuya üye değil." };
    if (SelectedGuildStore.getGuildId() !== guild) NavigationRouter.transitionToGuild(guild);
    const deadline = Math.min(expires - 1000, Date.now() + 5000);
    while (!stopped && Date.now() < deadline) {
        if (SelectedGuildStore.getGuildId() === guild) {
            const channel = SelectedChannelStore.getChannelId();
            const rows = channel ? ChannelMemberStore.getProps(guild, channel)?.rows : undefined;
            if (rows?.length) {
                const users = new Map<string, { id: string; username: string; avatar: string | null }>();
                let hasMembers = false;
                for (const raw of rows) {
                    const row = raw as { userId?: string; user?: { id?: string }; member?: { userId?: string; user?: { id?: string } } } | null;
                    const id = row?.userId ?? row?.user?.id ?? row?.member?.userId ?? row?.member?.user?.id;
                    if (!id) continue;
                    hasMembers = true;
                    if (id === account || !["online", "idle", "dnd"].includes(PresenceStore.getStatus(id, guild))) continue;
                    const user = UserStore.getUser(id);
                    if (user && !user.bot) users.set(id, { id, username: user.username, avatar: user.avatar ?? null });
                }
                if (hasMembers) return { kind: "DiscordAsistan.online-members.v1", account, guild, users: Array.from(users.values()) };
            }
        }
        await new Promise(resolve => setTimeout(resolve, 200));
    }
    return { error: "Discord üye paneli yüklenemedi. Sağdaki üye listesinin açık olduğundan emin olup listeyi yenile." };
}

const Native = VencordNative.pluginHelpers.DiscordAsistanLogin as PluginNative<typeof import("./native")>;
async function bridgeFetch(url: string, options: RequestInit = {}) {
    options.signal?.throwIfAborted();
    const result = await Native.bridgeRequest(url.slice(endpoint.length), options.body as string | undefined);
    options.signal?.throwIfAborted();
    return {ok: result.status >= 200 && result.status < 300, status: result.status, json: async () => JSON.parse(result.body)};
}
const endpoint = "http://127.0.0.1:48231";
let controller: AbortController | undefined;
let watcher: AbortController | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let stopped = true;
let seenNonce = "";
let pendingNonce = "";
let modalKey: string | undefined;
let guardTimer: ReturnType<typeof setTimeout> | undefined;
let guardEnabled = false;
let guardLastSeen = 0;
async function pulseGuard() {
    try {
        const result = await Native.downloadGuardPulse();
        if (stopped) { Native.downloadGuardStop(); return; }
        guardEnabled = result.enabled; guardLastSeen = Date.now();
        if (result.error) showToast({ text: result.error, variant: "critical" });
    } catch { guardEnabled = false; }
    if (!stopped) guardTimer = setTimeout(() => void pulseGuard(), 1500);
}
function guardedAttachment(input: unknown): string | undefined {
    if (!guardEnabled || Date.now() - guardLastSeen > 6000 || typeof input !== "string" || input.length > 4096) return;
    let url: URL;
    try { url = new URL(input); } catch { return; }
    if (url.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname) || url.port || url.username || url.password || url.hash || url.href.length > 4096 || !/^\/attachments\/\d+\/\d+\/[^/]+$/.test(url.pathname)) return;
    return url.href;
}

async function sendGuardCapture(url: string) {
    try { await Native.downloadGuardCapture(url); }
    catch { showToast({ text: "İndirme durduruldu. Studio bağlantısını kontrol edip yeniden deneyin.", variant: "critical" }); }
}

async function captureMediaSave(input: unknown): Promise<boolean> {
    const url = guardedAttachment(input);
    if (!url) return false;
    await sendGuardCapture(url);
    return true;
}

function guardClick(event: MouseEvent) {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (!anchor) return;
    // Media previews also use attachment URLs. Only take over explicit download links.
    // Downloads started by Discord's own handlers still reach Electron's will-download hook.
    if (!anchor.hasAttribute("download")) {
        const labels = [anchor.getAttribute("aria-label"), anchor.getAttribute("title")];
        if (!labels.some(label => label?.trim())) return;
        let localized: string | undefined;
        try { localized = getIntlMessage("DOWNLOAD"); } catch { /* Discord's locale may still be loading. */ }
        const downloadLabels = ["Download", "İndir", localized];
        if (!labels.some(label => label && downloadLabels.includes(label.trim()))) return;
    }
    const url = guardedAttachment(anchor.href);
    if (!url) return;
    event.preventDefault(); event.stopImmediatePropagation();
    void sendGuardCapture(url);
}

function closePrompt(retry = false) {
    if (retry && pendingNonce) seenNonce = "";
    pendingNonce = "";
    const key = modalKey;
    modalKey = undefined;
    if (key) closeModal(key);
}

async function decline(nonce: string) {
    const active = new AbortController();
    const timeout = setTimeout(() => active.abort(), 3000);
    try {
        await bridgeFetch(endpoint + "/decline", {
            method: "POST", signal: active.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ nonce, automatic: false })
        });
    } catch { /* Studio may already have cancelled this request. */ }
    finally { clearTimeout(timeout); }
}

async function transfer(expectedNonce?: string) {
    if (controller) return;
    const active = new AbortController();
    controller = active;
    const timer = setTimeout(() => active.abort(), 5000);
    try {
        const health = await bridgeFetch(endpoint + "/health", { signal: active.signal, cache: "no-store" });
        if (!health.ok) throw Error("Studio'da eklenti bağlantısını başlat.");
        const pairing = await health.json();
        if (pairing.app !== "DiscordAsistan" || pairing.version !== 2 || typeof pairing.nonce !== "string")
            throw Error("Studio bağlantısı doğrulanamadı.");
        if (active.signal.aborted) return;
        if (expectedNonce && (pairing.nonce !== expectedNonce || !pairing.waiting))
            throw Error("Bu giriş isteği kapandı. Studio'dan yeniden bağlantı kur.");
        const store: typeof AuthenticationStore & { getToken?: () => string | null } = AuthenticationStore;
        const token = store.getToken?.();
        if (!token) throw Error("Önce Discord hesabına giriş yap.");
        if (active.signal.aborted) return;
        const response = await bridgeFetch(endpoint + "/auth", {
            method: "POST", signal: active.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token, nonce: pairing.nonce, automatic: false })
        });
        if (response.status !== 202) throw Error("Aktarım kabul edilmedi. Studio'da bağlantıyı yeniden başlat.");
        showToast({ text: "Oturum aktarıldı. Studio hesabını doğruluyor.", variant: "success" });
    } catch {
        if (!active.signal.aborted) showToast({ text: "Studio giriş ekranında bağlantıyı başlatıp yeniden dene.", variant: "critical" });
    } finally {
        clearTimeout(timer);
        if (controller === active) controller = undefined;
    }
}

async function detectStudio() {
    if (stopped || watcher) return;
    void pollOnlineMembers();
    const active = new AbortController();
    watcher = active;
    const timeout = setTimeout(() => active.abort(), 2500);
    try {
        const response = await bridgeFetch(endpoint + "/health", { signal: active.signal, cache: "no-store" });
        if (!response.ok) { closePrompt(true); return; }
        const pairing = await response.json();
        if (stopped || active.signal.aborted) return;
        const client = location.hostname === "ptb.discord.com" ? "ptb" : location.hostname === "canary.discord.com" ? "canary" : "stable";
        if (pairing.app !== "DiscordAsistan" || pairing.version !== 2 || pairing.prompt !== true ||
            pairing.waiting !== true || pairing.client !== client ||
            typeof pairing.nonce !== "string" || !/^[a-f0-9]{64}$/i.test(pairing.nonce)) {
            closePrompt(); return;
        }
        if (pendingNonce && pendingNonce !== pairing.nonce) closePrompt();
        if (seenNonce === pairing.nonce) return;
        pendingNonce = pairing.nonce;
        const nonce = pairing.nonce;
        modalKey = openModal(props => <ConfirmModal
            {...props}
            title="Studio'nun açıldığı tespit edildi"
            confirmText="Giriş yap"
            cancelText="Hayır"
            variant="primary"
            onConfirm={() => {
                if (pendingNonce !== nonce) return;
                closePrompt();
                void transfer(nonce);
            }}
            onCloseCallback={() => {
                if (pendingNonce !== nonce) return;
                pendingNonce = "";
                modalKey = undefined;
                void decline(nonce);
            }}
            subtitle="Eklenti ile giriş yapılsın mı? Mevcut Discord oturumun bu bilgisayardaki DiscordAsistan'ya aktarılacak."
        />);
        seenNonce = nonce;
    } catch {
        if (!stopped) closePrompt(true);
    } finally {
        clearTimeout(timeout);
        if (watcher === active) {
            watcher = undefined;
            if (!stopped) timer = setTimeout(() => void detectStudio(), 1500);
        }
    }
}
export default definePlugin({
    name: "DiscordAsistanLogin",
    // Discord's media viewer can save directly through its native file dialog.
    patches: [{
        find: "Save image method called outside native app",
        replacement: {
            match: /async saveImage\(\i(?:,\i)*\)\{/,
            replace: '$&if(await $self.captureMediaSave(arguments[0]))return"canceled";'
        }
    }, {
        find: "Save file method called outside native app",
        replacement: {
            match: /async saveFile\(\i(?:,\i)*\)\{/,
            replace: "$&if(await $self.captureMediaSave(arguments[0]))return null;"
        }
    }],
    captureMediaSave,
    enabledByDefault: true,
    description: "Studio giriş isteğini algılar ve onayladığında mevcut oturumunu aktarır.",
    authors: [{ name: "DiscordAsistan", id: 0n }],
    start() { stopped = false; seenNonce = ""; void detectStudio(); void pulseGuard(); document.addEventListener("click", guardClick, true); },
    stop() {
        stopped = true;
        clearTimeout(guardTimer); guardEnabled = false; Native.downloadGuardStop();
        document.removeEventListener("click", guardClick, true);
        clearTimeout(timer);
        watcher?.abort(); watcher = undefined;
        controller?.abort(); controller = undefined;
        closePrompt();
    },
    settingsAboutComponent: ErrorBoundary.wrap(() => <div style={{ padding: 12 }}>
        <Paragraph>Studio'da “Bağlantı kur” seç. Discord'da açılan pencerede “Giriş yap” ile onayla. İstersen aşağıdaki düğmeyle de aktarabilirsin.</Paragraph>
        <Button variant="primary" onClick={() => void transfer()}>Studio'ya giriş yap</Button>
    </div>, { noop: false })
});
