import Decimal from "decimal.js";
import { z } from "zod";
Decimal.set({ precision: 48 });
export const D = (s: Decimal.Value) => new Decimal(s);
const id = z.string().min(1).max(64),
  num = z.string().regex(/^\d{1,15}(\.\d{1,10})?$/),
  signed = z.string().regex(/^-?\d+(\.\d+)?$/);
const legacySymbol = z
  .string()
  .regex(/^(?:\d{4,6}[A-Z]{0,2}|[A-Z]{1,6}([.-][A-Z])?)$/);
export const day = (date = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Taipei",
  }).format(date);
export const symbol = z.string().regex(/^\d{4,6}[A-Z]{0,2}$/);
export const isTaiwan = (s: string) => symbol.safeParse(s).success;
export const backupEntry = z
  .object({
    id,
    p: id,
    s: legacySymbol,
    name: z.string().max(64),
    qty: num,
    cost: num,
    side: z.enum(["持股", "買入", "賣出"]),
    date: z.iso.date().or(z.literal("")),
    time: z.string().regex(/^$|^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/),
    fee: num.or(z.literal("")),
    tax: num.or(z.literal("")),
    broker: signed.or(z.literal("")),
    note: z.string().max(150),
  })
  .strict()
  .refine(
    (e) =>
      (!e.date || e.date <= day()) &&
      (!isTaiwan(e.s) || D(e.qty).isInteger()) &&
      (e.side === "持股" || (e.date && D(e.qty).gt(0) && D(e.cost).gt(0))),
    "請確認交易日期、價格、數量（台股限整股數）",
  );
export const entry = backupEntry.refine((e) => isTaiwan(e.s), "僅支援台股代號");
export type Entry = z.infer<typeof entry>;
export const blank = (p: string): Entry => ({
  id: crypto.randomUUID(),
  p,
  s: "",
  name: "",
  qty: "",
  cost: "",
  side: "持股",
  date: "",
  time: "",
  fee: "",
  tax: "",
  broker: "",
  note: "",
});
export const backupQuote = z
  .object({
    s: legacySymbol,
    price: num.refine((x) => +x > 0),
    prev: num.optional(),
    open: num.optional(),
    high: num.optional(),
    low: num.optional(),
    at: z.iso.datetime(),
    source: id,
    delay: id,
    state: id,
  })
  .strict();
export const quote = backupQuote.refine((q) => isTaiwan(q.s));
export type Quote = z.infer<typeof quote>;
export const snap = z
  .object({
    id,
    p: id,
    c: z.boolean(),
    date: z.iso.date(),
    at: z.number().int().nonnegative(),
    value: signed,
    total: signed,
    today: signed.optional(),
  })
  .strict();
export const portfolio = z.object({ id, name: id }).strict();
export const history = z
  .object({ id, p: id, at: z.number(), count: z.number().int().positive() })
  .strict();
export const screen = z
  .object({
    id,
    p: id,
    data: z
      .string()
      .regex(/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/]+=*$/)
      .max(23000000),
  })
  .strict();
export function position(a: Entry[], q?: Quote, date = day()) {
  const h = a.find((e) => e.side === "持股");
  let qty = D(h?.qty || 0),
    avg = D(h?.cost || 0),
    real = D(0),
    cash = D(0),
    before = qty,
    invest = avg.mul(qty),
    estimate = !h || !h.date || h.date >= date;
  const adjust = !!h?.note;
  const trades = a
    .filter(
      (e) =>
        e.side !== "持股" &&
        (!h?.date || e.date + e.time > h.date + (h.time || "23:59:59")) &&
        e.date <= date,
    )
    .sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
  for (const t of trades) {
    const n = D(t.qty),
      gross = n.mul(t.cost),
      fees = D(t.fee || 0).add(t.tax || 0),
      buy = t.side === "買入",
      net = (buy ? gross.neg() : gross).sub(fees);
    if (!t.tax || !t.fee || !t.time) estimate = true;
    if (buy) {
      invest = invest.sub(net);
      avg = avg.mul(qty).sub(net).div(qty.add(n));
      qty = qty.add(n);
    } else {
      if (n.gt(qty))
        throw Error(t.s + " 賣出超過庫存，請補期初持股或確認快照日期");
      real = real.add(net.sub(n.mul(avg)));
      qty = qty.sub(n);
    }
    if (t.date === date) cash = cash.add(net);
    else before = qty;
  }
  const price = q ? D(q.price) : undefined,
    value = qty.isZero() ? D(0) : price?.mul(qty),
    unreal = value?.sub(avg.mul(qty)),
    total = unreal?.add(real);
  const prev = q?.prev
    ? before.mul(q.prev)
    : before.isZero()
      ? D(0)
      : undefined;
  const today = value && prev ? value.sub(prev).add(cash) : undefined;
  if (q && !q.prev) estimate = true;
  if (q && day(new Date(q.at)) !== date) estimate = true;
  return {
    s: a[0].s,
    name: h?.name || a.find((e) => e.name)?.name || a[0].s,
    h,
    q,
    avg,
    qty,
    value,
    prev,
    today,
    unreal,
    total,
    real,
    invest,
    estimate,
    adjust,
  };
}
export function positions(entries: Entry[], quotes: Quote[], date?: string) {
  return [...new Set(entries.map((e) => e.s))].map((s) =>
    position(
      entries.filter((e) => e.s === s),
      quotes.find((q) => q.s === s),
      date,
    ),
  );
}
export type Row = ReturnType<typeof position>;
export function sum(
  rows: Row[],
  k: "value" | "today" | "total" | "prev" | "invest" | "real" | "unreal",
) {
  return rows.length && rows.every((r) => r[k])
    ? rows.reduce((v, r) => v.add(r[k]!), D(0))
    : undefined;
}
export const rate = (a?: Decimal, b?: Decimal) =>
  a && b && !b.isZero() ? a.div(b).mul(100) : undefined;
