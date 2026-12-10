# Fotoğraf Metadata İnceleyicisi

Tek bir JPEG, PNG veya WebP seçin, teknik bilgilerini inceleyin ve doğrulanan temiz kopyayı indirin. Toplu JPEG modunda birden fazla dosyayı sıraya alıp doğrulanan kopyaları ZIP olarak indirebilirsiniz. Türkçe ve İngilizce dil seçimi tarayıcıda hatırlanır. Tekli JPEG için tarayıcıda işleme seçeneği de bulunur.

## Windows kurulumu

Node.js 24 LTS, Python 3.12 ve ExifTool 13.61 ile doğrulandı. Next.js için asgari Node.js sürümü 20.9. Lighthouse ve test araçlarını da çalıştırmak için Node.js 24 kullanın.

1. [ExifTool Windows paketini](https://exiftool.org/install.html) indirin. Arşivi açın ve `exiftool(-k).exe` dosyasını `exiftool.exe` olarak adlandırın. `exiftool_files` klasörü yürütülebilir dosyanın yanında kalmalıdır.
2. Proje kökünde aşağıdaki komutları çalıştırın. ExifTool zaten PATH üzerindeyse `backend/.env` içindeki varsayılan değeri kullanabilirsiniz.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-dev.txt
.\.venv\Scripts\python.exe -m pip check
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env.local
Set-Location frontend
npm.cmd ci
npm.cmd run build
```

### Yerelde başlatma

İlk PowerShell penceresinde, proje kökünden:

```powershell
Set-Location backend
$env:EXIFTOOL_PATH = 'C:\Tools\ExifTool\exiftool.exe'
& $env:EXIFTOOL_PATH -ver
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --env-file .env --no-access-log
```

`C:\Tools\ExifTool\exiftool.exe` yerine kendi yolunuzu girin. Yolu `backend/.env` içinde tanımladıysanız ortam değişkenini ayrıca ayarlamanız gerekmez. API şeması [yerel API dokümantasyonunda](http://127.0.0.1:8000/docs) görülebilir.

İkinci PowerShell penceresinde, proje kökünden:

```powershell
Set-Location frontend
npm.cmd run preview
```

Ana sayfayı [127.0.0.1:3000](http://127.0.0.1:3000), inceleme masasını [127.0.0.1:3000/incele/](http://127.0.0.1:3000/incele/) adresinden açın. Geliştirme sırasında `npm.cmd run dev` kullanılabilir.

## Dosyayı düzenle

Yerel API ile tek bir JPEG, PNG veya WebP dosyasını inceleyip **Dosyayı düzenle** panelini açın. Yazar, telif, açıklama, anahtar kelimeler, çekim zamanı ve saat dilimi farkı için koruma, yeni değer veya silme seçilebilir. Anahtar kelimeleri virgülle ayırın. GPS koordinatları korunabilir, silinebilir, 0,1 dereceye yuvarlanabilir veya elle girilebilir. Elle girişte enlem −90 ile 90, boylam −180 ile 180 arasında olmalıdır. Ondalık ayırıcı olarak nokta veya virgül kullanılabilir. Yükseklik ve diğer konum etiketleri kaldırılır. Kapsam dışı gömülü metadata çıkarılır ve desteklenen metin alanları XMP biçiminde yazılır.

JPEG, PNG ve WebP çıktısı seçilebilir. Kalite JPEG ve WebP için 1–100 arasında ayarlanır. PNG kayıpsızdır. JPEG’e dönüşüm saydam alanları beyazla doldurur. Çıktı adının uzantısı seçilen biçime göre eklenir. **Çıktıyı ve boyutu önizle** seçilen ayarlarla dosyayı üretir. Uygulama gerçek bayt sayısını, görsel karşılaştırmayı ve metadata farklarını gösterir. İndirme aynı dosyayı kullanır.

## İşleme politikası

- Biçim doğrulaması dosya imzasını, Pillow ile açmayı ve kapsayıcı denetimlerini kullanır. Dosya adı ve istemci MIME türü bilgilendirme amaçlıdır. Animasyonlu PNG ve WebP reddedilir.
- İnceleme görüntü, cihaz ve yazılım, tarihler ve konum gruplarını döndürür. Eksik alanlar ayrı gösterilir. Saat dilimi kaydedilmemiş tarihler yerel zaman veya UTC varsayımıyla dönüştürülmez. Metadata değiştirilebilir ve tek başına kesin kanıt oluşturmaz.
- GPS varsa önce ondalık koordinatlar görünür. OpenStreetMap yalnızca harita bağlantısı açıldığında koordinatları alır.
- Varsayılan geniş politika desteklenen EXIF, XMP, IPTC, konum etiketleri, yorumlar ve küçük resimleri kaldırır. ICC profili ve görüntüye gerekli renk ve şeffaflık verileri korunur. ICC profilleri kendi metin alanlarını içerebilir.
- **Sosyal medya** varsayılan geniş politikayı uygular. **Portfolyo** ayrıca EXIF Artist, Copyright ve XPAuthor ile XMP Creator, Rights ve Marked alanlarını korur. **Arşiv** bu alanlara ek olarak desteklenen çekim tarihini, kamera ve lens modelini ve pozlama ayarlarını korur. Portfolyo ve arşiv, geniş temizlikten sonra izin verilen alanları geri ekler. Çıktıda bu alanlar ve beklenmeyen kayıtlar tekrar denetlenir. Kaynak dosyadaki serbest metin yazar ve telif alanlarının içeriğini kullanıcı kontrol etmelidir. Profiller tekli JPEG, PNG, WebP ve toplu JPEG için yerel API’de bulunur.
- Yalnızca konum politikası JPEG için kullanılabilir. EXIF GPS grubunu, tanınan XMP GPS etiketlerini, IPTC şehir, il, ülke ve alt konum etiketlerini, XMP Photoshop ve IPTC konum alanlarını, IPTC Extension çekim ve gösterilen konum yapılarını ve XMP Coverage alanını hedefler. Kalan okunabilir metadata değerleri, yön, piksel verisi ve ICC doğrulanır. Alanlar korunamazsa çıktı reddedilir. Biçime özel veya okunamayan konum alanları ve açıklama gibi serbest metinler kapsam dışındadır.
- Paylaşım kontrolü tespit edilen GPS, yazar, cihaz ve lens seri numarası, çekim zamanı, yazılım, serbest metin ve gömülü görsel gibi bilgilerin paylaşım açısından ne ifade edebileceğini gösterir. Her bulgu ilgili ham alana gider. Politika uygulanmadan önce beklenen etki, çıktı hazır olduğunda yeniden okunan sonuç gösterilir. Okuma uyarıları ayrıca belirtilir. GPS kaydı kişinin mevcut konumunu veya fotoğrafın gerçekliğini kanıtlamaz.
- Alan bazında karşılaştırma, okunan kayıtlı metadata için orijinal ve çıktı değerleriyle birlikte kaldırıldı, korundu veya değişti durumunu gösterir. Biçim, piksel ölçüleri ve dosya boyutu fişte ayrı tutulur. Gömülü ikili içerikler raporda veri tanımlayıcısıyla temsil edilir. Bilinmeyen özel alanların anlamı ve temizlenme durumu hakkında iddia üretilmez.
- Doğrulama fişi giriş ve çıktıdan okunan EXIF, XMP, IPTC, GPS, konum, yorum, küçük resim ve ICC durumlarını gösterir. Fişte her iki dosyanın piksel ölçüleri, byte boyutu ve SHA-256 özeti, yön düzeltmesi ve yeniden kodlama bilgisi yer alır. Bir metadata grubunun korunması, seçici politikada o grubun hedef dışı içeriğinin korunduğu anlamına gelir. Doğrulanamayan çıktı sunulmaz.
- Yerel API ve geniş temizleme politikası seçiliyken tekli RGB veya gri tonlu JPEG üzerinde en fazla 20 dikdörtgen kapatılabilir. **Çizim modu** açılarak önizleme üzerinde çizilebilir veya yönü düzeltilmiş görüntünün sol, üst, genişlik ve yükseklik değerleri piksel olarak girilebilir. Siyah kapatma çıktı piksellerine işlenir ve kayıpsız PNG olarak kaydedilir. Sunucu çıktıdan bölgelerin tam siyah olduğunu ve metadata politikasının karşılandığını doğrular. Fiş, doğrulanan kapatma bölgesi sayısını ayrıca gösterir. Dosya, politika veya işlem yeri değiştiğinde kapatma düzenlemeleri sıfırlanır. [CSS görüntü yönü](https://www.w3.org/TR/css-images-3/#the-image-orientation)
- **Hassas alan önerileri** aynı JPEG maskeleme akışında çalışır. OpenCV, yerel API alt sürecinde uzun kenarı en fazla 1280 piksel olan görüntüde önden yüzleri, bazı yatay plakaları ve kontrastlı yazı satırlarını arar. Öneri kutuları özgün, yönü düzeltilmiş piksel koordinatlarına taşınır. Kutuyu onaylayarak maske ekleyebilir, piksel düzenleyicisiyle değiştirebilir veya öneriyi kaldırabilirsiniz. Açılı yüzler, farklı plaka biçimleri, küçük ya da düşük kontrastlı yazılar kaçabilir. Yazı algılama karakterleri okumaz. Fotoğraf ve tespit modelleri çalışma sırasında harici bir hizmete gönderilmez. [OpenCV tespit modelleri](https://github.com/opencv/opencv/tree/4.x/data/haarcascades)
- **Fotoğrafları karşılaştır** orijinali ve aynı indirme bağlantısının doğrulanmış çıktısını yan yana gösterir. Yakınlaştırma ve kaydırma iki görüntüye birlikte uygulanır.
- **Temizleme raporunu indir** doğrulanmış tekli veya toplu çıktılar için kategori durumlarını, uygulanan politikayı ve piksel işlemi özetini JSON olarak kaydeder. Rapor orijinal dosya adlarını, ham alanları ve hassas değerleri içermez. Toplu ZIP için isteğe bağlı bir önek girebilir ve doğrulanmış dosya adlarını önceden görebilirsiniz. Önekte ASCII harf, rakam, kısa çizgi ve alt çizgi kullanılır. Örneğin `photo_001_clean.jpg`. Önek boşsa `kontak-01.jpg` gibi sıra adları kullanılır.

### Tarayıcıda JPEG

Fotoğrafı yüklemeden önce veya dosya seçildikten sonra **Tarayıcıda temizle** düğmesi seçilebilir. Bu yoldaki inceleme ve temizleme tarayıcı işçisinde çalışır. Fotoğraf baytları API’ye gönderilmez. 20 MiB ve 40 milyon piksel sınırları uygulanır. İşçi JPEG yapısını, görüntünün yeniden açılmasını, sıkıştırılmış görüntü verisinin ve varsa ICC profilinin byte düzeyinde korunmasını denetler.

Bu yol geniş temizleme politikasıyla, EXIF yönü normal veya kaydedilmemiş 8 bit gri tonlu ve üç bileşenli JPEG’leri destekler. XMP veya başka bir tanınmayan APP1 bölümü, çok resimli MPF, desteklenmeyen kodlama ve doğrulanamayan ICC yapısı bu yolu kapatır. Tarayıcı incelemesi sınırlı EXIF alanlarını ve tanınan kapsayıcı işaretlerini gösterir. Okunamayan alanlar fişte doğrulanamadı olarak görünür. Konum temizliği, piksel kapatma ve daha geniş metadata incelemesi için **Yerel API’yi kullan** seçilebilir.

Tarayıcı işçisi `npm.cmd run dev` ve `npm.cmd run build` öncesinde otomatik derlenir. JPEG uygulama bölümleri için [ITU-T T.86 belirtimi](https://www.itu.int/epublications/publication/itu-t-t-86-v2-2024-02-information-technology-digital-compression-and-coding-of-continuous-tone-still-images-appn-markers) referans alınır.

| Biçim | Geniş politika | Yön ve kalite |
| --- | --- | --- |
| JPEG | Kişisel APP bölümleri, yorumlar ve sonlandırıcıdan sonraki veriler çıkarılır. ICC ve gerekli JFIF/Adobe renk bilgileri korunur. | Yön 2–8 ise kalite 95 ve renk alt örneklemesi olmadan yeniden kodlanır. Diğer durumda sıkıştırılmış görüntü verisi korunur. |
| PNG | EXIF, metin, XMP ve eski IPTC profilleri dahil metadata blokları çıkarılır. Görüntü, palet, şeffaflık, ICC ve desteklenen renk blokları korunur. | Yön düzeltmesi gerekiyorsa kayıpsız yeniden kodlanır. Yön düzeltmesi gerektiren 16 bit PNG dosyaları reddedilir. Diğer durumlarda sıkıştırılmış veri korunur. |
| WebP | EXIF, XMP ve diğer uygulama blokları çıkarılır. Görüntü, alfa ve ICC blokları korunur. | Yön düzeltmesi gerekiyorsa kayıpsız WebP olarak yeniden kodlanır. Diğer durumlarda sıkıştırılmış veri korunur. |

Seçici temizlemede JPEG sonlandırıcısından sonra ek veri varsa işlem reddedilir. Geniş politika bu ek veriyi çıkarır. Kapsayıcı blokları için [PNG belirtimi](https://www.w3.org/TR/png/) ve [WebP RIFF belirtimi](https://developers.google.com/speed/webp/docs/riff_container) referans alınır.

## Limitler ve servis davranışı

| Ortam değişkeni | Varsayılan | Kapsam |
| --- | --- | --- |
| `MAX_UPLOAD_BYTES` | 20 MiB | Dosya sınırı. Multipart için ayrıca en fazla 16 KiB ek yük. |
| `MAX_IMAGE_PIXELS` | 40 milyon | Görüntü açılmadan önce piksel sınırı. |
| `PROCESS_TIMEOUT_SECONDS` | 30 saniye | Yükleme ve yerel işleme adımları için ortak süre. |
| `MAX_CONCURRENT_JOBS` | 2 | API süreci başına eşzamanlı istek. Kapasite dolarsa 429. |
| `EXIFTOOL_PATH` | `exiftool` | PATH adı veya tam yürütülebilir dosya yolu. |
| `FRONTEND_ORIGINS` | `http://127.0.0.1:3000,http://localhost:3000` | Virgülle ayrılmış izinli frontend adresleri. |

İstekler `multipart/form-data` içinde tek `file` alanı kullanır. `POST /api/v1/images/inspect` ve `POST /api/v1/images/sanitize` eski JPEG sözleşmesini korur. `POST /api/v2/images/inspect` üç biçim için JSON döndürür. `POST /api/v2/images/sanitize?policy=all` veya `?policy=location` doğrulanan ikili görüntüyü ve aynı yanıtta JSON içeren `X-Kontak-Receipt` üstbilgisini döndürür. `POST /api/v2/images/verify?sha256=...` yüklenen dosyanın SHA-256 değerini verilen değerle karşılaştırır ve `verified`, `sha256` ve `size_bytes` alanlarını döndürür. İsteğe bağlı `masks` parametresi, URL kodlamalı `[[sol,üst,genişlik,yükseklik], ...]` JSON dizisidir ve PNG çıktısı üretir. `batch=true` eklenirse servis JPEG ve 20 MiB sınırını ayrıca uygular. Hatalar `error.code` ve `error.message` alanlarını içerir. Yanıtlar önbellek dışı bırakılır.

Aynı temizleme sözleşmesinde `policy=portfolio` ve `policy=archive` kullanılabilir. `POST /api/v2/images/suggestions` JPEG için yönü düzeltilmiş `width`, `height` ve `candidates` döndürür. Her öneride `kind` (`face`, `plate` veya `text`) ve piksel koordinatlarını içeren `box` bulunur.

Tekli arayüz `report=true` ile `application/vnd.kontak.verified-image` yanıtı ister. Gövde dört baytlık büyük uçlu rapor uzunluğu, UTF-8 JSON raporu ve ardından doğrulanmış görselin ham baytlarından oluşur. Rapor en fazla 8 MiB olabilir. Görsel ve rapor aynı işlemden döner. Sunucu görseli geçici dosyadan akıtır ve aktarım bitince çalışma alanını kaldırır. Böylece büyük metadata raporları HTTP üstbilgisine konmaz, görsel base64’e çevrilmez ve ikinci bir temizleme isteği gerekmez.

Toplu arayüz 10 dosya, dosya başına 20 MiB, toplam 60 MiB giriş ve 100 MiB birikmiş doğrulanmış çıktı ile sınırlıdır. Her dosya kuyruk varsayılanını kullanabilir veya kendi politikasını seçebilir. Etkin politikası değişen dosyanın fişi ve çıktısı geçersiz olur. ZIP yalnızca güncel politikasıyla doğrulanmış kopyaları içerir. Tarayıcı aynı anda bir dosyayı API’ye gönderir. Başarısız dosyalar ayrı yeniden denenebilir. ZIP tarayıcıda sıkıştırmasız oluşturulur. Sağlama toplamları 256 KiB dilimlerle hesaplanır ve doğrulanan Blob’lar arşive doğrudan eklenir. Tarayıcı doğrulanan çıktıları geçici olarak tutar ve ZIP’e `kontak-01.jpg` gibi sıra numaralı adlar verir.

Yükleme parça parça rastgele isimli bir geçici çalışma klasörüne yazılır. Pillow ve ExifTool ayrı alt süreçlerde çalışır. İptal edilen istek için aktif işlem durdurulur. Geçici çalışma klasörü istek veya yanıt ömrünün sonunda silinir. Bu temizlik zorla sonlandırılan işletim sistemi süreçleri için garanti edilemez.

## Testler

GitHub Actions her push ve pull request’te `.github/workflows/ci.yml` dosyasını koşar. Backend testleri, web typecheck ve build, ardından gerçek API ile Playwright E2E çalışır. E2E başarısız olursa Playwright çıktıları yedi gün boyunca artefakt olarak saklanır.

`backend/tests/fixtures` içinde iki sentetik JPEG ve üretim betiği bulunur. GPS değerleri, cihaz adı ve görüntüler test için üretilmiştir.

```powershell
# Proje kökünde, ExifTool yolunu ayarladıktan sonra
$env:EXIFTOOL_PATH = 'C:\Tools\ExifTool\exiftool.exe'
.\.venv\Scripts\python.exe backend/tests/fixtures/generate.py
Push-Location backend
..\.venv\Scripts\python.exe -m pytest -q
Pop-Location

# API çalışırken, statik build'den sonra
Set-Location frontend
npx.cmd playwright install chromium
npm.cmd run typecheck
npm.cmd run test:e2e

# Statik önizleme açıkken ve Chrome kuruluysa
npm.cmd run audit
```

Playwright ve Lighthouse için isterseniz `PLAYWRIGHT_CHROME_PATH` değişkenine mevcut Chrome yürütülebilir dosyasının tam yolunu verin. Playwright gerçek API ile dört ekran genişliğini, dosya seçimini, sürükle-bırak, inceleme, temizleme, indirme ve hata akışlarını dener. Axe sonuç ekranını tarar. Lighthouse boş çalışma ekranının mobil performans ve erişilebilirliğini ölçer. Test çıktıları `frontend/test-results` altındadır.

## Statik yayın

`npm.cmd run build` sonucu `frontend/out` statik hosting’e verilir. FastAPI ayrı bir Python servisinde çalışır ve ExifTool yürütülebilir dosyasına erişmelidir. `NEXT_PUBLIC_API_BASE_URL` değeri derlemede statik çıktıya işlenir. API adresi değiştiğinde yeniden derleyin. API tarafında `FRONTEND_ORIGINS` yayın adresiyle eşleşmelidir. HTTPS kullanılan bir yayın için iki servis de HTTPS üzerinden sunulmalıdır. Ters vekil varsa onun yükleme ve süre sınırları da bu ayarlarla uyumlu olmalıdır.
