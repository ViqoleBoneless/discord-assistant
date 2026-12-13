<p align="center">
  <img src="public/mark.png" width="88" height="88" alt="DiscordAsistan logosu">
</p>

<h1 align="center">DiscordAsistan</h1>

<p align="center">Discord arşivleri, sunucu yönetimi ve webhook tasarımı için Windows çalışma alanı.</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="#kurulum">Kurulum</a> ·
  <a href="#neler-yapabilirsin">Özellikler</a> ·
  <a href="https://github.com/ViqoleBoneless/discord-assistant/releases">Sürümler</a> ·
  <a href="LICENSE">GPL-3.0</a>
</p>

![Konuşmalar, arşiv kütüphanesi ve sunucu yönetimi kısayollarını gösteren DiscordAsistan çalışma alanı](docs/screenshots/tr/01-genel-bakis.png)

Bir konuşmayı yedekleyip daha sonra çevrimdışı oku. Sunucunda değişiklik yapmadan önce iki görüntüyü karşılaştır. Bir webhook duyurusu hazırla ve Discord’da nasıl görüneceğini önizle. DiscordAsistan bu işleri Türkçe ve İngilizce bir arayüzde bir araya getirir.

## Neler yapabilirsin?

| Çalışma alanı | Yapabileceklerin |
| --- | --- |
| **Konuşma arşivleri** | Erişebildiğin konuşmaları ve ekleri yedekle. Gönderen, tarih veya metinle ara. Çevrimdışı HTML okuyucusu içeren ZIP dosyaları oluştur. Kütüphane artımlı yedeklemeyi, bütünlük kontrolünü ve parola korumalı arşiv dışa aktarmayı destekler. |
| **Sunucu yönetimi** | Rolleri, kanalları, izinleri ve denetim kayıtlarını incele. Sunucu yapılarını şablon olarak kaydet, iki görüntüyü karşılaştır ve desteklenen değişiklikleri uygulamadan önce önizle. Mesajları ve konuları Konuşmalar bölümünden yedekle. |
| **Webhook Studio** | Klasik embed ve Discord Components V2 mesajları hazırla, açık veya koyu temada önizle ve JSON olarak içe ya da dışa aktar. Windows’ta klasik webhook duyurularını zamanlayabilirsin. |
| **Medya ve metin** | Emoji ve çıkartma arşivlerini düzenle, soundboard klipleri hazırla, embedleri çıkar, Discord zaman damgaları ve renkli ANSI metinleri oluştur. |
| **Masaüstü araçları** | Rich Presence’ı düzenle, izin denetimi yap veya Gemini ile bir işlem taslağı hazırlayıp uygulamadan önce incele. İndirme Koruması, isteğe bağlı istemci entegrasyonuyla Discord eklerini VirusTotal üzerinden kontrol edebilir. |
| **Anti Beast** | Örnek bir mesaj bağlantısıyla hesabından DM’lere ve sunuculara gönderilen eşleşen görselleri bul. Silmeyi onaylamadan önce eşleşmeleri incele. |

### Anti Beast

![Örnek mesaj bağlantısı, saat aralığı ve görsel eşleşmelerinin gösterildiği Anti Beast ekranı](docs/screenshots/tr/anti-beast.png)

<details>
<summary>Arşiv kütüphanesini, sunucu şablonlarını ve Webhook Studio’yu gör</summary>

**Arşiv kütüphanesi**

![ZIP içe aktarma ve bütünlük denetimi seçenekleriyle yerel arşiv kütüphanesi](docs/screenshots/tr/04-kutuphane.png)

**Sunucu şablonları**

![Rol ve kanalları önizleyen sunucu şablonu ekranı](docs/screenshots/tr/11-sunucu-kopyalayici.png)

**Webhook Studio**

![Klasik embed taslağını ve mesaj önizlemesini yan yana gösteren Webhook Studio](docs/screenshots/tr/07-webhook-studio.png)

