import { Margin } from "./Margin";
import { useEffect, useState, type ReactNode } from "react";
import { z } from "zod";

const dated = z.object({ date: z.string() });
const quote = dated.extend({
  price: z.number(),
  change: z.number().nullable(),
  percent: z.number().nullable(),
});
const vixSchema = dated.extend({
  price: z.number().positive(),
  history: z.array(z.number().positive()),
  backup: z.boolean().optional(),
});
function cachedVix() {
  try {
    return vixSchema.safeParse(
      JSON.parse(localStorage.getItem("taifex-vix") ?? "null"),
    ).data;
  } catch {
    return undefined;
  }
}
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
  vix: vixSchema.optional().catch(undefined),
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

type Quote = z.infer<typeof quote> & { source?: string; delay?: string };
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
  const points = values.map((value, index) => {
    const x = 2 + (index * 116) / (values.length - 1);
    const y = span ? 29 - (26 * (value - min)) / span : 16;
    return x + "," + y;
  });
  const change = values[values.length - 1] - values[0];
  return (
    <svg
      className={"overview-history " + color(change)}
      viewBox="0 0 120 32"
      preserveAspectRatio="none"
      role="img"
      aria-label={`近 ${values.length} 日收盤，${values.join("、")}`}
    >
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Indicator({ value, label }: { value: number; label: string }) {
  const max = Math.max(100, Math.ceil(value / 50) * 50);
  return (
    <>
      <div
        className="indicator-scale"
        role="meter"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
      >
        <i style={{ left: (100 * value) / max + "%" }} />
      </div>
      <div className="indicator-ticks" aria-hidden="true">
        <span>0</span>
        <span>{max / 2}</span>
        <span>{max}</span>
      </div>
    </>
  );
}

export function MarketOverview({
  data,
  online,
  retry,
  taiex,
  day,
  night,
  sox,
  loading,
}: {
  data?: z.infer<typeof marketOverview>;
  online: boolean;
  retry: number;
  taiex?: Quote;
  day?: Quote;
  night?: Quote;
  sox?: Quote;
  loading: boolean;
}) {
  const [saved, setSaved] = useState(cachedVix);
  const fresh = data?.vix;
  useEffect(() => {
    if (!fresh || fresh.date < (saved?.date ?? "")) return;
    setSaved(fresh);
    try {
      localStorage.setItem("taifex-vix", JSON.stringify(fresh));
    } catch {
      /* Memory copy remains available. */
    }
  }, [fresh, saved?.date]);
  const vix =
    saved && saved.date > (fresh?.date ?? "")
      ? { ...saved, backup: true }
      : fresh;
  const { breadth, funds, otc, taiexHistory } = data ?? {};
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
  const indices: {
    label: string;
    path: string;
    quote?: Quote;
    history: number[];
  }[] = [
    {
      label: "加權指數",
      path: "index/0000",
      quote: taiex,
      history: taiexHistory?.map(({ price }) => price) ?? [],
    },

    { label: "櫃買指數", quote: otc, history: [], path: "index/two" },
    { label: "費半", quote: sox, history: [], path: "global/sox" },
    { label: "台指期日盤", quote: day, history: [], path: "futures/wtx%26" },
    { label: "台指期夜盤", quote: night, history: [], path: "futures/wtxp%26" },
  ];
  return (
    <section className="market-overview" aria-label="台股市場概覽">
      <h2>台股市場概覽</h2>
      <div className="overview-quotes market-five">
        {indices.map(({ label, quote, history, path }) => (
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
                <small className="quote-source">
                  {quote.source ?? "櫃買中心"} · {quote.delay ?? "收盤"}
                </small>
              </>
            ) : (
              missing
            )}
            <a
              className="want-link"
              aria-label={label + " 玩股網"}
              href={"https://www.wantgoo.com/" + path}
              rel="noopener noreferrer"
              target="_blank"
            >
              玩股網 ↗
            </a>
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
        <Tile title="貪婪指數" date={breadth?.date}>
          {sentiment !== null ? (
            <>
              <div className="indicator-value">
                <strong>{sentiment}</strong>
                <small>/100</small>
                <b
                  className={
                    sentiment >= 60 ? "up" : sentiment <= 40 ? "down" : ""
                  }
                >
                  {sentiment >= 60 ? "貪婪" : sentiment <= 40 ? "恐懼" : "中性"}
                </b>
              </div>
              <Indicator label="貪婪指數（上市漲跌廣度）" value={sentiment} />
            </>
          ) : (
            missing
          )}
        </Tile>
        <Tile title="台指 VIX" date={vix?.date}>
          {vix ? (
            <>
              <div className="indicator-value">
                <strong>{vix.price.toFixed(2)}</strong>
              </div>
              <Indicator label="台指 VIX" value={vix.price} />
              <History values={vix.history} />
            </>
          ) : (
            missing
          )}
          <a
            aria-label="期交所台指 VIX 收盤資料"
            className="vix-link"
            href="https://www.taifex.com.tw/cht/7/vixDaily3MNew"
            target="_blank"
            rel="noopener noreferrer"
          >
            {vix?.backup ? "備援收盤" : "期交所"} ↗
          </a>
          <a
            className="want-link"
            aria-label="台指 VIX 玩股網"
            href="https://www.wantgoo.com/index/vixtwn"
            target="_blank"
            rel="noopener noreferrer"
          >
            玩股網 ↗
          </a>
        </Tile>
      </div>
      <Tile title="上市三大法人" date={funds?.date}>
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
