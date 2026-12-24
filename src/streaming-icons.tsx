import { normalizeCountryCode } from "./country-flag";

export const STREAMING_SERVICE_ORDER = [
  "netflix",
  "disney",
  "youtube",
  "chatgpt",
  "spotify",
  "tiktok",
  "max",
  "primevideo",
  "appletv",
  "bilibili",
  "meta",
  "instagram",
] as const;

export const ADMIN_ONLY_STREAMING_SERVICES = new Set<string>(["meta", "instagram"]);

export function isPublicStreamingService(service: string): boolean {
  return !ADMIN_ONLY_STREAMING_SERVICES.has(service);
}

export const streamingServiceNames: Record<string, string> = {
  netflix: "Netflix",
  disney: "Disney+",
  youtube: "YouTube",
  chatgpt: "ChatGPT",
  spotify: "Spotify",
  tiktok: "TikTok",
  max: "HBO Max",
  primevideo: "Prime Video",
  appletv: "Apple TV+",
  bilibili: "Bilibili",
  meta: "Meta",
  instagram: "Instagram",
};

export const streamingServiceShortNames: Record<string, string> = {
  netflix: "Netflix",
  disney: "Disney+",
  youtube: "YouTube",
  chatgpt: "ChatGPT",
  spotify: "Spotify",
  tiktok: "TikTok",
  max: "Max",
  primevideo: "Prime",
  appletv: "Apple TV+",
  bilibili: "Bilibili",
  meta: "Meta",
  instagram: "IGAudio",
};

export function sortStreamingServices<T extends { service: string }>(items: T[]): T[] {
  const rank = new Map<string, number>(STREAMING_SERVICE_ORDER.map((s, i) => [s, i]));
  return [...items].sort((a, b) => (rank.get(a.service) ?? 99) - (rank.get(b.service) ?? 99));
}

const REGION_NAME_TO_ISO: Record<string, string> = {
  // Chinese region names (e.g. from Bilibili / localized probes)
  中国: "CN",
  中国大陆: "CN",
  大陆: "CN",
  内地: "CN",
  香港: "HK",
  中国香港: "HK",
  台湾: "TW",
  台灣: "TW",
  中国台湾: "TW",
  澳门: "MO",
  澳門: "MO",
  日本: "JP",
  美国: "US",
  美國: "US",
  新加坡: "SG",
  韩国: "KR",
  韓國: "KR",
  英国: "GB",
  英國: "GB",
  德国: "DE",
  德國: "DE",
  法国: "FR",
  法國: "FR",
  加拿大: "CA",
  澳大利亚: "AU",
  澳洲: "AU",
  荷兰: "NL",
  荷蘭: "NL",
  俄罗斯: "RU",
  俄羅斯: "RU",
  印度: "IN",
  马来西亚: "MY",
  馬來西亞: "MY",
  泰国: "TH",
  泰國: "TH",
  越南: "VN",
  菲律宾: "PH",
  菲律賓: "PH",
  印度尼西亚: "ID",
  印尼: "ID",
  土耳其: "TR",
  阿根廷: "AR",
  巴西: "BR",
  瑞士: "CH",
  瑞典: "SE",
  挪威: "NO",
  芬兰: "FI",
  波兰: "PL",
  意大利: "IT",
  西班牙: "ES",
  爱尔兰: "IE",
  乌克兰: "UA",
  以色列: "IL",
  阿联酋: "AE",
  南非: "ZA",
  新西兰: "NZ",
  墨西哥: "MX",
  智利: "CL",
  // Common English names / aliases
  UK: "GB",
  USA: "US",
  CHINA: "CN",
  JAPAN: "JP",
  TAIWAN: "TW",
  "HONG KONG": "HK",
  SINGAPORE: "SG",
  KOREA: "KR",
  "SOUTH KOREA": "KR",
  GERMANY: "DE",
  FRANCE: "FR",
  CANADA: "CA",
  AUSTRALIA: "AU",
  NETHERLANDS: "NL",
  RUSSIA: "RU",
  INDIA: "IN",
  MALAYSIA: "MY",
  THAILAND: "TH",
  VIETNAM: "VN",
  TURKEY: "TR",
  ARGENTINA: "AR",
  BRAZIL: "BR",
};

export interface ResolvedStreamingRegion {
  countryCode?: string;
  label: string;
}

/**
 * Resolves a streaming unlock region string (ISO code like "US"/"JP" or Chinese name like "美国"/"香港")
 * to an ISO country code for rendering a crisp flag plus a concise display label.
 * When `region` is empty and no explicit fallback is provided, returns no countryCode so
 * proxy/split-routed nodes never display a misleading server-location flag (e.g. CN).
 */
