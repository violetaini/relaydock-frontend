import type { ReactNode } from "react";

export type NormalizedOS =
  | "windows"
  | "debian"
  | "ubuntu"
  | "alpine"
  | "centos"
  | "rocky"
  | "almalinux"
  | "fedora"
  | "arch"
  | "opensuse"
  | "openwrt"
  | "oracle"
  | "kali"
  | "raspbian"
  | "macos"
  | "freebsd"
  | "linux";

export function normalizeOSName(osName?: string, osVersion?: string): NormalizedOS | null {
  const combined = `${osName ?? ""} ${osVersion ?? ""}`.trim().toLowerCase();
  if (!combined) return null;
  if (combined.includes("windows")) return "windows";
  if (combined.includes("openwrt")) return "openwrt";
  if (combined.includes("ubuntu")) return "ubuntu";
  if (combined.includes("debian")) return "debian";
  if (combined.includes("alpine")) return "alpine";
  if (combined.includes("rocky")) return "rocky";
  if (combined.includes("alma")) return "almalinux";
  if (combined.includes("centos")) return "centos";
  if (combined.includes("fedora")) return "fedora";
  if (combined.includes("arch")) return "arch";
  if (combined.includes("opensuse") || combined.includes("suse")) return "opensuse";
  if (combined.includes("oracle") || osName?.trim().toLowerCase() === "ol") return "oracle";
  if (combined.includes("kali")) return "kali";
  if (combined.includes("raspbian")) return "raspbian";
  if (combined.includes("darwin") || combined.includes("macos") || combined.includes("mac os")) return "macos";
  if (combined.includes("freebsd")) return "freebsd";
  if (combined.includes("linux")) return "linux";
  return "linux";
}

function osLabel(kind: NormalizedOS, osVersion?: string): string {
  if (osVersion && osVersion.trim()) return osVersion.trim();
  const labels: Record<NormalizedOS, string> = {
    windows: "Windows",
    debian: "Debian",
    ubuntu: "Ubuntu",
    alpine: "Alpine Linux",
    centos: "CentOS",
    rocky: "Rocky Linux",
    almalinux: "AlmaLinux",
    fedora: "Fedora",
    arch: "Arch Linux",
    opensuse: "openSUSE",
    openwrt: "OpenWrt",
    oracle: "Oracle Linux",
    kali: "Kali Linux",
    raspbian: "Raspbian",
    macos: "macOS",
    freebsd: "FreeBSD",
    linux: "Linux",
  };
  return labels[kind];
}

