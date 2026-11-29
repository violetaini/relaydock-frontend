import { useEffect, useState } from "react";
import { api } from "./api";
import type { TrafficHistoryPoint } from "./traffic-chart";

const fiveMinutes = 300;
const hour = 3600;
const bytesPerGB = 1024 ** 3;

type TrafficPoint = { at: number; used_bytes: number };
type IntradayResponse = { recording_since: number; as_of: number; points: TrafficPoint[] };
type IntradayData = IntradayResponse & { dayStart: number };
export type IntradayScale = "hourly" | "five-minute";

function localMidnight() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime() / 1000;
}

export function useIntradayTraffic(enabled: boolean, refresh: number) {
  const [data, setData] = useState<IntradayData | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let pending = false;
    async function load() {
      if (pending) return;
      pending = true;
      const dayStart = localMidnight();
      try {
        const response = await api.get<IntradayResponse>(`/api/traffic/intraday?since=${dayStart}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!Array.isArray(response.points) || !Number.isFinite(response.recording_since) || !Number.isFinite(response.as_of)) throw new Error("invalid intraday response");
        setData({ ...response, dayStart });
        setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        pending = false;
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [enabled, refresh]);

  return { data: data?.dayStart === localMidnight() ? data : null, error };
}

export function groupIntradayTraffic(data: IntradayData, scale: IntradayScale): TrafficHistoryPoint[] {
  const size = scale === "hourly" ? hour : fiveMinutes;
  const current = data.dayStart + Math.floor((data.as_of - data.dayStart) / size) * size;
  const first = scale === "hourly" ? data.dayStart : Math.max(data.dayStart, current - hour + size);
  const buckets = new Map<number, number>();
  for (const point of data.points) {
    const observedAt = Math.max(point.at, data.dayStart);
    const bucket = data.dayStart + Math.floor((observedAt - data.dayStart) / size) * size;
    buckets.set(bucket, (buckets.get(bucket) ?? 0) + point.used_bytes);
  }

  const result: TrafficHistoryPoint[] = [];
  for (let at = first; at <= current; at += size) {
    result.push({ date: new Date(at * 1000).toISOString(), used_gb: (buckets.get(at) ?? 0) / bytesPerGB, unobserved: at + size <= data.recording_since });
  }
  return result;
}
