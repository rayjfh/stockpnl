export function localFuture(row, now = Date.now()) {
  if (
    !row ||
    !Number.isSafeInteger(row.time) ||
    !Number.isFinite(row.price) ||
    row.price <= 0 ||
    !Number.isFinite(row.prev) ||
    row.prev <= 0
  )
    return;
  const at = row.time * 1000;
  if (at > now + 10000 || now - at > 300000) return;
  const change = row.price - row.prev;
  return {
    name: "台指期 " + (typeof row.contract === "string" ? row.contract : ""),
    source: "內網 TXF",
    price: row.price,
    change,
    percent: (change / row.prev) * 100,
    at,
    delay: "內網快照 · 延遲未定",
  };
}

function taipeiTime(value) {
  if (Number.isSafeInteger(value)) return value;
  const parts =
    typeof value === "string" &&
    /^(\d{4})(\d{2})(\d{2}) (\d\d:\d\d:\d\d)$/.exec(value);
  if (!parts) return NaN;
  const iso = parts[1] + "-" + parts[2] + "-" + parts[3] + "T" + parts[4];
  const at = Date.parse(iso + "+08:00");
  return Number.isFinite(at) &&
    new Date(at + 28800000).toISOString().slice(0, 19) === iso
    ? at / 1000
    : NaN;
}
export function stockRows(data) {
  const rows = [];
  for (const [s, row] of Object.entries(data)) {
    if (!/^[0-9]{4,6}[A-Z]{0,2}$/.test(s)) continue;
    const q = localFuture({ ...row, time: taipeiTime(row?.time) });
    if (q)
      rows.push({
        s,
        price: String(row.price),
        prev: String(row.prev),
        at: new Date(Number.isSafeInteger(row.tradeUs) && Math.floor(row.tradeUs / 1000000) === q.at / 1000 ? Math.floor(row.tradeUs / 1000) : q.at).toISOString(),
        ...Object.fromEntries(
          ["open", "high", "low"]
            .filter((k) => Number.isFinite(row[k]) && row[k] > 0)
            .map((k) => [k, String(row[k])]),
        ),
        source: "內網行情",
        state: "快照",
        delay: q.delay,
      });
  }
  return rows;
}
export function supplement(result, data) {
  for (const [id, key, name] of [
    ["TAIEX", "t00", "發行量加權股價指數"],
    ["SOX", "^SOX", "費半"],
  ]) {
    const row = data[key];
    const q = localFuture(
      id === "TAIEX" ? { ...row, time: taipeiTime(row?.time) } : row,
    );
    if (q) result[id] = { ...q, name, source: "內網行情" };
  }
  return result;
}

export function localVix(row, now = Date.now()) {
  if (
    !Number.isSafeInteger(row?.time) ||
    !Number.isFinite(row.price) ||
    row.price <= 0
  )
    return;
  const at = row.time * 1000;
  if (at > now + 10000 || now - at > 300000) return;
  const taipei = new Date(at + 28800000).toISOString();
  const start = Math.floor((row.time + 28800) / 86400) * 86400 - 28800;
  const history = samplesSince(row, start).map(([, price]) => price);
  return {
    price: row.price,
    at,
    date: taipei.slice(0, 10),
    time: taipei.slice(11, 19),
    history,
  };
}

function samplesSince(row, start) {
  const samples = new Map();
  if (Array.isArray(row.points)) {
    for (const point of row.points.slice(-10000)) {
      if (!Array.isArray(point)) continue;
      const [t, price] = point;
      if (
        Number.isSafeInteger(t) &&
        t >= start &&
        t < row.time &&
        Number.isFinite(price) &&
        price > 0
      )
        samples.set(t, price);
    }
  }
  samples.set(row.time, row.price);
  return [...samples].sort(([a], [b]) => a - b);
}

export function futureSeries(row, now = Date.now()) {
  const quote = localFuture(row, now);
  if (!quote) return;
  // Taipei overnight trading can continue past midnight.
  const midnight = Math.floor((row.time + 28800) / 86400) * 86400 - 28800;
  const start =
    row.marketStatus === "day"
      ? midnight + 31500
      : row.marketStatus === "night"
        ? midnight + 54000 - (row.time < midnight + 54000 ? 86400 : 0)
        : row.time - 50400;
  return { at: quote.at, price: quote.price, points: samplesSince(row, start) };
}
