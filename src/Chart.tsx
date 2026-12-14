import { useEffect, useRef } from "react";
import {
  createChart,
  AreaSeries,
  ColorType,
  CrosshairMode,
  type UTCTimestamp,
} from "lightweight-charts";
export type Point = { at: number; value: number };
export function fakePoints(range: number, total: number, isUS: boolean) {
  const anchors = [
    0.06, 0.24, 0.18, 0.35, 0.29, 0.36, 0.19, 0.14, 0.24, 0.21, 0.35, 0.39,
    0.58, 0.52, 0.66, 0.61, 0.78, 0.72, 0.62, 0.67, 0.54, 0.61, 0.69, 0.67,
    0.83, 0.89, 0.81, 0.93, 0.88, 1,
  ];
  let seed = 23 + range;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  return Array.from({ length: 175 }, (_, i) => {
    const j = Math.floor(i / 6),
      f = (i % 6) / 6;
    const v =
      anchors[j] * (1 - f) +
      (anchors[j + 1] || 1) * f +
      (i === 174
        ? 0
        : rand() * 0.095 + Math.sin(i * (range + 1) * 0.8) * 0.022);
    return {
      at: range
        ? Date.UTC(2025, 11, 31) -
          ((174 - i) * [0, 7, 30, 90, 365][range] * 86400000) / 174
        : Date.UTC(2025, 11, 31, isUS ? 9 : 9, isUS ? 30 : 0) +
          (i * (isUS ? 390 : 270) * 60000) / 174,
      value: v * total,
    };
  });
}
export function Chart({
  points,
  range,
  dark,
}: {
  points: Point[];
  range: number;
  dark: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!points.length) return;
    const label = (s: number) =>
      new Date(s * 1000)
        .toISOString()
        .slice(range ? 5 : 11, range ? 10 : 16)
        .replace("-", "/");
    const chart = createChart(ref.current!, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: dark ? "#9aa8b7" : "#81909f",
        fontFamily: "Arial",
        fontSize: 12,
        attributionLogo: false,
      },
      localization: {
        timeFormatter: label,
        priceFormatter: (n: number) => Math.round(n).toLocaleString("en-US"),
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: dark ? "#354252" : "#e4e9ed", style: 2 },
      },
      crosshair: { mode: CrosshairMode.Magnet },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.12, bottom: 0.08 },
      },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: label,
        fixLeftEdge: true,
        fixRightEdge: true,
      },
      handleScale: false,
      handleScroll: false,
    });
    const s = chart.addSeries(AreaSeries, {
      lineColor: "#00aa83",
      lineWidth: 2,
      topColor: "rgba(0,190,143,.32)",
      bottomColor: "rgba(0,190,143,.01)",
      priceLineVisible: false,
      lastValueVisible: false,
      pointMarkersVisible: points.length === 1,
    });
    s.setData([
      ...new Map(
        points.map((x) => [
          Math.floor(x.at / 1000),
          { time: Math.floor(x.at / 1000) as UTCTimestamp, value: x.value },
        ]),
      ).values(),
    ]);
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [points, range, dark]);
  return (
    <div className="graph" ref={ref}>
      {!points.length && <p>尚無損益紀錄</p>}
    </div>
  );
}
export function Spark({ i, down }: { i: number; down: boolean }) {
  const color = down ? "#06a77e" : "#f04e58";
  let seed = i + 8;
  const anchors = [
    [24, 20, 22, 12, 15, 9, 11, 4],
    [22, 16, 19, 15, 7, 13, 8, 4],
    [6, 13, 10, 19, 14, 21, 18, 25],
    [23, 21, 14, 18, 8, 11, 4, 7],
    [6, 9, 16, 11, 14, 23, 19, 24],
  ][i % 5];
  const path = Array.from({ length: 43 }, (_, x) => {
    const j = Math.floor(x / 6),
      f = x / 6 - j;
    return (
      (x ? "L" : "M") +
      x * 2.4 +
      "," +
      (anchors[j] * (1 - f) +
        (anchors[j + 1] || 0) * f +
        ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 7)
    );
  }).join("");
  return (
    <svg width="102" height="34" viewBox="0 0 102 34">
      <defs>
        <linearGradient id={"g" + i} x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".22" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + "V34H0Z"} fill={"url(#g" + i + ")"} />
      <path d={path} stroke={color} strokeWidth="1.6" fill="none" />
    </svg>
  );
}
