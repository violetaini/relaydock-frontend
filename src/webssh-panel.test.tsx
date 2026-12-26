// @vitest-environment-options {"url":"https://relay.example.test/"}
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WebSSHPanel, { type WebSSHStatus } from "./webssh-panel";
import { WebSSHQuickCommandsEditor } from "./webssh-quick-commands-editor";
import { ApiError } from "./api";

const { get, post, put, del } = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  del: vi.fn(),
}));
vi.mock("./api", async (importOriginal) => ({
  ...await importOriginal<typeof import("./api")>(),
  api: { get, post, put, delete: del },
  getToken: () => "test-token",
}));

class RendererChannel {
  static instances: RendererChannel[] = [];
  port1 = {
    onmessage: (_event: { data: unknown }) => {},
    close: vi.fn(),
    postMessage: vi.fn(),
  };
  port2 = {};
  constructor() { RendererChannel.instances.push(this); }
}

class Socket {
  static OPEN = 1;
  static instances: Socket[] = [];
  binaryType = "";
  readyState = Socket.OPEN;
  bufferedAmount = 0;
  onopen?: () => void;
  onmessage?: (event: { data: string | ArrayBuffer }) => void;
  onclose?: (event?: { reason: string }) => void;
  send = vi.fn();
  close = vi.fn();
  constructor(public url: string) { Socket.instances.push(this); }
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("MessageChannel", RendererChannel);
  Socket.instances = [];
  RendererChannel.instances = [];
  get.mockReset();
  get.mockImplementation(async (url: string) => {
    if (url.includes("/files")) {
      return { success: true, path: "/root", parent: "/", entries: [] };
    }
    return available;
  });
  post.mockReset();
  put.mockReset();
  del.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const available: WebSSHStatus = { enabled: true, plugin_enabled: true, agent_state: "ready", ready: true, files_supported: true };

it("sends a one-time credential only inside WSS and closes the socket on unmount", async () => {
  post.mockResolvedValue({ ticket: "synthetic-one-time-ticket" });
  const ui = render(<WebSSHPanel serverId={7} serverName="Test Server" initialStatus={available} />);
  const frame = screen.getByTitle("Test Server 终端") as HTMLIFrameElement;
  expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-same-origin");
  const transfer = vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  const [renderer] = RendererChannel.instances;
  expect(transfer).toHaveBeenCalledWith("relaydock-terminal-v1", "https://relay.example.test", [renderer.port2]);
  expect(screen.queryByRole("button", { name: "连接终端" })).not.toBeInTheDocument();
  expect(screen.queryByLabelText("两步验证码")).not.toBeInTheDocument();
  renderer.port1.onmessage({ data: { type: "ready" } });
  await waitFor(() => expect(Socket.instances).toHaveLength(1));
  const [socket] = Socket.instances;
  expect(socket.url).toBe("wss://relay.example.test/api/plugins/webssh/browser?rtt=1&segments=1");
  expect(post).toHaveBeenCalledWith("/api/admin/plugins/webssh/7/sessions", {}, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  expect(socket.send).not.toHaveBeenCalled();
  socket.onopen?.();
  expect(socket.send).toHaveBeenCalledWith("synthetic-one-time-ticket");
  socket.onmessage?.({ data: "ready" });
  await screen.findByText("已连接");
  expect(socket.send).not.toHaveBeenCalledWith("rtt:1");
  const output = new Uint8Array([65]).buffer;
  socket.onmessage?.({ data: output });
  expect(renderer.port1.postMessage).toHaveBeenCalledWith({ type: "output", data: output }, [output]);
  renderer.port1.onmessage({ data: { type: "input", data: "a" } });
  expect(socket.send).toHaveBeenCalledWith(new Uint8Array([97]));
  fireEvent.click(screen.getByRole("button", { name: "df -h" }));
  expect(socket.send).toHaveBeenCalledWith(new TextEncoder().encode("df -h\n"));
  expect(renderer.port1.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ ticket: expect.anything() }));
  ui.unmount();
  expect(socket.close).toHaveBeenCalledOnce();
});

