# DiscordAsistan — kullanım

Bu sürüm incelemede önerilen arşiv, karşılaştırma ve webhook özelliklerini içerir. Hesap/token akışı değişmedi.

## Başlangıç ve hesap

Klasördeki **DiscordAsistan.exe** dosyasını aç. Windows ZIP paketi kullanıyorsan tamamen çıkartıp içindeki **DiscordAsistan.exe** dosyasını aç. WebView2 ve çevrimiçi araçlar için internet gerekir.

Kendi Discord tokenini yazıp **Giriş yap** seç. Windows uygulamasında varsayılan olarak açık gelen **Bu cihazda hatırla** seçeneği, tokeni Windows kullanıcı hesabına bağlı olarak şifreler ve sonraki açılışta oturumu geri yükler. Sol alttaki **Hesap değiştir / Çıkış yap** düğmesi giriş ekranına döndürür. **Hesap bağlamadan devam et**, yerel arşivleri ve bağımsız araçları açar.

Çarpı düğmesi pencereyi gizler. Uygulamayı bildirim alanında, gerekirse **Gizli simgeleri göster** oku altında bulabilirsin. Simgeye tıklayınca pencere geri gelir. Tamamen kapatmak için simgeye sağ tıklayıp **Uygulamadan çık** seç. İlk elle açılıştan sonra uygulama, Windows oturumu açıldığında pencere göstermeden bildirim alanında başlar. Bu davranışı **Windows Ayarları → Uygulamalar → Başlangıç** ekranından değiştirebilirsin.

## Eklentiyle giriş

1. **Equicord / Vencord eklentisiyle giriş** bölümünde Discord sürümünü ve kaynağı seç.
2. Eklenti hazır değilse **Eklentiyi Otomatik Kur** düğmesine bas. Standart Vencord/Equicord kullanıyorsan özel kaynak da hazırlanır. Eksik Git, Node.js ve pnpm otomatik kurulur.
3. Akış dosyaları hazırlar, derler, yalnız seçili Discord'u kapatır, uygular ve tekrar açar. İlerlemeyi izle veya **Kurulumu durdur** kullan. Ayrıca elle derleme/uygulama gerekmez.
4. **Bağlantı kur** seç. Discord'da görünen **Giriş yap** ile onayla veya **Hayır** ile reddet. İstek iki dakika sonra veya iptal edilince kapanır.

## Konuşmalar ve yedekler

**Konuşmalar → Discord Sunucusu** içinden sunucu/kanal seç. **Kanalı yedekle** seçili kanalı yedekler; **Sunucuyu yedekle** kapsam seçimini açar. **Konuşmalar → DM**, kişi/grup geçmişini yedekler; mesaj temizliği ayrı **DM ve Arkadaşlar → DM Mesaj Temizleyici** aracındadır.

Yedek sayfa sayfa kaydedilir. **Durdur** ile ara ver; aynı hesapla **Yedeğe devam et** kullan. Tamamlandığında **ZIP indir** ile kaydet. Tam yedek yeşil tik alır. Yalnız ekleri başarısız olsa bile **Eksikleri yeniden dene**, aynı işin eksik dosyalarını dener. Boyut sınırı gibi nedenlerle atlanan ekler raporda kalır. **Yedeği yenile** yeni yedek başlatır.

**Yeni mesajları ekle**, tamamlanan yedeğin son sınırından yeni bir parça oluşturur. Önceki parçalar korunur; seri birlikte okunur, aranır ve dışa aktarılır. Yeni parça tamamlanmadan başka parça açılamaz. Eski mesajların düzenlenme/silinme durumunu güncellemez; tam güncel görüntü için **Yedeği yenile** kullan. Bağlı parçası bulunan kayıt silinmez; önce serinin son parçasını kaldır.

Windows'ta ekler diske akıtılır; varsayılan sınır dosya başına **512 MiB**, depo için **64 GiB**. **Ayarlar → Yedek deposu** içinde sınırları, ortak medya/arama klasörünü ve saklama süresini değiştir. Mesaj kayıtları WebView2 profilindeki yerel kütüphanede kalır; cihazlar arasında taşıma kütüphane ZIP'iyle yapılır. Aynı dosya içeriği bir kez saklanır. Saklama süresi varsayılan **0: süresiz**; etkinleştirilirse yalnız tamamen bitmiş ve tamamı süreden eski seriler otomatik temizlenir. Kullanılmayan dosya temizliği başka yedeklerin kullandığı medyayı korur. Yeni depo kopyalanıp doğrulanır; eski klasör kurtarma kopyası olarak kalır.

