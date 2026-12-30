import { test, expect } from "@playwright/test";
test.use({ serviceWorkers: "block", viewport: { width: 375, height: 812 } });
test("VPN 行情測試、儲存、JSON 還原、台指期優先與停用", async ({ page }) => {
  const url = "https://vpn.example.org:9876/market";
  let calls = 0;
  await page.context().route(url, (route) => {
    calls++;
    const time = Math.floor(Date.now() / 1000);
    expect(route.request().method()).toBe("GET");
    expect(route.request().postData()).toBeNull();
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        VIXTWN: { price: 33.21, time: Math.floor(Date.now() / 1000) },
        "^VIX": { price: 12, time: Math.floor(Date.now() / 1000) },
        t00: { time, price: 23456, prev: 23000 },
        TXF: {
          points: [
            [time - 60, 20100],
            [time - 45, 20300],
          ],
          price: 20200,
          prev: 20000,
          time,
          contract: "TEST",
        },
      },
    });
  });
  await page.goto("./");
  await page.getByLabel("設定", { exact: true }).click();
  const toggle = page.getByLabel("啟用內網行情", { exact: true });
  const field = page.getByLabel("行情 API 網址");
  await expect(toggle).not.toBeChecked();
  await expect(field).toHaveValue("http://192.168.1.111:8900/api/quotes");
  expect(calls).toBe(0);
  await field.fill(url);
  await page.getByText("測試連線", { exact: true }).click();
  await expect(page.getByText(/連線成功 · 台指期/)).toBeVisible();
  expect(calls).toBe(1);
  await toggle.check();
  const save = page.getByRole("button", { name: "儲存行情設定" });
  await save.click();
  await expect(page.getByText("已啟用內網行情", { exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "JSON 備份" }).click();
  const file = await (await download).path();
  await toggle.uncheck();
  await field.fill("");
  await save.click();
  await expect(page.getByText("已清除內網行情網址")).toBeVisible();
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain(url);
    return dialog.accept();
  });
  await Promise.all([
    page.waitForEvent("load"),
    page.getByLabel("從 JSON 還原").setInputFiles(file),
  ]);
  await page.getByLabel("設定", { exact: true }).click();
  await expect(toggle).toBeChecked();
  await expect(field).toHaveValue(url);
  await page.getByLabel("關閉").click();
  await page.getByText("市場指數", { exact: true }).click();
  await expect(page.locator(".overview-quotes")).toContainText("20,200");
  await expect(page.locator(".overview-quotes")).toContainText("23,456");
  await expect(
    page.getByRole("img", { name: "台指期盤中走勢" }).locator("polyline"),
  ).toHaveAttribute("points", "2,29 31,3 118,16");
  await expect(page.locator(".index-grid")).toContainText("內網 TXF");
  await expect(page.getByRole("meter", { name: "台指 VIX" })).toHaveAttribute(
    "aria-valuenow",
    "33.21",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
});
