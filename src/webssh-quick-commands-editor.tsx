import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import {
  fetchWebSSHQuickCommands,
  loadWebSSHQuickCommands,
  MAX_WEBSSH_QUICK_COMMANDS,
  persistResetWebSSHQuickCommands,
  persistWebSSHQuickCommands,
  subscribeWebSSHQuickCommands,
  type WebSSHQuickCommand,
} from "./webssh-quick-commands";
import "./webssh-quick-commands-editor.css";

export interface WebSSHQuickCommandsEditorProps {
  /** Skip standalone mount GET when parent (e.g. SettingsWorkbenchPage) hydrates via bundle. */
  skipInitialFetch?: boolean;
  readOnly?: boolean;
}

export function WebSSHQuickCommandsEditor({ skipInitialFetch = false, readOnly: externalReadOnly = false }: WebSSHQuickCommandsEditorProps = {}) {
  const [commands, setCommands] = useState<WebSSHQuickCommand[]>(loadWebSSHQuickCommands);
  const [newLabel, setNewLabel] = useState("");
  const [newCommand, setNewCommand] = useState("");
  const [hint, setHint] = useState("");
  const [fetchedReadOnly, setFetchedReadOnly] = useState(false);
  const readOnly = externalReadOnly || fetchedReadOnly;

  useEffect(() => {
    const unsubscribe = subscribeWebSSHQuickCommands(setCommands);
    if (skipInitialFetch) {
      return unsubscribe;
    }
    const controller = new AbortController();
    void fetchWebSSHQuickCommands(controller.signal).then((res) => {
      if (controller.signal.aborted) return;
      setCommands(res.commands);
      if (res.forbidden) setFetchedReadOnly(true);
    });
    return () => {
      controller.abort();
      unsubscribe();
    };
  }, [skipInitialFetch]);

  function commit(next: WebSSHQuickCommand[], message: string) {
    setCommands(next);
    void persistWebSSHQuickCommands(next).then(({ commands: saved, remoteSynced }) => {
      setCommands(saved);
      setHint(remoteSynced ? `${message}（已同步至服务端）` : message);
    });
  }

  function addCommand() {
    if (readOnly) return;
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
    if (readOnly) return;
    commit(commands, "已自动保存");
  }

  function moveItem(index: number, delta: -1 | 1) {
    if (readOnly) return;
    const target = index + delta;
    if (target < 0 || target >= commands.length) return;
    const next = [...commands];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    commit(next, "已调整顺序并保存");
  }

  function removeItem(id: string) {
    if (readOnly) return;
    commit(commands.filter((item) => item.id !== id), "已删除并保存");
  }

  function resetAll() {
    if (readOnly) return;
    void persistResetWebSSHQuickCommands().then(({ commands: defaults, remoteSynced }) => {
      setCommands(defaults);
      setHint(remoteSynced ? "已恢复默认常用指令（已同步至服务端）" : "已恢复默认常用指令");
    });
  }

  return (
    <div className="webssh-qc-editor">
      {commands.length > 0 ? (
        <div className="webssh-qc-head" aria-hidden="true">
          <span>显示标签</span>
          <span>Shell 指令</span>
          <span>操作</span>
        </div>
      ) : null}
      <div className="webssh-qc-list" role="list" aria-label="WebSSH 常用指令列表">
        {commands.length === 0 ? (
          <div className="webssh-qc-empty">暂无常用指令，可在下方添加或恢复默认。</div>
        ) : (
          commands.map((item, index) => (
            <div className="webssh-qc-row" role="listitem" key={item.id}>
              <div className="webssh-qc-label-wrap">
                <input
                  type="text"
                  className="webssh-qc-label-input"
                  aria-label={`指令标签 ${index + 1}`}
                  title={readOnly ? undefined : "点击修改标签名称"}
                  placeholder="标签"
                  maxLength={32}
                  disabled={readOnly}
                  value={item.label}
                  onChange={(e) => updateItem(item.id, { label: e.target.value })}
                  onBlur={persistBlur}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      persistBlur();
                    }
                  }}
                />
                {!readOnly ? <Pencil className="webssh-qc-label-edit-icon" size={12} aria-hidden="true" /> : null}
              </div>
              <div className="webssh-qc-cmd-wrap">
                <span className="webssh-qc-cmd-prefix" aria-hidden="true">$</span>
                <input
                  type="text"
                  className="webssh-qc-cmd-input"
                  aria-label={`指令内容 ${index + 1}`}
                  placeholder="Shell 指令"
                  maxLength={500}
                  disabled={readOnly}
                  value={item.command}
                  onChange={(e) => updateItem(item.id, { command: e.target.value })}
                  onBlur={persistBlur}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      persistBlur();
                    }
                  }}
                />
              </div>
              <div className="webssh-qc-actions">
                <button
                  type="button"
                  className="webssh-qc-icon-btn"
                  aria-label={`上移 ${item.label}`}
                  title="上移"
                  disabled={readOnly || index === 0}
                  onClick={() => moveItem(index, -1)}
                >
                  <ArrowUp size={14} />
                </button>
                <button
                  type="button"
                  className="webssh-qc-icon-btn"
                  aria-label={`下移 ${item.label}`}
                  title="下移"
                  disabled={readOnly || index === commands.length - 1}
                  onClick={() => moveItem(index, 1)}
                >
                  <ArrowDown size={14} />
                </button>
                <button
                  type="button"
                  className="webssh-qc-icon-btn is-danger"
                  aria-label={`删除 ${item.label}`}
                  title="删除"
                  disabled={readOnly}
                  onClick={() => removeItem(item.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {!readOnly ? (
        <div className="webssh-qc-add">
          <input
            type="text"
            className="webssh-qc-label-input"
            aria-label="新增指令标签"
            placeholder="新标签，如 Nginx"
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
          <div className="webssh-qc-cmd-wrap">
            <span className="webssh-qc-cmd-prefix" aria-hidden="true">$</span>
            <input
              type="text"
              className="webssh-qc-cmd-input"
              aria-label="新增指令内容"
              placeholder="systemctl status nginx --no-pager"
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
          </div>
          <button type="button" className="webssh-qc-add-btn" onClick={addCommand}>
            <Plus size={14} />
            添加
          </button>
        </div>
      ) : null}

      <div className="webssh-qc-footer">
        <small>
          {readOnly
            ? "仅安装创始人可编辑 WebSSH 常用指令"
            : (hint || `共 ${commands.length} / ${MAX_WEBSSH_QUICK_COMMANDS} 条 · 自动保存`)}
        </small>
        {!readOnly ? (
          <button type="button" className="webssh-qc-reset-btn" onClick={resetAll}>
            <RotateCcw size={13} />
            恢复默认
          </button>
        ) : null}
      </div>
    </div>
  );
}
