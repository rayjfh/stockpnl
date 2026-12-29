import { test, expect, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block", viewport: { width: 320, height: 740 } });

const daily = {
  breadth: { date: "2025-07-14", up: 3, flat: 2, down: 5 },
  otcBreadth: { date: "2025-07-14", up: 7, flat: 1, down: 2 },
};

async function openMarket(page: Page) {
  await page.clock.install({ time: new Date("2025-07-15T02:00:00Z") });
  await page.route("**/market-overview.json*", (route) =>
    route.fulfill({ json: daily }),
  );
  await page.goto("./");
  await page.getByText("市場指數", { exact: true }).click();
  await expect(page.locator(".breadth-values small")).toHaveText([
    "50.0%",
    "15.0%",
    "35.0%",
  ]);
  await expect(
    page.getByRole("meter", { name: "上市櫃貪婪指數" }),
  ).toHaveAttribute("aria-valuenow", "58");
}

async function connect(page: Page) {
  await page.getByRole("button", { name: "設定盤中快照" }).click();
  await page.getByLabel("富果 API Key").fill("synthetic-key");
  await page.getByText("驗證並連接富果").click();
  await expect(page.getByText(/驗證成功/)).toBeVisible();
  await page.getByLabel("關閉").click();
}

function snapshots(
  page: Page,
  status: (market: string) => number,
  time: () => string,
) {
  return page.route("https://api.fugle.tw/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    expect(request.method()).toBe("GET");
    expect(request.headers()["x-api-key"]).toBe("synthetic-key");
    if (url.pathname.endsWith("/intraday/quote/2330"))
      return route.fulfill({ json: { symbol: "2330" } });
    expect(url.pathname).toMatch(/\/stock\/snapshot\/quotes\/(TSE|OTC)$/);
    expect(url.search).toBe("?type=COMMONSTOCK");
    const market = url.pathname.split("/").pop()!;
    const changes = market === "TSE" ? [1, 1, 0, -1] : [-1, -1];
    await route.fulfill({
      status: status(market),
      json: {
        date: "2025-07-15",
        market,
        time: time(),
        data: changes.map((change, i) => ({
          type: "EQUITY",
          symbol: String((market === "TSE" ? 2000 : 3000) + i),
          change,
          tradeVolume: 5,
          closePrice: 20,
        })),
      },
    });
  });
}

test("兩市快照同步切換家數、比例與貪婪指數，缺一市時保留上次合計", async ({
  page,
  context,
}) => {
  let time = "100000";
  const calls: string[] = [];
  await snapshots(
    page,
    (market) => {
      calls.push(market);
      return time === "100030" && market === "OTC" ? 503 : 200;
    },
    () => time,
  );
  await openMarket(page);
  await connect(page);
  const card = page.locator(".breadth-scope").locator("..");
  await expect(card).toContainText("10:00:00");
  await expect(card.locator(".breadth-values small")).toHaveText([
    "33.3%",
    "16.7%",
    "50.0%",
  ]);
  await expect(
    page.getByRole("meter", { name: "上市櫃貪婪指數" }),
  ).toHaveAttribute("aria-valuenow", "42");
  await card.getByRole("button", { name: "上櫃" }).click();
  await expect(card.locator(".breadth-values small")).toHaveText([
    "0.0%",
    "0.0%",
    "100.0%",
  ]);
  await expect(
    page.getByRole("meter", { name: "上櫃貪婪指數" }),
  ).toHaveAttribute("aria-valuenow", "0");
  await card.getByRole("button", { name: "上市", exact: true }).click();
  await expect(
    page.getByRole("meter", { name: "上市貪婪指數" }),
  ).toHaveAttribute("aria-valuenow", "63");
  expect(calls.sort()).toEqual(["OTC", "TSE"]);
  time = "100030";
  await page.clock.fastForward(30000);
  await expect(card).toContainText("10:00:30");
  await card.getByRole("button", { name: "合計" }).click();
  await expect(card).toContainText("10:00:00");
  await expect(card.getByRole("status")).toBeVisible();
  await context.setOffline(true);
  await expect(card).toContainText("離線");
  await page.clock.fastForward(120000);
  expect(calls).toHaveLength(4);
  await expect(card).toContainText("已過期");
  time = "100230";
  await context.setOffline(false);
  await expect(card).toContainText("10:02:30");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toEqual(320);
});

