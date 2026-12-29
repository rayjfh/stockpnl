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
        at: new Date(q.at).toISOString(),
        source: "內網備援",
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
    if (result[id]) continue;
    const row = data[key];
    const q = localFuture(
      id === "TAIEX" ? { ...row, time: taipeiTime(row?.time) } : row,
    );
    if (q) result[id] = { ...q, name, source: "內網備援" };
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
  const samples = new Map();
  if (Array.isArray(row.points)) {
    for (const point of row.points.slice(-2000)) {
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
  const history = [...samples.keys()]
    .sort((a, b) => a - b)
    .map((t) => samples.get(t));
  history.push(row.price);
  return {
    price: row.price,
    at,
    date: taipei.slice(0, 10),
    time: taipei.slice(11, 19),
    history,
  };
}
