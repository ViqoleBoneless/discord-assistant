// Keep persisted job routes compatible while exposing each tool in the rail.
export const discordPages = [
  "Konuşmalar",
  "Toplu DM",
  "Sunucu çıkıcı",
  "Kopyalayıcı",
  "Dm Temizleyici",
  "Sunucu Yönetimi",
  "Embed çıkarıcı",
  "Emojiler",
  "Güvenlik",
  "Anti Beast",
  "Profil & ID",
  "Sunucu medyası",
] as const;
export function discordView(page: string): string {
  return (
    (
      {
        "Sunucu çıkıcı": "Toplu işlemler",
        "Dm Temizleyici": "Arkadaşlar",
        Kopyalayıcı: "Şablonlar",
        "Kanal yedekleri": "Yedekler",
      } as Record<string, string>
    )[page] || page
  );
}
export function routePage(page: string, view?: string): string {
  if (["Arşivler", "Yedek kasası", "Sunucu şablonları"].includes(page) || view === "Sunucu şablonları") return "Kütüphane";
  if (page === "Kanal yedekleri") return "Konuşmalar";
  if (page !== "Discord") return page;
  return (
    (
      {
        Sunucular: "Konuşmalar",
        Arkadaşlar: "Dm Temizleyici",
        "Toplu işlemler": "Sunucu çıkıcı",
        Şablonlar: "Kopyalayıcı",
        Yedekler: "Konuşmalar",
        "Üye ve roller": "Sunucu Yönetimi",
        "Toplu rol": "Sunucu Yönetimi",
      } as Record<string, string>
    )[view || ""] ||
    view ||
    "Konuşmalar"
  );
}
export function isDiscordPage(page: string): boolean {
  return (discordPages as readonly string[]).includes(page);
}
