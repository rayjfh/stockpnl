import { test, expect } from "@playwright/test";
for (const [width, height] of [
  [1440, 1000],
  [390, 844],
  [360, 780],
  [820, 1180],
])
  test("layout " + width, async ({ page }, info) => {
    page.on("pageerror", console.error);
    await page.setViewportSize({ width, height });
    await page.goto("./");
    await expect(page.locator(".row")).toHaveCount(6);
    await expect(page.locator(".logo.l2330")).toHaveText("2330");
    await expect(page.locator(".logo.l0050")).toHaveText("0050");
    const etf = page.locator(".stock").filter({ hasText: "00878" });
    await expect(etf.locator(".logo")).toBeVisible();
    await expect(etf.locator(".logo")).toHaveText("878");
    await expect(etf.locator("small")).toHaveText("00878");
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
  await expect(page.getByText("USD", { exact: true })).toHaveCount(0);
  await page.getByLabel("股票代號 *").fill("VOO");
  await page.getByText("確認儲存").click();
  await expect(page.getByText(/僅支援台股/)).toBeVisible();
  await page.getByLabel("股票代號 *").fill("00981A");
  await page.getByLabel("股數 *").fill("50");
  await page.getByLabel("平均成本 *").fill("401");
  await page.getByLabel("手動現價").fill("410");
  await page.getByText("確認儲存").click();
  const row = page.locator(".row");
  await expect(row).toHaveCount(1);
  await expect(row.locator(".logo")).toHaveText("981A");
  await expect(row.locator(".stock small")).toHaveText("00981A");
  await row.click();
  await page.getByText("編輯", { exact: true }).click();
  await page.getByLabel("股數 *").fill("75");
  await page.getByText("確認儲存").click();
  await expect(row).toContainText("75");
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
  await expect(row).toContainText("75");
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
    3,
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
  await expect(page.locator(".row")).toHaveCount(1);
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
  await page.route("**/tw.json", (route) => route.fulfill({ json: [] }));
  await page.goto("./");
  await page.getByLabel("匯入截圖").click();
  await page.locator('input[accept=".tsv"]').setInputFiles({
    name: "test.tsv",
    mimeType: "text/tab-separated-values",
    buffer: Buffer.from("2330\t台積電\t321\t80.25\t79.25\t-321"),
  });
  await page.getByText("確認儲存").click();
  await expect(page.locator(".row")).toHaveCount(1);
  await expect(
    page.getByText("部分代號無行情，保留快取或手動價"),
  ).toBeVisible();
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
test("富果金鑰只送往官方，重整後清除", async ({ page }) => {
  const calls: string[] = [];
  await page.route("https://api.fugle.tw/**", async (r) => {
    const req = r.request();
    calls.push(req.url());
    expect(req.headers()["x-api-key"]).toBe("test-only-fake");
    expect(req.postData()).toBeNull();
    await r.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        symbol: "2330",
        previousClose: 100,
        lastTrade: { price: 105, time: Date.now() * 1000 },
      },
    });
  });
  await page.goto("./");
  await page.getByLabel("設定").click();
  await page.getByLabel("富果 API Key").fill("test-only-fake");
  await page.getByText("驗證並連接富果").click();
  await expect(page.getByText(/驗證成功/)).toBeVisible();
  expect(calls).toEqual([
    "https://api.fugle.tw/marketdata/v1.0/stock/intraday/quote/2330",
  ]);
  expect(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
  ).not.toContain("test-only-fake");
  await page.reload();
  await page.getByLabel("設定").click();
  await expect(page.getByLabel("富果 API Key")).toHaveValue("");
});
test("記住金鑰，重開自動查價、30秒更新、清除", async ({ page, context }) => {
  let count = 0;
  await context.route("https://api.fugle.tw/**", async (r) => {
    expect(r.request().headers()["x-api-key"]).toBe("fake-local");
    await r.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        symbol: "2330",
        previousClose: 100,
        lastTrade: { price: 101 + count++, time: (Date.now() + count) * 1000 },
      },
    });
  });
  await page.goto("./");
  await page.getByText("手動新增").click();
  await page.getByLabel("股票代號 *").fill("2330");
  await page.getByLabel("股數 *").fill("20");
  await page.getByLabel("平均成本 *").fill("90");
  await page.getByText("確認儲存").click();
  await expect(page.locator(".row")).toHaveCount(1);
  await page.getByLabel("設定").click();
  await page.getByLabel("富果 API Key").fill("fake-local");
  await page.getByLabel("在此裝置記住金鑰").check();
  await page.getByText("驗證並連接富果").click();
  await expect(page.getByText(/驗證成功/)).toBeVisible();
  await page.getByLabel("關閉").click();
  await expect(page.locator(".row")).toContainText("102.00");
  await page.close();
  const next = await context.newPage();
  await next.clock.install();
  await next.goto("./");
  await expect(next.locator(".row")).toContainText("103.00");
  await next.clock.fastForward(30000);
  await expect(next.locator(".row")).toContainText("104.00");
  await next.getByLabel("設定").click();
  await next.getByText("中斷富果並清除金鑰").click();
  await expect(next.getByText(/已清除金鑰/)).toBeVisible();
  await next.reload();
  await next.getByLabel("設定").click();
  await expect(next.getByLabel("富果 API Key")).toHaveValue("");
  expect(count).toBe(4);
});
for (const width of [320, 375, 820, 1440])
  test("持股滑動與組合選擇 " + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("./");
    await page.getByText("我的持股", { exact: true }).click();
    const table = page.locator(".wide");
    await page.locator(".weights button").first().click();
    await expect(page.locator(".allocation-ring b")).toContainText("%");
    await page.locator(".weights button").first().click();
    await expect(table).toBeVisible();
    await page.screenshot({ path: info.outputPath("holdings.png") });
    const first = table.locator(".stock").first();
    const x = (await first.boundingBox())!.x;
    const offset = await table.evaluate((t) => {
      t.scrollLeft = t.scrollWidth;
      return t.scrollLeft;
    });
    if (width < 1000) expect(offset).toBeGreaterThan(0);
    expect((await first.boundingBox())!.x).toBeCloseTo(x);
    for (const label of ["持股市值", "持有股數", "已實現損益"])
      await expect(table.getByText(label, { exact: true })).toBeVisible();
    await page.locator(".portfolio").click();
    const option = page.getByText("新增投資組合", { exact: true });
    expect(
      await option.evaluate((b) => parseFloat(getComputedStyle(b).fontSize)),
    ).toBeGreaterThan(10);
    await expect(option).toBeInViewport();
    await page.screenshot({ path: info.outputPath("picker.png") });
    await page.keyboard.press("Escape");
    await expect(option).toBeHidden();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  });

