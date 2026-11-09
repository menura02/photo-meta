import { expansion } from "./expansion-copy";
import type { Language } from "./i18n";
import type { Policy } from "./types";

export const policies = ["all", "location", "portfolio", "archive"] as const;

export const profileCopy = {
  tr: {
    social: "Sosyal medya",
    portfolio: "Portfolyo",
    archive: "Arşiv",
    portfolioDescription: "Desteklenen yazar ve telif alanlarını ve ICC profilini korur. Konumu, cihaz seri numarasını ve diğer metadata alanlarını kaldırır.",
    archiveDescription: "Portfolyo alanlarına ek olarak desteklenen çekim tarihini, kamera ve lens modelini ve çekim ayarlarını korur. Konum ve seri numarası kaldırılır.",
  },
  en: {
    social: "Social media",
    portfolio: "Portfolio",
    archive: "Archive",
    portfolioDescription: "Keeps supported author and copyright fields and the ICC profile. Removes location, serial numbers and other metadata.",
    archiveDescription: "Also keeps supported capture dates, camera and lens models and exposure settings. Removes location and serial numbers.",
  },
};

export function policyLabel(policy: Policy, language: Language) {
  if (policy === "all") return `${profileCopy[language].social} · ${expansion[language].all}`;
  if (policy === "location") return expansion[language].location;
  return profileCopy[language][policy];
}

const credits = new Set(["IFD0:Artist", "IFD0:Copyright", "IFD0:XPAuthor",
  "XMP-dc:Creator", "XMP-dc:Rights", "XMP-xmpRights:Marked"]);
const capture = new Set(["IFD0:Make", "IFD0:Model", "ExifIFD:LensModel", "ExifIFD:DateTimeOriginal",
  "ExifIFD:OffsetTimeOriginal", "ExifIFD:SubSecTimeOriginal", "ExifIFD:ExposureTime", "ExifIFD:FNumber",
  "ExifIFD:ISO", "ExifIFD:FocalLength", "XMP-exif:DateTimeOriginal", "XMP-photoshop:DateCreated"]);

export function expectedRemoval(policy: Policy, tag: string, locationFields?: string[]) {
  if (policy === "location") return locationFields?.includes(tag) ?? false;
  if (policy === "all") return true;
  return !credits.has(tag) && (policy !== "archive" || !capture.has(tag));
}
