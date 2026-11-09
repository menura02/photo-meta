import type { Language } from "./i18n";
import type { Json } from "./types";

const labels: Record<string, [string, string]> = {
  Make: ["Cihaz üreticisi", "Device manufacturer"], Model: ["Kamera modeli", "Camera model"],
  Artist: ["Sanatçı", "Artist"], Creator: ["Yazar", "Creator"], Author: ["Yazar", "Author"],
  OwnerName: ["Sahip adı", "Owner name"], CameraOwnerName: ["Kamera sahibi", "Camera owner"],
  Photographer: ["Fotoğrafçı", "Photographer"], "By-line": ["Fotoğrafçı adı", "Byline"], XPAuthor: ["Yazar", "Author"],
  BodySerialNumber: ["Gövde seri numarası", "Body serial number"], LensSerialNumber: ["Lens seri numarası", "Lens serial number"],
  CameraSerialNumber: ["Kamera seri numarası", "Camera serial number"], InternalSerialNumber: ["Dahili seri numarası", "Internal serial number"],
  SerialNumber: ["Seri numarası", "Serial number"], DateTimeOriginal: ["Çekim tarihi ve saati", "Capture date and time"],
  DateCreated: ["Çekim tarihi", "Capture date"], TimeCreated: ["Çekim saati", "Capture time"],
  SubSecTimeOriginal: ["Çekim saniyesinin kesri", "Capture fractional seconds"],
  OffsetTimeOriginal: ["Çekim saat dilimi farkı", "Capture time offset"], Orientation: ["Görüntü yönü", "Image orientation"],
  GPSLatitude: ["GPS enlemi", "GPS latitude"], GPSLongitude: ["GPS boylamı", "GPS longitude"],
  GPSLatitudeRef: ["Enlem yönü", "Latitude reference"], GPSLongitudeRef: ["Boylam yönü", "Longitude reference"],
  GPSAltitude: ["GPS rakımı", "GPS altitude"], Software: ["Yazılım", "Software"], CreatorTool: ["Düzenleme yazılımı", "Editing software"],
  Comment: ["Yorum", "Comment"], UserComment: ["Kullanıcı yorumu", "User comment"],
  XPComment: ["Dosya yorumu", "File comment"], Subject: ["Konu", "Subject"], Keywords: ["Anahtar kelimeler", "Keywords"],
  Headline: ["Manşet", "Headline"], Instructions: ["Talimatlar", "Instructions"],
  Title: ["Başlık", "Title"], Description: ["Açıklama", "Description"], ImageDescription: ["Görüntü açıklaması", "Image description"],
  "Caption-Abstract": ["Fotoğraf açıklaması", "Caption"], ThumbnailImage: ["Gömülü küçük resim", "Embedded thumbnail"],
  PreviewImage: ["Gömülü önizleme", "Embedded preview"], ProfileDescription: ["ICC profil açıklaması", "ICC profile description"],
  JpgFromRaw: ["Gömülü JPEG önizlemesi", "Embedded JPEG preview"], ThumbnailLength: ["Küçük resim boyutu", "Thumbnail length"],
  ProcessingSoftware: ["İşleme yazılımı", "Processing software"], HistorySoftwareAgent: ["Düzenleme geçmişindeki yazılım", "Editing history software"],
  Profile: ["ICC renk profili", "ICC color profile"],
};

export function metadataLabel(tag: string, language: Language) {
  const [group, key] = tag.split(":");
  return labels[key]?.[language === "tr" ? 0 : 1] ??
    (language === "tr" ? `${group} metadata alanı` : `${group} metadata field`);
}

export function metadataValue(value: Json, language: Language) {
  if (value === null) return language === "tr" ? "Bulunmadı" : "Not found";
  if (typeof value === "boolean") return value ? (language === "tr" ? "Var" : "Present") : (language === "tr" ? "Yok" : "Absent");
  if (typeof value === "string" && /^\(Binary data \d+ bytes/.test(value)) {
    const size = value.match(/\d+/)?.[0];
    return language === "tr" ? `Gömülü ikili veri · ${size} bayt` : `Embedded binary data · ${size} bytes`;
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export const comparisonCopy = {
  tr: {
    heading: "Öncesi ve sonrası metadata", empty: "Karşılaştırılacak kayıtlı metadata alanı bulunmadı.",
    changed: "Değişti", icc: "Görüntünün renk görünümünü korumak için ICC profili aktarıldı.",
    partial: "Metadata okuması uyarıyla tamamlandı. Okunamayan alanlar için sonuç bilinmiyor.",
    locationNote: "Metadata değiştirilebilir. GPS kaydı, kişinin mevcut konumunu veya fotoğrafın gerçekliğini kanıtlamaz.",
    none: "Desteklenen gizlilik alanlarından bir bulgu elde edilmedi.",
    expectedRemoved: "Kaldırılması bekleniyor", expectedPreserved: "Korunması bekleniyor", unknown: "Sonuç bilinmiyor",
    why: {
      location: "Fotoğrafın çekilmiş olabileceği yeri gösterebilir.", model: "Kullanılan kamera modelini gösterebilir.",
      make: "Kullanılan cihazın üreticisini gösterebilir.", serial: "Belirli bir cihazı veya lensi ayırt edebilir.",
      artist: "Fotoğrafçı veya dosyada adı geçen kişiyi tanımlayabilir.", date: "Çekim zamanını veya günlük rutinleri ortaya çıkarabilir.",
      software: "Kullanılan düzenleme aracını gösterebilir.", text: "Serbest metin kişisel ad, yer veya açıklama içerebilir.",
      thumbnail: "Dosyayla birlikte ayrı bir görüntü de paylaşılabilir.",
    },
  },
  en: {
    heading: "Metadata before and after", empty: "No stored metadata fields to compare.",
    changed: "Changed", icc: "The ICC profile was retained to preserve the image’s color appearance.",
    partial: "Metadata was read with a warning. Results for unreadable fields are unknown.",
    locationNote: "Metadata can be edited. A GPS record does not prove someone’s current location or the photo’s authenticity.",
    none: "No findings were read from the supported privacy fields.",
    expectedRemoved: "Expected to be removed", expectedPreserved: "Expected to be preserved", unknown: "Result unknown",
    why: {
      location: "May reveal where the photo was taken.", model: "May reveal the camera model used.",
      make: "May reveal the device manufacturer.", serial: "May identify a specific device or lens.",
      artist: "May identify the photographer or another named person.", date: "May reveal when the photo was taken or suggest routines.",
      software: "May reveal which editing tool was used.", text: "Free text may include names, places, or personal notes.",
      thumbnail: "A separate image may be shared with the file.",
    },
  },
};
