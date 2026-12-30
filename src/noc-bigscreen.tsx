import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Compass,
  Copy,
  Globe,
  Layers,
  Maximize2,
  Minimize2,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RefreshCw,
  RotateCw,
  Server,
  Sparkles,
  Terminal,
  X,
  Zap,
} from "lucide-react";
import GlobeFactory from "globe.gl";
import earthNightUrl from "./assets/globe/earth-night.jpg";
import earthTopologyUrl from "./assets/globe/earth-topology.png";
import { api } from "./api";
import { BUILTIN_HITOKOTO_QUOTES, raceHitokotoQuotes } from "./auth-screens";
import { CountryFlag, loadCountryFlagUrl } from "./country-flag";
import type { ForwardRule, TunnelTemplate } from "./forwarding-management";
import { routeHopGroups, strategyLabel } from "./forwarding-management";
import {
  formatCoords,
  formatMbps,
  isServerAlive,
  REGION_CAMERA,
  resolveServerGeo,
  type GeoLocation,
  type NocRegion,
} from "./noc-geo";
import type { RemoteServer } from "./types";
import { Badge, Button, IconButton, Spinner, formatBytes } from "./ui";
import "./noc-bigscreen.css";

type BigScreenTab = "globe" | "matrix" | "trace";
type MobileSheetTab = "nodes" | "trace" | "matrix";

interface CityCluster {
  key: string;
  geo: GeoLocation;
  servers: RemoteServer[];
  onlineCount: number;
  totalUp: number;
  totalDown: number;
  inActiveTrace: boolean;
}

interface GlobeArcItem {
  id: string;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  fromServerId: number;
  toServerId: number;
  fromName: string;
  toName: string;
  kind: "optimal" | "tunnel" | "trace" | "alert";
  label: string;
  strategy?: string;
  ecmp?: boolean;
  forwardId?: string;
  tunnelName?: string;
  trafficBytes?: number;
  latencyMs?: number;
}

interface ProbeSegment {
  type: string;
  source_name: string;
  target_name: string;
  target_host: string;
  target_port: number;
  latency_ms: number;
  success: boolean;
  error?: string;
}

interface ProbeResult {
  forwardId: string;
  forwardName: string;
  status: string;
  latencyMs?: number;
  tunnelLatencyMs?: number;
  targetLatencyMs?: number;
  message?: string;
  segments: ProbeSegment[];
  globalOptimal?: {
    pathNames: string[];
    totalRtt: number;
    totalJitter: number;
    totalLoss: number;
    qualityIndex: number;
    ecmp?: boolean;
  };
  ecmpSummary?: string;
  probedAt: string;
}

function extractItems<T>(payload: unknown, ...keys: string[]): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === "object") {
    const rec = payload as Record<string, unknown>;
    for (const k of keys) {
      if (Array.isArray(rec[k])) return rec[k] as T[];
    }
    if (rec.data && typeof rec.data === "object") {
      return extractItems<T>(rec.data, ...keys);
    }
  }
  return [];
}

interface GlobeRenderArc extends GlobeArcItem {
  renderId: string;
  layer: "rail" | "pulse";
  initialGap: number;
}

const DEFAULT_HITOKOTO_API = "https://v1.hitokoto.cn/?c=a";

function arcRailColor(kind: GlobeArcItem["kind"]): [string, string] {
  switch (kind) {
    case "trace": return ["rgba(251, 146, 60, 0.42)", "rgba(253, 186, 116, 0.56)"];
    case "optimal": return ["rgba(52, 211, 153, 0.24)", "rgba(110, 231, 183, 0.34)"];
    case "alert": return ["rgba(248, 113, 113, 0.28)", "rgba(252, 165, 165, 0.38)"];
    default: return ["rgba(56, 189, 248, 0.22)", "rgba(125, 211, 252, 0.32)"];
  }
}

function arcPulseColor(kind: GlobeArcItem["kind"]): [string, string] {
  switch (kind) {
    case "trace": return ["rgba(249, 115, 22, 0.14)", "rgba(254, 240, 138, 1)"];
    case "optimal": return ["rgba(16, 185, 129, 0.08)", "rgba(167, 243, 208, 1)"];
    case "alert": return ["rgba(239, 68, 68, 0.12)", "rgba(254, 202, 202, 1)"];
    default: return ["rgba(14, 165, 233, 0.08)", "rgba(186, 230, 253, 0.98)"];
  }
}

function NocHitokotoBar({ apiUrl }: { apiUrl: string }) {
  const builtinIndex = useRef(Math.floor(Math.random() * BUILTIN_HITOKOTO_QUOTES.length));
  const loadSeq = useRef(0);
  const viewportRef = useRef<HTMLSpanElement | null>(null);
  const trackRef = useRef<HTMLSpanElement | null>(null);
  const [quote, setQuote] = useState<{ text: string; from: string }>(
    () => BUILTIN_HITOKOTO_QUOTES[builtinIndex.current],
  );
  const [overflowPx, setOverflowPx] = useState(0);

  const load = useCallback(() => {
    const seq = ++loadSeq.current;
    raceHitokotoQuotes(apiUrl || DEFAULT_HITOKOTO_API).then(
      (next) => { if (loadSeq.current === seq) setQuote(next); },
      () => {
        if (loadSeq.current !== seq) return;
        builtinIndex.current = (builtinIndex.current + 1) % BUILTIN_HITOKOTO_QUOTES.length;
        setQuote(BUILTIN_HITOKOTO_QUOTES[builtinIndex.current]);
      },
    );
  }, [apiUrl]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const measure = () => {
      const viewport = viewportRef.current;
      const track = trackRef.current;
      if (!viewport || !track) return;
      const diff = Math.ceil(track.scrollWidth - viewport.clientWidth);
      setOverflowPx(diff > 2 ? diff : 0);
    };
    measure();
    const raf = window.requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (viewportRef.current) ro?.observe(viewportRef.current);
    if (trackRef.current) ro?.observe(trackRef.current);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, [quote.text, quote.from]);

  const durationSeconds = Math.max(6, Math.min(20, 4.5 + overflowPx / 18));

  return (
    <button type="button" className="noc-hitokoto" title="点击换一句" onClick={load}>
      <span ref={viewportRef} className={`noc-hitokoto-viewport${overflowPx > 0 ? " is-overflowing" : ""}`}>
        <span
          key={`${quote.text}|${quote.from}`}
          ref={trackRef}
          className="noc-hitokoto-track"
          style={
            overflowPx > 0
              ? ({
                  "--hitokoto-offset": `-${overflowPx}px`,
                  "--hitokoto-duration": `${durationSeconds.toFixed(1)}s`,
                } as CSSProperties)
              : undefined
          }
        >
          {quote.text}
          {quote.from ? <span className="noc-hitokoto-from"> —— 《{quote.from}》</span> : null}
        </span>
      </span>
    </button>
  );
}

