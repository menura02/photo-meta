import type { Language } from "./i18n";
import { mimeType } from "./photo";
import type { ImageFormat, Inspection, Mask, Policy, Suggestion, VerificationReceipt, VerificationResult, VerifiedPhoto } from "./types";

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
type UploadEvents = { signal: AbortSignal; onUploaded: () => void };

export class ApiError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

function send(action: string, file: File, { signal, onUploaded }: UploadEvents, language: Language, options?: object) {
  return new Promise<{ blob: Blob; receipt: string | null }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    const body = new FormData();
    body.append("file", file);
    if (options) body.append("options", JSON.stringify(options));
    const aborted = () => new DOMException("İşlem iptal edildi.", "AbortError");
    if (signal.aborted) {
      reject(aborted());
      return;
    }
    const abort = () => request.abort();
    signal.addEventListener("abort", abort, { once: true });
    request.addEventListener("loadend", () => signal.removeEventListener("abort", abort));
    request.upload.addEventListener("load", onUploaded);
    request.addEventListener("abort", () => reject(aborted()));
    request.addEventListener("error", () => reject(new ApiError("network", "")));
    request.addEventListener("load", async () => {
      const response: Blob = request.response;
      if (request.status >= 200 && request.status < 300 && response) {
        resolve({ blob: response, receipt: request.getResponseHeader("X-Kontak-Receipt") });
        return;
      }
      let message = language === "tr" ? "Fotoğraf işlemi tamamlanamadı." : "The photo operation could not be completed.";
      let code = "processing_failed";
      try {
        const data = JSON.parse(await response.text());
        if (typeof data?.error?.message === "string") message = data.error.message;
        if (typeof data?.error?.code === "string") code = data.error.code;
      } catch {
        // A gateway or unavailable API can return a response without JSON.
      }
      reject(new ApiError(code, message));
    });
    request.open("POST", `${API_BASE}/api/v2/images/${action}`);
    request.setRequestHeader("Accept-Language", language);
    request.responseType = "blob";
    request.send(body);
  });
}

export type EditOptions = {
  format: ImageFormat;
  quality?: number;
  gps: "keep" | "remove" | "approximate" | "set";
  latitude?: number;
  longitude?: number;
} & Partial<Record<"author" | "copyright" | "description" | "keywords" | "date" | "offset", string>>;

export async function editPhoto(file: File, events: UploadEvents, options: EditOptions, language: Language): Promise<VerifiedPhoto> {
  const { blob: response } = await send("edit", file, events, language, options);
  return decodePhoto(response, null, "edit", false, 0, options.format);
}

export async function inspect(file: File, events: UploadEvents, language: Language): Promise<Inspection> {
  return JSON.parse(await (await send("inspect", file, events, language)).blob.text());
}

export async function suggestRegions(file: File, events: UploadEvents, language: Language): Promise<{
  width: number; height: number; candidates: Suggestion[];
}> {
  return JSON.parse(await (await send("suggestions", file, events, language)).blob.text());
}

export async function verifyPhoto(file: File, events: UploadEvents, sha256: string,
  language: Language): Promise<VerificationResult> {
  const query = new URLSearchParams({ sha256 });
  return JSON.parse(await (await send(`verify?${query}`, file, events, language)).blob.text());
}

export async function sanitize(file: File, events: UploadEvents, policy: Policy, language: Language,
  batch = false, masks: Mask[] = []): Promise<VerifiedPhoto> {
  const query = new URLSearchParams({ policy, batch: String(batch) });
  if (!batch) query.set("report", "true");
  if (masks.length) query.set("masks", JSON.stringify(masks));
  const { blob: response, receipt: header } = await send(`sanitize?${query}`, file, events, language);
  return decodePhoto(response, header, policy, batch, masks.length);
}

async function decodePhoto(response: Blob, header: string | null, policy: VerificationReceipt["policy"],
  batch: boolean, maskCount: number, format?: ImageFormat): Promise<VerifiedPhoto> {
  try {
    let receipt: VerificationReceipt;
    let blob = response;
    if (batch) {
      receipt = JSON.parse(header ?? "null");
    } else {
      if (response.type !== "application/vnd.kontak.verified-image") throw new Error("Unexpected response type");
      const length = new DataView(await response.slice(0, 4).arrayBuffer()).getUint32(0);
      if (!length || length > 8 * 1024 * 1024 || length + 4 >= response.size) throw new Error("Invalid report length");
      receipt = JSON.parse(await response.slice(4, 4 + length).text());
      if (!Array.isArray(receipt.comparison)) throw new Error("Missing comparison");
      blob = response.slice(4 + length, undefined, mimeType(receipt.after.format));
    }
    if (receipt?.policy === policy && ["JPEG", "PNG", "WEBP"].includes(receipt.after.format) &&
        (!format || receipt.after.format === format) &&
        (!batch || receipt.after.format === "JPEG") && blob.type === mimeType(receipt.after.format) &&
        blob.size === receipt.after.size_bytes &&
        (receipt.redacted_regions ?? 0) === maskCount) return { blob, receipt };
  } catch {
    // A missing or malformed receipt must not result in a download.
  }
  throw new ApiError("invalid_output", "");
}
