import { z } from "zod";
import { quote } from "./model";
import { request } from "./market";
import { feed } from "./feed";
const schema = z.object({
  price: z.number().positive(),
  prev: z.number().positive().nullable(),
  at: z.number().positive(),
  source: z.string(),
  delay: z.string(),
  points: z.array(z.number().positive()).default([]),
});
export type Rows = Record<string, z.infer<typeof schema>>;
export async function readQuotes(symbols: string[], linked: boolean) {
  const rows: Rows = {};
  const put = (s: string, value: unknown) => {
    const q = schema.safeParse(value).data;
    if (q && q.at <= Date.now() + 60000 && q.at > (rows[s]?.at ?? 0))
      rows[s] = q;
  };
  const stocks = symbols.filter((s) => /^\d/.test(s));
  const indices: Record<string, string> = {
    t00: "TAIEX",
    TXF: "TX",
    "^SOX": "SOX",
  };
  let failed = false;
  await Promise.all([
    linked
      ? feed("quotes?symbols=" + encodeURIComponent(symbols.join(",")))
          .then((data) => symbols.forEach((s) => put(s, data[s])))
          .catch(() => {
            failed = true;
          })
      : null,
    stocks.length
      ? request(import.meta.env.BASE_URL + "tw.json")
          .then((data: unknown[]) =>
            data.flatMap((item) => {
              const row = quote.safeParse(item).data;
              return row && stocks.includes(row.s) ? [row] : [];
            }),
          )
          .then((data) =>
            data.forEach((q) =>
              put(q.s, {
                ...q,
                at: Date.parse(q.at),
                price: +q.price,
                prev: q.prev && +q.prev > 0 ? +q.prev : null,
              }),
            ),
          )
          .catch(() => {})
      : null,
    symbols.some((s) => indices[s])
      ? request(import.meta.env.BASE_URL + "market-session.json")
          .then((data) => {
            for (const s of symbols) {
              const q = data[indices[s]];
              if (q) put(s, { ...q, prev: q.price - q.change });
            }
          })
          .catch(() => {})
      : null,
  ]);
  return { rows, failed };
}