test("手機多筆匯入可直接存取操作列", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("./");
  await page.locator("input[type=file]").setInputFiles("tests/sample.png");
  const save = page.getByText("確認儲存");
  await expect(save).toBeInViewport({ timeout: 30000 });
  await page.getByText("再加一筆").click();
  await expect(page.locator(".entry-title")).toHaveCount(2);
  await expect(save).toBeInViewport();
  await expect(page.locator("dialog")).toHaveCSS(
    "overscroll-behavior",
    "contain",
  );
});
test("手機市場指數修改、重開與還原", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("./");
  await expect(page.getByText("交易紀錄")).toHaveCount(0);
  await page.getByText("市場指數").click();
  const grid = page.locator(".index-grid");
  await expect(grid.locator("h2")).toHaveText(["大盤", "台指期", "費半"]);
  await grid.getByText("修改").first().click();
  await grid.locator("select").selectOption("SOX");
  await grid.getByLabel("顯示名稱").fill("半導體觀察");
  await grid.getByLabel("手動點位").fill("1234.56");
  await grid.getByText("儲存修改").click();
  await expect(grid).toContainText("1,234.56");
  await page.reload();
  await page.getByText("市場指數").click();
  await expect(grid.locator("h2").first()).toHaveText("半導體觀察");
  await expect(grid).toContainText("1,234.56");
  page.once("dialog", (d) => d.accept());
  await page.getByText("恢復預設指數").click();
  await expect(grid.locator("h2").first()).toHaveText("大盤");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
});
test("指數代理僅查公開市場，顯示夜盤及延遲", async ({ page }) => {
  let unavailable = false;
  await page.goto("./");
  await page.route("https://demo.test.workers.dev/**", (route) => {
    expect(route.request().postDataJSON()).toEqual({ indices: true });
    if (unavailable) return route.abort();
    const base = {
      price: 23001,
      at: Date.now(),
      source: "TAIFEX",
      change: 40,
      percent: 0.17,
      name: "近月 夜盤",
      delay: "行情快照",
    };
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: {
        TX: base,
        SOX: { ...base, name: "費半", source: "Nasdaq", delay: "延遲報價" },
      },
    });
  });
  await page.getByLabel("設定").click();
  await page
    .locator("input[name=worker]")
    .fill("https://demo.test.workers.dev/");
  await page.getByText("套用行情來源").click();
  await page.getByText("市場指數").click();
  await expect(page.locator(".index-grid")).toContainText("近月 夜盤");
  await expect(page.locator(".index-grid")).toContainText("延遲報價");
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const request = indexedDB.open("StockPnLDB");
        const database = await new Promise<IDBDatabase>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        try {
          return await new Promise<number>((resolve, reject) => {
            const count = database
              .transaction("indexCache")
              .objectStore("indexCache")
              .count();
            count.onsuccess = () => resolve(count.result);
            count.onerror = () => reject(count.error);
          });
        } finally {
          database.close();
        }
      }),
    )
    .toBe(2);
  unavailable = true;
  await page.reload();
  await page.getByText("市場指數").click();
  await expect(page.locator(".index-grid")).toContainText("近月 夜盤");
  await page.context().setOffline(true);
  await expect(
    page.getByText("離線 · 已暫停更新", { exact: false }).first(),
  ).toBeVisible();
  await expect(page.locator(".index-grid")).toContainText("近月 夜盤");
});

