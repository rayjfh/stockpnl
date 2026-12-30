import { localFuture, localVix, stockRows, supplement } from "./feed.js";
export { localFuture };
import { indices, json } from "./worker.js";

async function readLocal(url, load) {
  try {
    const response = await load(url, {
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (response.ok) return (await response.json()) ?? {};
  } catch {
    /* Retain the original providers. */
  }
  return {};
}
export async function localStocks(url, load = fetch) {
  const data = await readLocal(url, load);
  return stockRows(data);
}
export async function localIndices(url, load = fetch, official = indices) {
  const data = await readLocal(url, load);
  const result = await official(
    {},
    (path, opts) => json(path, { ...opts, timeout: 1800 }),
    localFuture(data.TXF),
  );
  if (localFuture(data.TXF)) result.TXF = data.TXF;
  if (localVix(data.VIXTWN)) result.VIXTWN = data.VIXTWN;
  return supplement(result, data);
}
