import { invoke, isTauri } from "@tauri-apps/api/core";
type Reply = {
  status: number;
  headers: Record<string, string>;
  body: string | number[];
};
export type NativeInvoker = (
  command: string,
  args: Record<string, unknown>,
) => Promise<Reply>;
export async function nativeFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  call: NativeInvoker = (command, args) => invoke<Reply>(command, args),
): Promise<Response> {
  init.signal?.throwIfAborted();
  if (typeof input !== "string" && !(input instanceof URL))
    throw new Error("Desteklenmeyen istek biçimi.");
  if (
    init.body !== undefined &&
    init.body !== null &&
    typeof init.body !== "string"
  )
    throw new Error("İstek gövdesi metin olmalı.");
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, key) => {
    headers[key] = value;
  });
  const request = {
    url: String(input),
    method: init.method ?? "GET",
    headers,
    body: init.body ?? null,
  };
  const response = await new Promise<Reply>((resolve, reject) => {
    const abort = () =>
      reject(new DOMException("İstek durduruldu.", "AbortError"));
    init.signal?.addEventListener("abort", abort, { once: true });
    call("native_request", { request })
      .then(resolve, (error) =>
        reject(
          new Error(
            typeof error === "string"
              ? error
              : "Masaüstü ağ isteği tamamlanamadı.",
          ),
        ),
      )
      .finally(() => init.signal?.removeEventListener("abort", abort));
  });
  init.signal?.throwIfAborted();
  return new Response(
    [204, 205, 304].includes(response.status)
      ? null
      : Array.isArray(response.body)
        ? new Uint8Array(response.body)
        : response.body,
    { status: response.status, headers: response.headers },
  );
}
export const appFetch: typeof fetch = (input, init) =>
  isTauri() ? nativeFetch(input, init) : fetch(input, init);