Kapsam ekranında arşivlenmiş konuları keşfetme seçeneğini aç; forum/medya konuları ve katıldığın özel arşivler de bulunur. Erişilemeyen kapsam rapora eklenir. Tarih, gönderen ID'si ve anahtar kelime filtrelerini yedek başlamadan ayarla. Eski bağımsız HTML/tarayıcı uyumluluk akışı 8 MiB/cilt sınırlarını korur.

**Kütüphane → Sohbet yedekleri** içinden kayıtlı yedeği aç veya ZIP'lerini içe aktar. Kanal, görünen adla birlikte listelenen **kullanıcı ID'si**, tarih ve metinle ara. Aynı adlı kişiler ayrı seçeneklerdir. SQLite indeksi mesaj metni, kullanıcı/mesaj ID'si, dosya adı, embed ve bileşen içeriğini arar. İlk arama indeks oluşturur; sonraki aramalar kayıtlı indeksi kullanır. Aynı kaynağın aynı revizyonuna ait ciltler birlikte aranır; eksik ciltler gösterilir.

ZIP'in tamamını çıkartıp **index.html** dosyasını aç. İnternet/yerel sunucu olmadan kanal gezinmesi, arama ve grafikler çalışır. Yalnız saklanan eklerin görsel/ses/video önizlemesi çevrimdışıdır. Eksik kapsam ve dosyalar manifest.json içindedir.

**Kütüphane → Sohbet yedekleri → Eski JSON arşivleri**, eski backup_*.json dosyaları içindir. Bozuk/okunamayan kayıt kendi satırında bildirilir; diğer kayıtlar kullanılabilir. **Kütüphane → Sunucu yapıları**, yapısal sunucu şablonlarını listeler; **Kopyalayıcıda aç** ile hedef önizlemesine taşı.

## Arşiv sağlığı, kurtarma ve şifreleme

**Yedek kasası → Arşiv sağlığı ve taşınabilirlik** içinde **Sağlığı doğrula** kullan. Mesaj/sayfa kapsamı, SQLite, dosya özetleri, atlanan/başarısız dosyalar ve eksik ciltler kontrol edilir. Kütüphane ZIP'i bütünlük bildirimi ve çevrimdışı okuyucu içerir. **Kütüphane ZIP'ini içe aktar**, yeni kimliklerle salt okunur kopya oluşturur. **ZIP kurtarma provası**, dosya özetlerinin yanında geçici SQLite geri yüklemesini de sınar.

En az 12 karakterlik parola gir, **ZIP'i şifrele** ile `.darchive` oluştur. **Şifreli arşivi aç**, doğrulanan ZIP'i kaydeder; ardından bu ZIP'i içe aktar. Yanlış parola, eksik/değişmiş parça veya iptal tamamlanmış çıktı bırakmaz. Parola uygulamada saklanmaz; kaybolursa arşiv açılamaz.

## Sunucu görüntüsü farkları

Aynı sunucunun iki görüntüsünü Kopyalayıcı/Sunucu Yönetimi ile şablon olarak kaydet. **Arşivler → Şablon kütüphanesi → Sunucu görüntülerini karşılaştır** altında önce/sonra kayıtlarını seç. Fark raporu indirilebilir. **Geri alınabilir ayarları incele**, yalnız listede işaretli mevcut alanları eski değerlerine döndürür; **ONAYLA** gerekir. Canlı değerler son görüntüden değişmişse işlem durur. Önceki başarılı nesneler korunur; bu toplu bir veritabanı işlemi değildir. Silinen nesneler oluşturulmaz, eklenenler silinmez; sıra, tür ve forum etiketleri otomatik geri alınmaz.

## Webhook dosyaları ve Components V2

**Webhook Studio → Dosyalar, Components V2 ve mesaj düzenleme** bölümünü aç. Klasik mod yukarıdaki taslağı kullanır; en çok 10 ek ve toplam 25 MiB dosya seçilebilir. Webhook adresini ve düzenleme için mesaj ID'sini gir. **Mesajı getir** içeriği/ekleri yükler; mevcut eklerin kaldırılması ayrıca seçilir. Gönderim ve düzenleme **ONAYLA** ile uygulanır.

