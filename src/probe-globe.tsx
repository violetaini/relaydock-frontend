import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import GlobeFactory from "globe.gl";
import earthNightUrl from "./assets/globe/earth-night.jpg";
import earthTopologyUrl from "./assets/globe/earth-topology.png";
import { CountryFlag, loadCountryFlagUrl } from "./country-flag";
import { REGION_CAMERA, resolveServerGeo, type GeoLocation } from "./noc-geo";
import type { PublicProbeServer } from "./auth-screens";
import "./probe-globe.css";

interface ProbeCityCluster {
  key: string;
  geo: GeoLocation;
  items: Array<{ server: PublicProbeServer; index: number; label: string }>;
  onlineCount: number;
}

export function ProbeGlobeShowcase({
  servers,
  showName,
  autoRotate = true,
  onAutoRotateChange,
  onSelectServer,
}: {
  servers: PublicProbeServer[];
  showName: boolean;
  autoRotate?: boolean;
  onAutoRotateChange?: (next: boolean) => void;
  onSelectServer?: (server: PublicProbeServer, index: number) => void;
}) {
  const [selectedCityKey, setSelectedCityKey] = useState("");
  const [webglReady, setWebglReady] = useState(true);
  const [flagUrls, setFlagUrls] = useState<Record<string, string>>({});

  const hostRef = useRef<HTMLDivElement | null>(null);
  const globeRef = useRef<InstanceType<typeof GlobeFactory> | null>(null);

  const clusters = useMemo<ProbeCityCluster[]>(() => {
    const map = new Map<string, ProbeCityCluster>();
    servers.forEach((srv, idx) => {
      const label = showName && srv.name ? srv.name : `服务器 #${idx + 1}`;
      const geo = resolveServerGeo({
        id: idx + 1,
        name: srv.name || label,
        country_code: srv.country_code,
        domain: "",
      });
      const key = `${geo.code}-${geo.city}`;
      const cur = map.get(key) ?? {
        key,
        geo,
        items: [],
        onlineCount: 0,
      };
      cur.items.push({ server: srv, index: idx, label });
      if (srv.online) cur.onlineCount++;
      map.set(key, cur);
    });
    return [...map.values()].sort((a, b) => b.items.length - a.items.length);
  }, [servers, showName]);

  const selectedCluster = useMemo(
    () => clusters.find((c) => c.key === selectedCityKey) ?? null,
    [clusters, selectedCityKey],
  );

  const flyTo = useCallback((lat: number, lng: number, altitude = 1.42) => {
    globeRef.current?.pointOfView({ lat, lng, altitude }, 850);
  }, []);

  const focusCluster = useCallback((cluster: ProbeCityCluster) => {
    setSelectedCityKey(cluster.key);
    onAutoRotateChange?.(false);
    flyTo(cluster.geo.lat, cluster.geo.lng, 1.38);
  }, [flyTo, onAutoRotateChange]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let instance: InstanceType<typeof GlobeFactory> | null = null;
    try {
      const testCanvas = document.createElement("canvas");
      const gl = testCanvas.getContext("webgl2") || testCanvas.getContext("webgl");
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
        .ringColor((d: object) => {
          const c = d as ProbeCityCluster;
          return c.onlineCount > 0 ? () => "rgba(103, 197, 145, 0.85)" : () => "rgba(239, 137, 144, 0.85)";
        })
        .ringMaxRadius(3.8)
        .ringPropagationSpeed(1.8)
        .ringRepeatPeriod(1150);

      const controls = instance.controls();
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.minDistance = 135;
      controls.maxDistance = 460;
      controls.autoRotate = autoRotate;
      controls.autoRotateSpeed = 0.48;

      try {
        const sceneObj = instance.scene() as { children?: Array<{ type?: string; intensity?: number }> };
        for (const child of sceneObj?.children ?? []) {
          if (child.type === "AmbientLight") child.intensity = 3.45;
          else if (child.type === "DirectionalLight") child.intensity = 1.05;
        }
      } catch { /* ignore */ }

      const cam = REGION_CAMERA.global;
      const initAlt = window.innerWidth <= 720 ? 1.98 : 1.72;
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
  }, []);

  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    g.controls().autoRotate = autoRotate;
  }, [autoRotate]);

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

  useEffect(() => {
    const g = globeRef.current;
    if (!g) return;
    g.ringsData(clusters);
    const markerItems = clusters.map((c) => ({
      ...c,
      flagSrc: flagUrls[c.geo.countryCode] || "",
    }));
    g.htmlElementsData(markerItems)
      .htmlLat((d: object) => (d as ProbeCityCluster).geo.lat)
      .htmlLng((d: object) => (d as ProbeCityCluster).geo.lng)
      .htmlAltitude(0.02)
      .htmlElement((d: object) => {
        const c = d as ProbeCityCluster & { flagSrc: string };
        const el = document.createElement("button");
        el.type = "button";
        const isSelected = c.key === selectedCityKey;
        const isDown = c.onlineCount === 0;
        el.className = `pg-marker ${isDown ? "is-down" : "is-online"} ${isSelected ? "is-selected" : ""}`;
        el.title = `${c.geo.city} · ${c.onlineCount}/${c.items.length} 在线`;
        el.setAttribute("aria-label", `${c.geo.city} (${c.onlineCount}/${c.items.length} 在线)`);
        el.style.zIndex = isSelected ? "30" : "6";
        const renderContent = (src: string) => {
          const flagHtml = src
            ? `<img class="pg-marker-flag" src="${src}" alt="${c.geo.countryCode}" />`
            : `<span class="pg-marker-code">${c.geo.countryCode || c.geo.code}</span>`;
          el.innerHTML = `<i class="pg-dot"></i>${flagHtml}${c.items.length > 1 ? `<em>${c.items.length}</em>` : ""}`;
        };
        renderContent(c.flagSrc);
        if (!c.flagSrc && c.geo.countryCode) {
          void loadCountryFlagUrl(c.geo.countryCode).then((url) => {
            if (url) renderContent(url);
          });
        }
        el.onclick = (ev) => {
          ev.stopPropagation();
          focusCluster(c);
        };
        return el;
      });
  }, [clusters, selectedCityKey, focusCluster, flagUrls]);

  if (servers.length === 0) return null;

  return (
    <section className="pg-card" aria-label="全球服务器分布地球">
      <div className="pg-stage">
        {webglReady ? (
          <div ref={hostRef} className="pg-canvas" />
        ) : (
          <div className="pg-fallback">
            {clusters.map((c) => (
              <button
                key={c.key}
                type="button"
                className={`pg-fallback-pill ${c.key === selectedCityKey ? "is-selected" : ""}`}
                onClick={() => focusCluster(c)}
              >
                <CountryFlag countryCode={c.geo.countryCode} className="pg-flag" />
                <span>{c.geo.city}</span>
                <em>{c.onlineCount}/{c.items.length}</em>
              </button>
            ))}
          </div>
        )}

        {selectedCluster ? (
          <div className="pg-selected-dock">
            <div className="pg-dock-city">
              <CountryFlag countryCode={selectedCluster.geo.countryCode} className="pg-flag" />
              <strong>{selectedCluster.geo.city}</strong>
            </div>
            <div className="pg-dock-servers">
              {selectedCluster.items.map(({ server, index, label }) => (
                <button
                  key={server.monitoring_key || `${label}-${index}`}
                  type="button"
                  className={`pg-dock-srv ${server.online ? "is-on" : "is-off"}`}
                  onClick={() => onSelectServer?.(server, index)}
                >
                  <i />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="pg-dock-close"
              aria-label="关闭节点提示"
              onClick={() => setSelectedCityKey("")}
            >
              <X size={13} />
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
