import { z } from "zod";
import { day } from "./model";

export const markets = { all: "合計", TSE: "上市", OTC: "上櫃" } as const;
export type Scope = keyof typeof markets;
export type Market = Exclude<Scope, "all">;

const count = z.number().int().nonnegative();
const closing = z
  .object({
    date: z.iso.date(),
    up: count,
    flat: count,
    down: count,
  })
  .refine((row) => row.date <= day() && row.up + row.flat + row.down > 0);

export const closingReports = z.object({
  breadth: closing.optional().catch(undefined),
  otcBreadth: closing.optional().catch(undefined),
});
export type Reports = z.infer<typeof closingReports>;
export type Breadth = z.infer<typeof closing> & { at?: number };
export type Readings = Partial<Record<Scope, Breadth>>;

export function combine(listed?: Breadth, otc?: Breadth): Breadth | undefined {
  if (!listed || !otc || listed.date !== otc.date) return;
  // Pair only two closing reports or two near-simultaneous snapshots.
  if ((listed.at === undefined) !== (otc.at === undefined)) return;
  let at: number | undefined;
  if (listed.at !== undefined && otc.at !== undefined) {
    if (Math.abs(listed.at - otc.at) > 10000) return;
    at = Math.min(listed.at, otc.at);
  }
  return {
    date: listed.date,
    up: listed.up + otc.up,
    flat: listed.flat + otc.flat,
    down: listed.down + otc.down,
    at,
  };
}

export function latest(a?: Breadth, b?: Breadth) {
  if (!a || !b) return b ?? a;
  if (a.date !== b.date) return a.date > b.date ? a : b;
  // A published close supersedes any estimate from that session.
  return (a.at ?? Infinity) > (b.at ?? Infinity) ? a : b;
}

export function readings(daily: Reports, live: Readings): Readings {
  return {
    TSE: latest(daily.breadth, live.TSE),
    OTC: latest(daily.otcBreadth, live.OTC),
    all: latest(combine(daily.breadth, daily.otcBreadth), live.all),
  };
}

export function greedIndex(row: Breadth) {
  return Math.round(
    (100 * (row.up + row.flat / 2)) / (row.up + row.flat + row.down),
  );
}

export function snapshotWindow(now: number) {
  const local = new Date(now + 8 * 3600000);
  const weekday = local.getUTCDay();
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  // Allow a final collection after the closing auction.
  return weekday >= 1 && weekday <= 5 && minutes >= 540 && minutes < 840;
}

const snapshot = z.object({
  market: z.enum(["TSE", "OTC"]),
  date: z.iso.date(),
  time: z.string().regex(/^\d{6}$/),
  data: z.array(z.unknown()),
});

export function tallySnapshot(
  raw: unknown,
  market: Market,
  now: number,
): Breadth | undefined {
  const report = snapshot.safeParse(raw);
  if (!report.success) return;
  const { date, time, data } = report.data;
  if (
    report.data.market !== market ||
    date !== day(new Date(now)) ||
    time < "090000" ||
    time > "140000"
  )
    return;
  const at = Date.parse(
    date + "T" + time.replace(/(..)(..)(..)/, "$1:$2:$3") + "+08:00",
  );
  if (!Number.isFinite(at) || at > now + 60000) return;

  const start = Date.parse(date + "T09:00:00+08:00");
  const seen = new Set<string>();
  const counts = { date, at, up: 0, flat: 0, down: 0 };
  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const { symbol, change, tradeVolume, closePrice, lastUpdated } = row;
    if (
      typeof symbol !== "string" ||
      !/^[1-9]\d{3}$/.test(symbol) ||
      seen.has(symbol) ||
      row.isTrial ||
      (row.type && row.type !== "EQUITY") ||
      typeof tradeVolume !== "number" ||
      !Number.isFinite(tradeVolume) ||
      tradeVolume <= 0 ||
      typeof closePrice !== "number" ||
      !Number.isFinite(closePrice) ||
      closePrice <= 0 ||
      (lastUpdated !== undefined &&
        (typeof lastUpdated !== "number" ||
          !Number.isFinite(lastUpdated) ||
          lastUpdated / 1000 < start ||
          lastUpdated / 1000 > now + 60000)) ||
      typeof change !== "number" ||
      !Number.isFinite(change)
    )
      continue;
    seen.add(symbol);
    if (change > 0) counts.up++;
    else if (change < 0) counts.down++;
    else counts.flat++;
  }
  return seen.size ? counts : undefined;
}
