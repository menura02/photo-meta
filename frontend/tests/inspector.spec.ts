import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { crc32 } from "node:zlib";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Response as ApiResponse } from "@playwright/test";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAcAAAAGCAYAAAAPDoR2AAAAFUlEQVR4nGOUi7JJYcABmHBJDJQkAL/8ASTGqaZ5AAAAAElFTkSuQmCC", "base64");
const webp = Buffer.from("UklGRloAAABXRUJQVlA4WAoAAAAQAAAABgAABQAAQUxQSA8AAAABB1CyiAgABOF/20RE/0MAVlA4ICQAAABwAQCdASoHAAYAAUAmJZgCdAF1AAD+9YiW1f/AfxL+wLEAAAA=", "base64");

const tagged = "../backend/tests/fixtures/tagged.jpg";
const plain = "../backend/tests/fixtures/plain.jpg";

// Verified output (edit/sanitize) only renders its success state after the API answers,
// so wait for the API responses instead of relying on the default assertion timeout.
// Only the first `count` answers matter: a batch queue can send later, deliberately failing
// requests (for example a non-JPEG file) before the assertion runs.
async function expectVerifiedOutput(page: Page, action: "edit" | "sanitize", trigger: () => Promise<void>, count = 1) {
  const answers: ApiResponse[] = [];
  const collect = (response: ApiResponse) => {
    if (response.request().method() !== "POST") return;
    if (!new URL(response.url()).pathname.endsWith(`/api/v2/images/${action}`)) return;
    answers.push(response);
  };
  page.on("response", collect);
  try {
    await trigger();
    await expect.poll(() => answers.length, {
      message: `${action}: ${count} API yanıtı 20 sn içinde gelmedi`,
      timeout: 20_000,
    }).toBeGreaterThanOrEqual(count);
  } finally {
    page.off("response", collect);
  }
  for (const answer of answers.slice(0, count)) expect(answer.ok()).toBe(true);
}

test("mobile workspace menu opens by keyboard and navigates to processing", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 980 });
  await page.goto("/incele/");
  const menu = page.getByRole("button", { name: "Çalışma alanı menüsü" });
  const nav = page.getByRole("navigation", { name: "Çalışma alanı" });
  await expect(nav).toBeHidden();
  await menu.press("Enter");
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await nav.getByRole("link", { name: "İşleme ve gizlilik" }).press("Enter");
  await expect(page).toHaveURL(/#processing-help$/);
  await expect(nav).toBeHidden();
  await expect(page.locator("#processing-help")).toBeFocused();
});

