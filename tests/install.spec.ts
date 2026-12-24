import { test, expect } from "@playwright/test";

test("PWA assets and offline reopen under /stockpnl/", async ({
  page,
  context,
}) => {
  await page.goto("./");
  const manifest = await page
    .locator("link[rel=manifest]")
    .evaluate((link: HTMLLinkElement) => link.href);
  expect(new URL(manifest).pathname).toBe("/stockpnl/manifest.webmanifest");
  const data = await (await page.request.get(manifest)).json();
  expect(data).toMatchObject({
    display: "standalone",
    scope: "./",
    start_url: "./",
  });
  expect(
    data.icons.map(
      ({ sizes, purpose }: { sizes: string; purpose?: string }) => [
        sizes,
        purpose ?? "any",
      ],
    ),
  ).toEqual([
    ["192x192", "any"],
    ["512x512", "any"],
    ["512x512", "maskable"],
  ]);
  const apple = await page
    .locator("link[rel=apple-touch-icon]")
    .evaluate((link: HTMLLinkElement) => link.href);
  for (const { src, sizes } of [
    ...data.icons,
    { src: apple, sizes: "180x180" },
  ]) {
    const url = new URL(src, manifest);
    expect(url.pathname).toMatch(/^\/stockpnl\//);
    const png = await page.request.get(url.href);
    expect(png.headers()["content-type"]).toContain("image/png");
    const bytes = await png.body();
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)].join("x")).toBe(
      sizes,
    );
  }
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.close();
  await context.setOffline(true);
  const next = await context.newPage();
  await next.goto(new URL(data.start_url, manifest).href);
  await expect(next.locator(".row")).toHaveCount(6);
  await expect(
    next.locator('img[src$="stock-192.png"]').first(),
  ).toHaveJSProperty("naturalWidth", 192);
});

test("install prompt survives navigation to settings", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator(".row")).toHaveCount(6);
  await page.evaluate(() => {
    window.dispatchEvent(
      Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
        prompt: async () => window.dispatchEvent(new Event("appinstalled")),
      }),
    );
  });
  await page.getByLabel("設定").click();
  await page.getByRole("button", { name: "安裝 StockPnL" }).click();
  await expect(page.getByText("StockPnL 已安裝")).toBeVisible();
});

test("iPhone manual install", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "userAgent", { value: "iPhone" }),
  );
  await page.goto("./");
  await page.getByLabel("設定").click();
  await expect(page.getByText(/Safari.*分享.*加入主畫面/)).toBeVisible();
});
