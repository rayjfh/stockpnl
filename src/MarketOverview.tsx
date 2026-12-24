import { Margin } from "./Margin";
import { type ReactNode } from "react";
import { z } from "zod";

const dated = z.object({ date: z.string() });
const quote = dated.extend({
  price: z.number(),
  change: z.number().nullable(),
  percent: z.number().nullable(),
});
export const marketOverview = z.object({
  margin: z.unknown().optional(),
  otc: quote.optional(),
  breadth: dated
    .extend({
      up: z.number().int().nonnegative(),
      flat: z.number().int().nonnegative(),
      down: z.number().int().nonnegative(),
    })
    .optional(),
  vix: dated
    .extend({ price: z.number(), history: z.array(z.number()) })
    .optional(),
  funds: dated
    .extend({
      foreign: z.number(),
      trust: z.number(),
      dealer: z.number(),
      total: z.number(),
      fiveDay: z.number().nullable(),
    })
    .optional(),
  taiexHistory: z.array(dated.extend({ price: z.number() })).optional(),
});

type Quote = z.infer<typeof quote>;
const number = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat("zh-TW", {
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});
const color = (n: number | null) =>
  n === null || n === 0 ? "" : n > 0 ? "up" : "down";
const billions = (n: number) => signed.format(n / 100_000_000) + " 億元";

function Tile({
  title,
  date,
  children,
}: {
  title: string;
  date?: string;
  children: ReactNode;
}) {
  return (
    <section className="card panel overview-tile">
      <div className="overview-tile-heading">
        <h3>{title}</h3>
        {date && <small>{date}</small>}
      </div>
      {children}
    </section>
  );
}

function History({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const span = Math.max(...values) - min;
  return (
    <>
      <div className="overview-history" aria-hidden="true">
        {values.map((value, index) => (
          <i
            key={index}
            style={{
              height: (span ? 20 + (80 * (value - min)) / span : 50) + "%",
            }}
          />
        ))}
      </div>
      <small>近 {values.length} 筆日收盤</small>
    </>
  );
}

export function MarketOverview({
  data,
  online,
  retry,
  taiex,
  futures,
  loading,
}: {
  data?: z.infer<typeof marketOverview>;
  online: boolean;
  retry: number;
  taiex?: Quote;
  futures?: Quote;
  loading: boolean;
}) {
  const { breadth, vix, funds, otc, taiexHistory } = data ?? {};
  const missing = (
    <p className="overview-muted">{loading ? "讀取市場資料…" : "暫無資料"}</p>
  );
  const total = breadth ? breadth.up + breadth.flat + breadth.down : 0;
  const counts = breadth
    ? [
        { label: "上漲", value: breadth.up, tone: "up" },
        { label: "平盤", value: breadth.flat, tone: "" },
        { label: "下跌", value: breadth.down, tone: "down" },
      ]
    : [];
  const sentiment =
    breadth && total
      ? Math.round((100 * (breadth.up + breadth.flat / 2)) / total)
      : null;
  const indices = [
    {
      label: "加權指數",
      quote: taiex,
      history: taiexHistory?.map(({ price }) => price) ?? [],
    },
    { label: "台指期近月", quote: futures, history: [] },
    { label: "櫃買指數", quote: otc, history: [] },
  ];
  return (
    <section className="market-overview" aria-label="台股市場概覽">
      <h2>台股市場概覽</h2>
      <p className="overview-muted">
        行情依各來源發布時間更新，漲跌家數與法人為上市市場盤後資料。
      </p>
      <div className="overview-quotes">
        {indices.map(({ label, quote, history }) => (
          <Tile key={label} title={label} date={quote?.date}>
            {quote ? (
              <>
                <strong className={color(quote.change)}>
                  {number.format(quote.price)}
                </strong>
                <p className={color(quote.change)}>
                  {quote.change === null ? "—" : signed.format(quote.change)}
                  {quote.percent !== null && (
                    <span>{signed.format(quote.percent)}%</span>
                  )}
                </p>
                <History values={history} />
              </>
            ) : (
              missing
            )}
          </Tile>
        ))}
      </div>
      <Tile title="上市股票漲跌家數" date={breadth?.date}>
        {breadth && total ? (
          <>
            <dl className="overview-values">
              {counts.map(({ label, value, tone }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className={tone}>{number.format(value)}</dd>
                </div>
              ))}
            </dl>
            <div className="overview-meter" aria-hidden="true">
              {counts.map(({ label, value, tone }) => (
                <i
                  className={tone}
                  key={label}
                  style={{ width: (100 * value) / total + "%" }}
                />
              ))}
            </div>
          </>
        ) : (
          missing
        )}
      </Tile>
      <div className="overview-pair">
        <Tile title="市場情緒" date={breadth?.date}>
          {sentiment !== null ? (
            <>
              <p>
                <strong>{sentiment}</strong> / 100 ·{" "}
                {sentiment >= 60 ? "偏多" : sentiment <= 40 ? "偏空" : "中性"}
              </p>
              <meter
                min={0}
                max={100}
                value={sentiment}
                aria-label="上市股票漲跌廣度"
              />
            </>
          ) : (
            missing
          )}
          <small>以漲跌家數計算，平盤給半分。</small>
        </Tile>
        <Tile title="台指 VIX" date={vix?.date}>
          {vix ? (
            <>
              <strong>{number.format(vix.price)}</strong>
              <History values={vix.history} />
            </>
          ) : (
            missing
          )}
          <small>期交所公布的未來 30 天預期波動率</small>
        </Tile>
      </div>
      <Tile title="三大法人資金動向" date={funds?.date}>
        {funds ? (
          <>
            <p>
              合計買賣超{" "}
              <strong className={color(funds.total)}>
                {billions(funds.total)}
              </strong>
            </p>
            {funds.fiveDay !== null && (
              <p>
                近五日合計{" "}
                <b className={color(funds.fiveDay)}>
                  {billions(funds.fiveDay)}
                </b>
              </p>
            )}
            <dl className="overview-values">
              {(
                [
                  ["外資", funds.foreign],
                  ["投信", funds.trust],
                  ["自營商", funds.dealer],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className={color(value)}>{billions(value)}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          missing
        )}
      </Tile>
      <Margin backup={data?.margin} online={online} retry={retry} />
    </section>
  );
}
