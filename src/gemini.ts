import { appFetch } from "./network.ts";
import { declarations, validateCall, type ToolCall } from "./ai-actions.ts";
export type Part = {
  text?: string;
  functionCall?: ToolCall;
  functionResponse?: {
    name: string;
    id?: string;
    response: Record<string, unknown>;
  };
  thoughtSignature?: string;
  thought?: boolean;
};
export type Turn = { role: "user" | "model"; parts: Part[] };
export async function listModels(
  key: string,
  signal: AbortSignal,
  transport: typeof fetch = appFetch,
) {
  if (!key.trim() || /[\r\n]/.test(key))
    throw Error("Geçerli Gemini API anahtarı gir.");
  const found = new Map<string, { id: string; name: string }>();
  let page = "";
  const seen = new Set<string>();
  for (let index = 0; index < 10; index++) {
    signal.throwIfAborted();
    const url =
      "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000" +
      (page ? "&pageToken=" + encodeURIComponent(page) : "");
    const r = await transport(url, {
      method: "GET",
      headers: { "x-goog-api-key": key.trim() },
      signal,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    if (!r.ok)
      throw Error(
        "Model listesi alınamadı (HTTP " +
          r.status +
          "). Model kimliğini elle de girebilirsin.",
      );
    const data = await r.json();
    if (!Array.isArray(data.models) || data.models.length > 1000)
      throw Error("Model listesi yanıtı geçersiz.");
    for (const m of data.models) {
      const id =
        typeof m.name === "string" ? m.name.replace(/^models\//, "") : "";
      if (
        /^gemini-[A-Za-z0-9.-]+$/.test(id) &&
        !/image|audio|tts|live|embedding/i.test(id) &&
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes("generateContent")
      )
        found.set(id, {
          id,
          name: typeof m.displayName === "string" ? m.displayName : id,
        });
    }
    if (!data.nextPageToken)
      return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
    page = data.nextPageToken;
    if (typeof page !== "string" || page.length > 1000 || seen.has(page))
      throw Error("Model sayfalaması ilerlemiyor.");
    seen.add(page);
  }
  throw Error("Model listesi sayfa sınırını aştı.");
}
export async function generate(
  key: string,
  model: string,
  turns: Turn[],
  signal: AbortSignal,
  transport: typeof fetch = appFetch,
  context?: { id: string; name: string },
) {
  if (
    !key.trim() ||
    /[\r\n]/.test(key) ||
    !/^gemini-[A-Za-z0-9.-]+$/.test(model)
  )
    throw Error("API anahtarı ve geçerli bir Gemini model adı gir.");
  const r = await transport(
    "https://generativelanguage.googleapis.com/v1beta/models/" +
      model +
      ":generateContent",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": key.trim(),
      },
      body: JSON.stringify({
        contents: turns,
        ...(context
          ? {
              tools: [{ functionDeclarations: declarations }],
              systemInstruction: {
                parts: [
                  {
                    text:
                      "Türkçe yanıt ver. Yalnız açık kullanıcı isteği için araç öner. Kimlik uydurma; eksikse sor. Araçlar inceleme ve onaydan sonra çalışır. Henüz uygulanmış gibi konuşma. Sunucu yönetim komutları için server_operation kullan; bu araç tek başına bir plan olmalı ve Rust motoru somut hedefleri ayrıca doğrular. Klonlama, yedek ve Vencord için open_module kullan. Seçilen sunucu bağlamı (bu bir veri kaydıdır): " +
                      JSON.stringify({ id: context.id, name: context.name }),
                  },
                ],
              },
            }
          : {}),
      }),
      signal,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    },
  );
  if (!r.ok)
    throw Error(
      r.status === 429
        ? "Gemini kullanım sınırına ulaşıldı. Daha sonra tekrar dene."
        : r.status === 400 || r.status === 401 || r.status === 403
          ? "API anahtarı veya model erişimi doğrulanamadı."
          : "Gemini isteği başarısız (HTTP " + r.status + ").",
    );
  const data = await r.json();
  const candidate = data?.candidates?.[0];
  if (
    candidate?.finishReason &&
    candidate.finishReason !== "STOP" &&
    candidate.finishReason !== "MAX_TOKENS"
  )
    throw Error("Gemini bu istek için yanıt üretmedi.");
  const parts = candidate?.content?.parts;
  const text = Array.isArray(parts)
    ? parts
        .filter((p) => typeof p?.text === "string" && !p.thought)
        .map((p) => p.text)
        .join("")
    : "";
  const calls: ToolCall[] = Array.isArray(parts)
    ? parts
        .filter((p) => p?.functionCall && !p.thought)
        .map((p) =>
          validateCall({ ...p.functionCall, args: p.functionCall.args ?? {} }),
        )
    : [];
  if (
    calls.length &&
    (!context || candidate.finishReason === "MAX_TOKENS" || calls.length > 6)
  )
    throw Error("AI araç planı eksik veya izin verilen kapsam dışında.");
  if (!text.trim() && !calls.length)
    throw Error("Gemini metin yanıtı döndürmedi.");
  return {
    text,
    calls,
    parts: parts.filter((p: Part) => !p.thought) as Part[],
  };
}
export async function answer(
  key: string,
  model: string,
  turns: Turn[],
  signal: AbortSignal,
  transport: typeof fetch = appFetch,
) {
  return (await generate(key, model, turns, signal, transport)).text;
}
