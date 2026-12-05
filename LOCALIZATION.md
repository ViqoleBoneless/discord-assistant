# Türkçe / English

Uygulama dili sağ üstteki TR / EN düğmeleriyle anında değişir. Tercih
`discordasistan.language` anahtarıyla yerel olarak saklanır. Tercih yoksa Windows'un
**Ülke veya bölge** ayarı `GetUserDefaultGeoName` ile okunur: TR → Türkçe,
diğer ülkeler → İngilizce. Bu işlem internet veya konum izni gerektirmez.
Tarayıcı/bağımsız HTML sürümünde tarayıcı bölgesi, saat dilimi ve dil bilgisi kullanılır.

Web sitesi `../Awebsite` içindedir. İlk ziyarette `https://api.country.is/`
IP ülkesini belirler (TR → Türkçe, diğer ülkeler → İngilizce). İstek 1,5 saniyeyle
sınırlıdır; erişilemezse tarayıcı ayarları kullanılır. IP ülke bilgisi VPN/proxy
kullanımından etkilenebilir. Manuel tercih `discordasistan.website.language`
anahtarıyla saklanır ve otomatik tespitin önüne geçer.

## Çeviri ekleme

- Uygulama: `src/i18n/en.json`. Anahtar mevcut Türkçe metin, değer İngilizce çeviridir.
- Web sitesi: `../Awebsite/i18n-messages.js`. Aynı anahtar/değer biçimi kullanılır.
- Türkçe kaynak metinler ve kayıtlı sayfa/işlem kimlikleri değiştirilmez.
- JSX çalışma katmanı React üzerinden metin ve erişilebilirlik etiketlerini çevirir;
  ek DOM elemanı üretmez veya ekranı yeniden bağlamaz. Dil değişiminde form ve iş durumu korunur.
- Kullanıcı içeriği `UserText` ile çeviri dışında tutulur. Yeni kullanıcı mesajı, sunucu/kişi adı
  veya dosya adı alanlarında bu bileşeni kullanın. Alt ağaçlar için `translate="no"` kullanılabilir.
- API değerleri, input değerleri, kimlikler ve `<option>` değerleri çevrilmez.
- Yeni dinamik/native hata metinleri de kataloğa eklenmelidir. Katalogda bulunmayan metin
  özgün haliyle gösterilir; çevrimiçi çeviri servisine gönderilmez.
- Açık onay sözcükleri Türkçe ve İngilizce kabul edilir: ONAYLA/CONFIRM,
  GÖNDER/SEND, SİL/DELETE ve AKTAR/TRANSFER. Otomatik onay verilmez.

## Doğrulama ve çıktı

`npm test`, `npm run build`, `node scripts/offline.mjs`.

Tarayıcı kontrolü: `STUDIO_PLAYWRIGHT` ortam değişkenini Playwright'ın `index.mjs`
dosyasına ayarlayıp `node scripts/verify-i18n.mjs` çalıştırın. Sahte ülke/bölge
yanıtları kullanır; Discord'a istek veya mesaj göndermez.

Bağımsız HTML çıktısı `npm run offline` ile oluşturulur. Windows EXE'sini
yeniden oluşturmak için [derleme adımlarına](README.tr.md#kaynaktan-derle) bakın.