test("市場直達連結自動載入日夜盤及六個玩股網核對連結", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const tx = {
    price: 25120,
    change: 120,
    percent: 0.48,
    source: "TAIFEX",
    delay: "快照",
    name: "近月 夜盤",
    at: Date.parse("2025-07-16T01:00:00+08:00"),
  };
  await page.route("**/market-session.json*", (r) =>
    r.fulfill({
      json: {
        TX: tx,
        TX_NIGHT: tx,
        TX_DAY: {
          ...tx,
          name: "近月 日盤",
          price: 25000,
          at: tx.at - 43200000,
        },
        SOX: { ...tx, name: "費半", price: 5100, source: "Nasdaq" },
      },
    }),
  );
  await page.route("**/market-overview.json*", (r) =>
    r.fulfill({
      json: { vix: { price: 21.25, date: "2025-07-15", history: [] } },
    }),
  );
  await page.route("**/indices.json*", (r) => r.fulfill({ json: {} }));
  await page.goto("./#market");
  const market = page.locator(".market-overview");
  await expect(
    market.locator(".overview-tile").filter({ hasText: "台指期日盤" }),
  ).toContainText("25,000");
  await expect(
    market.locator(".overview-tile").filter({ hasText: "台指期夜盤" }),
  ).toContainText("25,120");
  await expect(market).toContainText("5,100");
  await expect(market).toContainText("21.25");
  await expect(
    market.locator('a[href^="https://www.wantgoo.com/"]'),
  ).toHaveCount(6);
  await expect(market.getByLabel("台指 VIX 玩股網")).toHaveAttribute(
    "href",
    "https://www.wantgoo.com/index/vixtwn",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await page.getByRole("button", { name: "投資總覽" }).click();
  expect(new URL(page.url()).hash).toBe("");
});