test("快照權限不足不重複查詢，保留官方盤後家數", async ({ page }) => {
  let calls = 0;
  await snapshots(
    page,
    () => {
      calls++;
      return 403;
    },
    () => "100000",
  );
  await openMarket(page);
  await connect(page);
  await expect(page.getByText("請確認富果快照權限")).toBeVisible();
  await page.clock.fastForward(120000);
  expect(calls).toBe(2);
  await expect(page.getByText("盤後 · 2025-07-14")).toBeVisible();
  await page.getByRole("button", { name: "上市", exact: true }).click();
  await expect(page.locator(".breadth-values small")).toHaveText([
    "30.0%",
    "20.0%",
    "50.0%",
  ]);
  await page.getByLabel("切換主題").click();
  await expect(page.locator(".dark .breadth-values")).toBeVisible();
  await page.unroute("**/market-overview.json*");
  await page.route("**/market-overview.json*", (route) =>
    route.fulfill({ json: {} }),
  );
  await page.reload();
  await page.getByText("市場指數", { exact: true }).click();
  await expect(page.getByText("盤後 · 2025-07-14")).toBeVisible();
});

test("超額暫停一分鐘，單一市場拒絕授權不影響另一市", async ({ page }) => {
  let time = "100000";
  const calls: string[] = [];
  await snapshots(
    page,
    (market) => {
      calls.push(market);
      if (market === "OTC") return 403;
      return time === "100000" ? 429 : 200;
    },
    () => time,
  );
  await openMarket(page);
  await connect(page);
  await page.getByRole("button", { name: "上市", exact: true }).click();
  await expect(page.getByText("富果快照已達上限")).toBeVisible();
  await page.clock.fastForward(30000);
  expect(calls.sort()).toEqual(["OTC", "TSE"]);
  time = "100130";
  await page.clock.fastForward(60000);
  await expect(page.getByText("07/15 10:01:30")).toBeVisible();
  expect(calls).toEqual(["OTC", "TSE", "TSE"]);
  await page.getByRole("button", { name: "上櫃" }).click();
  await expect(page.getByText("請確認富果快照權限")).toBeVisible();
  await expect(page.getByText("盤後 · 2025-07-14")).toBeVisible();
});

test("選擇手動更新會停止自動輪詢，使用者仍可更新", async ({ page }) => {
  let time = "100000",
    calls = 0;
  await page.addInitScript(() => localStorage.setItem("seconds", "0"));
  await snapshots(
    page,
    () => {
      calls++;
      return 200;
    },
    () => time,
  );
  await openMarket(page);
  await connect(page);
  await expect(page.getByText("07/15 10:00:00")).toBeVisible();
  await page.clock.fastForward(120000);
  expect(calls).toBe(2);
  time = "100200";
  await page.getByRole("button", { name: "更新指數" }).click();
  await expect(page.getByText("07/15 10:02:00")).toBeVisible();
  expect(calls).toBe(4);
});

test("盤後報表延遲抵達時，下方卡片保留原位", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/market-overview.json*", async (route) => {
    await pending;
    await route.fulfill({
      json: {
        ...daily,
        vix: { date: daily.breadth.date, price: 20, history: [18, 20] },
        taiexHistory: [
          { date: "2025-07-11", price: 20000 },
          { date: daily.breadth.date, price: 20020 },
        ],
      },
    });
  });
  await page.goto("./");
  await page.getByText("市場指數", { exact: true }).click();
  const positions = () =>
    page
      .locator(".breadth-card, .overview-pair, .funds-card")
      .evaluateAll((cards) =>
        cards.map((card) => card.getBoundingClientRect().top),
      );
  await expect(page.locator(".funds-card")).toBeVisible();
  const before = await positions();
  release();
  await expect(page.locator(".breadth-values")).toBeVisible();
  await expect(page.getByRole("meter", { name: "台指 VIX" })).toHaveAttribute(
    "aria-valuenow",
    "20",
  );
  expect(await positions()).toEqual(before);
});