V2 modu metin, bölüm, kapsayıcı, galeri, ayırıcı ve HTTPS bağlantı düğmesi dizisini doğrular/önizler. Bot etkileşim altyapısı isteyen `custom_id` bileşenleri desteklenmez. V2'de klasik içerik/embeds/dosya gönderilmez. V2 bayrağı gönderilmiş mesajdan kaldırılamaz. Hata/belirsiz teslim otomatik tekrarlanmaz; kanalı kontrol et. Webhook adresi kalıcı kaydedilmez.

## Tanılama ve sürüm geçişi

**Ayarlar → Tanılama paketi** raporu önizler ve JSON olarak kaydeder. Token, hesap, mesaj, webhook adresi veya kişisel dosya yolu dahil edilmez. **Sürüm doğrulama ve geri dönüş** içinde güvendiğin yayın kaynağının SHA-256 özetini ve istersen yayıncı sertifikası parmak izini gir, EXE'yi seç. Geliştirme sürümünde imza aranmaması ayrıca seçilir. Doğrulanan EXE ve önceki EXE ayrı kopya olarak tutulur; başlatmada tekrar doğrulanır. Mevcut EXE'nin üzerine yazılmaz. Otomatik güncelleme yayını yapılandırılmadı.

## Mesaj temizliği

**DM ve Arkadaşlar** içinde **DM Mesaj Temizleyici** ve **Arkadaşlık / İstek Yöneticisi** ayrı sekmelerdir. Arkadaşlık istekleri, engellenen kişiler ve toplu arkadaş kaldırma ikinci sekmededir. Sekme değişiminde seçimler temizlenir.

Kanal incelemesinde tam yedek için kanal yedekleme aracını kullan. **Yüklenen … mesajı JSON indir** yalnız o anda okunmuş mesajları dışa aktarır; kütüphaneye eksik kanal yedeği kaydetmez.

**Sunucu Yönetimi → Sunucu şablonları** roller, kanallar ve izinleri saklar/uygular. Mesaj ve medya yedekleri **Konuşmalar** üzerinden hazırlanır ve **Kütüphane → Sohbet yedekleri** içinde okunur. **Sunucu şablonu takvimi** de yalnız yapısal şablonu kaydeder.

**DM ve Arkadaşlar → DM Mesaj Temizleyici** içinden bir veya çok kişi seç ya da **Discord ID ile temizle** alanını kullan. ID ile konuşma çözümlemek mesaj göndermez. Geçmişi oku; kendi mesajların, tarih, metin ve içerik türü filtrelerini ayarla. **Silmeyi incele** ile listeyi kontrol et; **SİL** yazarak onayla. İçeriği veya sabitleme durumu değişen mesajlar yeniden doğrulamada atlanır. Durdurma kalan sırayı keser.

## Diğer araçlar

- **Toplu DM:** Arkadaş/sunucu kaynağını, alıcıları, mesajı ve hızı belirle; inceleyip onayla. Belirsiz teslim sonucu otomatik tekrarlanmaz.
- **Toplu Sunucu İşlemleri:** Sunucuları ara/seç; ayrılma veya bildirim sessizliğini değiştir. Sahibi olduğun sunucular ayrılma kapsamına alınmaz.
- **Sunucu Yönetimi:** Sunucu ve işlem grubunu seç; hedef/değerleri inceleyip onayla. Yerel otomasyonlar uygulama açıkken ve o oturumda etkinleştirildiğinde çalışır. Yedek takvimi yapısal şablondur.
- **Kopyalayıcı:** Kaynak/kütüphane şablonunu ve hedefi seç. Yeniden kullanım, eksik üyeyi atlama ve temel izin seçeneklerini incele. Belirsiz adım doğrulanmadan devam edilmez.
- **Emojiler:** Sunucu, mesaj veya yerel dosya/ZIP seç. **Emojileri getir** sonrasında görünen sayfanın önizlemeleri otomatik yüklenir. 24'lük sayfalarda seç; arşiv al veya hedefe onayla aktar.
- **Profil & ID:** **Sunucu** sekmesine sunucu ID’sini girerek erişilebilir sunucu bilgilerini görüntüle. **Kullanıcı** sekmesine kullanıcı ID’sini girerek profili incele. **Profil fotoğrafını indir** ve **Banneri indir** düğmeleriyle görselleri kaydet; hareketli görseller GIF olarak korunur. Sunucuya erişim yoksa veya Discord banneri paylaşmıyorsa açıklama gösterilir. Davet bağlantıları **Davet & sunucu** sekmesinde sorgulanır.
- **Embed çıkarıcı / Sunucu medyası:** Bağlantı veya kaynakla erişilebilir veriyi getir/dışa aktar. Hata sonrası yeniden deneyebilirsin.
- **Güvenlik:** Raporu incele; üye rol birleşimleri için derin taramayı aç. AI'ya aktar yalnız taslak hazırlar.
- **Webhook Studio / AI Asistan:** Taslağı hazırla; hedefi ve istenen işlemleri ayrıca onayla.
- **Rich Presence:** Etkinlik taslağını hazırla/yayınla. Discord özel durumunun metin/emoji değişikliği ayrı inceleme/onay akışıdır.
- **Vencord Studio:** Kurulum ve bakım sekmesinde kaynak ile Stable/PTB/Canary hedefini seç. **DiscordAsistan giriş eklentisi de kurulsun mu?** seçeneğini belirleyip özel kurulumu başlat. Eksik araçlar kurulur, kaynak klonlanır veya mevcut geçerli kaynak kullanılır, src/userplugins hazırlanır, derlenir ve seçili Discord’a uygulanır. Özel derlemede eklenti ekle/kaldır, derle ve seçili Discord'a uygula.

