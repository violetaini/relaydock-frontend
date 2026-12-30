import type { RemoteServer } from "./types";

export type NocRegion = "global" | "asia" | "na" | "eu";

export interface GeoLocation {
  city: string;
  code: string;
  countryCode: string;
  lat: number;
  lng: number;
  region: Exclude<NocRegion, "global">;
}

interface GeoPreset extends GeoLocation {
  patterns: RegExp[];
}

const CITY_PRESETS: GeoPreset[] = [
  { city: "香港", code: "HKG", countryCode: "HK", lat: 22.32, lng: 114.17, region: "asia", patterns: [/\bhk[gt]?\b/i, /hong\s*kong/i, /香港/i, /港/] },
  { city: "台北", code: "TPE", countryCode: "TW", lat: 25.03, lng: 121.56, region: "asia", patterns: [/\btw\b/i, /\btpe\b/i, /taiwan/i, /taipei/i, /台湾|台灣|台北|臺北|seednet|hinet|fast-line/i] },
  { city: "东京", code: "NRT", countryCode: "JP", lat: 35.68, lng: 139.69, region: "asia", patterns: [/\bjp\b/i, /\btyo\b/i, /\bnrt\b/i, /tokyo/i, /东京|東京|日本/i] },
  { city: "大阪", code: "KIX", countryCode: "JP", lat: 34.69, lng: 135.50, region: "asia", patterns: [/\bkix\b/i, /osaka/i, /大阪/i] },
  { city: "新加坡", code: "SIN", countryCode: "SG", lat: 1.35, lng: 103.82, region: "asia", patterns: [/\bsg\b/i, /\bsin\b/i, /singapore/i, /新加坡|狮城/i] },
  { city: "首尔", code: "ICN", countryCode: "KR", lat: 37.57, lng: 126.98, region: "asia", patterns: [/\bkr\b/i, /\bicn\b/i, /seoul/i, /korea/i, /首尔|韩国|韓國/i] },
  { city: "北京", code: "PEK", countryCode: "CN", lat: 39.90, lng: 116.41, region: "asia", patterns: [/\bpek\b/i, /beijing/i, /北京/i] },
  { city: "上海", code: "SHA", countryCode: "CN", lat: 31.23, lng: 121.47, region: "asia", patterns: [/\bsha\b/i, /\bpvg\b/i, /shanghai/i, /上海/i] },
  { city: "广州", code: "CAN", countryCode: "CN", lat: 23.13, lng: 113.26, region: "asia", patterns: [/\bcan\b/i, /guangzhou/i, /广州|廣州|深圳|广东|广港/i] },
  { city: "圣何塞", code: "SJC", countryCode: "US", lat: 37.34, lng: -121.89, region: "na", patterns: [/\bsjc\b/i, /san\s*jose/i, /圣何塞|聖何塞/i] },
  { city: "洛杉矶", code: "LAX", countryCode: "US", lat: 34.05, lng: -118.24, region: "na", patterns: [/\blax\b/i, /\bla\b/i, /los\s*angeles/i, /洛杉矶|洛杉磯/i] },
  { city: "西雅图", code: "SEA", countryCode: "US", lat: 47.61, lng: -122.33, region: "na", patterns: [/\bsea\b/i, /seattle/i, /西雅图|西雅圖/i] },
  { city: "旧金山", code: "SFO", countryCode: "US", lat: 37.77, lng: -122.42, region: "na", patterns: [/\bsfo\b/i, /san\s*francisco/i, /旧金山|舊金山/i] },
  { city: "纽约", code: "NYC", countryCode: "US", lat: 40.71, lng: -74.01, region: "na", patterns: [/\bnyc\b/i, /\bjfk\b/i, /new\s*york/i, /纽约|紐約/i] },
  { city: "达拉斯", code: "DFW", countryCode: "US", lat: 32.78, lng: -96.80, region: "na", patterns: [/\bdfw\b/i, /dallas/i, /达拉斯/i] },
  { city: "多伦多", code: "YYZ", countryCode: "CA", lat: 43.65, lng: -79.38, region: "na", patterns: [/\byyz\b/i, /toronto/i, /多伦多|加拿大/i] },
  { city: "法兰克福", code: "FRA", countryCode: "DE", lat: 50.11, lng: 8.68, region: "eu", patterns: [/\bfra\b/i, /\bde\b/i, /frankfurt/i, /germany/i, /法兰克福|德国|德國/i] },
  { city: "伦敦", code: "LHR", countryCode: "GB", lat: 51.51, lng: -0.13, region: "eu", patterns: [/\blhr\b/i, /\blon\b/i, /\buk\b/i, /london/i, /伦敦|倫敦|英国|英國/i] },
  { city: "阿姆斯特丹", code: "AMS", countryCode: "NL", lat: 52.37, lng: 4.90, region: "eu", patterns: [/\bams\b/i, /\bnl\b/i, /amsterdam/i, /荷兰|阿姆斯特丹/i] },
  { city: "巴黎", code: "CDG", countryCode: "FR", lat: 48.86, lng: 2.35, region: "eu", patterns: [/\bcdg\b/i, /\bfr\b/i, /paris/i, /巴黎|法国/i] },
  { city: "悉尼", code: "SYD", countryCode: "AU", lat: -33.87, lng: 151.21, region: "asia", patterns: [/\bsyd\b/i, /\bau\b/i, /sydney/i, /悉尼|澳洲/i] },
];

