import { readFile, writeFile } from "node:fs/promises";

const path = "public/market-overview.json";
const current = JSON.parse(await readFile(path, "utf8"));
const { vix } = JSON.parse(await readFile(process.argv[2], "utf8"));
if (!current.vix && /^\d{4}-\d{2}-\d{2}$/.test(vix?.date) &&
  Array.isArray(vix.history) && vix.price > 0 &&
  vix.history.at(-1) === vix.price &&
  vix.history.every(value => Number.isFinite(value) && value > 0)) {
  current.vix = { ...vix, backup: true };
  await writeFile(path, JSON.stringify(current));
} else process.exitCode = 1;
