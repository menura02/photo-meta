İkinci proje **Fotoğraf Metadata İnceleyicisi**. Kullanıcının yüklediği fotoğraftaki teknik bilgileri açıklayan, varsa konum bilgisini gösteren ve metadata temizlenmiş bir kopya oluşturan bir uygulama geliştireceğiz.

**Bu projede başlangıç için veritabanı gerektirmeyen, modüler bir FastAPI backend’i ve React arayüzü yeterli.** Fotoğrafları geçici işleriz; araştırma geçmişi veya kullanıcı hesabı ilk sürüme gerekmez.

```mermaid
flowchart LR
    U[React arayüzü] -->|Fotoğraf| A[FastAPI]
    A --> V[Dosya doğrulama]
    V --> M[Metadata çıkarıcı]
    M --> N[Alanları açıklama ve normalizasyon]
    N --> U
    V --> C[Metadata temizleyici]
    C --> O[Çıktıyı doğrulama]
    O -->|Temizlenmiş kopya| U
```

**Uygulamanın iki temel işlemi olacak: inceleme ve temizleme.** Bunları ayrı tutarız; fotoğrafı analiz etmek dosyayı değiştirmez.

| Bileşen | Görevi |
|---|---|
| Dosya doğrulayıcı | Gerçek dosya türünü, boyutunu ve piksel sınırlarını kontrol eder |
| Metadata çıkarıcı | EXIF ve desteklenen diğer metadata alanlarını okur |
| Normalizasyon katmanı | Ham alanları anlaşılır başlık ve değerlere dönüştürür |
| Temizleyici | Seçilen politikaya göre yeni bir dosya üretir |
| Çıktı doğrulayıcı | Üretilen dosyanın açıldığını ve hedeflenen alanların kaldırıldığını kontrol eder |
| React arayüzü | Önizleme, bulgular, açıklamalar ve indirme akışını sunar |

**Hangi bilgileri göstereceğiz?**

Bilgileri dört grupta sunmak anlaşılır olur:

| Grup | Örnek alanlar | Yorumlama sınırı |
|---|---|---|
| Görüntü özellikleri | Format, genişlik, yükseklik | Dosyanın teknik özellikleri |
| Cihaz ve yazılım | Kamera modeli, lens, düzenleme yazılımı | Alanlar eksik veya değiştirilmiş olabilir |
| Tarihler | Çekim ve düzenleme tarihleri | Saat dilimi bulunmayabilir; kesin zaman kabul edilmez |
| Konum | GPS koordinatları, varsa yükseklik | Çekim konumu iddiasıdır; kişinin mevcut konumu değildir |

Arayüzde hem **ham değeri** hem **Türkçe açıklamasını** gösterebiliriz. “Alan bulunamadı” ile “dosya okunamadı” ayrı sonuçlar olmalı. Metadata bulunmaması da fotoğrafın daha önce temizlendiğini tek başına kanıtlamaz.

Konum varsa önce koordinatları gösteririz. Harita, kullanıcı açtığında yüklenir; harici harita sağlayıcısına konum aktarılması ürün akışında açıkça belirtilir.

**Temizleme işlemi yalnızca EXIF silmekten ibaret olmamalı.**

Dosya; EXIF dışında XMP, IPTC, açıklama alanları veya gömülü küçük resimler de içerebilir. Bu nedenle ilk sürümde desteklediğimiz formatları ve kaldırdığımız alanları açıkça tanımlamamız gerekir.

Ayrıca iki önemli ayrıntı var:

- **Yön bilgisi:** Bazı fotoğrafların doğru görünmesi EXIF yön alanına bağlıdır. Alanı kaldırmadan önce görüntüyü doğru yöne çevirmeliyiz.
- **Renk profili:** ICC profilini kaldırmak renklerin görünümünü değiştirebilir. Renk yönetimi için gereken bilgileri korumayı ayrı bir politika olarak ele almalıyız.

Kullanıcıya “tüm izler silindi” yerine, **“desteklenen kişisel metadata alanları kaldırıldı ve çıktı kontrol edildi”** şeklinde somut bir sonuç sunarız. Fotoğrafta görünen yüzler, adresler veya yazılar bu işlemin kapsamına girmez.

**API’yi iki endpoint ile başlatabiliriz:**

| Endpoint | İşlev |
|---|---|
| `POST /api/v1/images/inspect` | Dosyayı alır; görüntü özellikleri, metadata ve açıklamaları JSON olarak döndürür |
| `POST /api/v1/images/sanitize` | Dosyayı alır; temizlenmiş kopyayı indirilebilir olarak döndürür |

İki istekte de dosya gönderilir. Böylece sunucuda dosya kimliği, kalıcı depolama veya oturum yönetimi kurmadan çalışabiliriz. Kullanıcı temizlemeyi seçene kadar dosya tarayıcıda tutulur.

**Backend klasör yapısı şöyle olabilir:**

```text
backend/
  app/
    api/             # İnceleme ve temizleme endpoint'leri
    core/            # Yapılandırma, limitler, loglama
    schemas/         # Analiz sonucu ve hata şemaları
    validation/      # Dosya türü ve boyut kontrolleri
    metadata/        # Metadata okuma ve alan açıklamaları
    sanitization/    # Temizleme politikaları
    services/        # İşlem akışını birleştirme
  tests/
    fixtures/        # Bilinen metadata içeren örnekler

frontend/
  src/
    pages/
    components/      # Yükleme, önizleme, metadata tablosu
    services/
    hooks/
```

Python tarafında görüntü işlemleri için Pillow, daha kapsamlı metadata okuma ve temizleme için ExifTool değerlendirilebilir. Bu araçlara erişimi kendi adaptörlerimizin arkasında tutarız; API kodu doğrudan araç çıktısına bağımlı olmaz.

**Dosya yükleme güvenliği burada temel mimari gereksinim.** Dosya uzantısına güvenmeyiz; içerik türünü kontrol ederiz. Yükleme boyutuna ek olarak piksel sayısını, işlem süresini ve eşzamanlı işlem sayısını sınırlarız. İşleme sırasında gerekli geçici dosyalar rastgele adlarla oluşturulur ve işlem sonunda silinir. Metadata veya fotoğraf içeriği uygulama loglarına yazılmaz.

Testlerde özellikle şunları doğrularız:

- Bilinen GPS ve tarih alanlarının doğru okunması.
- Metadata’sız fotoğrafın başarıyla işlenmesi.
- Bozuk veya limitleri aşan dosyanın reddedilmesi.
- Temizlenmiş dosyada hedeflenen alanların bulunmaması.
- Temizleme sonrasında fotoğrafın doğru yönde ve açılabilir kalması.

**İlk sürümü JPEG ile sınırlandırmanı öneririm.** Yükleme, metadata tablosu, GPS gösterimi ve doğrulanmış temiz kopya indirme akışını tamamlarız. Ardından PNG ve WebP’yi kendi formatlarına uygun testlerle ekleriz. Bu kapsam, küçük ama tamamlanmış ve güvenilir bir ürün çıkarmana olanak verir.