it("measures RTT after negotiation and sends each supported terminal size once", async () => {
  post.mockResolvedValue({ ticket: "ticket" });
  render(<WebSSHPanel serverId={7} serverName="OpenWrt" initialStatus={available} />);
  fireEvent.load(screen.getByTitle("OpenWrt 终端"));
  const [renderer] = RendererChannel.instances;
  await act(async () => {
    renderer.port1.onmessage({ data: { type: "ready", capability: "webssh.v2", rows: 24, cols: 80 } });
  });
  await waitFor(() => expect(Socket.instances).toHaveLength(1));
  const [socket] = Socket.instances;
  await act(async () => {
    socket.onmessage?.({ data: "ready" });
    socket.onmessage?.({ data: "rtt:ready" });
  });
  expect(socket.send).toHaveBeenCalledWith("rtt:1");
  await act(async () => {
    socket.onmessage?.({ data: "rtt:99" });
    socket.onmessage?.({ data: "rtt:1" });
    renderer.port1.onmessage({ data: { type: "size", rows: 24, cols: 80 } });
    renderer.port1.onmessage({ data: { type: "size", rows: 420, cols: 800 } });
    renderer.port1.onmessage({ data: { type: "size", rows: -3, cols: 9 } });
  });
  expect(renderer.port1.postMessage).toHaveBeenCalledWith({ type: "rtt", ms: expect.any(Number), agentMs: null, supported: true });
  expect(socket.send.mock.calls.map(([value]) => value)).toEqual([
    '{"rows":24,"cols":80}', "rtt:1", '{"rows":256,"cols":512}',
  ]);
});

