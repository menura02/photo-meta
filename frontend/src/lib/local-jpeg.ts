import { ApiError } from "./api";
import type { Inspection, VerifiedPhoto } from "./types";

export function localJpeg<T extends Inspection | VerifiedPhoto>(file: File, clean: boolean, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const worker = new Worker("/local-jpeg-worker.js", { type: "module" });
    function finish() {
      worker.terminate();
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
    function abort() { finish(); reject(signal.reason); }
    const fail = (code: string) => { finish(); reject(new ApiError(code, "")); };
    const timer = setTimeout(() => fail("timeout"), 30_000);
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = event => {
      if (event.data.error) fail(event.data.error);
      else { finish(); resolve(event.data.data); }
    };
    worker.onerror = () => fail("local_format");
    worker.postMessage({ file, clean });
  });
}
