// @vitest-environment-options {"url":"https://relay.example.test/"}
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WebSSHPanel, { type WebSSHStatus } from "./webssh-panel";

const { post, put, write } = vi.hoisted(() => ({ post: vi.fn(), put: vi.fn(), write: vi.fn() }));
vi.mock("./api", () => ({ api: { post, put }, ApiError: class extends Error {} }));
vi.mock("@xterm/xterm", () => ({ Terminal: class {
  cols = 80;
  rows = 24;
  options = { disableStdin: true };
  parser = { registerOscHandler: () => ({ dispose() {} }) };
  write = write;
  loadAddon() {}
  open() {}
  onData() { return { dispose() {} }; }
  onResize() { return { dispose() {} }; }
  reset() {}
  focus() {}
  dispose() {}
} }));
vi.mock("@xterm/addon-fit", () => ({ FitAddon: class { fit() {} } }));
vi.mock("@xterm/addon-search", () => ({ SearchAddon: class {} }));

class Socket {
  static OPEN = 1;
  static instances: Socket[] = [];
  binaryType = "";
  readyState = Socket.OPEN;
  onopen?: () => void;
  onmessage?: (event: { data: string | ArrayBuffer }) => void;
  onclose?: () => void;
  send = vi.fn();
  close = vi.fn();
  constructor(public url: string) { Socket.instances.push(this); }
}

beforeEach(() => {
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  Socket.instances = [];
  post.mockReset();
  put.mockReset();
  write.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const available: WebSSHStatus = { enabled: true, plugin_enabled: true, agent_state: "ready", ready: true, totp_enabled: true };

it("sends a one-time credential only inside WSS and closes the socket on unmount", async () => {
  post.mockResolvedValue({ ticket: "synthetic-one-time-ticket" });
  const ui = render(<WebSSHPanel serverId={7} serverName="Test Server" initialStatus={available} />);
  fireEvent.change(screen.getByLabelText("两步验证码"), { target: { value: "123456" } });
  fireEvent.click(screen.getByRole("button", { name: "连接终端" }));
  await waitFor(() => expect(Socket.instances).toHaveLength(1));
  const [socket] = Socket.instances;
  expect(socket.url).toBe("wss://relay.example.test/api/plugins/webssh/browser");
  expect(post).toHaveBeenCalledWith("/api/admin/plugins/webssh/7/sessions", { code: "123456" }, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  expect(socket.send).not.toHaveBeenCalled();
  socket.onopen?.();
  expect(socket.send).toHaveBeenCalledWith("synthetic-one-time-ticket");
  socket.onmessage?.({ data: "ready" });
  await screen.findByText("已连接");
  socket.onmessage?.({ data: new Uint8Array([65]).buffer });
  expect(write).toHaveBeenCalledWith(new Uint8Array([65]));
  ui.unmount();
  expect(socket.close).toHaveBeenCalledOnce();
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