it("shows live Agent RTT in the legacy header and drops stale measurements", async () => {
  post.mockResolvedValue({ ticket: "ticket" });
  render(<WebSSHPanel serverId={7} serverName="Home" initialStatus={available} />);
  fireEvent.load(screen.getByTitle("Home 终端"));
  await act(async () => RendererChannel.instances[0].port1.onmessage({ data: { type: "ready" } }));
  await waitFor(() => expect(Socket.instances).toHaveLength(1));
  const [socket] = Socket.instances;
  vi.useFakeTimers();
  try {
    await act(async () => {
      socket.onmessage?.({ data: "ready" });
      socket.onmessage?.({ data: "rtt:ready" });
    });
    const badge = screen.getByTitle("浏览器经主控到 Agent 的往返延迟");
    expect(badge).toHaveTextContent("-- ms");
    await act(async () => {
      vi.advanceTimersByTime(213);
      socket.onmessage?.({ data: "rtt:1:12000" });
    });
    expect(badge).toHaveTextContent("213 ms");
    expect(badge).toHaveAttribute("data-tone", "medium");
    expect(screen.getByLabelText("浏览器 ↔ 主控 ≈ 201 ms · 主控 ↔ Agent 12 ms")).toBeVisible();
    await act(async () => vi.advanceTimersByTimeAsync(6000));
    expect(socket.send).toHaveBeenCalledWith("rtt:3");
    expect(screen.queryByLabelText(/主控 ↔ Agent/)).toBeNull();
    await act(async () => { socket.onmessage?.({ data: "rtt:2" }); });
    expect(badge).toHaveTextContent("-- ms");
    await act(async () => { socket.onmessage?.({ data: "rtt:3" }); });
    expect(badge).toHaveTextContent("213 ms");
    fireEvent.click(screen.getByRole("button", { name: "断开连接" }));
    expect(badge).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it("provides no session request when the Agent is unavailable", () => {
  render(<WebSSHPanel serverId={7} serverName="Test Server" initialStatus={{ ...available, ready: false, agent_state: "disabled" }} />);
  expect(screen.getByText("该服务器已通过本机配置关闭 WebSSH。")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "连接终端" })).toBeNull();
  expect(post).not.toHaveBeenCalled();
});

it("updates the node switch without overriding a local disable", async () => {
  put.mockResolvedValue({ ...available, ready: false, agent_state: "disabled" });
  render(<WebSSHPanel serverId={7} serverName="Test Server" initialStatus={{ ...available, enabled: false, ready: false }} />);
  fireEvent.click(screen.getByRole("button", { name: "启用此 Agent 的 WebSSH" }));
  await screen.findByText("该服务器已通过本机配置关闭 WebSSH。");
  expect(put).toHaveBeenCalledWith("/api/admin/plugins/webssh/7", { enabled: true });
  expect(screen.queryByRole("button", { name: "连接终端" })).toBeNull();
});

it("shows the specific diagnostic reason when the Agent reports unsupported", () => {
  render(<WebSSHPanel serverId={7} serverName="Oracle SJC" initialStatus={{ ...available, ready: false, agent_state: "unsupported", agent_detail: "master_url_not_https" }} />);
  expect(screen.getByText(/Agent 版本或运行环境暂不支持 WebSSH。.*HTTPS/)).toBeTruthy();
});

it("browses folders, creates folders, renames, uploads, downloads and deletes files without 2FA", async () => {
  get.mockImplementation(async (url: string) => {
    if (url === "/api/admin/plugins/webssh/7") return available;
    if (url.startsWith("/api/admin/plugins/webssh/7/files")) {
      return {
        success: true,
        path: "/root",
        parent: "/",
        entries: [
          { name: "xray", path: "/root/xray", is_dir: true, size: 4096, mode: "drwxr-xr-x", mod_time: "2026-12-04 10:00:00" },
          { name: "config.yaml", path: "/root/config.yaml", is_dir: false, size: 512, mode: "-rw-r--r--", mod_time: "2026-12-04 10:05:00" },
        ],
      };
    }
    throw new Error(`unexpected GET ${url}`);
  });
  post.mockResolvedValue({ success: true });
  del.mockResolvedValue({ success: true });

  render(<WebSSHPanel serverId={7} serverName="Komari Node" initialStatus={available} />);

  const filesToggle = screen.getByRole("button", { name: "文件管理" });
  expect(filesToggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("region", { name: "远程文件管理" })).not.toBeInTheDocument();
  fireEvent.click(filesToggle);
  expect(filesToggle).toHaveAttribute("aria-expanded", "true");
  expect(await screen.findByText("config.yaml")).toBeInTheDocument();
  expect(screen.getByText("xray")).toBeInTheDocument();

  // Create folder
  fireEvent.click(screen.getByRole("button", { name: "新建文件夹" }));
  fireEvent.change(screen.getByLabelText("新文件夹名称"), { target: { value: "backups" } });
  fireEvent.click(screen.getByRole("button", { name: "创建" }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/admin/plugins/webssh/7/files", { action: "mkdir", path: "/root/backups" }),
  );

  // Rename file
  fireEvent.click(screen.getByRole("button", { name: "重命名 config.yaml" }));
  fireEvent.change(screen.getByLabelText("重命名文件"), { target: { value: "config.bak.yaml" } });
  fireEvent.click(screen.getByRole("button", { name: "确认重命名" }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith("/api/admin/plugins/webssh/7/files", {
      action: "rename",
      path: "/root/config.yaml",
      target: "/root/config.bak.yaml",
    }),
  );

  // Upload file
  const file = new File(["hello"], "notes.txt", { type: "text/plain" });
  const input = screen.getByLabelText("选择上传文件") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      "/api/admin/plugins/webssh/7/files/upload?dir=%2Froot",
      expect.any(FormData),
      expect.objectContaining({ timeoutMs: 120_000 }),
    ),
  );

  // Delete entry (two-step inline confirmation)
  fireEvent.click(screen.getByRole("button", { name: "删除 xray" }));
  fireEvent.click(screen.getByRole("button", { name: "确认删除" }));
  await waitFor(() =>
    expect(del).toHaveBeenCalledWith("/api/admin/plugins/webssh/7/files?path=%2Froot%2Fxray&recursive=1"),
  );
  expect(get).toHaveBeenCalledWith("/api/admin/plugins/webssh/7/files?path=~");
  fireEvent.click(screen.getByRole("button", { name: "收起文件浏览器" }));
  expect(filesToggle).toHaveAttribute("aria-expanded", "false");
  expect(filesToggle).toHaveFocus();
});

it.each([
  "terminal disconnected",
  "terminal idle timeout",
  "authorization revoked or idle timeout",
])("automatically reconnects after %s unless manually disconnected", async (reason) => {
  post.mockResolvedValue({ ticket: "reconnect-ticket" });
  render(<WebSSHPanel serverId={7} serverName="Komari Auto" initialStatus={available} />);

  const frame = screen.getByTitle("Komari Auto 终端") as HTMLIFrameElement;
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  const [renderer] = RendererChannel.instances;
  renderer.port1.onmessage({ data: { type: "ready" } });

  await waitFor(() => expect(Socket.instances).toHaveLength(1));
  const firstSocket = Socket.instances[0];
  firstSocket.onmessage?.({ data: "ready" });
  await screen.findByText("已连接");

  // Unexpected disconnect triggers disconnected badge + automatic reconnect
  vi.useFakeTimers();
  try {
    await act(async () => {
      firstSocket.onclose?.({ reason });
    });
    expect(screen.getByText(/已断开 · \d+s 后自动重连/)).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    expect(Socket.instances).toHaveLength(2);
    const secondSocket = Socket.instances[1];
    await act(async () => {
      await secondSocket.onmessage?.({ data: "ready" });
    });
    expect(screen.getByText("已连接")).toBeInTheDocument();

    // Manual disconnect stops auto-reconnect until user clicks 重新连接
    fireEvent.click(screen.getByRole("button", { name: "断开连接" }));
    expect(screen.getByText("已断开")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(Socket.instances).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});

it("rechecks an offline Agent and lets terminal Enter replace the pending retry after the legacy timeout", async () => {
  post.mockResolvedValueOnce({ ticket: "first-ticket" })
    .mockRejectedValueOnce(new ApiError("WebSSH Agent is unavailable", 503))
    .mockResolvedValue({ ticket: "new-ticket" });
  render(<WebSSHPanel serverId={7} serverName="Retry Node" initialStatus={available} />);
  const frame = screen.getByTitle("Retry Node 终端") as HTMLIFrameElement;
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  const [renderer] = RendererChannel.instances;
  const receive = (data: unknown) => renderer.port1.onmessage({ data });
  await act(async () => receive({ type: "ready", capability: "webssh.v2", reconnectOnEnter: true }));
  await waitFor(() => expect(Socket.instances).toHaveLength(1));
  const [first] = Socket.instances;
  await act(async () => first.onmessage?.({ data: "ready" }));

  vi.useFakeTimers();
  try {
    await act(async () => first.onclose?.({ reason: "authorization revoked or idle timeout" }));
    expect(renderer.port1.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "host-state", canReconnectOnEnter: true, messageText: expect.stringContaining("按 Enter"),
    }));
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    expect(post).toHaveBeenCalledTimes(2);
    expect(Socket.instances).toHaveLength(1);

    get.mockResolvedValueOnce({ ...available, ready: false, agent_state: "offline" });
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(get).toHaveBeenLastCalledWith("/api/admin/plugins/webssh/7", expect.objectContaining({ skipCache: true }));
    expect(post).toHaveBeenCalledTimes(2);

    await act(async () => {
      receive({ type: "connect", via: "enter" });
      receive({ type: "connect", via: "enter" });
      receive({ type: "input", data: "\r" });
    });
    expect(Socket.instances).toHaveLength(2);
    expect(post).toHaveBeenCalledTimes(3);
    const [, second] = Socket.instances;
    second.onopen?.();
    expect(second.send.mock.calls).toEqual([["new-ticket"]]);
    await act(async () => second.onmessage?.({ data: "ready" }));
    await act(async () => vi.advanceTimersByTimeAsync(20000));
    expect(post).toHaveBeenCalledTimes(3);
    await act(async () => receive({ type: "input", data: "\r" }));
    expect(second.send).toHaveBeenLastCalledWith(new Uint8Array([13]));
  } finally {
    vi.useRealTimers();
  }
});

it("connects the terminal while the initial file listing and renderer are still loading", async () => {
  let finishListing: (value: unknown) => void = () => {};
  get.mockImplementation((url: string) =>
    url.includes("/files") ? new Promise((resolve) => { finishListing = resolve; }) : Promise.resolve(available),
  );
  post.mockResolvedValue({ ticket: "parallel-ticket" });
  render(<WebSSHPanel serverId={7} serverName="Aliyun HK" initialStatus={available} />);

  expect(get).not.toHaveBeenCalledWith("/api/admin/plugins/webssh/7/files?path=~");
  fireEvent.click(screen.getByRole("button", { name: "文件管理" }));
  await waitFor(() => expect(Socket.instances).toHaveLength(1));
  expect(get).toHaveBeenCalledWith("/api/admin/plugins/webssh/7/files?path=~");
  const [socket] = Socket.instances;
  socket.onopen?.();
  const prompt = new TextEncoder().encode("root@aliyun-hk:~# ").buffer;
  await act(async () => {
    socket.onmessage?.({ data: "ready" });
    socket.onmessage?.({ data: prompt });
  });
  expect(RendererChannel.instances).toHaveLength(0);
  const frame = screen.getByTitle("Aliyun HK 终端") as HTMLIFrameElement;
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  const [renderer] = RendererChannel.instances;
  await act(async () => {
    renderer.port1.onmessage({ data: { type: "ready", rows: 30, cols: 120 } });
  });
  expect(renderer.port1.postMessage).toHaveBeenCalledWith({ type: "output", data: prompt }, [prompt]);
  expect(socket.send).toHaveBeenLastCalledWith(JSON.stringify({ rows: 30, cols: 120 }));

  await act(async () => {
    finishListing({ success: true, path: "/root", parent: "/", entries: [] });
  });
  expect(screen.getByDisplayValue("/root")).toBeInTheDocument();
});

it.each([
  ["terminal session replaced", "此节点的终端已在另一窗口打开。"],
  ["authorization revoked", "终端授权已失效。"],
])("holds PTY input until ready and stops retrying after %s", async (reason, notice) => {
  post.mockResolvedValue({ ticket: "replacement-ticket" });
  render(<WebSSHPanel serverId={7} serverName="BOIL HKT" initialStatus={available} />);
  await waitFor(() => expect(Socket.instances).toHaveLength(1));
  const [socket] = Socket.instances;
  socket.onopen?.();
  const frame = screen.getByTitle("BOIL HKT 终端") as HTMLIFrameElement;
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  const [renderer] = RendererChannel.instances;
  await act(async () => {
    renderer.port1.onmessage({ data: { type: "ready", rows: 30, cols: 120 } });
    renderer.port1.onmessage({ data: { type: "size", rows: 31, cols: 121 } });
    renderer.port1.onmessage({ data: { type: "input", data: "whoami\n" } });
  });
  expect(socket.send.mock.calls).toEqual([["replacement-ticket"]]);
  await act(async () => { socket.onmessage?.({ data: "ready" }); });
  expect(socket.send).toHaveBeenLastCalledWith(JSON.stringify({ rows: 31, cols: 121 }));

  vi.useFakeTimers();
  try {
    await act(async () => {
      socket.onclose?.({ reason });
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(screen.getByText(notice)).toBeInTheDocument();
    expect(Socket.instances).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it("uses the parent clipboard only from the focused renderer and keeps pasted frames within the transport limit", async () => {
  const readText = vi.fn().mockResolvedValue("a long paste");
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { readText, writeText }, userActivation: { isActive: true } });
  post.mockResolvedValue({ ticket: "clipboard-ticket" });
  render(<WebSSHPanel serverId={7} serverName="Clipboard Node" initialStatus={available} />);
  await waitFor(() => expect(Socket.instances).toHaveLength(1));
  const [socket] = Socket.instances;
  const frame = screen.getByTitle("Clipboard Node 终端") as HTMLIFrameElement;
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  const [renderer] = RendererChannel.instances;
  await act(async () => {
    renderer.port1.onmessage({ data: { type: "ready" } });
    frame.focus();
    renderer.port1.onmessage({ data: { type: "clipboard-paste" } });
  });
  expect(readText).not.toHaveBeenCalled();
  await act(async () => {
    socket.onmessage?.({ data: "ready" });
    screen.getByRole("button", { name: "文件管理" }).focus();
    renderer.port1.onmessage({ data: { type: "clipboard-paste" } });
  });
  expect(readText).not.toHaveBeenCalled();
  await act(async () => {
    frame.focus();
    renderer.port1.onmessage({ data: { type: "clipboard-copy", data: "selected", id: 16 } });
    renderer.port1.onmessage({ data: { type: "clipboard-paste" } });
  });
  expect(writeText).toHaveBeenCalledWith("selected");
  expect(renderer.port1.postMessage).toHaveBeenCalledWith({ type: "clipboard-copied", id: 16 });
  expect(readText).toHaveBeenCalledOnce();
  expect(renderer.port1.postMessage).toHaveBeenCalledWith({ type: "clipboard-text", data: "a long paste" });

  const pasted = "字".repeat(3000);
  renderer.port1.onmessage({ data: { type: "input", data: pasted } });
  const frames = socket.send.mock.calls.map(([data]) => data as Uint8Array);
  expect(frames.map((data) => data.length)).toEqual([8192, 808]);
  expect(new TextDecoder().decode(new Uint8Array(frames.flatMap((data) => Array.from(data))))).toBe(pasted);
  writeText.mockRejectedValueOnce(new DOMException("Clipboard permission denied"));
  await act(async () => {
    renderer.port1.onmessage({ data: { type: "clipboard-copy", data: "keep selected", id: 17 } });
  });
  expect(renderer.port1.postMessage).not.toHaveBeenCalledWith({ type: "clipboard-copied", id: 17 });
  expect(screen.getByText(/无法写入剪贴板/)).toBeInTheDocument();

  // Sandboxed opaque-origin iframe copy still succeeds and acks clipboard-copied when parent userActivation is false
  vi.stubGlobal("navigator", { clipboard: { readText, writeText }, userActivation: { isActive: false } });
  await act(async () => {
    renderer.port1.onmessage({ data: { type: "clipboard-copy", data: "iframe selection", id: 18 } });
  });
  expect(writeText).toHaveBeenCalledWith("iframe selection");
  expect(renderer.port1.postMessage).toHaveBeenCalledWith({ type: "clipboard-copied", id: 18 });
  readText.mockClear();
  await act(async () => {
    renderer.port1.onmessage({ data: { type: "clipboard-paste" } });
  });
  expect(readText).not.toHaveBeenCalled();
});

it("sends mobile SSH virtual keys, sticky Ctrl modifiers, and floating terminal search commands", async () => {
  post.mockResolvedValue({ ticket: "keys-ticket" });
  render(<WebSSHPanel serverId={7} serverName="Mobile Node" initialStatus={available} />);

  await waitFor(() => expect(Socket.instances).toHaveLength(1));
  const [socket] = Socket.instances;
  const frame = screen.getByTitle("Mobile Node 终端") as HTMLIFrameElement;
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  const [renderer] = RendererChannel.instances;

  await act(async () => {
    renderer.port1.onmessage({ data: { type: "ready", rows: 24, cols: 80 } });
    socket.onopen?.();
    socket.onmessage?.({ data: "ready" });
  });

  // Toggle virtual key bar open & tap Esc / sticky Ctrl + c
  fireEvent.click(screen.getByRole("button", { name: "虚拟按键" }));
  fireEvent.click(screen.getByRole("button", { name: "Esc" }));
  expect(socket.send).toHaveBeenLastCalledWith(new Uint8Array([0x1b]));

  const ctrlBtn = screen.getByRole("button", { name: "Ctrl" });
  fireEvent.click(ctrlBtn);
  expect(ctrlBtn).toHaveAttribute("aria-pressed", "true");
  renderer.port1.onmessage({ data: { type: "input", data: "c" } });
  expect(socket.send).toHaveBeenLastCalledWith(new Uint8Array([0x03]));
  await waitFor(() => expect(ctrlBtn).toHaveAttribute("aria-pressed", "false"));

  // Floating Komari search bar + case-sensitive find + clear screen
  fireEvent.click(screen.getByRole("button", { name: "搜索终端" }));
  const searchInput = screen.getByLabelText("搜索终端输出");
  fireEvent.change(searchInput, { target: { value: "nginx" } });
  fireEvent.click(screen.getByRole("button", { name: "区分大小写" }));
  fireEvent.click(screen.getByRole("button", { name: "查找下一个" }));
  expect(renderer.port1.postMessage).toHaveBeenCalledWith({
    type: "find",
    query: "nginx",
    direction: "next",
    caseSensitive: true,
  });
  fireEvent.click(screen.getByRole("button", { name: "清空屏幕" }));
  expect(renderer.port1.postMessage).toHaveBeenCalledWith({ type: "clear" });
});

it("bridges capability commands and file operations for standalone webssh.v2 plugins", async () => {
  get.mockImplementation(async (url: string) => {
    if (url === "/api/admin/plugins/webssh/7") return available;
    if (url === "/api/admin/plugins/webssh/7/files?path=%2Froot") {
      return { success: true, path: "/root", parent: "/", entries: [] };
    }
    throw new Error(`unexpected GET ${url}`);
  });
  post.mockResolvedValue({ ticket: "v2-ticket" });
  del.mockResolvedValue({ success: true });
  render(<WebSSHPanel serverId={7} serverName="Plugin V2 Node" initialStatus={available} />);

  const frame = screen.getByTitle("Plugin V2 Node 终端") as HTMLIFrameElement;
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  const [renderer] = RendererChannel.instances;

  await act(async () => {
    renderer.port1.onmessage({ data: { type: "ready", capability: "webssh.v2", rows: 28, cols: 100 } });
  });

  // Duplicate host topbar chrome collapses once webssh.v2 plugin renders the workspace
  expect(screen.queryByRole("button", { name: "文件管理" })).not.toBeInTheDocument();
  expect(renderer.port1.postMessage).toHaveBeenCalledWith(expect.objectContaining({
    type: "host-state",
    serverName: "Plugin V2 Node",
  }));

  // File operations forwarded across MessagePort bridge cleanly
  await act(async () => {
    renderer.port1.onmessage({ data: { type: "files-list", requestId: 1, path: "/root" } });
    renderer.port1.onmessage({ data: { type: "files-mkdir", requestId: 2, path: "/root/logs" } });
    renderer.port1.onmessage({ data: { type: "files-delete", requestId: 3, path: "/root/old" } });
    renderer.port1.onmessage({
      data: {
        type: "files-upload",
        requestId: 4,
        dir: "/root",
        files: [{ name: "a.txt", type: "text/plain", buffer: new TextEncoder().encode("hi").buffer }],
      },
    });
  });

  expect(renderer.port1.postMessage).toHaveBeenCalledWith(expect.objectContaining({
    type: "files-list-result",
    requestId: 1,
  }));
  expect(post).toHaveBeenCalledWith("/api/admin/plugins/webssh/7/files", { action: "mkdir", path: "/root/logs" });
  expect(del).toHaveBeenCalledWith("/api/admin/plugins/webssh/7/files?path=%2Froot%2Fold&recursive=1");
  expect(post).toHaveBeenCalledWith(
    "/api/admin/plugins/webssh/7/files/upload?dir=%2Froot",
    expect.any(FormData),
    expect.objectContaining({ timeoutMs: 120_000 }),
  );
  expect(renderer.port1.postMessage).toHaveBeenCalledWith(expect.objectContaining({
    type: "files-action-result",
    requestId: 4,
    action: "upload",
    ok: true,
  }));
});

it("forwards classic-serif fontPreset in host-state for webssh.v2 plugins", async () => {
  post.mockResolvedValue({ ticket: "v2-font-ticket" });
  document.documentElement.dataset.fontPreset = "classic-serif";
  try {
    render(<WebSSHPanel serverId={7} serverName="Font Sync Node" initialStatus={available} />);
    const frame = screen.getByTitle("Font Sync Node 终端") as HTMLIFrameElement;
    vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
    fireEvent.load(frame);
    const [renderer] = RendererChannel.instances;

    await act(async () => {
      renderer.port1.onmessage({ data: { type: "ready", capability: "webssh.v2", rows: 28, cols: 100 } });
    });

    expect(renderer.port1.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "host-state",
      fontPreset: "classic-serif",
      serverName: "Font Sync Node",
    }));
  } finally {
    delete document.documentElement.dataset.fontPreset;
  }
});

it("chunks long terminal pastes cleanly to prevent BusyBox ash PTY buffer drops", async () => {
  post.mockResolvedValue({ ticket: "paste-ticket" });
  render(<WebSSHPanel serverId={7} serverName="OpenWrt Node" initialStatus={available} />);
  const frame = screen.getByTitle("OpenWrt Node 终端") as HTMLIFrameElement;
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  const [renderer] = RendererChannel.instances;
  await waitFor(() => expect(Socket.instances).toHaveLength(1));
  const [socket] = Socket.instances;
  socket.onopen?.();
  socket.onmessage?.({ data: "ready" });
  await screen.findByText("已连接");
  socket.send.mockClear();

  const longCommand = "(set -eu; curl -qfsS --proto =https --proto-redir =https -H 'Authorization: Bearer arcway-install-test' -o /tmp/rd https://agent.chitanda.net/api/remote/install.sh?platform=openwrt; sh /tmp/rd)";
  vi.useFakeTimers();
  try {
    renderer.port1.onmessage({ data: { type: "input", data: longCommand } });
    await vi.runAllTimersAsync();
  } finally {
    vi.useRealTimers();
  }

  const reassembled = socket.send.mock.calls
    .map((args) => args[0])
    .filter((arg): arg is Uint8Array => arg instanceof Uint8Array)
    .map((bytes) => new TextDecoder().decode(bytes))
    .join("");
  expect(reassembled).toBe(longCommand);
  expect(socket.send.mock.calls.length).toBeGreaterThan(1);
});

it("places disabling WebSSH inside the overflow menu when enabled", async () => {
  post.mockResolvedValue({ ticket: "menu-ticket" });
  put.mockResolvedValue({ ...available, enabled: false, ready: false });
  render(<WebSSHPanel serverId={7} serverName="Oracle SJC" initialStatus={available} />);
  expect(screen.queryByRole("menuitem", { name: "关闭此 Agent 的 WebSSH" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "更多操作" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "关闭此 Agent 的 WebSSH" }));
  await waitFor(() => expect(put).toHaveBeenCalledWith("/api/admin/plugins/webssh/7", { enabled: false }));
});

it("syncs custom quick commands from the settings editor live into WebSSHPanel and webssh.v2 host-state", async () => {
  post.mockResolvedValue({ ticket: "qc-ticket" });
  render(
    <>
      <WebSSHQuickCommandsEditor />
      <WebSSHPanel serverId={7} serverName="Oracle SJC" initialStatus={available} />
    </>,
  );
  const frame = screen.getByTitle("Oracle SJC 终端") as HTMLIFrameElement;
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  const [renderer] = RendererChannel.instances;
  await act(async () => {
    renderer.port1.onmessage({ data: { type: "ready", capability: "webssh.v2", rows: 24, cols: 80 } });
  });
  fireEvent.change(screen.getByLabelText("新增指令标签"), { target: { value: "Nginx" } });
  fireEvent.change(screen.getByLabelText("新增指令内容"), { target: { value: "systemctl status nginx --no-pager" } });
  fireEvent.click(screen.getByRole("button", { name: "添加" }));
  await waitFor(() =>
    expect(renderer.port1.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: "host-state",
      quickCommands: expect.arrayContaining([
        expect.objectContaining({ label: "Nginx", command: "systemctl status nginx --no-pager" }),
      ]),
    })),
  );
});

it("avoids flashing host chrome before iframe load when initialStatus already advertises webssh.v2", () => {
  post.mockResolvedValue({ ticket: "v2-no-flash" });
  render(
    <WebSSHPanel
      serverId={7}
      serverName="Oracle SJC"
      initialStatus={{ ...available, capability: "webssh.v2" }}
    />,
  );
  // Duplicate host buttons must never flash before the webssh.v2 iframe finishes loading
  expect(screen.queryByRole("button", { name: "快捷指令" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "文件管理" })).not.toBeInTheDocument();
  expect(screen.getByText("正在加载终端界面...")).toBeInTheDocument();
});
