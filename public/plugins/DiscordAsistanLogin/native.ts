/* SPDX-License-Identifier: GPL-3.0-or-later */
import { request } from "http";
import type { IpcMainInvokeEvent, Session, Event, DownloadItem } from "electron";

let guardSession: Session | undefined;
let guardEnabled = false;
let guardNonce = "";
let guardSeen = 0;
let guardError = "";
function guardRequest(path: "/health" | "/capture", body?: string): Promise<{status: number; body: string}> {
    return new Promise((resolve, reject) => {
        const req = request({ hostname: "127.0.0.1", port: 48232, path, method: body ? "POST" : "GET",
            headers: body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : {} }, res => {
            let data = "";
            res.setEncoding("utf8"); res.on("data", chunk => { data += chunk; if (data.length > 8192) req.destroy(Error("Response too large")); });
            res.on("error", reject); res.on("end", () => resolve({ status: res.statusCode || 500, body: data }));
        });
        req.on("error", reject); req.setTimeout(2000, () => req.destroy(Error("Studio unavailable"))); req.end(body);
    });
}
function isAttachment(raw: string) {
    try { const u = new URL(raw); return u.protocol === "https:" && ["cdn.discordapp.com", "media.discordapp.net"].includes(u.hostname) && (!u.port || u.port === "443") && !u.username && !u.password && /^\/attachments\/\d+\/\d+\/[^/]+$/.test(u.pathname); } catch { return false; }
}
function interceptDownload(event: Event, item: DownloadItem) {
    if (!guardEnabled || Date.now() - guardSeen > 6000 || !isAttachment(item.getURL())) return;
    event.preventDefault();
    void guardRequest("/capture", JSON.stringify({ nonce: guardNonce, url: item.getURL() })).then(r => {
        if (r.status !== 202) guardError = "İndirme durduruldu; Studio isteği alamadı. Studio'yu kontrol edip yeniden deneyin.";
    }).catch(() => { guardError = "İndirme durduruldu; Studio bağlantısı kesildi. Dosyayı yeniden indirmeyi deneyin."; });
}
export async function downloadGuardPulse(event: IpcMainInvokeEvent): Promise<{enabled: boolean; error: string}> {
    try {
        const response = await guardRequest("/health"); const health = JSON.parse(response.body);
        guardEnabled = response.status === 200 && health.app === "DiscordAsistanDownloadGuard" && health.enabled === true && typeof health.nonce === "string";
        guardNonce = guardEnabled ? health.nonce : ""; guardSeen = Date.now();
    } catch { guardEnabled = false; guardNonce = ""; }
    if (guardSession !== event.sender.session) {
        guardSession?.removeListener("will-download", interceptDownload);
        guardSession = event.sender.session; guardSession.on("will-download", interceptDownload);
    }
    const error = guardError; guardError = "";
    return { enabled: guardEnabled, error };
}
export async function downloadGuardCapture(_event: unknown, url: string): Promise<void> {
    if (!guardEnabled || Date.now() - guardSeen > 6000 || typeof url !== "string" || url.length > 4096 || !isAttachment(url)) throw Error("İndirme koruması bağlı değil.");
    const r = await guardRequest("/capture", JSON.stringify({ nonce: guardNonce, url }));
    if (r.status !== 202) throw Error("İndirme durduruldu; Studio isteği alamadı. Studio'yu kontrol edip yeniden deneyin.");
}
export function downloadGuardStop() {
    guardEnabled = false; guardNonce = "";
    guardSession?.removeListener("will-download", interceptDownload); guardSession = undefined;
}

// Fixed loopback destination: never accept a renderer-supplied URL or headers.
export function bridgeRequest(_event: unknown, path: string, body?: string): Promise<{status: number; body: string}> {
    const members = path === "/online-members";
    const invalidBody = members ? body !== undefined && (typeof body !== "string" || body.length > 4_000_000)
        : path === "/health" ? body !== undefined : typeof body !== "string" || body.length > 4096;
    if (!["/health", "/auth", "/decline", "/online-members"].includes(path) || invalidBody)
        return Promise.reject(Error("Invalid Studio bridge request"));
    return new Promise((resolve, reject) => {
        const req = request({hostname: "127.0.0.1", port: members ? 48233 : 48231, path, method: body === undefined ? "GET" : "POST",
            headers: body === undefined ? {} : {"Content-Type": "application/json", "Content-Length": Buffer.byteLength(body)}}, res => {
            let data = "";
            res.setEncoding("utf8");
            res.on("data", chunk => { data += chunk; if (data.length > 8192) req.destroy(Error("Response too large")); });
            res.on("error", reject);
            res.on("end", () => resolve({status: res.statusCode || 500, body: data}));
        });
        req.on("error", reject);
        req.setTimeout(2500, () => req.destroy(Error("Studio bridge timed out")));
        req.end(body);
    });
}
