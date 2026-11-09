import { mkdir, readFile, writeFile } from "node:fs/promises";
import ts from "typescript";

const source = new URL("../src/lib/local-jpeg.worker.ts", import.meta.url);
const publicDirectory = new URL("../public/", import.meta.url);
const { outputText } = ts.transpileModule(await readFile(source, "utf8"), {
  fileName: "local-jpeg.worker.ts",
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
});

await mkdir(publicDirectory, { recursive: true });
await writeFile(new URL("local-jpeg-worker.js", publicDirectory), outputText, "utf8");