export function resolveStreamingRegion(
  region?: string,
  fallbackCountryCode?: string,
): ResolvedStreamingRegion {
  const raw = (region ?? "").trim();
  if (raw) {
    const directISO = normalizeCountryCode(raw);
    if (directISO) {
      return { countryCode: directISO, label: directISO };
    }
    const mapped = REGION_NAME_TO_ISO[raw] ?? REGION_NAME_TO_ISO[raw.toUpperCase()];
    if (mapped) {
      return { countryCode: mapped, label: mapped };
    }
    // Extract embedded 2-letter code like "US (Native)" or "HK-DNS"
    const embedded = raw.match(/\b([A-Za-z]{2})\b/);
    if (embedded) {
      const code = normalizeCountryCode(embedded[1]);
      if (code) return { countryCode: code, label: code };
    }
    return { countryCode: normalizeCountryCode(fallbackCountryCode), label: raw };
  }
  const fallback = normalizeCountryCode(fallbackCountryCode);
  return {
    countryCode: fallback,
    label: fallback ?? "解锁",
  };
}

// Brand icons (Simple Icons, CC0) + custom clean SVG marks for all 10 platforms.
export const streamingBrandIcons: Record<string, { fill: string; paths: string[] }> = {
  netflix: {
    fill: "#E50914",
    paths: [
      "m5.398 0 8.348 23.602c2.346.059 4.856.398 4.856.398L10.113 0H5.398zm8.489 0v9.172l4.715 13.33V0h-4.715zM5.398 1.5V24c1.873-.225 2.81-.312 4.715-.398V14.83L5.398 1.5z",
    ],
  },
  youtube: {
    fill: "#FF0000",
    paths: [
      "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z",
    ],
  },
  chatgpt: {
    fill: "#10A37F",
    paths: [
      "M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365 2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5Z",
    ],
  },
  spotify: {
    fill: "#1ED760",
    paths: [
      "M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z",
    ],
  },
  tiktok: {
    fill: "currentColor",
    paths: [
      "M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z",
    ],
  },
  bilibili: {
    fill: "#00A1D6",
    paths: [
      "M17.813 4.653h.854c1.51.054 2.769.578 3.773 1.574 1.004.995 1.524 2.249 1.56 3.76v7.36c-.036 1.51-.556 2.769-1.56 3.773s-2.262 1.524-3.773 1.56H5.333c-1.51-.036-2.769-.556-3.773-1.56S.036 18.858 0 17.347v-7.36c.036-1.511.556-2.765 1.56-3.76 1.004-.996 2.262-1.52 3.773-1.574h.774l-1.174-1.12a1.234 1.234 0 0 1-.373-.906c0-.356.124-.658.373-.907l.027-.027c.267-.249.573-.373.92-.373.347 0 .653.124.92.373L9.653 4.44c.071.071.134.142.187.213h4.267a.836.836 0 0 1 .16-.213l2.853-2.747c.267-.249.573-.373.92-.373.347 0 .662.151.929.4.267.249.391.551.391.907 0 .355-.124.657-.373.906zM5.333 7.24c-.746.018-1.373.276-1.88.773-.506.498-.769 1.13-.786 1.894v7.52c.017.764.28 1.395.786 1.893.507.498 1.134.756 1.88.773h13.334c.746-.017 1.373-.275 1.88-.773.506-.498.769-1.129.786-1.893v-7.52c-.017-.765-.28-1.396-.786-1.894-.507-.497-1.134-.755-1.88-.773zM8 11.107c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c0-.373.129-.689.386-.947.258-.257.574-.386.947-.386zm8 0c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c.017-.391.15-.711.4-.96.249-.249.56-.373.933-.373Z",
    ],
  },
  appletv: {
    fill: "currentColor",
    paths: [
      "M20.57 17.735h-1.815l-3.34-9.203h1.633l2.02 5.987c.075.231.273.9.586 2.012l.297-.997.33-1.006 2.094-6.004H24zm-5.344-.066a5.76 5.76 0 0 1-1.55.207c-1.23 0-1.84-.693-1.84-2.087V9.646h-1.063V8.532h1.121V7.081l1.476-.602v2.062h1.707v1.113H13.38v5.805c0 .446.074.75.214.932.14.182.396.264.75.264.207 0 .495-.041.883-.115zm-7.29-5.343c.017 1.764 1.55 2.358 1.567 2.366-.017.042-.248.842-.808 1.658-.487.71-.99 1.418-1.79 1.435-.783.016-1.03-.462-1.93-.462-.89 0-1.17.445-1.913.478-.758.025-1.344-.775-1.838-1.484-.998-1.451-1.765-4.098-.734-5.88.51-.89 1.426-1.451 2.416-1.46.75-.016 1.468.512 1.93.512.461 0 1.327-.627 2.234-.536.38.016 1.452.157 2.136 1.154-.058.033-1.278.743-1.27 2.219M6.468 7.988c.404-.495.685-1.18.61-1.864-.585.025-1.294.388-1.723.883-.38.437-.71 1.138-.619 1.806.652.05 1.328-.338 1.732-.825Z",
    ],
  },
  max: {
    fill: "currentColor",
    paths: [
      "M3.784 8.716c-.655 0-1.32.29-2.173.946v-.78H0v6.236h1.715V11.24c.749-.592 1.091-.78 1.372-.78.333 0 .551.209.551.729v3.928h1.715V11.23c.748-.582 1.081-.769 1.372-.769.333 0 .55.208.55.728v3.928H8.99v-4.53c0-1.403-.8-1.871-1.57-1.871-.654 0-1.32.27-2.192.936-.28-.697-.894-.936-1.444-.936zm8.689 0c-1.705 0-3.118 1.466-3.118 3.284 0 1.82 1.413 3.285 3.118 3.285.842 0 1.57-.312 2.131-.988v.82h1.632V8.883h-1.632v.822c-.561-.676-1.29-.988-2.131-.988zm4.064.166c.707 1.102 1.507 2.09 2.443 3.077a26.593 26.593 0 0 0-2.443 3.16h2.069a13.603 13.603 0 0 1 1.673-2.183 14.067 14.067 0 0 1 1.632 2.182H24a25.142 25.142 0 0 0-2.432-3.16A23.918 23.918 0 0 0 24 8.883h-2.047a14.65 14.65 0 0 1-1.674 2.11 13.357 13.357 0 0 1-1.674-2.11zm-3.804 1.279c1.018 0 1.84.82 1.84 1.84a1.837 1.837 0 0 1-1.84 1.839c-1.019 0-1.84-.82-1.84-1.84 0-1.018.821-1.84 1.84-1.84zm0 .415c-.78 0-1.414.633-1.414 1.423s.634 1.424 1.413 1.424c.78 0 1.414-.634 1.414-1.424s-.634-1.424-1.414-1.424z",
    ],
  },
  meta: {
    fill: "#0081FB",
    paths: [
      "M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z",
    ],
  },
};

