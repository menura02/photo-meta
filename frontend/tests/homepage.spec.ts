import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const width of [1440, 1280, 900, 390]) {
  test(`homepage navigation and responsive layout · ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("requestfailed", request => errors.push(request.url()));
    page.on("response", response => {
      if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });

    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bir kare, görünenden fazlası.");
    await page.getByRole("link", { name: "Nasıl çalışır?" }).press("Enter");
    await expect(page).toHaveURL(/#nasil$/);
    await expect(page.getByRole("heading", { name: "Fotoğraftan temiz kopyaya." })).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: testInfo.outputPath("homepage.png"), fullPage: true });

    await page.getByRole("button", { name: "EN · English" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole("main").getByRole("link", { name: "Open inspection desk" }).click();
    await expect(page).toHaveURL(/\/incele\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Start with a photo.");
    await page.getByRole("link", { name: "Kontak home" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("One frame, more than meets the eye.");
    expect(errors).toEqual([]);
  });
}
