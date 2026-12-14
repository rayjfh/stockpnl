import { test, expect } from "@playwright/test";
for (const [width, height] of [
  [1440, 1000],
  [390, 844],
  [820, 1180],
])
  test("layout " + width, async ({ page }, info) => {
    page.on("pageerror", console.error);
    await page.setViewportSize({ width, height });
    await page.goto("./");
    await expect(page.locator(".row")).toHaveCount(6);
    await page.waitForTimeout(500);
    await page.screenshot({
      path: info.outputPath("screen.png"),
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.getByLabel("切換主題").click();
    await expect(page.locator(".dark")).toBeVisible();
  });
test("local OCR and persistence", async ({ page, context }) => {
  const urls: string[] = [];
  context.on("request", (r) => urls.push(r.url()));
  page.on("pageerror", console.error);
  page.on("console", (m) => console.log(m.text().slice(0, 230)));
  await page.goto("./");
  await page.locator("input[type=file]").setInputFiles("tests/sample.png");
  await expect(page.getByText("確認辨識結果")).toBeVisible({ timeout: 30000 });
  console.log(await page.locator("pre").textContent());
  await expect(page.getByLabel("股票代號 *")).toHaveValue("2330");
  await page.getByLabel("股數 *").fill("67");
  await page.getByLabel("平均成本 *").fill("505.3");
  await page.getByLabel("手動現價").fill("600");
  await page.getByLabel("昨收").fill("599");
  await page.getByText("確認儲存").click();
  await expect(page.locator(".row")).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".row")).toContainText("67");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.close();
  const next = await context.newPage();
  await context.setOffline(true);
  await next.goto("./");
  await expect(next.locator(".row")).toContainText("67");
  await expect(next.getByText(/行情已過期/)).toBeVisible();
  expect(
    urls.filter(
      (x) => !x.startsWith("http://127.0.0.1:4173/") || x.includes("2330"),
    ),
  ).toEqual([]);
});
test("manual changes, backup, restore and delete", async ({ page }) => {
  await page.goto("./");
  await page.getByText("手動新增").click();
  await page.getByLabel("股票代號 *").fill("VOO");
  await page.getByLabel("股數 *").fill("0.5");
  await page.getByLabel("平均成本 *").fill("401");
  await page.getByLabel("手動現價").fill("410");
  await page.getByText("確認儲存").click();
  const row = page.locator(".row");
  await expect(row).toHaveCount(1);
  await row.click();
  await page.getByText("編輯", { exact: true }).click();
  await page.getByLabel("股數 *").fill("0.75");
  await page.getByText("確認儲存").click();
  await expect(row).toContainText("0.75");
  await page.getByLabel("設定").click();
  const pending = page.waitForEvent("download");
  await page.getByText("JSON 備份").click();
  const path = await (await pending).path();
  await page.getByLabel("關閉").click();
  await row.click();
  page.on("dialog", (d) => d.accept());
  await page.getByText("刪除", { exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.getByLabel("設定").click();
  await page.locator("dialog input[type=file]").setInputFiles(path);
  await expect(row).toContainText("0.75");
});
test("PWA manifest, scope, installed worker and update check", async ({
  page,
}) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.ready;
    await r.update();
    const manifest = await (await fetch("manifest.webmanifest")).json();
    return [
      r.scope,
      manifest.display,
      manifest.icons.length,
      manifest.scope,
      r.active?.state,
    ];
  });
  expect(result).toEqual([
    "http://127.0.0.1:4173/stockpnl/",
    "standalone",
    2,
    "./",
    "activated",
  ]);
});
test("繁中與英文多圖，確認前不寫入", async ({ page }) => {
  await page.goto("./");
  await page
    .locator("input[type=file]")
    .setInputFiles(["tests/zh.png", "tests/sample.png"]);
  await expect(page.getByText("確認辨識結果")).toBeVisible({ timeout: 35000 });
  console.log(await page.locator("pre").textContent());
  await expect(page.getByLabel("股票代號 *")).toHaveCount(2);
  await expect(page.getByLabel("股票代號 *").first()).toHaveValue("2330");
  await expect(page.locator("pre")).toContainText(/股|名|價|成/);
  await page.getByLabel("關閉").click();
  await page.reload();
  await expect(page.locator(".badge")).toHaveText("模擬資料");
});
test("盤後行情以整批取得，未含個資", async ({ page }) => {
  const file = await page.request.get("tw.json");
  test.skip(
    !file.headers()["content-type"]?.includes("json"),
    "未下載選用日行情檔",
  );
  const quotes = await file.json();
  const q = quotes.find((x: { s: string }) => x.s === "6488") || quotes[0];
  const sent: string[] = [];
  page.on("request", (req) => sent.push(req.url() + (req.postData() || "")));
  await page.goto("./");
  await page.getByText("手動新增").click();
  await page.getByLabel("股票代號 *").fill(q.s);
  await page.getByLabel("股數 *").fill("78321");
  await page.getByLabel("平均成本 *").fill("418.37");
  await page.getByText("確認儲存").click();
  await expect(page.locator(".row")).toContainText(
    Number(q.price).toLocaleString("en-US", { minimumFractionDigits: 2 }),
  );
  expect(sent.some((x) => x.endsWith("/tw.json"))).toBeTruthy();
  expect(
    sent.some((x) => x.includes("78321") || x.includes("418.37")),
  ).toBeFalsy();
});
test("深色庫存雙行分欄", async ({ page }) => {
  await page.goto("./");
  await page.getByText("手動新增").waitFor();
  const url = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 591;
    c.height = 1280;
    const g = c.getContext("2d")!;
    g.fillStyle = "#090c12";
    g.fillRect(0, 0, 591, 1280);
    g.fillStyle = "#182943";
    g.fillRect(0, 328, 591, 60);
    for (let i = 0; i < 2; i++) {
      const y = 427 + i * 106;
      g.fillStyle = "white";
      g.font = "23px sans-serif";
      g.textAlign = "left";
      g.fillText("台積電", 42, y);
      g.fillText("現股", 42, y + 46);
      g.textAlign = "right";
      g.font = "26px Arial";
      g.fillText("80.25", 271, y);
      g.fillText("81.50", 271, y + 46);
      g.fillText("321", 407, y);
      g.fillText("100", 407, y + 46);
      g.fillStyle = "#00bb88";
      g.fillText("-410", 543, y);
    }
    return c.toDataURL();
  });
  await page.locator("input[type=file]").setInputFiles({
    name: "stock.png",
    mimeType: "image/png",
    buffer: Buffer.from(url.split(",")[1], "base64"),
  });
  await expect(page.locator("pre")).toBeAttached({ timeout: 35000 });
  console.log(await page.locator("pre").textContent());
  await expect(page.getByLabel("股數 *")).toHaveCount(2);
  await expect(page.getByLabel("股數 *").first()).toHaveValue("321");
  await expect(page.getByLabel("平均成本 *").first()).toHaveValue("81.50");
  await expect(page.getByLabel("截圖市價").first()).toHaveValue("80.25");
});
test("TSV 人工確認後連接盤中報價並重算", async ({ page }) => {
  await page.goto("./");
  await page.getByLabel("匯入截圖").click();
  await page
    .locator('input[accept=".tsv"]')
    .setInputFiles({
      name: "test.tsv",
      mimeType: "text/tab-separated-values",
      buffer: Buffer.from("2330\t台積電\t321\t80.25\t79.25\t-321"),
    });
  await page.getByText("確認儲存").click();
  await expect(page.locator(".row")).toHaveCount(1);
  const sent: string[] = [];
  await page.route("https://stock.example.workers.dev/**", (route) => {
    sent.push(route.request().postData() || "");
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: [
        {
          s: "2330",
          price: "82.25",
          prev: "81.25",
          at: new Date().toISOString(),
          source: "富果 Fugle",
          state: "最近成交",
          delay: "成交報價 · 延遲依方案",
        },
      ],
    });
  });
  await page.getByLabel("設定").click();
  await page
    .getByLabel("行情 Worker 網址")
    .fill("https://stock.example.workers.dev");
  await page.getByText("套用行情來源").click();
  await expect(page.locator(".row")).toContainText("82.25");
  await expect(page.locator(".row")).toContainText("+642");
  expect(sent).toContain('{"symbols":["2330"]}');
});
