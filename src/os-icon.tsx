import type { ReactNode } from "react";

export type NormalizedOS =
  | "windows"
  | "debian"
  | "ubuntu"
  | "alpine"
  | "centos"
  | "rocky"
  | "almalinux"
  | "redhat"
  | "fedora"
  | "arch"
  | "manjaro"
  | "mint"
  | "gentoo"
  | "nixos"
  | "opensuse"
  | "openwrt"
  | "istoreos"
  | "armbian"
  | "oracle"
  | "kali"
  | "raspbian"
  | "proxmox"
  | "synology"
  | "unraid"
  | "alibaba"
  | "huawei"
  | "opencloud"
  | "macos"
  | "freebsd"
  | "linux";

const osAssets = import.meta.glob<string>("./assets/os/*", {
  eager: true,
  query: "?url&no-inline",
  import: "default",
});

const OS_ASSET_FILE: Partial<Record<NormalizedOS, string>> = {
  windows: "os-windows.svg",
  debian: "os-debian.svg",
  ubuntu: "os-ubuntu.svg",
  alpine: "os-alpine.webp",
  centos: "os-centos.svg",
  rocky: "os-rocky.svg",
  almalinux: "os-alma.svg",
  redhat: "os-redhat.svg",
  fedora: "os-fedora.svg",
  arch: "os-arch.svg",
  manjaro: "os-manjaro.svg",
  mint: "os-mint.svg",
  gentoo: "os-gentoo.svg",
  nixos: "os-nix.svg",
  opensuse: "os-openSUSE.svg",
  openwrt: "os-openwrt.svg",
  istoreos: "os-istore.png",
  armbian: "os-armbian.svg",
  kali: "os-kail.svg",
  proxmox: "os-proxmox.ico",
  synology: "os-synology.ico",
  unraid: "os-unraid.svg",
  alibaba: "os-alibaba.svg",
  huawei: "os-huawei.svg",
  opencloud: "os-opencloud.svg",
  macos: "os-macos.svg",
  freebsd: "os-freebsd.svg",
  linux: "linux.svg",
};

export function normalizeOSName(osName?: string, osVersion?: string): NormalizedOS | null {
  const combined = `${osName ?? ""} ${osVersion ?? ""}`.trim().toLowerCase();
  if (!combined) return null;
  if (combined.includes("windows")) return "windows";
  if (combined.includes("istoreos") || combined.includes("istore")) return "istoreos";
  if (combined.includes("immortalwrt") || combined.includes("openwrt") || combined.includes("lede") || combined.includes("qwrt")) return "openwrt";
  if (combined.includes("armbian")) return "armbian";
  if (combined.includes("ubuntu") || combined.includes("elementary")) return "ubuntu";
  if (combined.includes("raspbian")) return "raspbian";
  if (combined.includes("debian")) return "debian";
  if (combined.includes("alpine")) return "alpine";
  if (combined.includes("rocky")) return "rocky";
  if (combined.includes("alma")) return "almalinux";
  if (combined.includes("centos")) return "centos";
  if (combined.includes("redhat") || combined.includes("red hat") || combined.includes("rhel")) return "redhat";
  if (combined.includes("fedora")) return "fedora";
  if (combined.includes("manjaro")) return "manjaro";
  if (combined.includes("arch")) return "arch";
  if (combined.includes("mint")) return "mint";
  if (combined.includes("gentoo")) return "gentoo";
  if (combined.includes("nixos") || combined.includes("nix os")) return "nixos";
  if (combined.includes("opensuse") || combined.includes("suse")) return "opensuse";
  if (combined.includes("oracle") || osName?.trim().toLowerCase() === "ol") return "oracle";
  if (combined.includes("kali")) return "kali";
  if (combined.includes("proxmox")) return "proxmox";
  if (combined.includes("synology") || combined.includes(" dsm")) return "synology";
  if (combined.includes("unraid")) return "unraid";
  if (combined.includes("alibaba") || combined.includes("alinux")) return "alibaba";
  if (combined.includes("huawei") || combined.includes("euleros")) return "huawei";
  if (combined.includes("opencloud")) return "opencloud";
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
    redhat: "Red Hat",
    fedora: "Fedora",
    arch: "Arch Linux",
    manjaro: "Manjaro",
    mint: "Linux Mint",
    gentoo: "Gentoo",
    nixos: "NixOS",
    opensuse: "openSUSE",
    openwrt: "OpenWrt",
    istoreos: "iStoreOS",
    armbian: "Armbian",
    oracle: "Oracle Linux",
    kali: "Kali Linux",
    raspbian: "Raspbian",
    proxmox: "Proxmox VE",
    synology: "Synology DSM",
    unraid: "Unraid",
    alibaba: "Alibaba Cloud Linux",
    huawei: "Huawei Cloud EulerOS",
    opencloud: "OpenCloudOS",
    macos: "macOS",
    freebsd: "FreeBSD",
    linux: "Linux",
  };
  return labels[kind];
}

function renderOSMedia(kind: NormalizedOS, size: number): ReactNode {
  const fileName = OS_ASSET_FILE[kind];
  if (fileName) {
    const assetSrc = osAssets[`./assets/os/${fileName}`];
    if (assetSrc) {
      return (
        <img
          src={assetSrc}
          width={size}
          height={size}
          alt=""
          aria-hidden="true"
          className="os-icon-img"
        />
      );
    }
  }
  switch (kind) {
    case "oracle":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <rect x="2.5" y="7" width="19" height="10" rx="5" fill="none" stroke="#F80000" strokeWidth="2.6" />
        </svg>
      );
    case "raspbian":
      return (
        <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
          <path fill="none" stroke="#22C55E" strokeWidth="2" strokeLinecap="round" d="M8.5 5.5c1.5 1.5 5.5 1.5 7 0" />
          <circle cx="12" cy="13.5" r="5.5" fill="none" stroke="#C51A4A" strokeWidth="2.2" />
          <circle cx="12" cy="13.5" r="2" fill="#C51A4A" />
        </svg>
      );
    default:
      return null;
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
      {renderOSMedia(kind, size)}
    </span>
  );
}
