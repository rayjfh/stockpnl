import type { IndexSnapshot } from "../src/db";
import type { Quote } from "../src/model";
export function localFuture(
  row: unknown,
  now?: number,
): IndexSnapshot | undefined;
export function stockRows(data: Record<string, unknown>): Quote[];
export function supplement(
  result: Record<string, IndexSnapshot>,
  data: Record<string, unknown>,
): Record<string, IndexSnapshot>;
export function localVix(
  row: unknown,
  now?: number,
):
  | { price: number; at: number; date: string; time: string; history: number[] }
  | undefined;
export function futureSeries(
  row: unknown,
  now?: number,
): { at: number; price: number; points: [number, number][] } | undefined;
