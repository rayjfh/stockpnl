import { PSM, type Worker } from "tesseract.js";
import names from "./names.json";
import { blank } from "./model";
const clean = (v: string) =>
  v.normalize("NFKC").replace(/\s/g, "").replaceAll("臺", "台");
export function lookup(name: string) {
  const matches = Object.entries(names).filter(
    ([, n]) => clean(n) === clean(name),
  );
  return matches.length === 1 ? matches[0][0] : "";
}
// Only apply visual substitutions inside a detected Taiwanese inventory grid.
// Never rewrite an American ticker entered in another form.
export function inventoryName(raw: string) {
  const text = clean(raw);
  const candidate = /^REE$/i.test(text)
    ? "大魯閣"
    : text.replaceAll("示來", "未來");
  const s = lookup(candidate);
  return { name: s ? candidate : text, s };
}
// Dark inventory view. Detect the blue header, then measure horizontal text bands
// in the price column. Pair each price with the cost directly beneath it.
export async function inventory(
  c: HTMLCanvasElement,
  worker: Worker,
  p: string,
) {
  const w = c.width,
    h = c.height;
  if (h < w * 1.45) return;
  const src = c.getContext("2d")!.getImageData(0, 0, w, h).data;
  let header = 0;
  for (let y = Math.floor(0.25 * w); y < Math.min(w, h); y++) {
    let blue = 0;
    for (let x = 0; x < w; x += 5) {
      const j = (y * w + x) * 4;
      if (src[j] < 55 && src[j + 2] - src[j] > 20 && src[j + 2] < 105) blue++;
    }
    if (blue > w * 0.14) header = y;
  }
  if (!header) return;
  const bands: number[] = [];
  let start = 0;
  for (let y = header + 1; y < h; y++) {
    let count = 0;
    for (let x = Math.floor(0.32 * w); x < 0.475 * w; x++)
      if (src[(y * w + x) * 4 + 1] > 150) count++;
    if (count > w * 0.005) {
      if (!start) start = y;
    } else if (start) {
      if (y - start > w * 0.018 && y - start < w * 0.06)
        bands.push((start + y) / 2);
      start = 0;
    }
  }
  const centers = bands.filter(
    (y, i) =>
      y < header + w * 1.5 &&
      y > header + w * 0.025 &&
      bands[i + 1] - y > w * 0.06 &&
      bands[i + 1] - y < w * 0.092,
  );
  if (!centers.length || centers[0] - header > w * 0.11) return;
  async function cell(left: number, right: number, y: number, height: number) {
    const d = document.createElement("canvas"),
      scale = 1450 / w;
    d.width = Math.ceil((right - left) * 1450) + 40;
    d.height = Math.ceil(height * 1450) + 40;
    const a = d.getContext("2d")!;
    a.fillStyle = "white";
    a.fillRect(0, 0, d.width, d.height);
    a.drawImage(
      c,
      left * w,
      y - (height * w) / 2,
      (right - left) * w,
      height * w,
      20,
      20,
      (right - left) * w * scale,
      height * w * scale,
    );
    const im = a.getImageData(20, 20, d.width - 40, d.height - 40);
    for (let i = 0; i < im.data.length; i += 4)
      im.data[i] =
        im.data[i + 1] =
        im.data[i + 2] =
          255 - (Math.max(im.data[i], im.data[i + 1]) - 65) * 2;
    a.putImageData(im, 20, 20);
    return clean((await worker.recognize(d)).data.text);
  }
  const rows = [],
    prices: Record<string, string> = {};
  try {
    const labels = [];
    for (const y of centers) labels.push(await cell(0.043, 0.315, y, 0.081));
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_LINE,
      tessedit_char_whitelist: "0123456789.,-",
    });
    for (const [i, y] of centers.entries()) {
      const num = async (l: number, r: number, cy: number, pattern: RegExp) => {
        const s = (await cell(l, r, cy, 0.064)).replaceAll(",", "");
        return pattern.test(s) ? s : "";
      };
      const e = { ...blank(p), ...inventoryName(labels[i]) };
      const money = /^\d+\.\d{2,4}$/;
      prices[e.id] = await num(0.308, 0.482, y, money);
      e.cost = await num(0.308, 0.482, bands[bands.indexOf(y) + 1], money);
      e.qty = await num(0.495, 0.71, y, /^\d+$/);
      e.broker = await num(0.716, 0.933, y, /^-?\d+$/);
      rows.push(e);
    }
    return { rows, prices, labels };
  } finally {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      tessedit_char_whitelist: "",
    });
  }
}
