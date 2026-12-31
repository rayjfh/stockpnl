import Dexie, { type Table } from "dexie";
import { z } from "zod";
import {
  D,
  entry,
  backupEntry,
  backupQuote,
  portfolio,
  history,
  snap,
  screen,
  quote,
  positions,
  type Entry,
  type Quote,
} from "./model";
export const schema = {
  portfolios: "id",
  holdings: "id,p,&[p+s]",
  transactions: "id,p",
  dailySnapshots: "id,p",
  priceCache: "s",
  importHistory: "id,p",
  screenshots: "id,p",
};
const indexLevel = z
  .object({
    id: z.string().min(1).max(180),
    price: z.number().positive().max(1e10),
    prev: z.number().positive().max(1e10).optional(),
    at: z.iso.datetime(),
  })
  .strict();
export const indexSnapshot = z.object({
  name: z.string(),
  source: z.string(),
  price: z.number().positive(),
  change: z.number(),
  percent: z.number(),
  at: z.number().positive(),
  delay: z.string(),
});
export type IndexSnapshot = z.infer<typeof indexSnapshot>;
const cachedIndex = indexSnapshot.extend({
  id: z.enum(["TAIEX", "TX", "SOX"]),
});
export const feedConfig = z
  .object({
    id: z.literal("quotes"),
    url: z
      .string()
      .max(512)
      .refine((value) => {
        try {
          const u = new URL(value);
          return (
            ["https:", "http:"].includes(u.protocol) &&
            !u.username &&
            !u.password &&
            !/[?#\\\s]/.test(value) &&
            /^https?:\/\//i.test(value)
          );
        } catch {
          return false;
        }
      }),
    enabled: z.boolean(),
  })
  .strict();
export class Database extends Dexie {
  feeds!: Table<z.infer<typeof feedConfig>, string>;
  indexCache!: Table<z.infer<typeof cachedIndex>, string>;
  indexLevels!: Table<z.infer<typeof indexLevel>, string>;
  portfolios!: Table<z.infer<typeof portfolio>, string>;
  holdings!: Table<Entry, string>;
  transactions!: Table<Entry, string>;
  dailySnapshots!: Table<z.infer<typeof snap>, string>;
  priceCache!: Table<Quote, string>;
  importHistory!: Table<z.infer<typeof history>, string>;
  screenshots!: Table<z.infer<typeof screen>, string>;
  constructor(name = "StockPnLTrialDB") {
    super(name);
    this.version(1).stores({ ...schema, transactions: "id" });
    this.version(2)
      .stores(schema)
      .upgrade((tx) =>
        tx
          .table("transactions")
          .toCollection()
          .modify((t) => {
            t.note ??= "";
          }),
      );
    this.version(3).stores({ indexLevels: "id" });
    this.version(4).stores({ indexCache: "id" });
    this.version(5).stores({ feeds: "id" });
  }
}
export const db = new Database();
export const initial = { id: "main", name: "我的投資組合" };
export async function init() {
  if (!(await db.portfolios.count())) await db.portfolios.put(initial);
  navigator.storage?.persist?.().catch(() => false);
}
function validate(a: Entry[]) {
  const seen = new Set<string>();
  for (const e of a) {
    const key = JSON.stringify([
      e.p,
      e.s,
      e.side,
      ...(e.side === "持股"
        ? []
        : [
            e.date,
            e.time.slice(0, 5) + (e.time.slice(5) || ":00"),
            D(e.qty).toString(),
            D(e.cost).toString(),
          ]),
    ]);
    if (seen.has(key)) throw Error("重複交易或持股，請檢查時間及股數");
    seen.add(key);
  }
  for (const p of new Set(a.map((e) => e.p)))
    positions(
      a.filter((e) => e.p === p),
      [],
    );
}
async function check() {
  validate([
    ...(await db.holdings.toArray()),
    ...(await db.transactions.toArray()),
  ]);
}
export async function save(
  rows: Entry[],
  images?: string[],
  prices: Quote[] = [],
) {
  if (!rows.length) throw Error("請加入資料");
  await db.transaction("rw", db.tables, async () => {
    const p = rows[0].p;
    if (!(await db.portfolios.get(p))) throw Error("找不到投資組合");
    for (const row of rows) {
      const e = entry.parse(row);
      if (e.p !== p) throw Error("組合不一致");
      if (e.side === "持股") {
        const old = await db.holdings.where({ p, s: e.s }).first();
        if (old) await db.holdings.delete(old.id);
        await db.holdings.put(e);
      } else await db.transactions.put(e);
    }
    await check();
    for (const q of prices) {
      if (
        q.source === "庫存截圖" &&
        ((await db.priceCache.get(q.s))?.at ?? "") > q.at
      )
        continue;
      await db.priceCache.put(quote.parse(q));
    }
    if (images) {
      const id = crypto.randomUUID();
      await db.importHistory.put({ id, p, at: Date.now(), count: rows.length });
      for (const data of images)
        await db.screenshots.put(
          screen.parse({ p, data, id: crypto.randomUUID() }),
        );
    }
  });
}
export async function remove(e: Entry) {
  await db.transaction("rw", [db.holdings, db.transactions], async () => {
    await (e.side === "持股" ? db.holdings : db.transactions).delete(e.id);
    await check();
  });
}
const backup = z
  .object({
    version: z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
    feeds: feedConfig.array().max(1).optional(),
    indexCache: cachedIndex.array().default([]),
    indexLevels: indexLevel.array().default([]),
    portfolios: portfolio.array().min(1),
    holdings: backupEntry.array(),
    transactions: backupEntry.array(),
    dailySnapshots: snap.array(),
    priceCache: backupQuote.array(),
    screenshots: screen.array(),
    importHistory: history.array(),
  })
  .strict();
export function dump() {
  return db.transaction("r", db.tables, async () =>
    Object.fromEntries([
      ["version", 5],
      ...(await Promise.all(
        db.tables.map(async (t) => [t.name, await t.toArray()]),
      )),
    ]),
  );
}
export async function restore(data: unknown) {
  const b = backup.parse(data),
    ids = new Set(b.portfolios.map((p) => p.id));
  if (
    b.holdings.some((e) => e.side !== "持股") ||
    b.transactions.some((e) => e.side === "持股")
  )
    throw Error("資料表錯誤");
  validate([...b.holdings, ...b.transactions]);
  await db.transaction("rw", db.tables, async () => {
    for (const t of db.tables) {
      if (t.name === "feeds" && !b.feeds) continue;
      const rows =
        b[
          t.name as keyof typeof schema | "indexLevels" | "indexCache" | "feeds"
        ] ?? [];
      for (const row of rows)
        if ("p" in row && !ids.has(row.p)) throw Error("組合遺失");
      await t.clear();
      await t.bulkAdd(rows);
    }
  });
}
export async function reset() {
  await db.transaction("rw", db.tables, async () => {
    for (const t of db.tables) await t.clear();
    await db.portfolios.put(initial);
  });
}
