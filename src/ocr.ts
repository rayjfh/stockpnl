import { inventory } from "./inventory";
import { isTaiwan, blank, type Entry } from "./model";
export interface Parser {
  accept(text: string): boolean;
  parse(text: string, p: string): Entry[];
}
const table: Parser = {
  accept: (t) => /代號.*股數.*成本|symbol.*shares.*cost/i.test(t),
  parse(t, p) {
    return t.split("\n").flatMap((line) => {
      const m = line
        .trim()
        .match(/^([A-Z]{1,6}|\d{4,6}[A-Z]?)\s+(.+?)\s+([\d.]+)\s+([\d.]+)$/);
      return m
        ? [{ ...blank(p), s: m[1], name: m[2], qty: m[3], cost: m[4] }]
        : [];
    });
  },
};
const generic: Parser = {
  accept: () => true,
  parse(t, p) {
    const get = (label: string, pattern = "[+-]?[\\d.]+") =>
      t.match(
        new RegExp("(?:" + label + ")[ \\t:：$]*(" + pattern + ")", "i"),
      )?.[1] || "";
    const side = /買入|買進|BUY/i.test(t)
      ? "買入"
      : /賣出|SELL/i.test(t)
        ? "賣出"
        : "持股";
    const date = t.match(/\b(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    return [
      {
        ...blank(p),
        s: (
          get("股票代號|代號|Symbol|Ticker", "[A-Z0-9.-]+") ||
          t.match(/\b\d{4,6}[A-Z]?\b(?![/-])/)?.[0] ||
          ""
        ).toUpperCase(),
        name: get("名稱|Name", "[^\\n]+"),
        qty: get("股數|數量|Shares|Qty"),
        side,
        cost: get(
          side === "持股" ? "平均成本|均價|成本|Cost" : "成交價(?:格)?|Price",
        ),
        fee: get("手續費|Fee"),
        tax: get("交易稅|Tax"),
        broker: get("未實現損益|Unrealized"),
        date: date
          ? [date[1], date[2].padStart(2, "0"), date[3].padStart(2, "0")].join(
              "-",
            )
          : "",
        time: t.match(/\d\d:\d\d(:\d\d)?/)?.[0] || "",
      },
    ];
  },
};
export const parsers = [table, generic];
export function parse(raw: string, p: string) {
  const t = raw
    .replace(/,/g, "")
    .replace(/(?<=[\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g, "");
  for (const parser of parsers)
    if (parser.accept(t)) {
      const rows = parser.parse(t, p);
      if (rows.length)
        return rows.map((e) => (isTaiwan(e.s) ? e : { ...e, s: "" }));
    }
  return [blank(p)];
}
export function encode(file: File) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}
export async function read(
  files: File[],
  p: string,
  status: (s: string) => void,
) {
  if (
    !files.length ||
    files.some(
      (f) => !/^image\/(jpeg|png|webp)$/.test(f.type) || f.size > 16000000,
    )
  )
    throw Error("請選擇小於 16 MB 的 JPG、PNG 或 WebP");
  const path = new URL(import.meta.env.BASE_URL + "ocr/", location.href).href;
  const { createWorker, PSM } = await import("tesseract.js");
  const worker = await createWorker(["eng", "chi_tra"], 1, {
    workerPath: path + "worker.min.js",
    corePath: path + "core.js",
    langPath: path,
    workerBlobURL: false,
    cacheMethod: "none",
  });
  const prices: Record<string, string> = {};
  const rows: Entry[] = [],
    texts: string[] = [],
    uncertain: string[] = [];
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
    for (const [i, file] of files.entries()) {
      status("辨識中 " + (i + 1) + " / " + files.length);
      const bmp = await createImageBitmap(file);
      const c = document.createElement("canvas"),
        ctx = c.getContext("2d")!,
        scale = Math.min(2, 3200 / Math.max(bmp.width, bmp.height));
      c.width = bmp.width * scale;
      c.height = bmp.height * scale;
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
      const found = await inventory(c, worker, p);
      if (found) {
        rows.push(...found.rows);
        found.rows.forEach((e, i) => {
          if (e.name !== found.labels[i]) {
            uncertain.push(e.name);
            texts.push(
              "名稱修正，請核對：" +
                found.labels[i] +
                " → " +
                e.name +
                "（" +
                e.s +
                "）",
            );
          }
        });
        Object.assign(prices, found.prices);
        texts.push(
          "雙行庫存 · 代號由名稱比對，請核對市價、股數及均價。" +
            found.rows
              .map((e) =>
                [e.name, found.prices[e.id], e.qty, e.cost, e.broker].join(
                  " / ",
                ),
              )
              .join("\n"),
        );
        continue;
      }
      const img = ctx.getImageData(0, 0, c.width, c.height),
        buf = img.data;
      let l = c.width,
        r = 0,
        top = c.height,
        b = 0;
      const dark = buf[0] < 100;
      for (let j = 0; j < buf.length; j += 4) {
        const y = buf[j] * 0.299 + buf[j + 1] * 0.587 + buf[j + 2] * 0.114;
        buf[j] =
          buf[j + 1] =
          buf[j + 2] =
            128 + ((dark ? 255 - y : y) - 128) * 1.55;
        if (buf[j] < 160) {
          const x = (j / 4) % c.width,
            h = Math.floor(j / 4 / c.width);
          l = Math.min(x, l);
          r = Math.max(x, r);
          top = Math.min(top, h);
          b = Math.max(b, h);
        }
      }
      if (r <= l || b <= top) throw Error("找不到文字");
      c.width = r - l + 49;
      c.height = b - top + 49;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.putImageData(img, 24 - l, 24 - top, l, top, r - l + 1, b - top + 1);
      const { data } = await worker.recognize(c, {}, { text: true, tsv: true });
      for (const word of data.tsv?.split("\n") || []) {
        const cols = word.split("\t");
        if (cols[0] === "5" && Number(cols[10]) < 85 && cols[11]?.trim())
          uncertain.push(cols[11].trim());
      }
      texts.push(Math.round(data.confidence) + "% · " + data.text);
      rows.push(...parse(data.text, p));
    }
    return { rows, texts, uncertain, prices };
  } finally {
    await worker.terminate();
  }
}
