// The first table row repeats the summary. Select by observation date.
export function observations(html) {
  const values = new Map();
  for (const [, date, raw] of html.matchAll(
    /<td[^>]*>(\d{4}-\d\d-\d\d):[^<]*<\/td>\s*<td[^>]*class="series-obs value">([\d.,]+)</g,
  )) {
    const value = Number(raw.replaceAll(",", ""));
    if (Number.isFinite(value) && value > 0) values.set(date, value);
  }
  const [date, previous] = [...values.keys()].sort().reverse();
  if (!previous) return null;
  return { date, price: values.get(date), prev: values.get(previous) };
}
