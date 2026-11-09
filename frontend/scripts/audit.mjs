import { mkdir, writeFile } from "node:fs/promises";
import lighthouse from "lighthouse";
import { launch } from "chrome-launcher";

const url = process.env.AUDIT_URL ?? "http://127.0.0.1:3000";
const chrome = await launch({
  chromePath: process.env.PLAYWRIGHT_CHROME_PATH,
  chromeFlags: ["--headless", "--disable-background-networking", "--no-first-run"],
});
try {
  const output = await lighthouse(url, {
    port: chrome.port,
    output: "json",
    logLevel: "error",
    onlyCategories: ["performance", "accessibility"],
  });
  if (!output || output.lhr.runtimeError) throw new Error(output?.lhr.runtimeError?.message ?? "Lighthouse başarısız oldu.");
  await mkdir("test-results", { recursive: true });
  await writeFile("test-results/lighthouse.json", output.report);
  const { performance, accessibility } = output.lhr.categories;
  console.log(`Performans: ${Math.round(performance.score * 100)}/100`);
  console.log(`Erişilebilirlik: ${Math.round(accessibility.score * 100)}/100`);
  if (performance.score < 0.9 || accessibility.score < 0.95) process.exitCode = 1;
} finally {
  await chrome.kill();
}
