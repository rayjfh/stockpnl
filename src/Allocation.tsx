import { RollingNumber } from "./RollingNumber";
import { useEffect, useRef, useState } from "react";
import type { Row } from "./model";
import { sum } from "./model";

const colors = [
  "#00ac8b",
  "#5188ed",
  "#8b78e6",
  "#f0a94b",
  "#4fbfce",
  "#95a6ba",
];
export function Allocation({
  rows,
  total,
  profit,
  unit,
}: {
  rows: Row[];
  total: string;
  profit: string;
  unit: string;
}) {
  const [active, select] = useState(-1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const value = sum(rows, "value");
  const list = rows
    .filter((x) => x.value?.gt(0))
    .sort((a, b) => b.value!.cmp(a.value!));
  const slices = list
    .slice(0, list.length === 6 ? 6 : 5)
    .map((x) => ({ name: x.name, amount: Number(x.value) }));
  if (list.length > 6)
    slices.push({ name: "其他", amount: Number(sum(list.slice(5), "value")) });
  const weights = slices.map((s) => s.amount / Number(value));
  const current = slices[active];
  const available = !!value?.gt(0);
  useEffect(() => {
    const c = canvas.current;
    if (!c || !available) return;
    const scale = Math.min(3, window.devicePixelRatio || 1);
    c.width = c.height = 128 * scale;
    const ctx = c.getContext("2d")!;
    ctx.scale(scale, scale);
    let angle = -Math.PI / 2;
    weights.forEach((w, i) => {
      const end = angle + w * 2 * Math.PI;
      const gap = weights.length === 1 ? 0 : Math.min(0.026, w);
      ctx.beginPath();
      ctx.arc(64, 64, 52, angle + gap, end - gap);
      ctx.lineWidth = active === i ? 19 : 14;
      ctx.globalAlpha = current && active !== i ? 0.38 : 1;
      ctx.strokeStyle = colors[i];
      ctx.stroke();
      angle = end;
    });
  }, [active, available, current, weights]);
  if (!rows.length) return null;
  return (
    <section className="card allocation">
      <div className="valuation">
        <span>持股總市值 · {unit}</span>
        <strong>
          <RollingNumber>{total}</RollingNumber>
        </strong>
        <span>
          今日損益{" "}
          <b
            className={
              profit.startsWith("-")
                ? "down"
                : profit.startsWith("+")
                  ? "up"
                  : ""
            }
          >
            <RollingNumber>{profit}</RollingNumber>
          </b>
        </span>
      </div>
      {available ? (
        <>
          <div className="allocation-ring">
            <canvas
              ref={canvas}
              aria-hidden="true"
              onPointerDown={(e) => {
                const b = e.currentTarget.getBoundingClientRect(),
                  x = e.clientX - b.left - b.width / 2,
                  y = e.clientY - b.top - b.height / 2;
                if (Math.hypot(x, y) < b.width * 0.31) return select(-1);
                let n = (Math.atan2(y, x) / (2 * Math.PI) + 1.25) % 1;
                const index = weights.findIndex((w) => (n -= w) < 0);
                select(index === active ? -1 : index);
              }}
            />
            <div aria-live="polite">
              <b key={active}>
                {current
                  ? (weights[active] * 100).toFixed(1) + "%"
                  : list.length + " 檔"}
              </b>
              <small>{current?.name || "持股配置"}</small>
            </div>
          </div>
          <div className="weights">
            {slices.map((s, i) => (
              <button
                key={i}
                aria-pressed={active === i}
                onClick={() => select(i === active ? -1 : i)}
              >
                <i style={{ background: colors[i] }} />
                <span>{s.name}</span>
                <b>{(weights[i] * 100).toFixed(1)}%</b>
              </button>
            ))}
          </div>
        </>
      ) : (
        <p>市值資料完整後顯示持股配置</p>
      )}
    </section>
  );
}