## İşlem merkezi ve kısayollar

**Ctrl+K:** araç bul. **Ctrl+F:** arşiv araması.

**İşlem merkezi** etkin işleri ve sonuçları gösterir. Hız sınırları hesap ve Discord bucket kapsamına göre bekletilir; bekleyen istemci işlemi durdurulabilir. Devam eden isteğin sonucu korunur. Bağlantı hatasında sonucu bilinmeyen yazma otomatik tekrarlanmaz. Yeniden açılış bekleyen gönderimleri kendiliğinden başlatmaz. Kesilen işlerin araç bağlantıları korunur. Etkin iş varken kapanış penceresi işleri durdurup sonuçlarını kaydetmeyi bekleyebilir.

Bu geliştirme paketidir. Genel yayıncı imzası ve temiz Windows dağıtım doğrulaması ayrı aşamadır. Gerçek hesapta yazma işlemleri sahte servis testlerine dahil değildir.


## Metin ve Markdown

**Metin & Markdown Stüdyosu → Zaman damgası**: Yerel takvim ve saati seç. Tam tarih, göreceli zaman ve diğer beş biçimi kopyala. Her biçim aynı anı temsil eder; okuyucu kendi saat diliminde görür. **ANSI renk editörü**: Metni seçip renk, kalınlık veya alt çizgi uygula. Önizlemeyi kontrol edip ANSI kodunu Discord'a yapıştır. Biçim kodları dahil 2000 karakter sınırı gösterilir.

## Denetim kayıtları ve yasaklılar

**Sunucu Yönetimi → Denetim kayıtları**: Sunucuyu seçip kayıtları çek. Discord yalnızca son 45 günün kayıtlarını sunar; önceden çekilen eski kayıtlar cihazda korunup yenileriyle birleşir. Denetim Kaydını Görüntüle yetkisi gerekir. İşlem, yetkili, hedef, tarih (UTC) ve metin filtrelerini uygula; görünen kapsamı JSON, CSV veya HTML olarak indir. Bu ekran otomatik periyodik toplama yapmaz.

**Yasaklılar**: Ban listesini çek veya JSON/CSV içe aktar. Dosya içe aktarma Discord'u değiştirmez. Aktarılacak kişileri ve farklı hedef sunucuyu seç; önizlemede hedefleri ve sebepleri inceleyip ONAYLA yaz. Hedefte Üyeleri Yasakla yetkisi ve uygun rol hiyerarşisi gerekir. Mevcut banlar atlanır; mesajlar silinmez. Yeni banlar sırayla, hız sınırları gözetilerek uygulanıp doğrulanır. Hata veya belirsiz yanıt kalan sırayı durdurur. Bir aktarım en fazla 10.000 kayıt alır.

## Soundboard

**Sunucu medyası → Soundboard yöneticisi**: Kaynak sesleri listele, Dinle ile yerel önizlemeyi aç. Seçilen sesler farklı bir hedef sunucuya, adları ve ses düzeyleri korunarak onayla yüklenir. Hedefte Sunucu İfadeleri Oluştur yetkisi gerekir. Aynı adlı sesler üzerine yazılmaz. Emoji bağlantıları taşınmaz.

