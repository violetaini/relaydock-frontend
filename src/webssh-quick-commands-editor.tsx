import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2 } from "lucide-react";
import {
  loadWebSSHQuickCommands,
  MAX_WEBSSH_QUICK_COMMANDS,
  resetWebSSHQuickCommands,
  saveWebSSHQuickCommands,
  subscribeWebSSHQuickCommands,
  type WebSSHQuickCommand,
} from "./webssh-quick-commands";

export function WebSSHQuickCommandsEditor() {
  const [commands, setCommands] = useState<WebSSHQuickCommand[]>(loadWebSSHQuickCommands);
  const [newLabel, setNewLabel] = useState("");
  const [newCommand, setNewCommand] = useState("");
  const [hint, setHint] = useState("");

  useEffect(() => subscribeWebSSHQuickCommands(setCommands), []);

  function commit(next: WebSSHQuickCommand[], message: string) {
    const saved = saveWebSSHQuickCommands(next);
    setCommands(saved);
    setHint(message);
  }

  function addCommand() {
    const cmd = newCommand.trim();
    if (!cmd) {
      setHint("请输入要执行的指令内容");
      return;
    }
    if (commands.length >= MAX_WEBSSH_QUICK_COMMANDS) {
      setHint(`最多支持 ${MAX_WEBSSH_QUICK_COMMANDS} 条常用指令`);
      return;
    }
    const label = (newLabel.trim() || cmd).slice(0, 32);
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    commit([...commands, { id, label, command: cmd.slice(0, 500) }], "已添加并保存");
    setNewLabel("");
    setNewCommand("");
  }

  function updateItem(id: string, patch: Partial<Pick<WebSSHQuickCommand, "label" | "command">>) {
    const next = commands.map((item) => (item.id === id ? { ...item, ...patch } : item));
    setCommands(next);
  }

  function persistBlur() {
    commit(commands, "已自动保存");
  }

  function moveItem(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= commands.length) return;
    const next = [...commands];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    commit(next, "已调整顺序并保存");
  }

  function removeItem(id: string) {
    commit(commands.filter((item) => item.id !== id), "已删除并保存");
  }

  function resetAll() {
    const defaults = resetWebSSHQuickCommands();
    setCommands(defaults);
    setHint("已恢复默认常用指令");
  }

  return (
    <div className="webssh-qc-editor">
      <div className="webssh-qc-list" role="list" aria-label="WebSSH 常用指令列表">
        {commands.length === 0 ? (
          <div className="webssh-qc-empty">暂无常用指令，可在下方添加或恢复默认。</div>
        ) : (
          commands.map((item, index) => (
            <div className="webssh-qc-row" role="listitem" key={item.id}>
              <input
                type="text"
                className="webssh-qc-label-input"
                aria-label={`指令标签 ${index + 1}`}
                placeholder="标签"
                maxLength={32}
                value={item.label}
                onChange={(e) => updateItem(item.id, { label: e.target.value })}
                onBlur={persistBlur}
              />
              <input
                type="text"
                className="webssh-qc-cmd-input"
                aria-label={`指令内容 ${index + 1}`}
                placeholder="Shell 指令"
                maxLength={500}
                value={item.command}
                onChange={(e) => updateItem(item.id, { command: e.target.value })}
                onBlur={persistBlur}
              />
              <div className="webssh-qc-actions">
                <button
                  type="button"
                  className="webssh-qc-icon-btn"
                  aria-label={`上移 ${item.label}`}
                  title="上移"
                  disabled={index === 0}
                  onClick={() => moveItem(index, -1)}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className="webssh-qc-icon-btn"
                  aria-label={`下移 ${item.label}`}
                  title="下移"
                  disabled={index === commands.length - 1}
                  onClick={() => moveItem(index, 1)}
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className="webssh-qc-icon-btn is-danger"
                  aria-label={`删除 ${item.label}`}
                  title="删除"
                  onClick={() => removeItem(item.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="webssh-qc-add">
        <input
          type="text"
          className="webssh-qc-label-input"
          aria-label="新增指令标签"
          placeholder="标签（如：Nginx 状态）"
          maxLength={32}
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCommand();
            }
          }}
        />
        <input
          type="text"
          className="webssh-qc-cmd-input"
          aria-label="新增指令内容"
          placeholder="指令（如：systemctl status nginx --no-pager）"
          maxLength={500}
          value={newCommand}
          onChange={(e) => setNewCommand(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCommand();
            }
          }}
        />
        <button type="button" className="button button-secondary webssh-qc-add-btn" onClick={addCommand}>
          <Plus size={14} />
          添加
        </button>
      </div>

      <div className="webssh-qc-footer">
        <small>
          {hint || `共 ${commands.length} / ${MAX_WEBSSH_QUICK_COMMANDS} 条 · 保存在当前浏览器，仅桌面端终端显示`}
        </small>
        <button type="button" className="button button-ghost webssh-qc-reset-btn" onClick={resetAll}>
          <RotateCcw size={13} />
          恢复默认
        </button>
      </div>
    </div>
  );
}
