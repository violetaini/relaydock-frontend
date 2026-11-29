import { useRef, useState, type FormEvent } from "react";
import { CalendarPlus, Check, CircleAlert } from "lucide-react";
import { api, ApiError } from "./api";
import { Button, Dialog, Field, Spinner } from "./ui";

export type UserQuickAction = "enable" | "disable" | "renew";
type Outcome = { state: "updated" | "pending" | "failed" | "unknown"; message: string };
type RenewalTarget = { username: string; kind: string; id: number; name: string; before: string; after: string; reopen?: boolean };
type RenewalPreview = { as_of: string; targets: RenewalTarget[]; skipped: string[] };
const renewalPath = "/api/admin/users/management/renewal";
const labels = { enable: "启用", disable: "停用", renew: "续期" };
const states = { updated: "已完成", pending: "待同步", failed: "失败", unknown: "结果未确认" };
const resourceLabels: Record<string, string> = { package: "套餐", node: "节点", server: "服务器", forwarding: "转发" };
const targetKey = (target: RenewalTarget) => JSON.stringify([target.username, target.kind, target.id]);
const date = (value: string) => new Date(value).toLocaleDateString("zh-CN");

export async function setUserStatus(username: string, active: boolean, idempotencyKey?: string): Promise<Outcome> {
  const path = "/api/admin/users/status", body = { username, is_active: active };
  const response = idempotencyKey
    ? await api.post<{ status?: string }>(path, body, { idempotencyKey })
    : await api.post<{ status?: string }>(path, body);
  if (response?.status === "enable_pending") return { state: "pending", message: "账号已启用，部分远端访问仍待恢复" };
  if (response?.status === "disable_pending") return { state: "pending", message: "账号已停用，部分远端访问仍待撤销" };
  if (response?.status === "updated" || response?.status === "disabled") {
    return { state: "updated", message: active ? "账号已启用" : "账号已停用" };
  }
  return { state: "unknown", message: "请刷新后核对账号状态" };
}