for (const width of [390, 1440]) {
  test(`file editing previews and downloads the same bytes · ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("requestfailed", request => errors.push(request.url()));
    await page.goto("/incele/");
    await page.locator("input[type=file]").setInputFiles(tagged);
    await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
    await page.getByText("Dosyayı düzenle", { exact: true }).press("Enter");
    const editor = page.locator(".file-editor");
    await editor.getByRole("combobox", { name: "Yazar", exact: true }).selectOption("set");
    await editor.getByLabel("Yeni değer gir · Yazar", { exact: true }).fill("Örnek Yazar");
    await editor.getByRole("combobox", { name: "Saat dilimi farkı", exact: true }).selectOption("set");
    await editor.getByRole("textbox", { name: /^Yeni değer gir · Saat dilimi farkı/ }).fill("+03:00");
    await editor.getByLabel("GPS koordinatları").selectOption("set");
    await editor.getByRole("textbox", { name: /^Enlem/ }).fill("41,0082");
    await editor.getByRole("textbox", { name: /^Boylam/ }).fill("28.9784");
    await editor.getByLabel("Dosya biçimi").selectOption("WEBP");
    await editor.getByRole("checkbox", { name: "Kaliteyi değiştir" }).check();
    await editor.getByRole("slider").press("ArrowLeft");
    await editor.getByLabel("Çıktı adı", { exact: false }).fill("portfolyo");
    await expectVerifiedOutput(page, "edit",
      () => editor.getByRole("button", { name: "Çıktıyı ve boyutu önizle" }).click());
    await expect(editor.getByRole("status")).toContainText("İndirilecek dosya boyutu");
    await editor.getByText(/Alanları karşılaştır/).press("Enter");
    await expect(editor.getByText("Örnek Yazar", { exact: true })).toBeVisible();
    const link = editor.getByRole("link", { name: "Düzenlenen dosyayı indir" });
    const downloadEvent = page.waitForEvent("download");
    await link.click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe("portfolyo.webp");
    const bytes = await readFile((await download.path())!);
    expect(bytes.toString("ascii", 8, 12)).toBe("WEBP");
    const reopened = await page.request.post("http://127.0.0.1:8000/api/v2/images/inspect", {
      multipart: { file: { name: "portfolyo.webp", mimeType: "image/webp", buffer: bytes } },
    });
    expect((await reopened.json()).coordinates).toEqual({ latitude: 41.0082, longitude: 28.9784 });
    await expect(editor.getByRole("status")).toContainText(`${bytes.length.toLocaleString("tr")} B`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(errors).toEqual([]);
    await editor.screenshot({ path: testInfo.outputPath("file-editor.png") });
    await editor.getByLabel("Dosya biçimi").selectOption("PNG");
    await expect(link).toHaveCount(0);
  });
}

test("profiles, photo comparison and privacy-safe reports work on mobile", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/incele/");
  await page.getByRole("button", { name: "EN · English" }).click();
  await page.locator("input[type=file]").setInputFiles(tagged);
  await page.getByRole("button", { name: "Inspect photo" }).click();
  await page.getByRole("radio", { name: "Portfolio" }).check();
  await expectVerifiedOutput(page, "sanitize",
    () => page.getByRole("button", { name: /Prepare clean copy/i }).click());
  await expect(page.getByText("Profile applied and output verified.")).toBeVisible();
  await page.getByText("Compare photos", { exact: true }).press("Enter");
  const photos = page.locator(".photo-comparison");
  const download = page.getByRole("link", { name: /Download clean JPEG/i });
  await expect(photos.locator('[data-side="output"] img')).toHaveAttribute("src", await download.getAttribute("href") ?? "");
  await photos.getByRole("slider").press("End");
  expect(await photos.locator("img").evaluateAll(images => images.map(image => (image as HTMLImageElement).style.width))).toEqual(["300%", "300%"]);
  await expect.poll(() => photos.locator("img").evaluateAll(images => images.every(image => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  const originalPane = photos.locator('[data-side="original"]');
  const outputPane = photos.locator('[data-side="output"]');
  await originalPane.evaluate(pane => { pane.scrollLeft = pane.scrollWidth; });
  await expect.poll(() => outputPane.evaluate(pane => pane.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await photos.screenshot({ path: testInfo.outputPath("photos-mobile.png") });
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download cleaning report/ }).click();
  const report = await event;
  const content = await readFile((await report.path())!, "utf8");
  expect(JSON.parse(content).images[0]).toMatchObject({
    policy: "portfolio", categories: { xmp: "preserved", gps: "removed" },
  });
  expect(content).not.toMatch(/tagged\.jpg|Sentetik Yazar|-33\.5|XMP-dc/);
  await page.getByRole("radio", { name: "Archive" }).check();
  await expect(photos).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Download cleaning report/ })).toHaveCount(0);
});

test("suggestions stay local and require confirmation before masking", async ({ page }) => {
  await page.goto("/incele/");
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 240;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "white";
    context.fillRect(0, 0, 480, 240);
    context.fillStyle = "black";
    context.font = "32px Arial";
    context.fillText("PRIVATE ADDRESS 123", 65, 120);
    return canvas.toDataURL("image/jpeg", 0.97).split(",")[1];
  });
  const scanRequests: string[] = [];
  page.on("request", request => { if (request.method() === "POST") scanRequests.push(request.url()); });
  await page.locator("input[type=file]").setInputFiles({ name: "address.jpg", mimeType: "image/jpeg", buffer: Buffer.from(jpeg, "base64") });
  await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
  const scan = page.getByRole("button", { name: "Yüz, plaka ve yazı ara" });
  await scan.press("Enter");
  const candidate = page.getByRole("button", { name: /Maskeye ekle · Yazı/ }).first();
  await expect(candidate).toBeVisible();
  await expect(page.locator('.mask-overlay rect[stroke-dasharray]')).not.toHaveCount(0);
  await expect(page.locator('.mask-overlay rect[fill="#000"]')).toHaveCount(0);
  await candidate.press("Enter");
  await expect(page.locator('.mask-overlay rect[fill="#000"]')).toHaveCount(1);
  await expectVerifiedOutput(page, "sanitize",
    () => page.getByRole("button", { name: "Temiz kopya hazırla" }).click());
  await expect(page.getByRole("link", { name: "Temiz PNG’i indir" })).toBeVisible();
  expect(scanRequests.every(url => new URL(url).origin === "http://127.0.0.1:8000")).toBe(true);
  expect(scanRequests.filter(url => url.endsWith("/suggestions"))).toHaveLength(1);
});

test("privacy and verified comparison show PNG text without treating it as HTML", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/incele/");
  const comment = '<img src=x onerror="alert(1)">';
  const payload = Buffer.from("tEXtComment\0" + comment);
  const textChunk = Buffer.alloc(payload.length + 8);
  textChunk.writeUInt32BE(payload.length - 4);
  payload.copy(textChunk, 4);
  textChunk.writeUInt32BE(crc32(payload), payload.length + 4);
  const fixture = Buffer.concat([png.subarray(0, -12), textChunk, png.subarray(-12)]);
  await page.locator("input[type=file]").setInputFiles({ name: "test.png", mimeType: "image/png", buffer: fixture });
  await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
  const privacy = page.getByRole("region", { name: "Paylaşım kontrolü" });
  await expect(privacy.getByText("Açıklama veya serbest metin var")).toBeVisible();
  await expect(privacy.getByText("Kaldırılması bekleniyor")).toBeVisible();
  await expectVerifiedOutput(page, "sanitize",
    () => page.getByRole("button", { name: "Temiz kopya hazırla" }).click());
  await expect(privacy.getByText("Kaldırıldı", { exact: true })).toBeVisible();
  const receipt = page.getByRole("region", { name: "Önce / sonra doğrulama fişi" });
  await expect(receipt.getByText("PNG:Comment", { exact: true }).locator("..")).toHaveText("PNG:CommentKaldırıldı");
  const comparison = page.getByRole("region", { name: "Öncesi ve sonrası metadata" });
  await comparison.getByText(/Alanları karşılaştır/).press("Enter");
  await expect(comparison.getByText(comment, { exact: true })).toBeVisible();
  await expect(comparison.getByText("Bulunmadı", { exact: true })).toBeVisible();
  await expect(comparison.locator("img")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("comparison-mobile.png"), fullPage: true });
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("link", { name: "Temiz PNG’i indir" }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("test_clean.png");
  const output = await readFile((await download.path())!);
  expect(output.includes(Buffer.from(comment))).toBe(false);
  await page.locator("input[type=file]").setInputFiles(plain);
  await expect(comparison).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Temiz PNG’i indir" })).toHaveCount(0);
});

for (const width of [1440, 1280, 900, 390]) {
  test(`gerçek API ve erişilebilirlik · ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    const errors: string[] = [];
    const outside: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    page.on("requestfailed", request => errors.push(`${request.url()} ${request.failure()?.errorText}`));
    page.on("request", request => {
      if (!request.url().startsWith("http://127.0.0.1:") && !request.url().startsWith("blob:")) outside.push(request.url());
    });
    await page.goto("/incele/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("empty.png"), fullPage: true });
    const picker = page.locator("input[type=file]");

    if (width === 900) {
      const dataTransfer = await page.evaluateHandle(bytes => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([Uint8Array.from(bytes)], "sentetik.jpg", { type: "image/jpeg" }));
        return transfer;
      }, Array.from(await readFile(tagged)));
      await page.locator(".dropzone").dispatchEvent("dragenter", { dataTransfer });
      await expect(page.getByText("Fotoğrafı bırakın", { exact: true })).toBeVisible();
      await page.locator(".dropzone").dispatchEvent("drop", { dataTransfer });
    } else {
      const chooseButton = page.getByRole("button", { name: "Dosya seç" });
      await expect(chooseButton).toBeEnabled();
      const choose = page.waitForEvent("filechooser");
      await chooseButton.press("Enter");
      await (await choose).setFiles(tagged);
    }
    await expect(page.getByAltText("Seçilen fotoğrafın önizlemesi")).toBeVisible();
    await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
    await expect(page.getByText(/Ornek Kamera \/ Model 42/)).toBeVisible();
    await expect(page.getByText("-33.500000°, -71.250000°", { exact: true })).toBeVisible();
    await expect(page.getByText("Haritayı açarsanız koordinatlar OpenStreetMap’e gönderilir.")).toBeVisible();
    await page.locator("summary").filter({ hasText: "Görüntü" }).click();
    await page.getByText("Ham değer ve açıklama").first().click();
    await expect(page.getByText("Dosya içeriğinden doğrulanan görüntü biçimi.")).toBeVisible();
    await page.locator("summary").filter({ hasText: "Görüntü" }).click();
    const noOverflow = () => page.evaluate(() => {
      const preview = document.querySelector(".dropzone")!;
      const stage = preview.querySelector(".stage")!;
      return document.documentElement.scrollWidth <= innerWidth &&
        preview.getBoundingClientRect().right <= preview.parentElement!.getBoundingClientRect().right &&
        stage.getBoundingClientRect().right <= preview.getBoundingClientRect().right;
    });
    expect(await noOverflow()).toBe(true);

    await expectVerifiedOutput(page, "sanitize",
      () => page.getByRole("button", { name: "Temiz kopya hazırla" }).click());
    await expect(page.getByText("Desteklenen kişisel metadata alanları kaldırıldı ve çıktı kontrol edildi.")).toBeVisible();
    const downloadEvent = page.waitForEvent("download");
    await page.getByRole("link", { name: "Temiz JPEG’i indir" }).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename()).toBe(width === 900 ? "sentetik_clean.jpg" : "tagged_clean.jpg");
    const bytes = await readFile((await download.path())!);
    expect(bytes.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(bytes.includes(Buffer.from("Sentetik yorum"))).toBe(false);
    await page.screenshot({ path: testInfo.outputPath("result.png"), fullPage: true });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(outside).toEqual([]);
    expect(errors).toEqual([]);

    await picker.setInputFiles(plain);
    await expect(page.getByText(/Ornek Kamera \/ Model 42/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Temiz JPEG’i indir" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Temiz kopya hazırla" })).toBeDisabled();
    await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
    await expect(page.getByText("Metadata bulunamadı", { exact: true })).toBeVisible();
    expect(await noOverflow()).toBe(true);
  });
}

