export function previewMediaUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw Error("Görsel adresi geçersiz.");
  }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !host.includes(".") ||
    !/^[a-z0-9.-]+$/.test(host) ||
    /^\d[\d.]*$/.test(host) ||
    /\.(localhost|local|internal)$/.test(host)
  )
    throw Error("Önizleme için genel bir HTTPS görsel adresi kullan.");
  return url.href;
}