function renderOSSvg(kind: NormalizedOS, size: number): ReactNode {
  switch (kind) {
    case "windows":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path fill="#0078D4" d="M2 3.5 11.2 2.2v9H2zm10.4-1.5L22 .7v10.5h-9.6zM2 12.4h9.2v9.1L2 20.2zm10.4 0H22v10.9l-9.6-1.4z" />
        </svg>
      );
    case "debian":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path
            fill="none"
            stroke="#E11D48"
            strokeWidth="2.1"
            strokeLinecap="round"
            d="M15.4 17.8c-2.5 1.8-6.4 1.6-8.4-.9-2.2-2.6-1.7-7 1.1-9.3 3-2.5 7.5-2.1 9.6.8 1.9 2.6 1.2 6.2-1.4 7.8-2.1 1.3-4.9.7-6-1.3-.9-1.7-.2-3.9 1.5-4.7 1.4-.6 3 .1 3.5 1.4.4 1-.2 2.1-1.2 2.4"
          />
        </svg>
      );
    case "ubuntu":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <circle cx="12" cy="12" r="5.5" fill="none" stroke="#F97316" strokeWidth="2.4" />
          <circle cx="12" cy="3.7" r="2.1" fill="#F97316" />
          <circle cx="4.8" cy="16.2" r="2.1" fill="#F97316" />
          <circle cx="19.2" cy="16.2" r="2.1" fill="#F97316" />
        </svg>
      );
    case "alpine":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path fill="#38BDF8" d="M12 2.5 21.5 12 12 21.5 2.5 12z" opacity="0.22" />
          <path fill="none" stroke="#38BDF8" strokeWidth="2" strokeLinejoin="round" d="M12 3 21 12l-9 9-9-9z" />
          <path fill="#38BDF8" d="m6.2 15.2 4.2-6.1 2.2 3 1.7-2.2 3.5 5.3z" />
        </svg>
      );
    case "openwrt":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="#38BDF8" strokeWidth="2" strokeDasharray="38 14" />
          <circle cx="12" cy="12" r="3" fill="#38BDF8" />
        </svg>
      );
    case "centos":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <rect x="4" y="4" width="7" height="7" rx="1.4" fill="#A855F7" />
          <rect x="13" y="4" width="7" height="7" rx="1.4" fill="#FACC15" />
          <rect x="4" y="13" width="7" height="7" rx="1.4" fill="#22C55E" />
          <rect x="13" y="13" width="7" height="7" rx="1.4" fill="#3B82F6" />
        </svg>
      );
    case "rocky":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="#10B981" strokeWidth="2.2" />
          <path fill="#10B981" d="m6.5 16.5 4.7-7.4 2.4 3.5 1.8-2.3 2.7 4.2a7 7 0 0 1-11.6 2z" />
        </svg>
      );
    case "almalinux":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path fill="none" stroke="#60A5FA" strokeWidth="2.1" strokeLinecap="round" d="M12 3v4M19.8 7.5l-3.5 2M19.8 16.5l-3.5-2M12 21v-4M4.2 16.5l3.5-2M4.2 7.5l3.5 2" />
          <circle cx="12" cy="12" r="3.2" fill="#F59E0B" />
        </svg>
      );
    case "fedora":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path fill="#3B82F6" d="M12 2.5A9.5 9.5 0 1 0 21.5 12v-1.2A8.3 8.3 0 0 0 12 2.5z" opacity="0.26" />
          <circle cx="12" cy="12" r="9" fill="none" stroke="#3B82F6" strokeWidth="2" />
          <path fill="none" stroke="#60A5FA" strokeWidth="2.2" strokeLinecap="round" d="M15.2 7.8a2.3 2.3 0 0 0-3.2 2.1v6.2M9.5 12h4.7" />
        </svg>
      );
    case "arch":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path fill="#0EA5E9" d="M12 2.5c-1.4 3.6-2.5 5.9-4.5 9.8-1.4 2.8-2.8 5.4-4.2 8.2 3-1.4 5.5-2.1 8.7-2.2a3.2 3.2 0 0 1-.8-2.2c0-1.9 1.1-3.3 2.4-3.3 1.3 0 2.3 1.4 2.3 3.3 0 .8-.3 1.6-.8 2.2 3.1.2 5.6.9 8.6 2.2-1.4-2.8-2.8-5.4-4.2-8.2-2-3.9-3.1-6.2-4.5-9.8z" />
        </svg>
      );
    case "opensuse":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="#84CC16" strokeWidth="2" />
          <circle cx="14" cy="10" r="2.2" fill="#84CC16" />
          <path fill="none" stroke="#84CC16" strokeWidth="2" strokeLinecap="round" d="M7.5 14.5c2 1.8 6.5 2 9 0" />
        </svg>
      );
    case "oracle":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <rect x="3" y="7.5" width="18" height="9" rx="4.5" fill="none" stroke="#EF4444" strokeWidth="2.4" />
        </svg>
      );
    case "kali":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path fill="none" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M4 16c4-1 7-4 8-10 1 4 4 6 8 7-3 1-5 3-6 6-2-2-6-2-10-3z" />
        </svg>
      );
    case "raspbian":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path fill="none" stroke="#22C55E" strokeWidth="2" strokeLinecap="round" d="M8.5 5.5c1.5 1.5 5.5 1.5 7 0" />
          <circle cx="12" cy="13.5" r="5.5" fill="none" stroke="#E11D48" strokeWidth="2.1" />
          <circle cx="12" cy="13.5" r="1.8" fill="#E11D48" />
        </svg>
      );
    case "macos":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path
            fill="currentColor"
            d="M16.6 12.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9-.7 0-1.8-.9-3-.9-1.5 0-2.9.9-3.7 2.2-1.6 2.8-.4 6.9 1.1 9.1.7 1.1 1.6 2.3 2.8 2.2 1.1 0 1.6-.7 3-.7s1.8.7 3 .7c1.2 0 2-1.1 2.7-2.2.9-1.3 1.2-2.5 1.2-2.6-.1 0-2.2-.8-2.2-3.4zM14.3 5.6c.6-.7 1-1.7.9-2.7-.9 0-1.9.6-2.5 1.3-.5.6-1 1.6-.9 2.6 1 .1 1.9-.5 2.5-1.2z"
          />
        </svg>
      );
    case "freebsd":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <circle cx="12" cy="13" r="6.8" fill="none" stroke="#EF4444" strokeWidth="2.1" />
          <path fill="none" stroke="#EF4444" strokeWidth="2" strokeLinecap="round" d="M6.8 8.2 4.5 4.8l3.8 1.1M17.2 8.2l2.3-3.4-3.8 1.1" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path fill="none" stroke="#FBBF24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" d="M12 4.2c2.8 0 4.5 2.1 4.5 5 0 2.5 1.5 4.4 1.5 6.8 0 2.2-2.4 3.8-6 3.8s-6-1.6-6-3.8c0-2.4 1.5-4.3 1.5-6.8 0-2.9 1.7-5 4.5-5z" />
          <circle cx="10.4" cy="9.2" r="0.9" fill="currentColor" />
          <circle cx="13.6" cy="9.2" r="0.9" fill="currentColor" />
          <path fill="#F59E0B" d="M10.2 11.4h3.6l-1.8 1.6z" />
        </svg>
      );
  }
}

export function OSIcon({
  osName,
  osVersion,
  size = 16,
  className = "",
}: {
  osName?: string;
  osVersion?: string;
  size?: number;
  className?: string;
}) {
  const kind = normalizeOSName(osName, osVersion);
  if (!kind) return null;
  const label = osLabel(kind, osVersion);
  return (
    <span
      className={`os-icon os-icon-${kind}${className ? ` ${className}` : ""}`}
      title={label}
      aria-label={label}
      data-os={kind}
    >
      {renderOSSvg(kind, size)}
    </span>
  );
}