export function StreamingServiceIcon({ service, size = 18 }: { service: string; size?: number }) {
  if (service === "disney") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <defs>
          <linearGradient id="rd-disney-arc" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#6366f1" />
          </linearGradient>
        </defs>
        <path
          d="M3.2 10.6C6.4 5.8 14.8 4.4 20.6 8.2"
          fill="none"
          stroke="url(#rd-disney-arc)"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <text
          x="11.5"
          y="19.5"
          textAnchor="middle"
          fontSize="11.2"
          fontWeight="800"
          fontFamily="system-ui, -apple-system, sans-serif"
          fill="#60a5fa"
        >
          D+
        </text>
      </svg>
    );
  }
  if (service === "primevideo") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <text
          x="12"
          y="13.5"
          textAnchor="middle"
          fontSize="8.6"
          fontWeight="800"
          fontFamily="system-ui, -apple-system, sans-serif"
          fill="#00A8E1"
        >
          prime
        </text>
        <path
          d="M4.5 16.5c4.6 3.1 10.4 3.1 14.8-.2m-.9-.4 1.7.2-.4 1.7"
          fill="none"
          stroke="#00A8E1"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (service === "instagram") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <defs>
          <linearGradient id="rd-ig-grad" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#f09433" />
            <stop offset="35%" stopColor="#e6683c" />
            <stop offset="65%" stopColor="#dc2743" />
            <stop offset="100%" stopColor="#bc1888" />
          </linearGradient>
        </defs>
        <rect x="2.2" y="2.2" width="19.6" height="19.6" rx="5.6" fill="none" stroke="url(#rd-ig-grad)" strokeWidth="2.1" />
        <circle cx="12" cy="12" r="4.2" fill="none" stroke="url(#rd-ig-grad)" strokeWidth="2.1" />
        <circle cx="17.2" cy="6.8" r="1.25" fill="#dc2743" />
      </svg>
    );
  }
  const icon = streamingBrandIcons[service];
  if (!icon) {
    return (
      <span className="streaming-brand-fallback" style={{ fontSize: Math.max(10, size - 5) }}>
        {service.slice(0, 2).toUpperCase()}
      </span>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={icon.fill} aria-hidden="true">
      {icon.paths.map((d) => (
        <path key={d.slice(0, 24)} d={d} />
      ))}
    </svg>
  );
}
