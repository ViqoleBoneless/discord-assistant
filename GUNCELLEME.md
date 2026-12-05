# GitHub üzerinden uygulama güncellemeleri

Windows EXE açıldığında GitHub Releases üzerinden en son kararlı yayın denetlenir. Yeni sürüm varsa giriş yapmadan önce de **DiscordAsistan güncellensin mi?** penceresi açılır. **Hayır** o açılış için erteler; sonraki açılışta tekrar sorulur. **Evet, güncelle** yeni EXE'yi indirir, doğrular, eski EXE'nin yerine koyar ve uygulamayı yeniden açar. Ayarlar → Uygulama güncellemeleri ile elle de denetlenebilir.

## Depo oluşturulduğunda

Proje kökündeki `update-config.json` dosyasını düzenle:

```json
{
  "repository": "GITHUB_KULLANICISI/DEPO_ADI",
  "assetName": "DiscordAsistan.exe"
}
```

`repository` boşken otomatik kontrol kapalıdır ve ağ isteği yapılmaz. Depo adresi EXE'nin içine derleme sırasında gömülür. **Adresi ekledikten sonra ilk dağıtılacak EXE'yi yeniden derlemek gerekir**; eski, adresi boş EXE'lere yanına JSON koyarak güncelleme adresi eklenmez. Depo herkese açık olmalı; uygulama GitHub hesabı veya API tokeni istemez.

## GitHub Actions ile sürüm yayımlama

1. `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` ve `src-tauri/tauri.conf.json` içindeki proje sürümünü eşleştir.
2. Yayından önce GitHub'daki **Actions → Windows release → Run workflow** ile derlemeyi deneyebilirsin. EXE, ZIP ve SHA-256 dosyaları iş akışının **Artifacts** bölümünde görünür.
3. Yayınlanacak commit'i GitHub'a gönder. İlk sürüm için aynı commit'i `v1.0.0` ile etiketle ve etiketi GitHub'a gönder. [.github/workflows/release.yml](.github/workflows/release.yml) Windows'ta testleri ve derlemeyi çalıştırır, EXE'yi geçici bir self-signed sertifikayla imzalar ve doğrulanan dosyaları kararlı Release'e ekler.

Windows, bu sertifikayı güvenilir yayıncı kimliği olarak tanımaz. SmartScreen uyarısı veya Smart App Control engeli görülebilir. Sertifikanın özel anahtarı derleme sırasında geçici olarak oluşturulur. Güvenilir sertifika ve zaman damgasıyla elle paketlemek için `Build-Windows.ps1` ve `Package-Windows.ps1` betiklerinin `-PublicRelease` akışı kullanılabilir.

Sürüm numaraları sayısal karşılaştırılır (`2.10.0`, `2.9.0` sürümünden yenidir). Eşit/eski sürüm yüklenmez. Otomatik kanal üç parçalı kararlı sürümler içindir; beta/önizleme etiketleri kullanılmaz. Henüz release olmayan depoda uygulama normal açılır. İnternet veya GitHub hatası açılışı engellemez; durum Ayarlar'da görünür.

## Doğrulama ve geri dönüş

- Yalnız derlemeye gömülü deponun `DiscordAsistan.exe` varlığı indirilir. İndirme onayında yayın bilgisi tekrar alınır; arayüzden indirme adresi, dosya yolu veya SHA-256 seçilemez.
- GitHub API'nin `digest: sha256:...` alanı, beklenen boyut (en çok 256 MiB) ve Windows EXE başlığı doğrulanır. Özet eksikse güncelleme durur. Bu, GitHub hesabının/yayının güvenliğine dayanan dosya bütünlüğü denetimidir; bağımsız yayıncı imzası değildir.
- Çalışan EXE'nin geçerli Windows yayıncı imzası varsa yeni EXE'de de aynı sertifika aranır. Sertifika değişikliğinde elle dağıtım gerekir. İmzasız veya Windows tarafından güvenilmeyen self-signed derlemeler GitHub özetiyle doğrulanır.
- İndirme bitmeden mevcut EXE değişmez. Etkin işler varken güncelleme başlatılamaz; indirme sırasında pencere kapatılmak istenirse mevcut iş koruması devreye girer. Windows yardımcısı hazır olmadan uygulama kapanmaz.
- Windows yardımcısı eski işlemin çıkmasını bekler ve aynı diskte atomik `File.Replace` yapar. Önceki dosya, EXE'nin yanında `.previous.exe` ekiyle saklanır. Değiştirme/başlatma hatasında eski sürüm korunur veya geri alınır. Yeni sürümün açıldıktan sonra çökmesini otomatik algılayan bir sağlık kontrolü yoktur; gerekirse `.previous.exe` elle açılabilir.
- Tokenler, arşivler, yerel veriler ve ayarlar taşınmaz veya silinmez. Uygulama klasörü yazılabilir olmalı; salt okunur/korumalı klasörde hata gösterilir ve uygulama açık kalır.
- Windows PowerShell 5.1 yardımcısı gizli çalışır. Kurumsal uygulama ilkesi/antivirüs çalışmasını engellerse mevcut sürüm korunur; elle güncelleme yapılabilir.

## Yerel testler

```powershell
npm test
npm run build
cargo test --locked --release --manifest-path src-tauri/Cargo.toml
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/test-update-helper.ps1
```

Windows yardımcı testi yalnız kendi geçici test klasöründeki örnek EXE'leri değiştirir; çalışan DiscordAsistan EXE'sine dokunmaz. Gerçek GitHub deposu oluşturulduğunda iki ardışık release ile ayrıca uçtan uca dağıtım testi yapılmalıdır.
