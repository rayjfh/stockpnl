import { useEffect, useState } from "react";
import {
  closingReports,
  latest,
  readings,
  snapshotWindow,
  type Market,
  type Scope,
  type Reports,
  type Readings,
} from "./breadth";
import { day } from "./model";
import { configured, marketSnapshots } from "./fugle";
import { endpoint, publicSite, request } from "./market";

const cacheKey = "stockpnl-closing-breadth";

function cachedReports(): Reports {
  try {
    return closingReports.parse(
      JSON.parse(localStorage.getItem(cacheKey) ?? "{}"),
    );
  } catch {
    return {};
  }
}

function mergeReports(previous: Reports, next: Reports): Reports {
  return {
    breadth: latest(previous.breadth, next.breadth),
    otcBreadth: latest(previous.otcBreadth, next.otcBreadth),
  };
}

export function useBreadth(
  data: Reports | undefined,
  online: boolean,
  seconds: number,
  retry: number,
) {
  const [stored, setStored] = useState(cachedReports);
  const [live, setLive] = useState<Readings>({});
  const [messages, setMessages] = useState<Partial<Record<Scope, string>>>({});
  const direct = configured();
  const siteConnected = endpoint === publicSite + "/api";
  const closed =
    stored.breadth?.date === day() &&
    stored.otcBreadth?.date === stored.breadth?.date;
  useEffect(() => {
    if (data?.breadth || data?.otcBreadth)
      setStored((previous) => mergeReports(previous, data));
  }, [data]);

  useEffect(() => {
    if (!stored.breadth && !stored.otcBreadth) return;
    try {
      localStorage.setItem(cacheKey, JSON.stringify(stored));
    } catch {
      /* Storage may be unavailable. */
    }
  }, [stored]);

  useEffect(() => {
    if (!online || !siteConnected) return;
    let active = true,
      running = false;
    async function update() {
      if (document.hidden || running) return;
      running = true;
      try {
        const result = closingReports.parse(
          await request(publicSite + "/api/breadth", undefined, 8000),
        );
        if (active) setStored((previous) => mergeReports(previous, result));
      } catch {
        /* Keep the pre-cached reports available offline. */
      } finally {
        running = false;
      }
    }
    void update();
    const timer = seconds ? window.setInterval(update, 600000) : undefined;
    document.addEventListener("visibilitychange", update);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [siteConnected, online, seconds, retry]);

  useEffect(() => {
    if (!direct) {
      setLive({});
      setMessages({});
      return;
    }
    if (!online || closed) return;
    let active = true,
      running = false,
      denied = new Set<Market>();
    async function update() {
      if (
        document.hidden ||
        running ||
        denied.size === 2 ||
        !snapshotWindow(Date.now())
      )
        return;
      running = true;
      try {
        const result = await marketSnapshots(denied);
        if (!active) return;
        denied = result.denied;
        setMessages(result.messages);
        setLive((previous) => ({
          TSE: latest(previous.TSE, result.TSE),
          OTC: latest(previous.OTC, result.OTC),
          all: latest(previous.all, result.all),
        }));
      } catch {
        if (active) setMessages({ all: "富果快照查詢失敗" });
      } finally {
        running = false;
      }
    }
    void update();
    const timer = seconds
      ? window.setInterval(update, Math.max(seconds, 15) * 1000)
      : undefined;
    document.addEventListener("visibilitychange", update);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [direct, online, seconds, retry, closed]);

  return {
    boards: readings(stored, direct ? live : {}),
    direct,
    messages:
      direct && online && !closed && snapshotWindow(Date.now()) ? messages : {},
  };
}
