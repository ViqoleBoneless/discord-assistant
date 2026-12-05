# Discord indirme koruması

Windows uygulamasında **Topluluk → İndirme koruması** ekranını açın. Discord hesabını Studio'ya bağlamak gerekmez; yerel çalışma alanında da kullanılabilir.

1. **Vencord Studio → Giriş eklentisini kur / güncelle** ile güncel `DiscordAsistanLogin` eklentisini derleyip kullandığınız Discord sürümüne uygulayın. Bu güncelleme indirme köprüsünü de içerir. Discord yeniden başlatılmalıdır.
2. İndirme korumasına dönün ve **Discord bağlı** durumunu bekleyin. Koruma ilk kullanımda açıktır. VirusTotal taraması için kendi API anahtarınızı ekleyin.
3. Discord'dan bir dosya eki indirin. Studio dosyayı bekletip **VirusTotal'de tara**, **Direkt indir** ve **İndirme** seçeneklerini gösterir.
4. Tarama tamamlanınca riskli dosyalarda **Yine de indir / İndirme**, temiz dosyalarda **Sonuç temiz / Dosyayı indir** görünür. Dosyalar otomatik kaydedilmez veya çalıştırılmaz.

## Kapsam ve dosya akışı

- Vencord / Equicord masaüstü eklentisi gerekir. Normal Discord kurulumu ve tarayıcıdaki Discord yakalanmaz.
- Yalnız `cdn.discordapp.com/attachments/...` ve `media.discordapp.net/attachments/...` adresleri kabul edilir. Diğer sitelerin indirmeleri, Discord avatarları ve dış bağlantılar kapsam dışındadır.
- Eklenti, Discord içindeki indirme düğmelerini ve Electron `will-download` olayını yakalar. Resme tıklayarak önizlemeyi büyütmek indirme sayılmaz. Uygulama ile yalnız `127.0.0.1:48232` üzerinden görüşür. Giriş köprüsünün `48231` portu ayrıdır.
- Koruma, DiscordAsistan Windows bildirim alanında çalışırken de etkindir. Bir Discord indirmesi yakalandığında karar penceresi açılır. Eklenti bağlantısı yokken ekranda **Eklenti bekleniyor** gösterilir.
- Yakalama anında dosya alınmaz. Tarama kararı verilince dosya önce uygulama önbelleğinin `download-guard` alt klasöründe `.part` olarak tutulur ve SHA-256 hesaplanır. VirusTotal'de aynı dosyanın mevcut raporu varsa tarih bilgisiyle gösterilir; dosya yeniden yüklenmez. Rapor bulunmazsa dosya yeni analiz için VirusTotal'e gönderilir. Dosya analizi, dosya baytlarının alınmasını gerektirir.
- İndirme seçildiğinde Windows kayıt penceresi açılır. Tarandıysa aynı geçici dosya kaydedilir; bağlantı yeniden indirilmez. Kayıt önce hedef klasörde geçici dosyaya tamamlanır, ardından hedefin yerine taşınır; kopyalama hatasında mevcut hedef korunur. Windows internet kaynağı bilgisi (`Zone.Identifier`) yazılır; bunu destekleyen NTFS hedef gerekir. Dosya hiçbir aşamada açılmaz veya çalıştırılmaz.
- **İndirme** geçici kopyayı siler. Kayıt tamamlanınca da geçici kopya kaldırılır. Kuyruk oturum belleğindedir; normal kapanışta geçici dosyalar bırakılmaz. Ani süreç sonlandırılması / güç kaybında `.part` kalıntıları kalabilir.
- Dosya sınırı 650 MiB; 32 MiB üzerindeki taramalar VirusTotal'in ayrı yükleme adresini kullanır. Büyük yüklemeler dosyadan akış halinde gönderilir. İstek zaman aşımı 180 saniyedir; yavaş bağlantılarda büyük dosyalar tamamlanamayabilir.

## Sonuçlar ve API anahtarı

Koruma tercihi ve VirusTotal API anahtarı Windows kullanıcı hesabına bağlı şifreli yerel kayıtta tutulur. Koruma açıkken kapattıysanız uygulama bir sonraki açılışta korumayı yeniden başlatır. API anahtarı 64 onaltılık karakter olmalıdır.

VirusTotal'e yüklenen dosya hizmet ve güvenlik ortaklarıyla paylaşılabilir. Tarama düğmesinin yanında bu bilgi gösterilir. Özel dosyaları göndermeden önce değerlendirin.

Analiz sonucu Windows arka ucunda dakikada bir, en fazla 10 kez otomatik kontrol edilir. Pencerenin küçültülmesi takibi durdurmaz. Otomatik kontroller bitince bu durum açıkça belirtilir ve **Sonucu kontrol et** ile elle devam edilir. Yeni analiz sıradaysa aynı dosyanın hazır dosya raporu da sorgulanır. Mevcut rapor kullanıldığı ve raporun tarihi ayrıca gösterilir; önceki rapor yeni tarama gibi sunulmaz.

VirusTotal kota / yetki / bağlantı hataları temiz sonuç sayılmaz. Sonuç sorgusunda hata oluşursa analiz kimliği korunur ve aynı istek yeniden kontrol edilebilir; dosya yeniden yüklenmez. Sıfır motor sonucu veya zaman aşımı/başarısız motor varsa sonuç kesin değil olarak gösterilir. Tamamlanmış ve yeterli istatistiği bulunan analizde zararlı veya şüpheli bulgu yoksa **Sonuç temiz** gösterilir; bu kesin güvenlik garantisi değildir.

Rapor ve API anahtarı bağlantıları Windows'un kayıtlı varsayılan tarayıcısında açılır. Açılış başarısızsa uygulama hata bildirir. Tarayıcı önizlemesinde bağlantılar normal web davranışını korur.

API referansları: [dosya gönderme](https://docs.virustotal.com/reference/files-scan), [büyük dosya yükleme adresi](https://docs.virustotal.com/reference/files-upload-url), [analiz sonucu](https://docs.virustotal.com/reference/analysis).

## Doğrulama

- `npm test`: 217 test geçti.
- Rust testleri: 123 geçti, 7 özel koşul testi atlandı. Windows dosya kilidi/geri alma, kayıt baytları ve kaynak bilgisi; yerel sahte API ile bekleyen analiz + hazır dosya raporu, kota sonrası toparlanma, arka plan takip bütçesi ve yanlış dosya raporunun reddi doğrulandı.
- Vencord ve Equicord: `pnpm build --dev` ve `pnpm exec tsc --noEmit` geçti.
- `node scripts/verify-download-guard.mjs`: yakalama sırasında sıfır indirme/yükleme, direkt indirme, riskli/temiz/belirsiz sonuçlar, mevcut raporun hemen gösterilmesi, arka plandan gelen sonucun ekrana yansıması, kota sonrası yeniden sorgulama, bağlantıların native açıcıya iletilmesi, uzun dosya adı, açık/koyu görünüm ve dar karar penceresi test edildi. Native ve VirusTotal yanıtları bu arayüz testinde simüledir.
- Varsayılan tarayıcı açıcı, kullanıcının paylaştığı VirusTotal rapor URL'siyle gerçek Windows URL işleyicisine gönderilerek ayrıca doğrulandı.
- Gerçek VirusTotal API anahtarıyla veya kullanıcının canlı Discord oturumunda uçtan uca tarama yapılmadı; dosya ya da oturum bilgisi dışarı gönderilmedi.

Kaynak dağıtımda UI `src/DownloadGuard.tsx`, native arka uç `src-tauri/src/download_guard.rs`, eklenti `public/plugins/DiscordAsistanLogin` içindedir.
