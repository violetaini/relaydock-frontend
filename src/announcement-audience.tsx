import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import type { NodeItem } from "./types";

export const allRecipients = "所有适用用户";

export function announcementNodeLabel(node: NodeItem) {
  return node.node_name || "节点 #" + node.id;
}

export function AnnouncementAudiencePicker({ nodes, value, onChange, error }: {
  nodes: NodeItem[] | null;
  value: string;
  onChange: (value: string) => void;
  error: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const labelID = useId();
  const panelID = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) searchInput.current?.focus(); }, [open]);

  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (nodes ?? []).filter(node => {
    const keywords = [announcementNodeLabel(node), node.original_server, node.protocol, node.tag, ...(node.tags ?? []), node.id].join(" ").toLowerCase();
    return terms.every(term => keywords.includes(term));
  });
  const selected = nodes?.find(node => String(node.id) === value);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  const choose = (id: string) => {
    onChange(id);
    close();
  };

  return <div className="field announcement-audience" onKeyDown={event => {
    if (open && event.key === "Escape") {
      event.stopPropagation();
      close();
    }
  }}>
    <span className="field-label" id={labelID}>接收范围</span>
    <button type="button" className="button button-secondary announcement-audience-trigger" ref={trigger} aria-labelledby={labelID + " " + labelID + "-selected"}
      aria-expanded={open} aria-controls={open ? panelID : undefined} onClick={() => { setSearch(""); setOpen(!open); }}>
      <span id={labelID + "-selected"}>{value === "0" ? allRecipients : selected ? announcementNodeLabel(selected) : "节点 #" + value}</span><ChevronDown size={16} aria-hidden="true"/>
    </button>
    {open && <div className="announcement-audience-panel" id={panelID}>
      <div className="search-box announcement-audience-search"><Search size={16}/><input ref={searchInput} type="search" aria-label="筛选节点"
        placeholder="搜索名称、服务器、协议或标签" value={search} onChange={event => setSearch(event.target.value)}
        onKeyDown={event => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (matches.length === 1) choose(String(matches[0].id));
        }}/></div>
      <div className="announcement-audience-options" role="group" aria-label="可选接收范围">
        <button type="button" className="announcement-audience-option" aria-pressed={value === "0"} onClick={() => choose("0")}>
          <span>{allRecipients}</span>{value === "0" && <Check size={16} aria-hidden="true"/>}
        </button>
        {matches.map(node => {
          const id = String(node.id);
          const detail = [node.original_server, node.protocol].filter(Boolean).join(" · ");
          return <button key={id} type="button" className="announcement-audience-option" aria-pressed={id === value} onClick={() => choose(id)}>
            <span>{announcementNodeLabel(node)}{detail && <small>{detail}</small>}</span>{id === value && <Check size={16} aria-hidden="true"/>}
          </button>;
        })}
        {error || nodes === null || !matches.length ? <p className="announcement-audience-empty" role="status">
          {error || (nodes === null ? "正在加载节点" : terms.length ? "没有匹配的节点" : "暂无节点")}
        </p> : null}
      </div>
    </div>}
    <small>按套餐包含的节点缩小范围</small>
  </div>;
}
