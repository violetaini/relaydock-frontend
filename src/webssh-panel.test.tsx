// @vitest-environment-options {"url":"https://relay.example.test/"}
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WebSSHPanel, { type WebSSHStatus } from "./webssh-panel";

const { post, put } = vi.hoisted(() => ({ post: vi.fn(), put: vi.fn() }));
vi.mock("./api", () => ({ api: { post, put }, ApiError: class extends Error {} }));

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
  onclose?: () => void;
  send = vi.fn();
  close = vi.fn();
  constructor(public url: string) { Socket.instances.push(this); }
}

beforeEach(() => {
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("MessageChannel", RendererChannel);
  Socket.instances = [];
  RendererChannel.instances = [];
  post.mockReset();
  put.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const available: WebSSHStatus = { enabled: true, plugin_enabled: true, agent_state: "ready", ready: true, totp_enabled: true };

it("sends a one-time credential only inside WSS and closes the socket on unmount", async () => {
  post.mockResolvedValue({ ticket: "synthetic-one-time-ticket" });
  const ui = render(<WebSSHPanel serverId={7} serverName="Test Server" initialStatus={available} />);
  const frame = screen.getByTitle("Test Server 终端") as HTMLIFrameElement;
  expect(frame).toHaveAttribute("sandbox", "allow-scripts");
  const transfer = vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation(() => {});
  fireEvent.load(frame);
  const [renderer] = RendererChannel.instances;
  expect(transfer).toHaveBeenCalledWith("relaydock-terminal-v1", "*", [renderer.port2]);
  renderer.port1.onmessage({ data: { type: "ready" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "连接终端" })).toBeDisabled());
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
  const output = new Uint8Array([65]).buffer;
  socket.onmessage?.({ data: output });
  expect(renderer.port1.postMessage).toHaveBeenCalledWith({ type: "output", data: output }, [output]);
  renderer.port1.onmessage({ data: { type: "input", data: "a" } });
  expect(socket.send).toHaveBeenCalledWith(new Uint8Array([97]));
  expect(renderer.port1.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ ticket: expect.anything() }));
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

it("shows the specific diagnostic reason when the Agent reports unsupported", () => {
  render(<WebSSHPanel serverId={7} serverName="Oracle SJC" initialStatus={{ ...available, ready: false, agent_state: "unsupported", agent_detail: "master_url_not_https" }} />);
  expect(screen.getByText(/Agent 版本或运行环境暂不支持 WebSSH。.*HTTPS/)).toBeTruthy();
});
