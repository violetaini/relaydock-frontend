import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, Field } from "./ui";

export interface OutboundCustomRule {
  type: "domain" | "ip";
  values: string[];
  outbound_tag: string;
}

export interface OutboundPolicy {
  google_ipv4?: boolean;
  google_warp?: boolean;
  block_cn_ip?: boolean;
  force_ipv4?: boolean;
  openai_ipv4?: boolean;
  streaming_warp?: boolean;
  block_ads?: boolean;
  block_bt?: boolean;
  custom_rules?: OutboundCustomRule[];
}

export function hasOutboundPolicy(policy?: OutboundPolicy | null): boolean {
  if (!policy) return false;
  return Boolean(
    policy.google_ipv4 ||
      policy.google_warp ||
      policy.block_cn_ip ||
      policy.force_ipv4 ||
      policy.openai_ipv4 ||
      policy.streaming_warp ||
      policy.block_ads ||
      policy.block_bt ||
      (policy.custom_rules && policy.custom_rules.length > 0),
  );
}

const PRESET_TOGGLES: Array<{ key: keyof Omit<OutboundPolicy, "custom_rules">; label: string; hint: string }> = [
  { key: "google_ipv4", label: "谷歌走 IPv4", hint: "geosite:google → IPv4" },
  { key: "google_warp", label: "谷歌套 WARP", hint: "geosite:google → warp" },
  { key: "block_cn_ip", label: "屏蔽 CN IP", hint: "geoip:cn → blocked" },
  { key: "force_ipv4", label: "全局强制 IPv4", hint: "所有流量 → IPv4" },
  { key: "openai_ipv4", label: "OpenAI 走 IPv4", hint: "geosite:openai → IPv4" },
  { key: "streaming_warp", label: "AI/流媒体走 WARP", hint: "OpenAI / Netflix → warp" },
  { key: "block_ads", label: "屏蔽广告", hint: "geosite:category-ads-all → blocked" },
  { key: "block_bt", label: "屏蔽 BT 下载", hint: "bittorrent → blocked" },
];

export function OutboundPolicyEditor({
  value,
  onChange,
  disabled = false,
  title = "快捷出站要求",
  description = "仅对当前节点（inboundTag）生效，不影响同服务器其他节点",
}: {
  value: OutboundPolicy;
  onChange: (next: OutboundPolicy) => void;
  disabled?: boolean;
  title?: string;
  description?: string;
}) {
  const [ruleType, setRuleType] = useState<"domain" | "ip">("domain");
  const [ruleValues, setRuleValues] = useState("");
  const [ruleOutbound, setRuleOutbound] = useState("IPv4");

  const togglePreset = (key: keyof Omit<OutboundPolicy, "custom_rules">) => {
    onChange({
      ...value,
      [key]: !value[key],
    });
  };

  const customRules = value.custom_rules ?? [];

  const addCustomRule = () => {
    const parsed = ruleValues
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (!parsed.length || !ruleOutbound.trim()) return;
    onChange({
      ...value,
      custom_rules: [
        ...customRules,
        {
          type: ruleType,
          values: parsed,
          outbound_tag: ruleOutbound.trim(),
        },
      ],
    });
    setRuleValues("");
  };

  const removeCustomRule = (index: number) => {
    onChange({
      ...value,
      custom_rules: customRules.filter((_, idx) => idx !== index),
    });
  };

  return (
    <div className="nw-outbound-policy" role="group" aria-label={title}>
      <div className="nw-outbound-policy-head">
        <strong>{title}</strong>
        <small>{description}</small>
      </div>
      <div className="nw-outbound-presets">
        {PRESET_TOGGLES.map((item) => {
          const active = Boolean(value[item.key]);
          return (
            <button
              key={item.key}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              className={active ? "is-active" : undefined}
              title={item.hint}
              onClick={() => togglePreset(item.key)}
            >
              <span>{item.label}</span>
              <small>{item.hint}</small>
            </button>
          );
        })}
      </div>

      <details className="nw-outbound-custom" open={customRules.length > 0}>
        <summary>自定义出站规则{customRules.length > 0 ? `（${customRules.length} 条）` : ""}</summary>
        <div className="nw-outbound-custom-body">
          {customRules.length > 0 ? (
            <ul className="nw-outbound-rule-list">
              {customRules.map((rule, index) => (
                <li key={`${rule.type}-${rule.outbound_tag}-${index}`}>
                  <span>
                    <strong>{rule.type === "ip" ? "IP" : "域名"}</strong> · <code>{rule.values.join(", ")}</code> → <code>{rule.outbound_tag}</code>
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={disabled}
                    aria-label={`删除自定义出站规则 ${index + 1}`}
                    onClick={() => removeCustomRule(index)}
                  >
                    <Trash2 size={14} />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="nw-outbound-rule-builder">
            <Field label="匹配类型">
              <select
                aria-label="自定义规则类型"
                disabled={disabled}
                value={ruleType}
                onChange={(event) => setRuleType(event.target.value as "domain" | "ip")}
              >
                <option value="domain">域名 / Geosite</option>
                <option value="ip">IP / GeoIP</option>
              </select>
            </Field>
            <Field label="目标出站">
              <select
                aria-label="自定义规则目标出站"
                disabled={disabled}
                value={ruleOutbound}
                onChange={(event) => setRuleOutbound(event.target.value)}
              >
                <option value="IPv4">IPv4 (UseIPv4)</option>
                <option value="blocked">blocked (屏蔽)</option>
                <option value="warp">warp (WARP)</option>
                <option value="warp-v4">warp-v4</option>
                <option value="warp-v6">warp-v6</option>
                <option value="direct">direct (直连)</option>
              </select>
            </Field>
            <Field label="匹配值（逗号分隔）">
              <input
                aria-label="自定义规则匹配值"
                disabled={disabled}
                value={ruleValues}
                onChange={(event) => setRuleValues(event.target.value)}
                placeholder={ruleType === "domain" ? "geosite:apple, example.com" : "geoip:private, 1.1.1.1/32"}
              />
            </Field>
            <Button type="button" variant="secondary" disabled={disabled || !ruleValues.trim()} onClick={addCustomRule}>
              <Plus size={15} />
              添加规则
            </Button>
          </div>
        </div>
      </details>
    </div>
  );
}