export function UserQuickActionDialog({ action, usernames, targetName, onClose, onApplied }: {
  action: UserQuickAction; usernames: string[]; targetName?: string; onClose: () => void; onApplied: () => Promise<void>;
}) {
  const [days, setDays] = useState("30");
  const [preview, setPreview] = useState<RenewalPreview | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState("");
  const [outcomes, setOutcomes] = useState<(Outcome & { name: string })[]>([]);
  const busy = useRef(false);
  const renewal = action === "renew";
  const dayCount = Number(days);
  const validDays = Number.isInteger(dayCount) && dayCount >= 1 && dayCount <= 3650;
  const label = targetName ? labels[action] : `批量${labels[action]}`;
  const selectedTargets = preview?.targets.filter(target => chosen.includes(targetKey(target))) ?? [];
  const recipient = targetName && targetName !== usernames[0] ? `${targetName} · @${usernames[0]}` : targetName;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy.current || finished || (renewal && !validDays)) return;
    busy.current = true;
    setRunning(true);
    setError("");
    try {
      if (renewal && !preview) {
        const result = await api.post<RenewalPreview>(renewalPath, { usernames, days: dayCount, preview: true });
        setPreview(result);
        setChosen(result.targets.filter(target => target.kind === "package" && !target.reopen).map(targetKey));
        return;
      }
      const tasks = renewal ? selectedTargets.map(target => ({ username: target.username, target })) : usernames.map(username => ({ username, target: undefined }));
      if (!tasks.length) return;
      const batch = crypto.randomUUID();
      const results: typeof outcomes = [];
      for (const [index, { username, target }] of tasks.entries()) {
        let result: Outcome;
        const idempotencyKey = `${batch}:${index}`;
        try {
          if (target && preview) {
            const response = await api.post<{ target: RenewalTarget; warnings?: string[] }>(
              renewalPath, { days: dayCount, as_of: preview.as_of, target }, { idempotencyKey },
            );
            const expiry = response.target?.after;
            result = expiry ? {
              state: response.warnings?.length ? "pending" : "updated",
              message: `已延长至 ${date(expiry)}${response.warnings?.length ? ` · ${response.warnings.length} 项待同步` : ""}`,
            } : { state: "unknown", message: "请核对当前到期日后再操作" };
          } else {
            result = await setUserStatus(username, action === "enable", idempotencyKey);
          }
        } catch (reason) {
          const unknown = reason instanceof ApiError && (reason.status === 0 || reason.status >= 500);
          result = unknown ? { state: "unknown", message: renewal ? "请核对当前到期日后再续期" : "请刷新后核对账号状态" }
            : { state: "failed", message: reason instanceof Error ? reason.message : "操作失败" };
        }
        results.push({ name: target ? `${username} · ${target.name}` : username, ...result });
        setOutcomes([...results]);
      }
      setFinished(true);
      await onApplied();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "请求失败，请重试");
    } finally {
      busy.current = false;
      setRunning(false);
    }
  }

  return <Dialog title={label} description={recipient ?? `已选择 ${usernames.length} 位用户`} medium onClose={onClose} dismissible={!running}>
    {!finished || running ? <form className="um-quick-action" onSubmit={submit}>
      <p>{renewal ? "保留当前流量周期与账号状态。选择要延长的套餐或独立授权。"
        : action === "enable" ? "恢复登录及有效期内的授权访问。" : "停止登录并撤销当前节点与转发访问，保留授权配置。"}</p>
      {renewal && !preview && <>
        <Field label="延长天数"><input type="number" min={1} max={3650} required value={days} onChange={e => setDays(e.target.value)} disabled={running}/></Field>
        <div className="um-renew-days" role="group" aria-label="快捷续期天数">
          {[30, 60, 90].map(value => <Button type="button" key={value} variant={dayCount === value ? "primary" : "secondary"}
            aria-pressed={dayCount === value} disabled={running} onClick={() => setDays(String(value))}>{value} 天</Button>)}
        </div>
      </>}
      {preview && <>
        {preview.targets.length > 0 && <div className="um-renew-preview" role="group" aria-label="续期对象">
          {preview.targets.map(target => {
            const key = targetKey(target);
            return <label key={key}>
              <input type="checkbox" checked={chosen.includes(key)} disabled={running} onChange={event => {
                const checked = event.target.checked;
                setChosen(current => checked ? [...current, key] : current.filter(value => value !== key));
              }}/>
              <span><strong>{target.username} · {target.name}</strong><small>{target.reopen ? "恢复已到期套餐" : resourceLabels[target.kind]}</small></span>
              <span className="um-renew-date">{date(target.before)} → <strong>{date(target.after)}</strong></span>
            </label>;
          })}
        </div>}
        {!!preview.skipped.length && <p className="um-muted">暂无可续期授权：{preview.skipped.join("、")}</p>}
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="dialog-actions">
        <Button type="button" variant="secondary" onClick={preview ? () => setPreview(null) : onClose} disabled={running}>{preview ? "返回修改" : "取消"}</Button>
        <Button type="submit" variant={action === "disable" ? "danger" : "primary"} disabled={running || (renewal && (!validDays || (!!preview && !selectedTargets.length)))}>
          {running ? <Spinner label={preview || !renewal ? `已处理 ${outcomes.length} / ${renewal ? selectedTargets.length : usernames.length}` : "正在预览"}/>
            : <>{renewal && <CalendarPlus size={16}/>} {renewal && !preview ? "预览续期" : `确认${label}`}</>}
        </Button>
      </div>
    </form> : <>
      <p className="um-quick-summary" role="status">{Object.entries(states).map(([key, text]) => {
        const count = outcomes.filter(item => item.state === key).length;
        return count ? `${count} 项${text}` : null;
      }).filter(Boolean).join(" · ")}</p>
      <div className="um-batch-results">{outcomes.map((item, index) => <div key={index} className={item.state === "updated" ? undefined : "is-error"}>
        {item.state === "updated" ? <Check size={16} aria-hidden="true"/> : <CircleAlert size={16} aria-hidden="true"/>}
        <span><strong>{item.name} · {states[item.state]}</strong><small>{item.message}</small></span>
      </div>)}</div>
      <div className="dialog-actions"><Button onClick={onClose}>完成</Button></div>
    </>}
  </Dialog>;
}

