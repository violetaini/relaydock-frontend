import { useEffect, useState } from "react";
import { api } from "./api";
import { Button } from "./ui";

type OfficialPlugin = { id: string; name: string; version: string; publisher: string; enabled: boolean; can_manage: boolean };

export function PluginCatalog() {
  const [plugins, setPlugins] = useState<OfficialPlugin[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const request = new AbortController();
    api.get<{ plugins: OfficialPlugin[] }>("/api/admin/plugins", { signal: request.signal }).then((result) => {
      if (!request.signal.aborted) setPlugins(result.plugins);
    }).catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, []);

  async function changeWebSSH(enabled: boolean) {
    setSaving(true);
    setMessage("");
    try {
      const saved = await api.put<{ enabled: boolean }>("/api/admin/plugins/webssh", { enabled });
      setPlugins((current) => current?.map((plugin) => plugin.id === "webssh" ? { ...plugin, enabled: saved.enabled } : plugin) ?? null);
    } catch {
      setMessage("暂时无法保存 WebSSH 设置，请重试。");
    } finally {
      setSaving(false);
    }
  }

  if (failed) return <p role="status">暂时无法读取插件状态。</p>;
  if (!plugins) return <p role="status">正在读取插件状态…</p>;
  return <>
    <ul className="settings-check-list">{plugins.map((plugin) => <li key={plugin.id}>
      <strong>{plugin.name}</strong> <span>{plugin.publisher} · v{plugin.version} · {plugin.enabled ? "已启用" : "已关闭"}</span>
      {plugin.id === "webssh" ? <>
        <p>创始管理员可在 Agent 详情的「终端」中连接受支持的服务器。</p>
        {plugin.can_manage ? <Button type="button" variant="secondary" disabled={saving} onClick={() => void changeWebSSH(!plugin.enabled)}>
          {plugin.enabled ? "全局关闭 WebSSH" : "全局启用 WebSSH"}
        </Button> : null}
      </> : null}
    </li>)}</ul>
    {message ? <p role="status">{message}</p> : null}
  </>;
}
