import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";
import Dexie from "dexie";
import {
  db,
  Database,
  schema,
  save,
  reset,
  dump,
  restore,
  remove,
} from "../src/db";
import { blank, position, entry, type Entry } from "../src/model";
import { parse } from "../src/ocr";
import { request, market, stale } from "../src/market";
const h = {
  ...blank("main"),
  s: "2330",
  qty: "77",
  cost: "9.85",
  date: "2025-02-03",
};
const q = {
  s: h.s,
  price: "11",
  prev: "10",
  at: "2025-02-04T04:00:00.000Z",
  source: "test",
  state: "test",
  delay: "unknown",
};
const buy: Entry = {
  ...h,
  id: "b",
  qty: "10",
  cost: "8",
  fee: "2",
  tax: "0",
  date: "2025-02-04",
  time: "10:00",
  side: "買入",
};
const sell: Entry = {
  ...buy,
  id: "s",
  qty: "5",
  cost: "12",
  fee: "1",
  tax: "1",
  time: "11:00",
  side: "賣出",
};
beforeEach(async () => {
  vi.unstubAllGlobals();
  await reset();
});
it("台股零股，無交易", () => {
  const r = position([h], q, "2025-02-04");
  expect(r.today?.toFixed()).toBe("77");
  expect(r.unreal?.toFixed()).toBe("88.55");
  expect(r.estimate).toBe(false);
});
it("只接受台股整數股數並保留舊備份", async () => {
  expect(entry.safeParse({ ...h, s: "VOO" }).success).toBe(false);
  expect(entry.safeParse({ ...h, s: "0050", qty: "0.1" }).success).toBe(false);
  const old = { ...(await dump()), holdings: [{ ...h, s: "VOO", qty: "0.5" }] };
  await restore(old);
  expect((await dump()).holdings).toEqual(old.holdings);
  await expect(market.fetch(["VOO"])).rejects.toThrow("僅支援台股");
});
it("買賣按時間計，費稅只算一次", () => {
  const r = position([sell, h, buy], q, "2025-02-04");
  expect(r.today?.toFixed()).toBe("108");
  expect(r.total?.toFixed(2)).toBe("119.55");
  expect(r.real.toFixed(2)).toBe("9.70");
});
it("快照日前的交易排除，缺昨收不算今日", () => {
  const r = position(
    [{ ...h, date: buy.date }, buy],
    { ...q, prev: undefined },
    buy.date,
  );
  expect(r.qty.toString()).toBe("77");
  expect(r.today).toBeUndefined();
  expect(r.estimate).toBe(true);
});
it("持股新增修改、同代號覆蓋及刪除", async () => {
  await save([h]);
  await save([{ ...h, qty: "33" }]);
  const next = { ...h, id: "next", qty: "66" };
  await save([next]);
  expect(await db.holdings.toArray()).toEqual([next]);
  await remove(next);
  expect(await db.holdings.count()).toBe(0);
});
it("交易去重與整批回滾", async () => {
  await save([buy]);
  await expect(save([h, { ...buy, id: "copy", cost: "8.0" }])).rejects.toThrow(
    /重複/,
  );
  expect(await db.holdings.count()).toBe(0);
  expect(await db.transactions.count()).toBe(1);
});
it("完整備份、還原及錯誤格式防護", async () => {
  await save([h, buy], ["data:image/png;base64,YQ=="], [q]);
  const data = JSON.parse(JSON.stringify(await dump()));
  await reset();
  await restore(data);
  expect(await dump()).toEqual(data);
  await expect(
    restore({ ...data, holdings: [{ ...h, qty: "-3" }] }),
  ).rejects.toThrow();
  expect(await dump()).toEqual(data);
});
it("v1 遷移後保留紀錄", async () => {
  const old = new Dexie("migration");
  old.version(1).stores({ ...schema, transactions: "id" });
  await old.table("transactions").add({ ...buy, note: undefined });
  old.close();
  const next = new Database("migration");
  expect(await next.transactions.get("b")).toEqual(buy);
  await next.delete();
});
it("繁中交易 parser、缺少欄位保留空白", () => {
  const [e] = parse(
    "股票代號：2330\n名稱：台積電\n買進 股數 1,000\n成交價格 510.5\n2025/02/03 09:01:02\n手續費 15",
    "main",
  );
  expect(e).toMatchObject({
    side: "買入",
    qty: "1000",
    cost: "510.5",
    name: "台積電",
    time: "09:01:02",
    tax: "",
    broker: "",
  });
  expect(
    parse("代號 名稱 股數 成本\n0050 元大 11 10.5\n2330 台積電 1 150", "main"),
  ).toHaveLength(2);
});
it("服務錯誤及過期", async () => {
  vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
  await expect(market.fetch(["2330"])).rejects.toThrow("503");
  expect(stale(q)).toBe(true);
});
it("逾時中止", async () => {
  vi.stubGlobal(
    "fetch",
    (_: string, { signal }: RequestInit) =>
      new Promise((_, reject) =>
        signal?.addEventListener("abort", () => reject(signal.reason)),
      ),
  );
  await expect(
    request("https://example.invalid", undefined, 10),
  ).rejects.toMatchObject({ name: "TimeoutError" });
});
import { inventoryName } from "../src/inventory";
it("庫存名稱校正僅套用於指定版型與唯一名稱", () => {
  expect(inventoryName("R E E")).toEqual({ name: "大魯閣", s: "1432" });
  expect(inventoryName("主動復華示來\n50")).toEqual({
    name: "主動復華未來50",
    s: "00991A",
  });
  expect(inventoryName("示來")).toEqual({ name: "示來", s: "" });
  expect(inventoryName("FREE").s).toBe("");
  expect(parse("Symbol: REE\nShares: 5\nCost: 2", "main")[0].s).toBe("");
});
it("v2 升級後可儲存手動指數，原庫存不變", async () => {
  const old = new Dexie("levelMigration");
  old.version(2).stores(schema);
  await old.table("holdings").put(h);
  old.close();
  const next = new Database("levelMigration");
  await next.indexLevels.put({
    id: "TX",
    price: 123,
    at: new Date().toISOString(),
  });
  expect(await next.holdings.get(h.id)).toEqual(h);
  await next.delete();
});