export function NocBigScreenPage({
  notify,
  onNavigate,
}: {
  notify: (message: string, tone?: "success" | "error") => void;
  onNavigate?: (page: "forwarding" | "servers", focus?: string) => void;
}) {
  const [servers, setServers] = useState<RemoteServer[]>([]);
  const [templates, setTemplates] = useState<TunnelTemplate[]>([]);
  const [forwards, setForwards] = useState<ForwardRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [viewMode, setViewMode] = useState<BigScreenTab>("globe");
  const [mobileTab, setMobileTab] = useState<MobileSheetTab>("nodes");
  const [region, setRegion] = useState<NocRegion>("global");
  const [autoRotate, setAutoRotate] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [webglReady, setWebglReady] = useState(true);

  const [selectedCityKey, setSelectedCityKey] = useState<string>("");
  const [selectedServerId, setSelectedServerId] = useState<number | null>(null);
  const [selectedForwardId, setSelectedForwardId] = useState<string>("");
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const [flagUrls, setFlagUrls] = useState<Record<string, string>>({});
  const [hitokotoApi, setHitokotoApi] = useState<string>(DEFAULT_HITOKOTO_API);

  const globeHostRef = useRef<HTMLDivElement | null>(null);
  const globeRef = useRef<InstanceType<typeof GlobeFactory> | null>(null);

  const loadData = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const [srvRes, tplRes, fwdRes] = await Promise.all([
        api.get<unknown>("/api/admin/remote-servers"),
        api.get<unknown>("/api/admin/tunnel-templates").catch(() => ({ templates: [] })),
        api.get<unknown>("/api/admin/forwards").catch(() => ({ forwards: [] })),
      ]);
      const srvList = extractItems<RemoteServer>(srvRes, "servers", "items");
      const tplList = extractItems<TunnelTemplate>(tplRes, "templates", "tunnels");
      const fwdList = extractItems<ForwardRule>(fwdRes, "forwards", "items");
      setServers(srvList);
      setTemplates(tplList);
      setForwards(fwdList);
      if (srvList.length > 0) {
        setSelectedServerId((cur) => (cur && srvList.some((s) => s.id === cur) ? cur : srvList[0].id));
      }
      if (fwdList.length > 0) {
        const active = fwdList.find((f) => (f.observed_state || f.state) === "active") || fwdList[0];
        setSelectedForwardId((cur) => cur || String(active.public_id || active.id));
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "大屏数据加载失败", "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadData(false);
    const id = window.setInterval(() => void loadData(true), 20_000);
    return () => window.clearInterval(id);
  }, [loadData]);

  useEffect(() => {
    let active = true;
    api.get<{ hitokoto_api?: string }>("/api/public/probe-servers")
      .then((res) => {
        if (!active) return;
        const custom = typeof res?.hitokoto_api === "string" && /^https?:\/\//.test(res.hitokoto_api) ? res.hitokoto_api : "";
        if (custom) setHitokotoApi(custom);
      })
      .catch(() => { /* keep default Hitokoto API */ });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen]);

  const serverGeoMap = useMemo(() => {
    const map = new Map<number, GeoLocation>();
    for (const s of servers) map.set(s.id, resolveServerGeo(s));
    return map;
  }, [servers]);

  const serverById = useMemo(() => {
    const map = new Map<number, RemoteServer>();
    for (const s of servers) map.set(s.id, s);
    return map;
  }, [servers]);

  // Determine server IDs highlighted by active probe/selected forward
  const tracedForward = useMemo(
    () => forwards.find((f) => String(f.public_id || f.id) === selectedForwardId) ?? null,
    [forwards, selectedForwardId],
  );

  const tracedHopPairs = useMemo(() => {
    const pairs = new Set<string>();
    const nodeIds = new Set<number>();
    if (!tracedForward?.hops?.length) return { pairs, nodeIds };
    const byPos = new Map<number, number[]>();
    for (const h of tracedForward.hops) {
      if (!h.server_id) continue;
      const pos = Number(h.position ?? 0);
      byPos.set(pos, [...(byPos.get(pos) ?? []), h.server_id]);
      nodeIds.add(h.server_id);
    }
    const positions = [...byPos.keys()].sort((a, b) => a - b);
    for (let i = 0; i < positions.length - 1; i++) {
      for (const u of byPos.get(positions[i]) ?? []) {
        for (const v of byPos.get(positions[i + 1]) ?? []) {
          pairs.add(`${u}->${v}`);
        }
      }
    }
    return { pairs, nodeIds };
  }, [tracedForward]);

  const clusters = useMemo<CityCluster[]>(() => {
    const map = new Map<string, CityCluster>();
    for (const srv of servers) {
      const geo = serverGeoMap.get(srv.id) ?? resolveServerGeo(srv);
      const key = `${geo.code}-${geo.city}`;
      const cur = map.get(key) ?? {
        key,
        geo,
        servers: [],
        onlineCount: 0,
        totalUp: 0,
        totalDown: 0,
        inActiveTrace: false,
      };
      cur.servers.push(srv);
      if (isServerAlive(srv)) cur.onlineCount++;
      cur.totalUp += Number(srv.current_upload_speed || 0);
      cur.totalDown += Number(srv.current_download_speed || 0);
      if (tracedHopPairs.nodeIds.has(srv.id)) cur.inActiveTrace = true;
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => b.servers.length - a.servers.length);
  }, [servers, serverGeoMap, tracedHopPairs]);

  useEffect(() => {
    if (!selectedCityKey && clusters.length > 0) {
      setSelectedCityKey(clusters[0].key);
    }
  }, [clusters, selectedCityKey]);

  const arcs = useMemo<GlobeArcItem[]>(() => {
    const seen = new Map<string, GlobeArcItem>();
    const addLink = (
      fromId: number,
      toId: number,
      opts: { strategy?: string; ecmp?: boolean; tunnelName?: string; forwardId?: string; trafficBytes?: number; isTrace?: boolean },
    ) => {
      if (!fromId || !toId || fromId === toId) return;
      const fromGeo = serverGeoMap.get(fromId);
      const toGeo = serverGeoMap.get(toId);
      if (!fromGeo || !toGeo) return;
      const fromSrv = serverById.get(fromId);
      const toSrv = serverById.get(toId);
      const alive = isServerAlive(fromSrv) && isServerAlive(toSrv);
      const pairKey = `${fromId}->${toId}`;
      const isTrace = Boolean(opts.isTrace || (probeResult && tracedHopPairs.pairs.has(pairKey)));
      const kind: GlobeArcItem["kind"] = !alive
        ? "alert"
        : isTrace
        ? "trace"
        : opts.strategy === "lowest_latency" || opts.ecmp
        ? "optimal"
        : "tunnel";
      const existing = seen.get(pairKey);
      if (existing && existing.kind === "trace" && kind !== "trace") return;
      seen.set(pairKey, {
        id: pairKey,
        startLat: fromGeo.lat,
        startLng: fromGeo.lng,
        endLat: toGeo.lat,
        endLng: toGeo.lng,
        fromServerId: fromId,
        toServerId: toId,
        fromName: fromSrv?.name || `#${fromId}`,
        toName: toSrv?.name || `#${toId}`,
        kind,
        label: `${fromSrv?.name || fromId} ➔ ${toSrv?.name || toId}`,
        strategy: opts.strategy,
        ecmp: opts.ecmp,
        tunnelName: opts.tunnelName,
        forwardId: opts.forwardId,
        trafficBytes: (existing?.trafficBytes || 0) + (opts.trafficBytes || 0),
      });
    };

    // 1. From tunnel templates (full backbone mesh)
    for (const tpl of templates) {
      const groups = routeHopGroups(tpl, servers);
      for (let i = 0; i < groups.length - 1; i++) {
        const nextGroup = groups[i + 1];
        for (const u of groups[i].members) {
          for (const v of nextGroup.members) {
            addLink(u.id, v.id, {
              strategy: nextGroup.strategy,
              ecmp: i === 0,
              tunnelName: tpl.name,
            });
          }
        }
      }
    }

    // 2. From active forwards (enrich traffic & traced status)
    for (const fwd of forwards) {
      if (!fwd.hops?.length) continue;
      const byPos = new Map<number, typeof fwd.hops>();
      for (const h of fwd.hops) {
        const pos = Number(h.position ?? 0);
        byPos.set(pos, [...(byPos.get(pos) ?? []), h]);
      }
      const positions = [...byPos.keys()].sort((a, b) => a - b);
      for (let i = 0; i < positions.length - 1; i++) {
        const curHops = byPos.get(positions[i]) ?? [];
        const nextHops = byPos.get(positions[i + 1]) ?? [];
        for (const u of curHops) {
          for (const v of nextHops) {
            if (!u.server_id || !v.server_id) continue;
            addLink(u.server_id, v.server_id, {
              strategy: v.strategy,
              ecmp: (fwd.source_port_ecmp_mode || "auto") !== "off" && i === 0,
              tunnelName: fwd.tunnel_name || fwd.name,
              forwardId: String(fwd.public_id || fwd.id),
              trafficBytes: fwd.traffic_used_bytes || 0,
            });
          }
        }
      }
    }
    return [...seen.values()];
  }, [templates, forwards, servers, serverGeoMap, serverById, probeResult, tracedHopPairs]);

  // Dual-layer arcs: solid translucent glowing rail + smooth streaming comet pulse (zero broken dashes)
  const renderArcs = useMemo<GlobeRenderArc[]>(() => {
    const out: GlobeRenderArc[] = [];
    arcs.forEach((arc, idx) => {
      out.push({
        ...arc,
        renderId: `${arc.id}:rail`,
        layer: "rail",
        initialGap: 0,
      });
      out.push({
        ...arc,
        renderId: `${arc.id}:pulse`,
        layer: "pulse",
        initialGap: (idx * 0.27) % 1,
      });
    });
    return out;
  }, [arcs]);

  const activeCluster = useMemo(() => {
    if (selectedCityKey) {
      const found = clusters.find((c) => c.key === selectedCityKey);
      if (found) return found;
    }
    return clusters[0] ?? null;
  }, [clusters, selectedCityKey]);

  const activeServer = useMemo(() => {
    if (!activeCluster) return null;
    const match = activeCluster.servers.find((s) => s.id === selectedServerId);
    return match ?? activeCluster.servers[0] ?? null;
  }, [activeCluster, selectedServerId]);

  const activeServerPeers = useMemo(() => {
    if (!activeServer) return [];
    return arcs.filter((a) => a.fromServerId === activeServer.id || a.toServerId === activeServer.id);
  }, [arcs, activeServer]);

  const otherFleetServers = useMemo(() => {
    if (!activeServer) return [];
    return servers
      .filter((s) => s.id !== activeServer.id)
      .sort((a, b) => Number(isServerAlive(b)) - Number(isServerAlive(a)) || ((b.current_download_speed || 0) + (b.current_upload_speed || 0)) - ((a.current_download_speed || 0) + (a.current_upload_speed || 0)))
      .slice(0, 6);
  }, [servers, activeServer]);

  const stats = useMemo(() => {
    const online = servers.filter(isServerAlive).length;
    const activeFwds = forwards.filter((f) => (f.observed_state || f.state) === "active").length;
    const totalUp = servers.reduce((s, x) => s + Number(x.current_upload_speed || 0), 0);
    const totalDown = servers.reduce((s, x) => s + Number(x.current_download_speed || 0), 0);
    return { online, total: servers.length, activeFwds, totalUp, totalDown };
  }, [servers, forwards]);

  const flyTo = useCallback((lat: number, lng: number, altitude = 1.45) => {
    const g = globeRef.current;
    if (!g) return;
    g.pointOfView({ lat, lng, altitude }, 850);
  }, []);

  const selectRegion = (next: NocRegion) => {
    setRegion(next);
    const cam = REGION_CAMERA[next];
    flyTo(cam.lat, cam.lng, cam.altitude);
  };

  const focusCity = useCallback((cluster: CityCluster) => {
    setSelectedCityKey(cluster.key);
    if (cluster.servers[0]) setSelectedServerId(cluster.servers[0].id);
    setRightOpen(true);
    setAutoRotate(false);
    flyTo(cluster.geo.lat, cluster.geo.lng, 1.35);
  }, [flyTo]);

  // Initialize Three.js / globe.gl once when globe container is mounted
  useEffect(() => {
    if (viewMode !== "globe") return;
    const host = globeHostRef.current;
    if (!host) return;
    let disposed = false;
    let instance: InstanceType<typeof GlobeFactory> | null = null;
    try {
      const canvasTest = document.createElement("canvas");
      const gl = canvasTest.getContext("webgl2") || canvasTest.getContext("webgl");
      if (!gl) {
        setWebglReady(false);
        return;
      }
      instance = new GlobeFactory(host, { animateIn: false });
      instance
        .backgroundColor("rgba(0,0,0,0)")
        .globeImageUrl(earthNightUrl)
        .bumpImageUrl(earthTopologyUrl)
        .showAtmosphere(true)
        .atmosphereColor("#7dd3fc")
        .atmosphereAltitude(0.15)
        .arcColor((d: object) => {
          const arc = d as GlobeRenderArc;
          return arc.layer === "rail" ? arcRailColor(arc.kind) : arcPulseColor(arc.kind);
        })
        .arcStroke((d: object) => {
          const arc = d as GlobeRenderArc;
          if (arc.layer === "rail") {
            return arc.kind === "trace" ? 0.78 : arc.kind === "optimal" ? 0.44 : 0.34;
          }
          return arc.kind === "trace" ? 1.25 : arc.kind === "optimal" ? 0.76 : 0.62;
        })
        .arcCurveResolution(96)
        .arcDashLength((d: object) => {
          const arc = d as GlobeRenderArc;
          if (arc.layer === "rail") return 1;
          return arc.kind === "trace" ? 0.44 : arc.kind === "optimal" ? 0.34 : 0.28;
        })
        .arcDashGap((d: object) => {
          const arc = d as GlobeRenderArc;
          if (arc.layer === "rail") return 0;
          return arc.kind === "trace" ? 0.56 : arc.kind === "optimal" ? 0.66 : 0.72;
        })
        .arcDashInitialGap((d: object) => (d as GlobeRenderArc).initialGap || 0)
        .arcDashAnimateTime((d: object) => {
          const arc = d as GlobeRenderArc;
          if (arc.layer === "rail") return 0;
          return arc.kind === "trace" ? 1450 : arc.kind === "optimal" ? 2100 : 2850;
        })
        .arcAltitudeAutoScale(0.28)
        .ringColor((d: object) => {
          const c = d as CityCluster;
          if (c.onlineCount === 0) return () => "rgba(239, 137, 144, 0.85)";
          if (c.inActiveTrace) return () => "rgba(239, 147, 111, 0.92)";
          return () => "rgba(103, 197, 145, 0.8)";
        })
        .ringMaxRadius((d: object) => ((d as CityCluster).inActiveTrace ? 5.2 : 3.2))
        .ringPropagationSpeed(1.8)
        .ringRepeatPeriod(1100);

      const isMobileViewport = () =>
        window.innerWidth <= 720 || (typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches);
      const controls = instance.controls();
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.enablePan = false;
      controls.enableZoom = !isMobileViewport();
      controls.minDistance = 245;
      controls.maxDistance = 420;
      controls.autoRotate = autoRotate;
      controls.autoRotateSpeed = 0.45;

      // Brighten night-lights texture so NASA Black Marble city clusters glow vividly
      try {
        const sceneObj = instance.scene() as { children?: Array<{ type?: string; intensity?: number }> };
        for (const child of sceneObj?.children ?? []) {
          if (child.type === "AmbientLight") child.intensity = 3.4;
          else if (child.type === "DirectionalLight") child.intensity = 1.05;
        }
      } catch { /* ignore lighting tweak if unavailable */ }

      const cam = REGION_CAMERA[region];
      const initAlt = window.innerWidth <= 720 ? Math.max(cam.altitude, 2.02) : cam.altitude;
      instance.pointOfView({ lat: cam.lat, lng: cam.lng, altitude: initAlt }, 0);
      globeRef.current = instance;
      setWebglReady(true);

      const syncSize = () => {
        if (disposed || !instance || !host) return;
        const rect = host.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          instance.width(rect.width).height(rect.height);
        }
      };
      syncSize();
      const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncSize) : null;
      ro?.observe(host);
      return () => {
        disposed = true;
        ro?.disconnect();
        globeRef.current = null;
        try { instance?._destructor(); } catch { /* ignore */ }
      };
    } catch {
      setWebglReady(false);
    }
  }, [viewMode]);

  // Sync autoRotate
  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    g.controls().autoRotate = autoRotate;
  }, [autoRotate]);

  // Preload SVG flag URLs for globe HTML markers
  useEffect(() => {
    let active = true;
    const codes = [...new Set(clusters.map((c) => c.geo.countryCode).filter(Boolean))];
    void Promise.all(
      codes.map(async (code) => [code, await loadCountryFlagUrl(code)] as const),
    ).then((pairs) => {
      if (!active) return;
      const next: Record<string, string> = {};
      for (const [code, url] of pairs) {
        if (url) next[code] = url;
      }
      setFlagUrls(next);
    });
    return () => { active = false; };
  }, [clusters]);

  // Sync live clusters & arcs into the running globe instance
  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    g.arcsData(renderArcs);
    g.ringsData(clusters.filter((c) => c.onlineCount > 0 || c.inActiveTrace));
    const hasHK = clusters.some((c) => c.geo.code === "HKG");
    const hasTW = clusters.some((c) => c.geo.code === "TPE");
    const markerItems = clusters.map((c) => {
      let pinLat = c.geo.lat;
      let pinLng = c.geo.lng;
      if (hasHK && hasTW && c.geo.code === "HKG") {
        pinLat -= 0.4;
        pinLng -= 0.5;
      } else if (hasHK && hasTW && c.geo.code === "TPE") {
        pinLat += 0.3;
        pinLng += 0.5;
      }
      return {
        ...c,
        pinLat,
        pinLng,
        flagSrc: flagUrls[c.geo.countryCode] || "",
      };
    });
    g.htmlTransitionDuration(0)
      .htmlElementsData(markerItems)
      .htmlLat((d: object) => (d as { pinLat: number }).pinLat)
      .htmlLng((d: object) => (d as { pinLng: number }).pinLng)
      .htmlAltitude(0.02)
      .htmlElement((d: object) => {
        const c = d as CityCluster & { flagSrc: string };
        const el = document.createElement("button");
        el.type = "button";
        const isSelected = c.key === selectedCityKey;
        const tone = c.onlineCount === 0 ? "is-down" : c.inActiveTrace ? "is-trace" : "is-online";
        el.className = `noc-city-marker ${tone} ${isSelected ? "is-selected" : ""}`;
        el.title = `${c.geo.city} · ${c.onlineCount}/${c.servers.length} 在线`;
        el.setAttribute("aria-label", `${c.geo.city} (${c.onlineCount}/${c.servers.length} 在线)`);
        el.style.zIndex = isSelected ? "30" : c.inActiveTrace ? "20" : "5";
        const renderContent = (src: string) => {
          const flagHtml = src
            ? `<img class="noc-city-flag" src="${src}" alt="${c.geo.countryCode}" />`
            : `<span class="noc-city-code">${c.geo.countryCode || c.geo.code}</span>`;
          el.innerHTML = `<span class="noc-city-inner">${flagHtml}${c.servers.length > 1 ? `<em>${c.servers.length}</em>` : ""}</span>`;
        };
        renderContent(c.flagSrc);
        if (!c.flagSrc && c.geo.countryCode) {
          void loadCountryFlagUrl(c.geo.countryCode).then((url) => {
            if (url) renderContent(url);
          });
        }
        el.onclick = (ev) => {
          ev.stopPropagation();
          focusCity(c);
        };
        return el;
      });
  }, [renderArcs, clusters, selectedCityKey, focusCity, flagUrls]);

  // Trigger real Looking Glass probe on selected forward
  const runForwardProbe = useCallback(async (fwd?: ForwardRule | null) => {
    const target = fwd ?? tracedForward;
    if (!target) return;
    const id = String(target.public_id || target.id);
    setSelectedForwardId(id);
    setProbing(true);
    try {
      type MemberHealthRes = {
        global_route?: {
          enabled?: boolean;
          paths?: Array<{
            node_names: string[];
            total_rtt_ms: number;
            total_jitter_ms: number;
            total_loss_pct: number;
            quality_index: number;
            optimal?: boolean;
            ecmp_accelerated?: boolean;
          }>;
        };
      };
      type SourcePortRes = {
        source_port_ecmp?: { targets?: Array<{ effective_state: string; band?: { fast_median_ms?: number } }> };
      };
      const [probeRes, memberRes, spRes] = await Promise.all([
        api.post<{
          success: boolean;
          status: string;
          latency_ms?: number;
          tunnel_latency_ms?: number;
          target_latency_ms?: number;
          message?: string;
          segments?: ProbeSegment[];
        }>(`/api/admin/forwards/${encodeURIComponent(id)}/probe`, {}),
        api.get<MemberHealthRes>(`/api/admin/forwards/${encodeURIComponent(id)}/member-health`).catch((): MemberHealthRes => ({})),
        api.get<SourcePortRes>(`/api/admin/forwards/${encodeURIComponent(id)}/source-port-status`).catch((): SourcePortRes => ({})),
      ]);

      const optPath = memberRes?.global_route?.paths?.find((p) => p.optimal) ?? memberRes?.global_route?.paths?.[0];
      const spTargets = spRes?.source_port_ecmp?.targets ?? [];
      const activeBand = spTargets.find((t) => t.effective_state === "active_band" || t.effective_state === "active_percentile");
      const ecmpSummary = activeBand
        ? `ECMP 快档生效 (${activeBand.band?.fast_median_ms?.toFixed(1) || "-"} ms)`
        : spTargets.length > 0
        ? "ECMP 无分档直通"
        : undefined;

      setProbeResult({
        forwardId: id,
        forwardName: target.name,
        status: probeRes.status || (probeRes.success ? "healthy" : "error"),
        latencyMs: probeRes.latency_ms,
        tunnelLatencyMs: probeRes.tunnel_latency_ms,
        targetLatencyMs: probeRes.target_latency_ms,
        message: probeRes.message,
        segments: Array.isArray(probeRes.segments) ? probeRes.segments : [],
        globalOptimal: optPath
          ? {
              pathNames: optPath.node_names,
              totalRtt: optPath.total_rtt_ms,
              totalJitter: optPath.total_jitter_ms,
              totalLoss: optPath.total_loss_pct,
              qualityIndex: optPath.quality_index,
              ecmp: optPath.ecmp_accelerated,
            }
          : undefined,
        ecmpSummary,
        probedAt: new Date().toLocaleTimeString(),
      });

      // Fly globe camera toward the traced forward's entry node
      const entryHop = target.hops?.find((h) => (h.position ?? 0) === 0 && h.server_id);
      if (entryHop?.server_id) {
        const g = serverGeoMap.get(entryHop.server_id);
        if (g) {
          setAutoRotate(false);
          flyTo(g.lat, g.lng, 1.45);
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "链路探测失败", "error");
    } finally {
      setProbing(false);
    }
  }, [tracedForward, serverGeoMap, flyTo, notify]);

  const terminalTraceText = useMemo(() => {
    if (!probeResult) return "";
    const hostSlug = (probeResult.forwardName || "relaydock").replace(/\s+/g, "-");
    const lines = [
      `$ mtr --report --wide --aslookup ${hostSlug}`,
      `Start: ${probeResult.probedAt}  HOST: relaydock-noc  STATUS: ${probeResult.status.toUpperCase()}${probeResult.latencyMs != null ? ` (${Math.round(probeResult.latencyMs)} ms)` : ""}`,
      `HOP  ROUTE / ENDPOINT                                   LOSS%     RTT`,
    ];
    probeResult.segments.forEach((seg, i) => {
      const idx = String(i + 1).padStart(2, " ");
      const branch = i === probeResult.segments.length - 1 ? "└─" : "├─";
      const label = `${seg.source_name} -> ${seg.target_name} (${seg.target_host}:${seg.target_port})`;
      const loss = seg.success ? " 0.0%" : "100%";
      const rtt = seg.success ? `${Math.round(seg.latency_ms)} ms` : "TIMEOUT";
      lines.push(`${idx}.  ${branch} ${label.padEnd(46, " ")} ${loss}   ${rtt}`);
    });
    if (probeResult.ecmpSummary) {
      lines.push(`[ECMP] ${probeResult.ecmpSummary}`);
    }
    if (probeResult.globalOptimal) {
      lines.push(
        `[DAG]  Optimal: ${probeResult.globalOptimal.pathNames.join(" -> ")} | Index ${probeResult.globalOptimal.qualityIndex}/100 | Loss ${probeResult.globalOptimal.totalLoss.toFixed(1)}%`,
      );
    }
    return lines.join("\n");
  }, [probeResult]);

  const copyTerminal = async () => {
    if (!terminalTraceText) return;
    try {
      await navigator.clipboard.writeText(terminalTraceText);
      notify("探测结果已复制");
    } catch {
      notify("复制失败", "error");
    }
  };

  const renderLookingGlassPanel = () => (
    <div className="noc-panel-body">
      <div className="noc-section-label">快捷专线探测（点击即刻高亮地球轨迹）</div>
      {forwards.length === 0 ? (
        <div className="noc-empty-mini">暂无活跃转发规则，前往转发管理创建后自动联动大屏。</div>
      ) : (
        <div className="noc-quick-grid">
          {forwards.slice(0, 8).map((fwd) => {
            const id = String(fwd.public_id || fwd.id);
            const isSel = id === selectedForwardId;
            return (
              <button
                key={id}
                type="button"
                className={`noc-quick-card ${isSel ? "is-active" : ""}`}
                onClick={() => {
                  setSelectedForwardId(id);
                  void runForwardProbe(fwd);
                }}
              >
                <strong title={fwd.name}>{fwd.name}</strong>
                <small title={fwd.tunnel_name || `${fwd.target_host}:${fwd.target_port}`}>
                  {fwd.tunnel_name || `${fwd.target_host}:${fwd.target_port}`}
                </small>
              </button>
            );
          })}
        </div>
      )}

      <div className="noc-probe-bar">
        <select
          aria-label="选择探测转发"
          value={selectedForwardId}
          onChange={(e) => setSelectedForwardId(e.target.value)}
          disabled={forwards.length === 0}
        >
          {forwards.map((f) => {
            const id = String(f.public_id || f.id);
            return <option key={id} value={id}>{f.name} · {f.tunnel_name || "直转"}</option>;
          })}
        </select>
        <Button
          disabled={!selectedForwardId || probing}
          onClick={() => void runForwardProbe()}
        >
          {probing ? <Spinner label="" /> : <Play size={14} />}
          <span>探测</span>
        </Button>
      </div>

      {probeResult ? (
        <div className="noc-probe-result">
          <div className="noc-probe-result-head">
            <strong>{probeResult.forwardName}</strong>
            <div className="noc-probe-result-badges">
              {probeResult.globalOptimal ? (
                <Badge tone={probeResult.globalOptimal.qualityIndex >= 70 ? "good" : "info"}>
                  综合指数 {probeResult.globalOptimal.qualityIndex}
                </Badge>
              ) : null}
              <Badge tone={probeResult.status === "healthy" ? "good" : probeResult.status === "degraded" ? "warn" : "bad"}>
                {probeResult.latencyMs != null ? `${Math.round(probeResult.latencyMs)} ms` : probeResult.status}
              </Badge>
            </div>
          </div>

          <div className="noc-hop-bars">
            {probeResult.segments.map((seg, idx) => {
              const pct = seg.success ? Math.min(100, Math.max(12, Math.round((seg.latency_ms / 220) * 100))) : 100;
              return (
                <div className="noc-hop-bar-row" key={idx}>
                  <span className="noc-hop-num">{idx + 1}.</span>
                  <div className="noc-hop-meta">
                    <strong title={`${seg.source_name} ➔ ${seg.target_name}`}>
                      {seg.source_name} ➔ {seg.target_name}
                    </strong>
                    <small title={`${seg.target_host}:${seg.target_port}`}>{seg.target_host}:{seg.target_port}</small>
                  </div>
                  <div className="noc-hop-lat">
                    <span className={seg.success ? "" : "is-bad"}>{seg.success ? `${Math.round(seg.latency_ms)} ms` : "失败"}</span>
                    <span className="noc-mini-track">
                      <i className={seg.success ? (seg.latency_ms > 180 ? "is-warn" : "is-good") : "is-bad"} style={{ width: `${pct}%` }} />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="noc-mtr-terminal">
            <div className="noc-mtr-head">
              <div className="noc-mtr-head-left">
                <span className="noc-mtr-dots" aria-hidden="true"><i /><i /><i /></span>
                <span className="noc-mtr-cmd">mtr -rwzbc 10</span>
              </div>
              <div className="noc-mtr-head-right">
                <span className="noc-mtr-time">{probeResult.probedAt}</span>
                <button type="button" onClick={() => void copyTerminal()}><Copy size={11} /> 复制</button>
              </div>
            </div>
            <div className="noc-mtr-body">
              <div className="noc-mtr-prompt">
                <span className="is-dollar">$</span>
                <span className="is-bin">mtr</span>
                <span className="is-flag">--report -n</span>
                <span className="is-arg">{probeResult.forwardName}</span>
                <span className={`noc-mtr-status ${probeResult.status === "healthy" ? "is-ok" : "is-warn"}`}>
                  {probeResult.status.toUpperCase()}
                </span>
              </div>
              <div className="noc-mtr-cols" aria-hidden="true">
                <span>HOP</span>
                <span>ROUTE / HOST</span>
                <span>LOSS</span>
                <span>RTT</span>
              </div>
              <div className="noc-mtr-rows">
                {probeResult.segments.map((seg, i) => {
                  const isLast = i === probeResult.segments.length - 1;
                  const rttTone = !seg.success ? "is-bad" : seg.latency_ms >= 150 ? "is-warn" : seg.latency_ms >= 60 ? "is-mid" : "is-fast";
                  return (
                    <div className="noc-mtr-row" key={i}>
                      <span className="noc-mtr-hop">{String(i + 1).padStart(2, "0")}</span>
                      <div className="noc-mtr-host">
                        <div className="noc-mtr-route">
                          <span className="noc-mtr-tree">{isLast ? "└─" : "├─"}</span>
                          <span className="noc-mtr-node">{seg.source_name}</span>
                          <span className="noc-mtr-arrow">→</span>
                          <span className="noc-mtr-node is-dst">{seg.target_name}</span>
                        </div>
                        <div className="noc-mtr-addr">{seg.target_host}:{seg.target_port}</div>
                      </div>
                      <span className={`noc-mtr-loss ${seg.success ? "is-ok" : "is-bad"}`}>
                        {seg.success ? "0.0%" : "100%"}
                      </span>
                      <span className={`noc-mtr-rtt ${rttTone}`}>
                        {seg.success ? `${Math.round(seg.latency_ms)}ms` : "FAIL"}
                      </span>
                    </div>
                  );
                })}
              </div>
              {(probeResult.ecmpSummary || probeResult.globalOptimal) ? (
                <div className="noc-mtr-foot">
                  {probeResult.ecmpSummary ? (
                    <span className="noc-mtr-tag is-ecmp">⚡ {probeResult.ecmpSummary}</span>
                  ) : null}
                  {probeResult.globalOptimal ? (
                    <span className="noc-mtr-tag is-dag">
                      ★ DAG {probeResult.globalOptimal.pathNames.join("→")} · IDX {probeResult.globalOptimal.qualityIndex}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div className="noc-probe-placeholder">
          <Sparkles size={16} />
          <span>点击上方任意转发专线或「探测」，实时在 3D 地球高亮路由弧线并输出分段延迟与综合指数。</span>
        </div>
      )}
    </div>
  );

  const renderNodeDetailPanel = () => {
    if (!activeCluster || !activeServer) {
      return <div className="noc-empty-mini">暂无在线受管节点。</div>;
    }
    const alive = isServerAlive(activeServer);
    const memPct = activeServer.mem_total ? Math.round(((activeServer.mem_used || 0) / activeServer.mem_total) * 100) : null;
    return (
      <div className="noc-panel-body">
        <div className="noc-city-hero">
          <div className="noc-city-title">
            <CountryFlag countryCode={activeCluster.geo.countryCode} className="noc-flag-md" />
            <div>
              <strong>{activeCluster.geo.city} <span>{activeCluster.geo.code}</span></strong>
              <small>{formatCoords(activeCluster.geo.lat, activeCluster.geo.lng)}</small>
            </div>
          </div>
          <Badge tone={alive ? "good" : "bad"}>{alive ? "在线" : "离线"}</Badge>
        </div>

        {activeCluster.servers.length > 1 ? (
          <div className="noc-server-pills" role="tablist" aria-label="同城节点切换">
            {activeCluster.servers.map((srv) => {
              const srvAlive = isServerAlive(srv);
              const bw = formatMbps((srv.current_download_speed || 0) + (srv.current_upload_speed || 0)).replace(" Mbps", "M");
              return (
                <button
                  key={srv.id}
                  type="button"
                  role="tab"
                  aria-selected={srv.id === activeServer.id}
                  className={srv.id === activeServer.id ? "is-active" : ""}
                  title={`${srv.name} · ${srvAlive ? bw : "离线"}`}
                  onClick={() => setSelectedServerId(srv.id)}
                >
                  <span className="noc-srv-pill-main">
                    <i className={srvAlive ? "is-on" : "is-off"} />
                    <strong>{srv.name}</strong>
                  </span>
                  <em className="noc-srv-pill-meta">{srvAlive ? bw : "离线"}</em>
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="noc-kv-grid">
          <div className="noc-kv-box">
            <small>节点名称 / IPv4</small>
            <strong title={activeServer.ip_address || "-"}>{activeServer.name}</strong>
            <small className="is-mono" title={activeServer.ip_address || "-"}>{activeServer.ip_address || "未上报"}</small>
          </div>
          <div className="noc-kv-box">
            <small>实时吞吐</small>
            <strong className="is-down">↓ {formatMbps(activeServer.current_download_speed)}</strong>
            <small className="is-up">↑ {formatMbps(activeServer.current_upload_speed)}</small>
          </div>
          <div className="noc-kv-box">
            <small>CPU / 内存</small>
            <strong>{activeServer.cpu_pct != null ? `${activeServer.cpu_pct.toFixed(1)}%` : "-"}</strong>
            <div className="noc-kv-meter" aria-hidden="true">
              <i style={{ width: `${Math.min(100, Math.max(4, Math.round(activeServer.cpu_pct || 0)))}%` }} />
            </div>
            <small>{memPct != null ? `内存 ${memPct}%` : `累计 ${formatBytes(activeServer.traffic_used)}`}</small>
          </div>
          <div className="noc-kv-box">
            <small>Xray / 链路数</small>
            <strong className={activeServer.xray_running ? "is-down" : ""}>{activeServer.xray_running ? "运行中" : "已停止"}</strong>
            <small>{activeServerPeers.length} 条关联隧道</small>
          </div>
        </div>

        <div className="noc-node-actions">
          <button type="button" onClick={() => flyTo(activeCluster.geo.lat, activeCluster.geo.lng, 1.25)}>
            <Compass size={13} /> 聚焦地球
          </button>
          {onNavigate ? (
            <>
              <button type="button" onClick={() => onNavigate("forwarding")}>
                <Network size={13} /> 转发管理
              </button>
              <button type="button" onClick={() => onNavigate("servers", activeServer.name)}>
                <Server size={13} /> 节点详情
              </button>
            </>
          ) : null}
        </div>

        {activeServerPeers.length > 0 ? (
          <>
            <div className="noc-section-label">对端隧道与转发链路（{activeServerPeers.length}）</div>
            <div className="noc-peer-list">
              {activeServerPeers.map((arc) => {
                const peerId = arc.fromServerId === activeServer.id ? arc.toServerId : arc.fromServerId;
                const peerSrv = serverById.get(peerId);
                const peerGeo = serverGeoMap.get(peerId);
                return (
                  <button
                    key={arc.id}
                    type="button"
                    className={`noc-peer-item is-${arc.kind}`}
                    onClick={() => {
                      if (peerGeo) {
                        const peerCluster = clusters.find((c) => c.geo.code === peerGeo.code && c.geo.city === peerGeo.city);
                        if (peerCluster) focusCity(peerCluster);
                      }
                    }}
                  >
                    <div className="noc-peer-head">
                      <span className="noc-peer-name">
                        {peerGeo ? <CountryFlag countryCode={peerGeo.countryCode} className="noc-flag-sm" /> : null}
                        <strong>{peerSrv?.name || `#${peerId}`}</strong>
                      </span>
                      <span className={`noc-peer-tag is-${arc.kind}`}>
                        {arc.kind === "alert" ? "异常" : arc.strategy ? strategyLabel(arc.strategy as never) : arc.ecmp ? "ECMP" : "直连"}
                      </span>
                    </div>
                    <div className="noc-peer-sub">
                      <small title={arc.tunnelName || arc.label}>{arc.tunnelName || arc.label}</small>
                      {arc.trafficBytes ? <small>{formatBytes(arc.trafficBytes)}</small> : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <>
            <div className="noc-section-label">全网节点速览（点击定位地球）</div>
            <div className="noc-peer-list">
              {otherFleetServers.map((srv) => {
                const g = serverGeoMap.get(srv.id);
                const srvOn = isServerAlive(srv);
                return (
                  <button
                    key={srv.id}
                    type="button"
                    className="noc-peer-item"
                    onClick={() => {
                      if (g) {
                        const targetCluster = clusters.find((c) => c.geo.code === g.code && c.geo.city === g.city);
                        if (targetCluster) {
                          setSelectedCityKey(targetCluster.key);
                          setSelectedServerId(srv.id);
                          setAutoRotate(false);
                          flyTo(targetCluster.geo.lat, targetCluster.geo.lng, 1.35);
                        }
                      }
                    }}
                  >
                    <div className="noc-peer-head">
                      <span className="noc-peer-name">
                        {g ? <CountryFlag countryCode={g.countryCode} className="noc-flag-sm" /> : null}
                        <strong>{srv.name}</strong>
                      </span>
                      <span className={`noc-peer-tag ${srvOn ? "is-optimal" : "is-alert"}`}>
                        {srvOn ? `CPU ${srv.cpu_pct != null ? `${srv.cpu_pct.toFixed(0)}%` : "-"}` : "离线"}
                      </span>
                    </div>
                    <div className="noc-peer-sub">
                      <small>{g ? `${g.city} · ${g.code}` : srv.ip_address || "-"}</small>
                      <small>↓ {formatMbps(srv.current_download_speed)}</small>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    );
  };

  const renderMatrixView = () => (
    <div className="noc-matrix-stage">
      <div className="noc-matrix-head">
        <div>
          <h3>全局转发与隧道拓扑矩阵</h3>
          <small>共 {templates.length} 条隧道模板 · {forwards.length} 条转发 · {arcs.length} 条物理跳段</small>
        </div>
        <Button variant="secondary" onClick={() => setViewMode("globe")}><Globe size={15} /> 返回 3D 地球</Button>
      </div>
      <div className="noc-matrix-table-wrap">
        <table className="noc-matrix-table">
          <thead>
            <tr>
              <th>转发名称</th>
              <th>隧道线路</th>
              <th>目标地址</th>
              <th>ECMP</th>
              <th>已用流量</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {forwards.length === 0 ? (
              <tr><td colSpan={7} className="noc-matrix-empty">暂无转发规则</td></tr>
            ) : forwards.map((f) => {
              const id = String(f.public_id || f.id);
              const state = f.observed_state || f.state || "active";
              return (
                <tr key={id}>
                  <td><strong>{f.name}</strong></td>
                  <td><small title={f.tunnel_name || "-"}>{f.tunnel_name || "-"}</small></td>
                  <td><small title={`${f.target_host}:${f.target_port}`}>{f.target_host}:{f.target_port}</small></td>
                  <td><Badge tone={(f.source_port_ecmp_mode || "auto") !== "off" ? "good" : "neutral"}>{f.source_port_ecmp_mode || "auto"}</Badge></td>
                  <td>{formatBytes(f.traffic_used_bytes || 0)}</td>
                  <td><Badge tone={state === "active" ? "good" : "warn"}>{state === "active" ? "运行中" : state}</Badge></td>
                  <td>
                    <button
                      type="button"
                      className="noc-matrix-btn"
                      onClick={() => {
                        setViewMode("globe");
                        setLeftOpen(true);
                        void runForwardProbe(f);
                      }}
                    >
                      <Zap size={13} /> 地球探测
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <section
      className={`noc-root ${fullscreen ? "is-fullscreen" : ""}`}
      aria-label="全球网络数据大屏"
    >
      {/* Top Floating HUD Bar */}
      <header className="noc-topbar">
        <div className="noc-topbar-left">
          <div className="noc-brand-pill">
            <span className="noc-live-dot" />
            <strong>NOC 态势大屏</strong>
          </div>
          <span className="noc-mobile-kpi">{stats.online}/{stats.total} 在线</span>
          <div className="noc-mode-tabs" role="tablist" aria-label="大屏视图模式">
            <button type="button" className={viewMode === "globe" ? "is-active" : ""} onClick={() => setViewMode("globe")}>
              <Globe size={14} /> <span>全球地球</span>
            </button>
            <button type="button" className={viewMode === "matrix" ? "is-active" : ""} onClick={() => setViewMode("matrix")}>
              <Layers size={14} /> <span>链路矩阵</span>
            </button>
            <button
              type="button"
              className={viewMode === "globe" && leftOpen ? "is-active-sub" : ""}
              onClick={() => { setViewMode("globe"); setLeftOpen((v) => !v); }}
            >
              <Terminal size={14} /> <span>探测台</span>
            </button>
          </div>
        </div>

        <div className="noc-topbar-kpis">
          <div className="noc-kpi-chip">
            <span className="noc-kpi-label">节点</span>
            <strong className="noc-kpi-val is-emerald">{stats.online}/{stats.total}</strong>
          </div>
          <div className="noc-kpi-chip">
            <span className="noc-kpi-label">活跃转发</span>
            <strong className="noc-kpi-val">{stats.activeFwds}</strong>
          </div>
          <div className="noc-kpi-chip is-bandwidth">
            <span className="noc-kpi-label">实时吞吐</span>
            <span className="noc-bw-metric is-down">
              <ArrowDown size={11} />
              <strong>{formatMbps(stats.totalDown)}</strong>
            </span>
            <i className="noc-bw-sep" aria-hidden="true" />
            <span className="noc-bw-metric is-up">
              <ArrowUp size={11} />
              <strong>{formatMbps(stats.totalUp)}</strong>
            </span>
          </div>
        </div>

        <div className="noc-topbar-right">
          <div className="noc-region-pills" role="group" aria-label="区域视角">
            {(["global", "asia", "na", "eu"] as NocRegion[]).map((rk) => (
              <button
                key={rk}
                type="button"
                className={region === rk ? "is-active" : ""}
                onClick={() => selectRegion(rk)}
              >
                {REGION_CAMERA[rk].label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`noc-tool-btn ${autoRotate ? "is-active" : ""}`}
            title={autoRotate ? "暂停自转" : "开启自转"}
            onClick={() => setAutoRotate((v) => !v)}
          >
            <RotateCw size={14} /> <span>自转</span>
          </button>
          <button type="button" className="noc-tool-btn" title="刷新大屏数据" onClick={() => void loadData(true)}>
            <RefreshCw size={14} className={refreshing ? "noc-spin" : ""} />
          </button>
          <button
            type="button"
            className="noc-tool-btn"
            title={fullscreen ? "退出全屏 (Esc)" : "沉浸全屏"}
            onClick={() => setFullscreen((v) => !v)}
          >
            {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        </div>
      </header>

      {/* Main Stage */}
      <div className="noc-stage">
        {loading ? (
          <div className="noc-loading-overlay"><Spinner label="正在渲染全球网络态势..." /></div>
        ) : null}

        {viewMode === "matrix" ? (
          renderMatrixView()
        ) : (
          <>
            {/* 3D Globe Canvas */}
            <div className="noc-globe-wrap">
              {webglReady ? (
                <div ref={globeHostRef} className="noc-globe-canvas" />
              ) : (
                <div className="noc-webgl-fallback" aria-label="轻量节点地图模式">
                  <div className="noc-fallback-grid">
                    {clusters.map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        className={`noc-fallback-node ${c.key === selectedCityKey ? "is-selected" : ""}`}
                        onClick={() => focusCity(c)}
                      >
                        <CountryFlag countryCode={c.geo.countryCode} className="noc-flag-sm" />
                        <strong>{c.geo.city}</strong>
                        <small>{c.onlineCount}/{c.servers.length} 在线</small>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Desktop Drawer Toggle Buttons when collapsed */}
              {!leftOpen ? (
                <button type="button" className="noc-drawer-fab is-left" onClick={() => setLeftOpen(true)} title="展开探测台">
                  <PanelLeftOpen size={16} /> 探测台
                </button>
              ) : null}
              {!rightOpen ? (
                <button type="button" className="noc-drawer-fab is-right" onClick={() => setRightOpen(true)} title="展开节点详情">
                  节点详情 <PanelRightOpen size={16} />
                </button>
              ) : null}
            </div>

            {/* Desktop Left Floating HUD: Looking Glass */}
            {leftOpen ? (
              <aside className="noc-hud-panel is-left" aria-label="Looking Glass 探测台">
                <div className="noc-hud-head">
                  <div>
                    <small>LOOKING GLASS · 实时探测台</small>
                    <h3>路由与质量探测</h3>
                  </div>
                  <IconButton label="收起探测台" onClick={() => setLeftOpen(false)}>
                    <PanelLeftClose size={16} />
                  </IconButton>
                </div>
                {renderLookingGlassPanel()}
              </aside>
            ) : null}

            {/* Desktop Right Floating HUD: Node & Peer Details */}
            {rightOpen ? (
              <aside className="noc-hud-panel is-right" aria-label="节点详情面板">
                <div className="noc-hud-head">
                  <div>
                    <small>POP TELEMETRY · 节点详情</small>
                    <h3>{activeCluster ? `${activeCluster.geo.city} · ${activeCluster.servers.length} 节点` : "节点详情"}</h3>
                  </div>
                  <IconButton label="收起节点详情" onClick={() => setRightOpen(false)}>
                    <PanelRightClose size={16} />
                  </IconButton>
                </div>
                {renderNodeDetailPanel()}
              </aside>
            ) : null}
          </>
        )}

        {/* Bottom Legend & Fleet Footer */}
        <footer className="noc-bottom-bar">
          <div className="noc-legend">
            <span><i className="is-optimal" />优选 / ECMP</span>
            <span><i className="is-tunnel" />隧道穿透</span>
            <span><i className="is-trace" />探测轨迹</span>
            <span><i className="is-alert" />异常告警</span>
          </div>
          <div className="noc-bottom-center">
            {probeResult ? (
              <div className="noc-active-trace-pill">
                <Activity size={12} />
                <span>{probeResult.forwardName}{probeResult.latencyMs != null ? ` · ${Math.round(probeResult.latencyMs)} ms` : ""}</span>
                <button type="button" aria-label="清除探测高亮" onClick={() => setProbeResult(null)}><X size={12} /></button>
              </div>
            ) : (
              <NocHitokotoBar apiUrl={hitokotoApi} />
            )}
          </div>
          <div className="noc-foot-stats">
            {clusters.length} Cities · {stats.online}/{stats.total} PoPs · {arcs.length} Links · 拖拽旋转 · 滚轮缩放
          </div>
        </footer>
      </div>

      {/* Mobile Dedicated Segmented Sheet (<= 720px: never overlaps the 3D globe!) */}
      <div className="noc-mobile-sheet" aria-label="移动端大屏控制面板">
        <div className="noc-mobile-tabs" role="tablist">
          <button type="button" className={mobileTab === "nodes" ? "is-active" : ""} onClick={() => setMobileTab("nodes")}>
            <Server size={14} /> 节点 ({stats.online}/{stats.total})
          </button>
          <button type="button" className={mobileTab === "trace" ? "is-active" : ""} onClick={() => setMobileTab("trace")}>
            <Terminal size={14} /> 探测台
          </button>
          <button type="button" className={mobileTab === "matrix" ? "is-active" : ""} onClick={() => setMobileTab("matrix")}>
            <Layers size={14} /> 链路 ({forwards.length})
          </button>
        </div>

        <div className="noc-mobile-content">
          {mobileTab === "nodes" ? (
            <>
              <div className="noc-mobile-city-strip">
                {clusters.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    className={c.key === selectedCityKey ? "is-active" : ""}
                    onClick={() => focusCity(c)}
                  >
                    <CountryFlag countryCode={c.geo.countryCode} className="noc-flag-sm" />
                    <span>{c.geo.city}</span>
                    <em>{c.onlineCount}/{c.servers.length}</em>
                  </button>
                ))}
              </div>
              {renderNodeDetailPanel()}
            </>
          ) : mobileTab === "trace" ? (
            renderLookingGlassPanel()
          ) : (
            renderMatrixView()
          )}
        </div>
      </div>
    </section>
  );
}