test("bozuk dosya anlaşılır hata gösterir ve sonraki seçimde düzelir", async ({ page }) => {
  await page.goto("/incele/");
  const picker = page.locator("input[type=file]");
  await picker.setInputFiles({ name: "bozuk.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0x00]) });
  await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
  await expect(page.getByRole("region", { name: "Karede kalanlar" }).getByRole("alert")).toContainText("JPEG içeriği bozuk veya eksik.");
  await picker.setInputFiles(plain);
  await expect(page.getByRole("region", { name: "Karede kalanlar" }).getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
  await expect(page.getByText("Metadata bulunamadı", { exact: true })).toBeVisible();
});

test("fişteki SHA-256 değeri temiz kopyayı doğrular", async ({ page }) => {
  await page.goto("/incele/");
  await page.locator("input[type=file]").setInputFiles(tagged);
  await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
  await expectVerifiedOutput(page, "sanitize",
    () => page.getByRole("button", { name: "Temiz kopya hazırla" }).click());
  const digest = (await page.locator(".receipt-digest code").textContent())?.trim() ?? "";
  expect(digest).toMatch(/^[0-9a-f]{64}$/);
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("link", { name: "Temiz JPEG’i indir" }).click();
  const bytes = await readFile((await (await downloadEvent).path())!);
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(digest);

  await page.goto("/dogrula/");
  await page.locator("input[type=file]").setInputFiles({ name: "temiz.jpg", mimeType: "image/jpeg", buffer: bytes });
  await page.getByLabel("Fişteki SHA-256").fill(digest);
  await page.getByRole("button", { name: "Dosyayı doğrula" }).click();
  await expect(page.getByRole("status")).toHaveText("SHA-256 eşleşti. Dosya fişteki kopyayla aynı.",
    { timeout: 20_000 });

  const changed = Buffer.from(bytes);
  changed[changed.length - 1] ^= 0xff;
  await page.locator("input[type=file]").setInputFiles({ name: "degismis.jpg", mimeType: "image/jpeg", buffer: changed });
  await expect(page.getByRole("status")).toHaveCount(0);
  await page.getByRole("button", { name: "Dosyayı doğrula" }).click();
  await expect(page.getByRole("status")).toHaveText("SHA-256 eşleşmedi. Dosya fişteki kopyadan farklı.",
    { timeout: 20_000 });

  await page.getByRole("button", { name: "EN · English" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Verify a clean copy");
});

test("bozuk doğrulama fişi indirme yerine anlaşılır hata gösterir", async ({ page }) => {
  await page.goto("/incele/");
  // A 200 answer with the verified-image type but an unreadable report must not reach the UI as a photo.
  await page.route("**/api/v2/images/sanitize?**", route => route.request().method() === "POST"
    ? route.fulfill({
        status: 200,
        headers: { "content-type": "application/vnd.kontak.verified-image" },
        body: Buffer.from([0, 0, 0, 0]),
      })
    : route.continue());
  await page.locator("input[type=file]").setInputFiles(tagged);
  await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
  await expect(page.getByText("İnceleme tamamlandı", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Temiz kopya hazırla" }).click();
  // The results region is renamed on language change, so the alert is located without its heading.
  // The framework route announcer is also an alert, so keep the error paragraph itself.
  const alert = page.locator(".results p.error");
  await expect(alert).toHaveText("Servis doğrulanmış bir görüntü çıktısı döndürmedi.");
  await expect(page.getByRole("link", { name: /indir$/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Önce / sonra doğrulama fişi" })).toHaveCount(0);
  await page.getByRole("button", { name: "EN · English" }).click();
  await expect(alert).toHaveText("The service did not return a verified image.");
});

test("language changes apply to existing findings and persist on reload", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/incele/");
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  const picker = page.locator("input[type=file]");
  await picker.setInputFiles(tagged);
  await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
  await expect(page.getByText("İnceleme tamamlandı", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Inspection complete", { exact: true })).toBeVisible();
  await expect(page.getByText("-33.500000°, -71.250000°", { exact: true })).toBeVisible();
  await page.locator("summary").filter({ hasText: "Dates" }).click();
  await page.getByText("Raw value and explanation").filter({ visible: true }).first().click();
  await expect(page.getByText("Date and time recorded in the file. No time zone was specified.")).toBeVisible();
  await expectVerifiedOutput(page, "sanitize",
    () => page.getByRole("button", { name: "Prepare clean copy" }).click());
  await expect(page.getByRole("link", { name: "Download clean JPEG" })).toHaveAttribute("download", "tagged_clean.jpg");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("english-mobile.png"), fullPage: true });

  await page.reload();
  await expect(page.getByRole("heading", { name: "Start with a photo." })).toBeVisible();
  await picker.setInputFiles({ name: "bad.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0x00]) });
  await page.getByRole("button", { name: "Inspect photo" }).click();
  const alert = page.getByRole("region", { name: "What the frame holds" }).getByRole("alert");
  await expect(alert).toHaveText("The JPEG is damaged or incomplete.");
  await page.getByRole("button", { name: "Türkçe" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
  await expect(alert).toHaveCount(0);
  // The API writes the message, so the new language arrives with the next request.
  await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
  await expect(page.getByRole("region", { name: "Karede kalanlar" }).getByRole("alert")).toHaveText("JPEG içeriği bozuk veya eksik.");
});

for (const [format, buffer] of [["PNG", png], ["WebP", webp]] as const) {
  test(`tekli ${format} çıktı ve biçime göre politika`, async ({ page }) => {
    await page.goto("/incele/");
    await page.locator("input[type=file]").setInputFiles({ name: "yanlis.jpg", mimeType: "image/jpeg", buffer });
    await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
    await expect(page.getByText(new RegExp(format + " · 7 × 6 px"))).toBeVisible();
    await expect(page.getByRole("radio", { name: "Yalnızca konumu kaldır" })).toBeDisabled();
    await expect(page.getByText("Yalnızca konumu kaldırma seçeneği JPEG ile kullanılabilir.")).toBeVisible();
    await expectVerifiedOutput(page, "sanitize",
      () => page.getByRole("button", { name: "Temiz kopya hazırla" }).click());
    const link = page.getByRole("link", { name: `Temiz ${format}’i indir` });
    await expect(link).toBeVisible();
    const download = page.waitForEvent("download");
    await link.click();
    expect((await download).suggestedFilename()).toBe(`yanlis_clean.${format.toLowerCase()}`);
    await expect(page.getByRole("heading", { name: "Önce / sonra doğrulama fişi" })).toBeVisible();
  });
}

test("location policy produces a receipt for the selected output", async ({ page }) => {
  await page.goto("/incele/");
  await page.locator("input[type=file]").setInputFiles(tagged);
  await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
  const location = page.getByRole("radio", { name: "Yalnızca konumu kaldır" });
  await location.check();
  await expectVerifiedOutput(page, "sanitize",
    () => page.getByRole("button", { name: "Temiz kopya hazırla" }).click());
  const receipt = page.getByRole("region", { name: "Önce / sonra doğrulama fişi" });
  await expect(receipt.getByText("GPS", { exact: true }).locator("..")).toHaveText("GPSKaldırıldı");
  await expect(receipt.getByText("EXIF", { exact: true }).locator("..")).toHaveText("EXIFKorundu");
  await page.getByRole("radio", { name: "Kişisel metadata alanlarını kaldır" }).check();
  await expect(receipt).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Temiz JPEG’i indir" })).toHaveCount(0);
});

test("batch limits, partial success, retry, and verified-only ZIP", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 850 });
  await page.goto("/incele/");
  await page.getByRole("button", { name: "EN · English" }).click();
  await page.getByRole("button", { name: "Batch JPEG" }).click();
  const picker = page.locator("input[type=file]");
  await picker.setInputFiles(Array.from({ length: 11 }, (_, i) => ({
    name: `over-limit-${i}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from([1]),
  })));
  const output = page.getByRole("region", { name: "Verified copies" });
  await expect(output.getByRole("alert")).toContainText("10-file");

  const oversized = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    const content = new Uint8Array(21 * 1024 * 1024);
    for (let i = 0; i < 3; i++) transfer.items.add(new File([content], `oversized-${i}.jpg`, { type: "image/jpeg" }));
    return transfer;
  });
  await page.locator(".batch-drop").dispatchEvent("drop", { dataTransfer: oversized });
  await expect(output.getByRole("alert")).toContainText("60 MiB");

  const data = [Array.from(await readFile(tagged)), Array.from(await readFile(plain)), Array.from(png)];
  const transfer = await page.evaluateHandle((files) => {
    const value = new DataTransfer();
    files.forEach((bytes, i) => value.items.add(new File([Uint8Array.from(bytes)], `private-${i + 1}.jpg`, { type: "image/jpeg" })));
    return value;
  }, data);
  await page.locator(".batch-drop").dispatchEvent("drop", { dataTransfer: transfer });
  const queue = page.getByRole("list", { name: "File queue" });
  const rows = queue.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  let interrupted = false;
  await page.route("**/api/v2/images/sanitize?**", async route => {
    if (route.request().method() === "POST" && !interrupted) {
      interrupted = true;
      await route.abort();
    } else await route.continue();
  });
  await expectVerifiedOutput(page, "sanitize",
    () => page.getByRole("button", { name: "Process queue" }).press("Enter"));
  await expect(rows.nth(0).getByRole("status")).toHaveText("Error");
  await expect(rows.nth(1).getByRole("status")).toHaveText("Verified");
  await expect(rows.nth(2)).toContainText("Batch processing supports JPEG files only.");
  await expectVerifiedOutput(page, "sanitize",
    () => rows.nth(0).getByRole("button", { name: "Retry" }).click());
  await expect(rows.nth(0).getByRole("status")).toHaveText("Verified");
  await expect(rows.nth(2).getByRole("status")).toHaveText("Error");

  await page.getByRole("button", { name: "Prepare ZIP" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download ZIP" }).click();
  const zip = await download;
  expect(zip.suggestedFilename()).toBe("kontak-01.zip");
  const bytes = await readFile((await zip.path())!);
  const eocd = bytes.length - 22;
  expect(bytes.readUInt32LE(eocd)).toBe(0x06054b50);
  expect(bytes.readUInt16LE(eocd + 10)).toBe(2);
  let entry = bytes.readUInt32LE(eocd + 16);
  for (const name of ["kontak-01.jpg", "kontak-02.jpg"]) {
    expect(bytes.readUInt32LE(entry)).toBe(0x02014b50);
    const nameLength = bytes.readUInt16LE(entry + 28);
    expect(bytes.toString("ascii", entry + 46, entry + 46 + nameLength)).toBe(name);
    const local = bytes.readUInt32LE(entry + 42);
    expect(bytes.readUInt32LE(local)).toBe(0x04034b50);
    const start = local + 30 + nameLength;
    const jpeg = bytes.subarray(start, start + bytes.readUInt32LE(entry + 24));
    expect(jpeg.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(crc32(jpeg)).toBe(bytes.readUInt32LE(entry + 16));
    entry += 46 + nameLength;
  }
  expect(entry).toBe(eocd);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("batch-mobile.png"), fullPage: true });
});

test("sharing evidence opens the field and preview becomes a verified receipt", async ({ page }) => {
  await page.goto("/incele/");
  await page.locator("input[type=file]").setInputFiles(tagged);
  await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
  const sharing = page.getByRole("region", { name: "Paylaşım kontrolü" });
  await sharing.getByRole("button", { name: /Kamera modeli var/ }).press("Enter");
  await expect(page.locator('[id="metadata-model"]')).toBeFocused();
  await expect(page.locator('[id="metadata-model"] pre')).toContainText("IFD0:Model");
  await page.getByRole("radio", { name: "Yalnızca konumu kaldır" }).check();
  const expected = page.getByRole("region", { name: "Beklenen sonuç" });
  await expect(expected.getByText("IFD0:Model").locator("..")).toHaveText("IFD0:ModelKorundu");
  await expectVerifiedOutput(page, "sanitize",
    () => page.getByRole("button", { name: "Temiz kopya hazırla" }).click());
  await expect(expected).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Önce / sonra doğrulama fişi" })
    .getByText("IFD0:Model").locator("..")).toHaveText("IFD0:ModelKorundu");
});

function omitXmp(jpeg: Buffer) {
  const chunks = [jpeg.subarray(0, 2)];
  let offset = 2;
  while (jpeg[offset + 1] !== 0xda) {
    const end = offset + 2 + jpeg.readUInt16BE(offset + 2);
    if (jpeg[offset + 1] !== 0xe1 || jpeg.toString("ascii", offset + 4, offset + 10) === "Exif\0\0") {
      chunks.push(jpeg.subarray(offset, end));
    }
    offset = end;
  }
  return Buffer.concat([...chunks, jpeg.subarray(offset)]);
}

test("browser JPEG cleaning keeps the photo local and blocks unsupported orientation", async ({ page }) => {
  await page.goto("/incele/");
  const transfers: string[] = [];
  page.on("request", request => {
    if (request.method() !== "GET" || request.url().includes(":8000")) transfers.push(request.url());
  });
  await page.getByRole("button", { name: "EN · English" }).click();
  await page.getByRole("button", { name: "Clean in browser" }).press("Enter");
  const picker = page.locator("input[type=file]");
  await picker.setInputFiles({ name: "local.jpg", mimeType: "image/jpeg", buffer: omitXmp(await readFile(tagged)) });
  await page.getByRole("button", { name: "Inspect photo" }).click();
  await expect(page.getByRole("region", { name: "Sharing check" }).getByText("Camera model found")).toBeVisible();
  await page.getByRole("button", { name: "Prepare clean copy" }).click();
  const localReceipt = page.getByRole("region", { name: "Before / after verification receipt" });
  await expect(localReceipt.getByText("ICC profile", { exact: true }).locator("..")).toHaveText("ICC profilePreserved");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download clean JPEG" }).click();
  const bytes = await readFile((await (await download).path())!);
  expect(bytes.includes(Buffer.from("ICC_PROFILE"))).toBe(true);
  expect(bytes.includes(Buffer.from("Exif\0\0"))).toBe(false);
  expect(bytes.includes(Buffer.from("Sentetik yorum"))).toBe(false);

  await picker.setInputFiles({ name: "turned.jpg", mimeType: "image/jpeg", buffer: await rotatedJpeg() });
  await page.getByRole("button", { name: "Inspect photo" }).click();
  await expect(page.getByText(/EXIF orientation is not normal/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Clean in browser" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Download clean JPEG" })).toHaveCount(0);
  expect(transfers).toEqual([]);
});

async function rotatedJpeg() {
  const jpeg = await readFile(plain);
  const orientation = Buffer.from("ffe1002245786966000049492a0008000000010012010300010000000600000000000000", "hex");
  return Buffer.concat([jpeg.subarray(0, 2), orientation, jpeg.subarray(2)]);
}

test("mask editing maps the resized oriented preview to opaque output pixels", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 900, height: 920 });
  await page.goto("/incele/");
  await page.locator("input[type=file]").setInputFiles({ name: "turned.jpg", mimeType: "image/jpeg", buffer: await rotatedJpeg() });
  await page.getByRole("button", { name: "İncelemeyi başlat" }).click();
  const editor = page.getByRole("group", { name: "Piksel kapatma" });
  await expect(editor).toBeVisible();
  await page.getByRole("button", { name: "Çizim modu" }).click();
  const svg = page.locator(".mask-overlay");
  await svg.scrollIntoViewIfNeeded();
  const points = await svg.evaluate(node => {
    const matrix = (node as SVGSVGElement).getScreenCTM()!;
    return [[20, 30], [58, 64]].map(([x, y]) => {
      const point = new DOMPoint(x, y).matrixTransform(matrix);
      return [point.x, point.y];
    });
  });
  await page.mouse.move(points[0][0], points[0][1]);
  await page.mouse.down();
  await page.mouse.move(points[1][0], points[1][1]);
  await page.mouse.up();
  await expect(editor.getByRole("button", { name: /Bölge 1 ·/ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 920 });
  await editor.getByLabel("Sol").fill("85");
  await editor.getByLabel("Üst").fill("90");
  await editor.getByLabel("Genişlik").fill("15");
  await editor.getByLabel("Yükseklik").fill("20");
  await editor.getByRole("button", { name: "Bölge ekle" }).press("Enter");
  await editor.getByRole("button", { name: "Sil · Bölge 2" }).click();
  await editor.getByRole("button", { name: "Geri al" }).click();
  await expect(editor.getByRole("button", { name: /Bölge 2 ·/ })).toBeVisible();
  await expectVerifiedOutput(page, "sanitize",
    () => page.getByRole("button", { name: "Temiz kopya hazırla" }).click());
  await expect(page.getByText("Doğrulanan kapatma bölgesi · 2")).toBeVisible();
  const filename = page.getByRole("textbox", { name: "Çıktı dosyasının adı" });
  await expect(filename).toHaveValue("turned_clean");
  const link = page.getByRole("link", { name: "Temiz PNG’i indir" });
  await filename.fill("");
  await expect(link).toHaveAttribute("download", "turned_clean.png");
  await filename.fill("paylasim.jpg");
  const event = page.waitForEvent("download");
  await link.click();
  const download = await event;
  expect(download.suggestedFilename()).toBe("paylasim.png");
  const bytes = await readFile((await download.path())!);
  const sample = await page.evaluate(async data => {
    const picture = await createImageBitmap(new Blob([Uint8Array.from(data)], { type: "image/png" }));
    const canvas = new OffscreenCanvas(picture.width, picture.height);
    const context = canvas.getContext("2d")!;
    context.drawImage(picture, 0, 0);
    return { size: [picture.width, picture.height],
      pixels: [[35, 45], [90, 95], [65, 70]].map(([x, y]) => [...context.getImageData(x, y, 1, 1).data]) };
  }, [...bytes]);
  expect(sample.size).toEqual([208, 320]);
  expect(sample.pixels.slice(0, 2)).toEqual([[0, 0, 0, 255], [0, 0, 0, 255]]);
  expect(sample.pixels[2]).not.toEqual([0, 0, 0, 255]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("redaction-mobile.png"), fullPage: true });
});

test("batch overrides retain only current policy receipts and ZIP entries", async ({ page }) => {
  await page.goto("/incele/");
  await page.getByRole("button", { name: "Toplu JPEG" }).click();
  await page.locator("input[type=file]").setInputFiles([tagged, plain]);
  const rows = page.getByRole("list", { name: "Dosya kuyruğu" }).getByRole("listitem");
  await rows.nth(0).getByRole("combobox").selectOption("all");
  await expectVerifiedOutput(page, "sanitize",
    () => page.getByRole("button", { name: "Kuyruğu işle" }).click(), 2);
  await expect(rows.nth(1).getByRole("status")).toHaveText("Doğrulandı");
  await page.getByRole("button", { name: "ZIP hazırla" }).click();
  await expect(page.getByRole("link", { name: "ZIP indir" })).toBeVisible();
  await page.getByRole("radio", { name: "Yalnızca konumu kaldır" }).check();
  await expect(rows.nth(0).getByRole("status")).toHaveText("Doğrulandı");
  await expect(rows.nth(1).getByRole("status")).toHaveText("Bekliyor");
  await expect(page.getByRole("link", { name: "ZIP indir" })).toHaveCount(0);
  await page.getByRole("textbox", { name: /ZIP dosya adı öneki/ }).fill("../photo");
  await page.getByText("ZIP içindeki dosya adları", { exact: true }).press("Enter");
  await expect(page.getByText("photo_001_clean.jpg", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "ZIP hazırla" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "ZIP indir" }).click();
  const zip = await readFile((await (await download).path())!);
  expect(zip.readUInt16LE(zip.length - 12)).toBe(1);
  expect(zip.includes(Buffer.from("photo_001_clean.jpg"))).toBe(true);
  expect(zip.includes(Buffer.from("kontak-02.jpg"))).toBe(false);
  const reportEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: /Temizleme raporunu indir/ }).click();
  const report = JSON.parse(await readFile((await (await reportEvent).path())!, "utf8"));
  expect(report.images.map((image: { index: number }) => image.index)).toEqual([1]);
  await rows.nth(0).getByRole("combobox").selectOption("");
  await expect(rows.nth(0).getByRole("status")).toHaveText("Bekliyor");
  await expect(page.getByRole("link", { name: "ZIP indir" })).toHaveCount(0);
});
