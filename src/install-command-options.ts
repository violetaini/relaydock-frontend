export type InstallCommandPlatform = "linux" | "windows" | "openwrt";

export interface InstallCommandOptions {
  githubProxy?: string;
  disableAutoUpdate?: boolean;
  disableWebSSH?: boolean;
}

export const DEFAULT_GITHUB_PROXY = "https://ghfast.top/";
export const GITHUB_PROXY_PRESETS = ["https://ghfast.top/", "https://gh-proxy.org/"] as const;

export function shellSingleQuote(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

export function powerShellSingleQuote(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function normalizeGitHubProxyInput(raw: string): {
  valid: boolean;
  normalized: string;
  error: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, normalized: "", error: "" };
  }
  if (/[\s'"`\\]/.test(trimmed)) {
    return { valid: false, normalized: "", error: "GitHub 代理地址不能包含空格或引号" };
  }
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { valid: false, normalized: "", error: "GitHub 代理地址格式无效，例如 https://ghfast.top/" };
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) {
    return { valid: false, normalized: "", error: "GitHub 代理必须使用 HTTPS 地址" };
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { valid: false, normalized: "", error: "GitHub 代理地址不能包含认证信息或查询参数" };
  }
  const serialized = `${parsed.origin}${parsed.pathname}`;
  return {
    valid: true,
    normalized: serialized.endsWith("/") ? serialized : `${serialized}/`,
    error: "",
  };
}

export function applyInstallCommandOptions(
  command: string,
  platform: InstallCommandPlatform,
  options: InstallCommandOptions,
): string {
  const trimmed = command.trim();
  if (!trimmed || trimmed.startsWith("#")) {
    return command;
  }

  if (platform === "windows") {
    const proxy = options.githubProxy?.trim() ?? "";
    const psAssignments: string[] = [];
    const psSaves: string[] = [];
    const psRestores: string[] = [];
    if (proxy) {
      psSaves.push("$oldGitHubProxy = $env:RELAYDOCK_GITHUB_PROXY");
      psAssignments.push(`$env:RELAYDOCK_GITHUB_PROXY = ${powerShellSingleQuote(proxy)}`);
      psRestores.push("$env:RELAYDOCK_GITHUB_PROXY = $oldGitHubProxy");
    }
    if (options.disableWebSSH) {
      psSaves.push("$oldWebSSH = $env:RELAYDOCK_WEBSSH");
      psAssignments.push("$env:RELAYDOCK_WEBSSH = '0'");
      psRestores.push("$env:RELAYDOCK_WEBSSH = $oldWebSSH");
    }
    if (psAssignments.length === 0) {
      return command;
    }
    const tryIdx = command.indexOf("try {");
    const finallyIdx = command.lastIndexOf("finally {");
    if (tryIdx !== -1 && finallyIdx > tryIdx) {
      const beforeTry = command.slice(0, tryIdx);
      const tryBody = command.slice(tryIdx + "try {".length, finallyIdx);
      const afterFinally = command.slice(finallyIdx + "finally {".length);
      const lastBrace = afterFinally.lastIndexOf("}");
      const secondLastBrace = lastBrace > 0 ? afterFinally.lastIndexOf("}", lastBrace - 1) : -1;
      if (lastBrace !== -1 && secondLastBrace !== -1) {
        const finallyBody = afterFinally.slice(0, secondLastBrace).trimEnd();
        const tail = afterFinally.slice(secondLastBrace);
        return `${beforeTry}${psSaves.join("; ")}; try { ${psAssignments.join("; ")};${tryBody}finally {${finallyBody}; ${psRestores.join("; ")} ${tail}`;
      }
    }
    return `${psAssignments.join("; ")}; ${command}`;
  }

  const envVars: string[] = [];
  if (options.githubProxy?.trim()) {
    envVars.push(`RELAYDOCK_GITHUB_PROXY=${shellSingleQuote(options.githubProxy.trim())}`);
  }
  if (platform === "linux" && options.disableAutoUpdate) {
    envVars.push("RELAYDOCK_AUTO_UPDATE='0'");
  }
  if (options.disableWebSSH) {
    envVars.push("RELAYDOCK_WEBSSH='0'");
  }
  if (envVars.length === 0) {
    return command;
  }
  const assignmentText = envVars.join(" ");

  // Keep each pasted line short. Apply options to sh, not the download process.
  if (platform === "openwrt" && command.endsWith("|sh)")) {
    return command.slice(0, -3) + "\n" + assignmentText + " sh)";
  }

  const existingEnvPattern = /(;\s*env\s+)(?=(?:[A-Z0-9_]+=(?:'[^']*'|[^\s]+)\s+)*(?:bash|sh)\b)/;
  if (existingEnvPattern.test(command)) {
    return command.replace(existingEnvPattern, `$1${assignmentText} `);
  }

  const installerTailPattern = /(;\s*)(bash|sh)(\s+"\$installer"\))$/;
  if (installerTailPattern.test(command)) {
    return command.replace(installerTailPattern, `$1env ${assignmentText} $2$3`);
  }

  return `${assignmentText} ${command}`;
}