</details>

## Kurulum

1. Windows paketi için [GitHub Sürümleri](https://github.com/ViqoleBoneless/discord-assistant/releases) sayfasına bak. ZIP indirdiysen tüm dosyaları çıkarıp **DiscordAsistan.exe** dosyasını aç. Masaüstü uygulaması Microsoft Edge WebView2 kullanır.
2. Yerel araçları açmak için **Hesap bağlamadan devam et** seç. **Kütüphane**’de bir arşiv içe aktarabilir veya **Metin & Markdown Stüdyosu**’nda zaman damgası hazırlayabilirsin.
3. Bir aracı bulmak için **Ctrl+K**, arşiv kütüphanesinde aramak için **Ctrl+F** kullan.

GitHub’daki Windows derlemesi self-signed sertifikayla imzalanır. Windows bilinmeyen yayıncı uyarısı gösterebilir veya bazı güvenlik ayarlarında EXE’yi engelleyebilir. [Microsoft SmartScreen belgeleri](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation).

### Hesaplar ve dış servisler

Discord, normal kullanıcı hesaplarının OAuth2 ve bot API’si dışında otomasyonunu yasaklar. Desteklenen bot ve webhook akışlarını kullanırken yalnızca gereken izinleri ver. [Discord’un self-bot politikası](https://support.discord.com/hc/en-us/articles/115002192352-Automated-User-Accounts-Self-Bots).

Arşivler cihazda saklanır. Gemini anahtarı asistan açıkken bellekte tutulur. Gemini’ye konuşma geçmişi, bir sunucu seçtiysen de o sunucunun adı ve kimliği gönderilir. VirusTotal anahtarı Windows profilinde saklanır. Mevcut rapor bulunmazsa tarama için seçtiğin ek VirusTotal’e yüklenebilir.

## Kaynaktan derle

Arayüz React, TypeScript ve Vite ile yazıldı. Windows entegrasyonunu Tauri ve Rust sağlıyor. Yerel arşivler SQLite ile indeksleniyor.

Windows’ta **Node.js 22.13+** veya daha yeni bir desteklenen LTS, MSVC araç zinciriyle kararlı Rust, Microsoft C++ Build Tools ve WebView2 gerekir. [Tauri gereksinimleri](https://v2.tauri.app/start/prerequisites/#windows).

```powershell
git clone https://github.com/ViqoleBoneless/discord-assistant.git discordasistan
cd discordasistan
npm ci
npm run tauri -- dev
```

Kontrolleri aşağıdaki komutlarla çalıştırabilirsin. Taşınabilir Windows EXE’sini derlemek için `.\Build-Windows.ps1` kullan.

```powershell
npm test
npm run build
cargo test --locked --release --manifest-path src-tauri/Cargo.toml
```

Arayüz [`src/`](src), yerel komutlar [`src-tauri/`](src-tauri) ve otomatik testler [`tests/`](tests) dizininde.

## Katkı

Hata bildirmek için [Issues](https://github.com/ViqoleBoneless/discord-assistant/issues) sayfasına uygulama sürümünü, Windows sürümünü ve hatayı yeniden görme adımlarını yaz. Günlükleri veya ekran görüntülerini eklemeden önce oturum bilgilerini, webhook adreslerini ve özel mesajları kaldır. Pull request gönderebilirsin.

## Lisans

DiscordAsistan, [GNU Genel Kamu Lisansı’nın 3. sürümü](LICENSE) altında sunulur. Üçüncü taraf bileşenlerin kendi lisansları geçerlidir. [Üçüncü taraf bildirimleri](THIRD-PARTY-NOTICES.md).

*This is an unofficial, open-source project and is not affiliated with, endorsed, or sponsored by Discord Inc.*

*Bu, Discord Inc. ile bağlantısı olmayan, Discord Inc. tarafından onaylanmamış veya desteklenmemiş, resmî olmayan ve açık kaynaklı bir projedir.*
