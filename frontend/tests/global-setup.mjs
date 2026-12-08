import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const apiBase = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
const fixture = fileURLToPath(new URL("../../backend/tests/fixtures/tagged.jpg", import.meta.url));

// Every test drives the real FastAPI service, and without it they fail later on
// unrelated assertions. Probe it once and stop the run with an actionable message.
export default async function globalSetup() {
  const body = new FormData();
  body.append("file", new Blob([await readFile(fixture)], { type: "image/jpeg" }), "tagged.jpg");

  let response;
  try {
    response = await fetch(`${apiBase}/api/v2/images/inspect`, {
      method: "POST", body, signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new Error(
      `Backend'e ulaşılamadı (${apiBase}). Test paketi gerçek API'yi kullanıyor; önce servisi başlatın:\n` +
      `  cd backend && EXIFTOOL_PATH="<exiftool.exe>" ../.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000\n` +
      `Ayrıntı: ${error.message}`,
    );
  }

  if (!response.ok) {
    throw new Error(
      `Backend ${apiBase} adresinde yanıt verdi ama inceleme isteği başarısız oldu (HTTP ${response.status}).\n` +
      `EXIFTOOL_PATH doğru mu? Yanıt: ${(await response.text()).slice(0, 500) || "<boş>"}`,
    );
  }
  await response.body?.cancel();
}
