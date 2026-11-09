import { copy, type Language } from "./i18n";
import type { ImageFormat } from "./types";

export const photoAccept = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.jpe,.jfif,.png,.webp";
export const jpegAccept = "image/jpeg,.jpg,.jpeg,.jpe,.jfif";

export function fileSize(bytes: number, language: Language) {
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  if (bytes >= 1024 ** 2) return `${number.format(bytes / 1024 ** 2)} MB`;
  if (bytes >= 1024) return `${number.format(bytes / 1024)} KB`;
  return `${number.format(bytes)} ${copy[language].byte}`;
}

export const extensions: Record<ImageFormat, string> = { JPEG: "jpg", PNG: "png", WEBP: "webp" };

export function safeOutputStem(name: string) {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().replace(/^\.+|[. ]+$/g, "");
}

export function mimeType(format: ImageFormat) {
  return `image/${format.toLowerCase()}`;
}
