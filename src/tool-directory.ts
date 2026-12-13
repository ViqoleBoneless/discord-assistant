/** Stable route names are shared with saved jobs; labels need not change those routes. */
export function toolLabel(page: string): string {
  return ({
    "Sunucu çıkıcı": "Toplu Sunucu İşlemleri",
    "Dm Temizleyici": "DM ve Arkadaşlar",
  } as Record<string, string>)[page] || page;
}
export const toolGroups = [
  { title: "Kütüphane", pages: ["Kütüphane"] },
  { title: "Topluluk", pages: ["Konuşmalar", "Sunucu Yönetimi", "Güvenlik", "İndirme koruması", "Anti Beast"] },
  { title: "Mesaj ve toplu işlemler", pages: ["Dm Temizleyici", "Toplu DM", "Webhook Studio", "Sunucu çıkıcı"] },
  { title: "İçerik ve aktarım", pages: ["Metin & Markdown Stüdyosu", "Emojiler", "Sunucu medyası", "Embed çıkarıcı", "Kopyalayıcı", "Profil & ID"] },
  { title: "Kişiselleştirme ve araçlar", pages: ["Rich Presence", "Vencord Studio", "AI Asistan"] },
] as const;
export const toolDescriptions: Record<string, string> = {
  "Genel bakış": "Çalışma alanın ve araçlara hızlı erişim",
  "Kütüphane": "Sohbet yedeklerini, eski JSON arşivlerini ve sunucu yapılarını yönet",
  "Metin & Markdown Stüdyosu": "Zaman damgaları ve renkli ANSI mesajları hazırla",
  "Arşivler": "Sohbet arşivlerini ve kayıtlı sunucu şablonlarını yönet",
  "Yedek kasası": "Bilgisayarında kayıtlı yedekleri bul ve düzenle",
  "Sunucu Yönetimi": "Kanalları, rolleri, izinleri ve otomasyonları yönet",
  "Konuşmalar": "Sunucu, kanal ve DM konuşmalarını incele, yedekle",
  "Dm Temizleyici": "DM mesajlarını temizle; arkadaşlıkları, istekleri ve engellenenleri yönet",
  "Güvenlik": "Sunucu izinlerini ve riskli yapılandırmaları incele",
  "İndirme koruması": "Discord indirmelerini yakala, VirusTotal ile kontrol et ve kaydet",
  "Anti Beast": "Örnek mesaj bağlantısıyla DM’lerde ve sunucularda eşleşen görselleri bul ve seçtiklerini sil",
  "Emojiler": "Emojileri keşfet, arşivle ve sunucular arasında aktar",
  "Sunucu medyası": "Çıkartmaları arşivle; soundboard seslerini dinle, kırp ve aktar",
  "Embed çıkarıcı": "Bir mesajdaki zengin içeriği görüntüle ve dışa aktar",
  "Kopyalayıcı": "Sunucu yapısını seçtiğin hedefe aktar",
  "Profil & ID": "Kullanıcı kimliğiyle profil bilgilerini görüntüle",
  "Toplu DM": "Alıcılarını seç, mesajını hazırla ve gönderimi incele",
  "Webhook Studio": "Webhook mesajlarını tasarla ve önizle",
  "Sunucu çıkıcı": "Sunuculardan toplu ayrıl veya bildirimlerini sessize al ve aç",
  "Rich Presence": "Discord etkinliğini ve özel durumunu düzenle",
  "Vencord Studio": "İstemci, tema ve eklenti araçlarını keşfet",
  "AI Asistan": "Yapay zekâ yardımıyla işlemlerini planla",
  "İşlem merkezi": "Devam eden işleri ve sonuçlarını takip et",
  "Ayarlar": "Görünümünü ve çalışma tercihlerini düzenle",
};
export function toolGroup(page: string) {
  return toolGroups.find(g => (g.pages as readonly string[]).includes(page))?.title || "Çalışma alanı";
}
