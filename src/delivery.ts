import { validate, type Draft } from "./webhook.ts";
import { appFetch } from "./network.ts";
export type Target = { url: string; id: string; thread: string | null };
export type Delivery =
  | { kind: "sent"; messageId: string }
  | { kind: "limited"; seconds: number }
  | { kind: "rejected"; status: number }
  | { kind: "unknown" };
const invalid = "Discord’dan kopyalanmış geçerli bir HTTPS webhook adresi gir.";
const snowflake = (s: string) =>
  /^[1-9]\d{0,19}$/.test(s) && BigInt(s) <= 18446744073709551615n;
export function targetFrom(input: string): Target {
  // Accept copied legacy links, but send only to the canonical Discord endpoint.
  const m =
    /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/(\d+)\/([\w.-]+)(?:\?([^\s#]*))?$/i.exec(
      input.trim(),
    );
  if (!m || !snowflake(m[1]) || m[2] === "." || m[2] === "..")
    throw new Error(invalid);
  const params = new URLSearchParams(m[3]);
  params.forEach((_, key) => {
    if (!["wait", "thread_id"].includes(key))
      throw new Error("Bu bağlantıdaki sorgu parametresi desteklenmiyor.");
  });
  const thread = params.get("thread_id");
  if (
    thread !== null &&
    (!snowflake(thread) || params.getAll("thread_id").length !== 1)
  )
    throw new Error("Konunun Discord kimliği geçersiz.");
  const url = new URL(
    "https://discord.com/api/v10/webhooks/" + m[1] + "/" + m[2],
  );
  url.searchParams.set("wait", "true");
  if (thread) url.searchParams.set("thread_id", thread);
  return { url: url.href, id: m[1], thread };
}
export function deliveryText(d: Delivery) {
  switch (d.kind) {
    case "sent":
      return "Gönderildi. Mesaj kimliği: " + d.messageId;
    case "limited":
      return "Discord hız sınırı bildirdi.";
    case "unknown":
      return "Teslim doğrulanamadı. Tekrar göndermeden önce Discord kanalını kontrol et.";
    case "rejected":
      return d.status === 404
        ? "Webhook veya konu bulunamadı (404)."
        : d.status === 401 || d.status === 403
          ? "Webhook erişimi reddedildi (" + d.status + ")."
          : "Discord isteği reddetti (HTTP " + d.status + ").";
  }
}
export async function deliver(
  input: string,
  draft: Draft,
  transport: typeof fetch = appFetch,
): Promise<Delivery> {
  const target = targetFrom(input);
  validate(draft);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await transport(target.url, {
      method: "POST",
      body: JSON.stringify({
        ...draft,
        allowed_mentions: draft.allowed_mentions ?? { parse: [] },
      }),
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.status === 429) {
      const data = await response.json().catch(() => null);
      const delays = [
        data?.retry_after,
        Number(response.headers.get("retry-after")),
      ].filter(
        (n): n is number =>
          typeof n === "number" && Number.isFinite(n) && n > 0,
      );
      return {
        kind: "limited",
        seconds: Math.ceil(delays.length ? Math.max(...delays) : 2),
      };
    }
    if (response.status >= 400 && response.status < 500)
      return { kind: "rejected", status: response.status };
    if (!response.ok) return { kind: "unknown" };
    const message = await response.json();
    return typeof message?.id === "string" && snowflake(message.id)
      ? { kind: "sent", messageId: message.id }
      : { kind: "unknown" };
  } catch {
    return { kind: "unknown" };
  } finally {
    clearTimeout(timer);
  }
}
