export function detectLanguage(languages: readonly string[], timezone: string): "tr" | "en" {
  // Country takes priority over display language (en-TR / tr-DE).
  const region = languages[0]?.match(/(?:-|_)([A-Za-z]{2})(?:$|-)/)?.[1]?.toUpperCase();
  if (region) return region === "TR" ? "tr" : "en";
  if (timezone === "Europe/Istanbul") return "tr";
  return languages[0]?.toLowerCase().split(/[-_]/)[0] === "tr" ? "tr" : "en";
}