import {
  combine,
  greedIndex,
  latest,
  readings,
  snapshotWindow,
  tallySnapshot,
} from "../src/breadth";

it("一般股快照只計有效成交，不把缺值、試撮或重複代號當成平盤", () => {
  const now = Date.parse("2025-07-15T10:00:05+08:00");
  const trade = {
    type: "EQUITY",
    symbol: "1101",
    tradeVolume: 2,
    change: 1,
    closePrice: 13,
  };
  const report = {
    date: "2025-07-15",
    market: "TSE",
    time: "100000",
    data: [
      trade,
      trade,
      { ...trade, symbol: "1102", change: 0, lastUpdated: (now - 5000) * 1000 },
      { ...trade, symbol: "1103", change: -0.1 },
      { ...trade, symbol: "1104", change: null },
      { ...trade, symbol: "1105", tradeVolume: 0 },
      { ...trade, symbol: "1106", isTrial: true },
      { ...trade, symbol: "1107", type: "INDEX" },
      { ...trade, symbol: "1108", lastUpdated: (now - 86400000) * 1000 },
      { ...trade, symbol: "1109", lastUpdated: (now + 120000) * 1000 },
      { ...trade, symbol: "1110", tradeVolume: Infinity },
      { ...trade, symbol: "1111", closePrice: Infinity },
      { ...trade, symbol: "0050" },
      { ...trade, symbol: "1101A" },
      null,
    ],
  };
  expect(tallySnapshot(report, "TSE", now)).toEqual({
    date: report.date,
    at: now - 5000,
    up: 1,
    flat: 1,
    down: 1,
  });
  expect(tallySnapshot(report, "OTC", now)).toBeUndefined();
  for (const invalid of [
    { time: "085959" },
    { date: "2025-07-14" },
    { time: "100200" },
    { time: "096060" },
    { data: [] },
  ]) {
    expect(
      tallySnapshot({ ...report, ...invalid }, "TSE", now),
    ).toBeUndefined();
  }
});
it("漲跌合計拒絕跨日、跨來源及相差超過十秒的快照，官方盤後優先", () => {
  const day = { date: "2025-07-15", up: 3, flat: 2, down: 5 };
  const previous = { ...day, date: "2025-07-14" };
  const a = { ...day, at: Date.parse("2025-07-15T10:00:00+08:00") };
  const b = { ...day, at: a.at + 10000, up: 8, flat: 0, down: 2 };
  expect(combine(day, previous)).toBeUndefined();
  expect(combine(day, a)).toBeUndefined();
  expect(combine(a, { ...b, at: b.at + 1 })).toBeUndefined();
  const all = combine(a, b)!;
  expect(all).toMatchObject({ up: 11, flat: 2, down: 7, at: a.at });
  expect(greedIndex(all)).toBe(60);
  expect(latest(b, a)).toBe(b);
  expect(latest(previous, a)).toBe(a);
  expect(latest(a, day)).toBe(day);
  expect(
    readings({ breadth: day, otcBreadth: day }, { all }).all,
  ).toMatchObject({ up: 6, flat: 4, down: 10 });
});
it("快照限台北平日開盤至盤後收集時段", () => {
  const open = (date: string) => snapshotWindow(Date.parse(date + "+08:00"));
  expect(open("2025-07-15T08:59:59")).toBe(false);
  expect(open("2025-07-15T09:00:00")).toBe(true);
  expect(open("2025-07-15T13:30:10")).toBe(true);
  expect(open("2025-07-15T14:00:00")).toBe(false);
  expect(open("2025-07-19T10:00:00")).toBe(false);
});

it("v4 升級保留庫存，新增的行情設定預設空白", async () => {
  const old = new Dexie("feedMigration");
  old.version(4).stores({ ...schema, indexLevels: "id", indexCache: "id" });
  await old.table("holdings").put(h);
  old.close();
  const next = new Database("feedMigration");
  expect(await next.holdings.get(h.id)).toEqual(h);
  expect(await next.feeds.count()).toBe(0);
  await next.delete();
});
it("JSON 還原內網網址與開關，舊備份不變更設定，無效網址不會清空帳本", async () => {
  const config = {
    id: "quotes" as const,
    url: "https://quotes.example.org/api/quotes",
    enabled: true,
  };
  await db.feeds.put(config);
  const backup = await dump();
  expect(backup.feeds).toEqual([config]);
  await db.feeds.clear();
  await restore(backup);
  expect(await db.feeds.get("quotes")).toEqual(config);
  await restore({ ...backup, version: 4, feeds: undefined });
  expect(await db.feeds.get("quotes")).toEqual(config);
  for (const url of [
    "javascript:alert(1)",
    "https://user:pass@host.local/api",
    "https://example.com/?key=bad",
  ]) {
    await expect(
      restore({ ...backup, feeds: [{ ...config, url }] }),
    ).rejects.toThrow();
    expect(await dump()).toEqual(backup);
  }
});