const COUNTRY_FALLBACK: Record<string, GeoLocation> = {
  HK: { city: "香港", code: "HKG", countryCode: "HK", lat: 22.32, lng: 114.17, region: "asia" },
  TW: { city: "台北", code: "TPE", countryCode: "TW", lat: 25.03, lng: 121.56, region: "asia" },
  JP: { city: "东京", code: "NRT", countryCode: "JP", lat: 35.68, lng: 139.69, region: "asia" },
  SG: { city: "新加坡", code: "SIN", countryCode: "SG", lat: 1.35, lng: 103.82, region: "asia" },
  KR: { city: "首尔", code: "ICN", countryCode: "KR", lat: 37.57, lng: 126.98, region: "asia" },
  CN: { city: "中国", code: "CHN", countryCode: "CN", lat: 34.34, lng: 108.94, region: "asia" },
  US: { city: "美国", code: "USA", countryCode: "US", lat: 39.83, lng: -98.58, region: "na" },
  CA: { city: "多伦多", code: "YYZ", countryCode: "CA", lat: 43.65, lng: -79.38, region: "na" },
  DE: { city: "法兰克福", code: "FRA", countryCode: "DE", lat: 50.11, lng: 8.68, region: "eu" },
  GB: { city: "伦敦", code: "LHR", countryCode: "GB", lat: 51.51, lng: -0.13, region: "eu" },
  UK: { city: "伦敦", code: "LHR", countryCode: "GB", lat: 51.51, lng: -0.13, region: "eu" },
  NL: { city: "阿姆斯特丹", code: "AMS", countryCode: "NL", lat: 52.37, lng: 4.90, region: "eu" },
  FR: { city: "巴黎", code: "CDG", countryCode: "FR", lat: 48.86, lng: 2.35, region: "eu" },
  AU: { city: "悉尼", code: "SYD", countryCode: "AU", lat: -33.87, lng: 151.21, region: "asia" },
  RU: { city: "莫斯科", code: "MOW", countryCode: "RU", lat: 55.76, lng: 37.62, region: "eu" },
  MY: { city: "吉隆坡", code: "KUL", countryCode: "MY", lat: 3.14, lng: 101.69, region: "asia" },
  IN: { city: "孟买", code: "BOM", countryCode: "IN", lat: 19.08, lng: 72.88, region: "asia" },
};