**MP3 / WAV seç** ile yerel dosya aç; saniye cinsinden başlangıç ve bitiş seç. En fazla 5 saniyelik bölüm mono MP3 olarak kodlanır ve 512 KB sınırı denetlenir. Parçayı önizle, adını ve ses düzeyini ayarla; hedefi seçip yüklemeyi incele. MP3 kodlamasında değiştirilmemiş LAME/lamejs kullanılır; [üçüncü taraf bildirimi](THIRD-PARTY-NOTICES.md).

## Zamanlanmış webhook duyuruları

**Webhook Studio** içinde klasik metin/embed taslağını hazırla. **Zamanlanmış duyurular** bölümünde webhook adresi, ad ve yerel gönderim zamanını gir. Önizleme yerel zamanı, UTC anını ve webhook kimliğini gösterir. Onaylanan taslağın bir kopyası Windows kullanıcısına bağlı DPAPI şifrelemesiyle saklanır; sonraki taslak değişiklikleri bu kaydı değiştirmez. Etiket bildirimleri kapalıdır. Dosya ekleri ve Components V2 bu zamanlama akışında yer almaz.

Görev Windows Görev Zamanlayıcısı'na kaydedilir; Vencord/Equicord eklentisi gerektirmez. EXE ve Discord kapalı olabilir; bilgisayar uyanık, Windows kullanıcı oturumu açık ve internet erişilebilir olmalıdır. Bilgisayar kapalıyken veya uykudayken çalışmaz. Uyandıktan sonraki gecikme 5 dakikayı aşarsa gönderim atlanır. Yanıtın belirsiz kaldığı gönderimler otomatik tekrarlanmaz; kanalı kontrol et. Bekleyen görevleri listeden onayla iptal edebilirsin. Gönderilen mesajın kimliği listede gösterilir.

Zamanlayıcı, EXE'nin sürüme bağlı kopyasını `%LOCALAPPDATA%\com.discordasistan.studio\scheduled-webhooks-v1` altında tutar; taşınabilir EXE'nin yerini değiştirmek kayıtlı görevleri bozmaz. Windows profilini silmek veya bu klasörü kaldırmak bekleyen görevlerin çalışmasını engeller.


## Görsel Components V2 düzenleyicisi

Webhook Studio'nun üstündeki **Klasik Embed / Components V2** seçimi iki ayrı taslak arasında geçiş yapar. V2 modunda **Eklenecek blok** listesinden metin, galeri, ayırıcı, bölüm, kapsayıcı veya bağlantı düğmeleri seç; **Blok ekle** ile oluştur. Blok başlığındaki Yukarı, Aşağı, Çoğalt ve Sil kontrolleri sıralamayı ve içeriği düzenler. Kapsayıcı ve bölümün alt blokları kendi içinde yönetilir. Bölüm aksesuarı bağlantı düğmesi veya küçük görsel olabilir.

Sağdaki önizleme Discord tarzında mesajı gösterir; dar pencerede alta geçer. Başlıklar, kalın/italik/altı çizili metin, listeler, alıntı, kod ve spoiler biçimleri önizlemede işlenir. Galeri ve küçük görseller, genel HTTPS adresi girildikten sonra otomatik yüklenir. Bölüm aksesuarları metnin yanında; kapsayıcılar vurgu rengiyle gösterilir. Açık/koyu Discord teması seçilebilir. Bağlantı düğmeleri önizlemede gezinme başlatmaz.

**V2 JSON içe aktar / dışa aktar** bileşen dizisi veya `flags:32768, components:[...]` biçimiyle çalışır. **Gelişmiş JSON** alanında değişiklik yaptıktan sonra uygula veya geri al. Uygulanmamış JSON, mod değişimini ve gönderimi engeller. Geçerli V2 taslağı klasik taslaktan ayrı olarak bu cihazda saklanır.

Taslağı hazırladıktan sonra webhook adresini girip **Yeni gönderimi incele** ile onay penceresini aç. V2 mesajında klasik content/embeds gönderilmez. Var olan webhook mesajını kimliğiyle getirirsen desteklenen V2 bileşenleri aynı görsel düzenleyicide açılır. Gönderim ve düzenleme Windows EXE'de kullanılabilir. Zamanlanmış duyurular şimdilik klasik metin/embed modundadır.