export const REGION_CAMERA: Record<NocRegion, { lat: number; lng: number; altitude: number; label: string }> = {
  global: { lat: 28, lng: 168, altitude: 1.98, label: "全球" },
  asia: { lat: 24, lng: 118, altitude: 1.25, label: "亚太" },
  na: { lat: 37, lng: -102, altitude: 1.42, label: "北美" },
  eu: { lat: 50, lng: 10, altitude: 1.32, label: "欧洲" },
};

export function isServerAlive(server?: Pick<RemoteServer, "status" | "ws_connected"> | null): boolean {
  if (!server) return false;
  if (server.ws_connected) return true;
  const st = (server.status || "").toLowerCase();
  return st === "online" || st === "connected" || st === "active";
}

export function resolveServerGeo(server: Pick<RemoteServer, "id" | "name" | "country_code" | "domain">): GeoLocation {
  const haystack = `${server.name || ""} ${server.domain || ""}`;
  for (const preset of CITY_PRESETS) {
    if (preset.patterns.some((re) => re.test(haystack))) {
      return {
        city: preset.city,
        code: preset.code,
        countryCode: (server.country_code || preset.countryCode).toUpperCase(),
        lat: preset.lat,
        lng: preset.lng,
        region: preset.region,
      };
    }
  }
  const cc = (server.country_code || "").trim().toUpperCase();
  if (cc && COUNTRY_FALLBACK[cc]) {
    return COUNTRY_FALLBACK[cc];
  }
  // Deterministic fallback across Asia-Pacific so unknown hosts never stack on (0,0)
  const offset = (server.id % 7) * 4;
  return {
    city: server.name || `PoP #${server.id}`,
    code: cc || `N${server.id}`,
    countryCode: cc || "HK",
    lat: 22.3 + (offset % 12) - 4,
    lng: 114.1 + offset,
    region: "asia",
  };
}

export const REGION_COUNTRY_NAMES: Record<string, string> = {
  HK: "香港",
  TW: "台湾",
  JP: "日本",
  SG: "新加坡",
  KR: "韩国",
  CN: "中国",
  US: "美国",
  CA: "加拿大",
  DE: "德国",
  GB: "英国",
  UK: "英国",
  NL: "荷兰",
  FR: "法国",
  AU: "澳洲",
  RU: "俄罗斯",
  MY: "马来西亚",
  IN: "印度",
  TR: "土耳其",
  VN: "越南",
  TH: "泰国",
  ID: "印尼",
  PH: "菲律宾",
  BR: "巴西",
  SE: "瑞典",
  CH: "瑞士",
  IT: "意大利",
  ES: "西班牙",
  PL: "波兰",
  FI: "芬兰",
  NO: "挪威",
};

export function resolveProbeRegionLabel(countryCode: string, fallbackCity?: string): string {
  const code = (countryCode || "").trim().toUpperCase();
  if (code && REGION_COUNTRY_NAMES[code]) return REGION_COUNTRY_NAMES[code];
  return fallbackCity || code || "其他";
}

export function resolveProbeServerGeo(
  server: { name?: string; country_code?: string },
  index: number,
  showName = true,
): GeoLocation & { key: string; label: string } {
  const label = showName && server.name ? server.name : `服务器 #${index + 1}`;
  const geo = resolveServerGeo({
    id: index + 1,
    name: server.name || label,
    country_code: server.country_code,
    domain: "",
  });
  return { ...geo, key: `${geo.code}-${geo.city}`, label };
}

export function formatCoords(lat: number, lng: number): string {
  const latDir = lat >= 0 ? "N" : "S";
  const lngDir = lng >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(2)}°${latDir}, ${Math.abs(lng).toFixed(2)}°${lngDir}`;
}

export function formatMbps(bytesPerSec?: number): string {
  const val = Math.max(0, Number(bytesPerSec || 0)) * 8 / 1_000_000;
  if (val >= 100) return `${val.toFixed(0)} Mbps`;
  if (val >= 10) return `${val.toFixed(1)} Mbps`;
  return `${val.toFixed(2)} Mbps`;
}
