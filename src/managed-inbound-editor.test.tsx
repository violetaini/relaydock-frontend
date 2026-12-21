import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { ManagedInboundEditor, inferInboundIPVersionHint } from "./managed-inbound-editor";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ManagedInboundEditor", () => {
  it("infers ip_version hint from current and sibling node hosts", () => {
    expect(inferInboundIPVersionHint("1.2.3.4", [])).toBe("v4");
    expect(inferInboundIPVersionHint("2408::1", [])).toBe("v6");
    expect(inferInboundIPVersionHint("1.2.3.4", ["2408::1"])).toBe("both");
  });

  it("edits Chitanda transport/path and rotates one user PSK while keeping multi-user list intact", async () => {
    const pskAdmin = "A".repeat(44);
    const pskAlice = "B".repeat(44);
    vi.spyOn(api, "get").mockResolvedValue({
      success: true,
      inbounds: [
        {
          tag: "inbound-567",
          port: 567,
          protocol: "chitanda",
          settings: {
            transport: "stream",
            server_id: "hk",
            users: [
              { email: "admin", psk: pskAdmin, level: 0 },
              { email: "alice", psk: pskAlice, level: 0 },
            ],
          },
          _runtime_status: "running",
        },
      ],
    });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    const onSaved = vi.fn();

    render(
      <ManagedInboundEditor
        serverId={7}
        serverName="DMIT HK"
        inboundTag="inbound-567"
        ipVersionHint="v4"
        onSaved={onSaved}
        onCancel={vi.fn()}
      />,
    );

    const transportSelect = await screen.findByLabelText("Chitanda 传输模式");
    fireEvent.change(transportSelect, { target: { value: "h2" } });
    fireEvent.change(screen.getByLabelText("Chitanda Path"), { target: { value: "/sync/v2" } });
    fireEvent.click(screen.getByRole("button", { name: "重新生成 Chitanda PSK" }));
    fireEvent.click(screen.getByRole("button", { name: "保存入站配置" }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [url, body] = post.mock.calls[0] as [string, { action: string; ip_version: string; inbound: Record<string, unknown> }];
    expect(url).toBe("/api/admin/remote/inbounds?server_id=7");
    expect(body.action).toBe("add");
    expect(body.ip_version).toBe("v4");
    expect(body.inbound.tag).toBe("inbound-567");
    expect(body.inbound._runtime_status).toBeUndefined();
    const settings = body.inbound.settings as { transport: string; path: string; psk?: string; users: Array<{ email: string; psk: string }> };
    expect(settings.transport).toBe("h2");
    expect(settings.path).toBe("/sync/v2");
    expect(settings.psk).toBeUndefined();
    expect(settings.users).toHaveLength(2);
    expect(settings.users[0].psk).not.toBe(pskAdmin);
    expect(settings.users[1].psk).toBe(pskAlice);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  it("rotates VLESS Reality X25519 keys and updates flow atomically without calling remove", async () => {
    vi.spyOn(api, "get").mockResolvedValue({
      success: true,
      inbounds: [
        {
          tag: "vless-reality",
          port: 443,
          protocol: "vless",
          settings: {
            clients: [
              { id: "11111111-1111-4111-8111-111111111111", email: "admin", flow: "" },
              { id: "22222222-2222-4222-8222-222222222222", email: "bob", flow: "" },
            ],
            decryption: "none",
          },
          streamSettings: {
            network: "tcp",
            security: "reality",
            realitySettings: {
              dest: "www.cloudflare.com:443",
              serverNames: ["www.cloudflare.com"],
              privateKey: "OLD_PRIV",
              publicKey: "OLD_PUB",
              shortIds: ["a1b2"],
            },
          },
        },
      ],
    });
    const post = vi.spyOn(api, "post").mockImplementation(async (url: string) => {
      if (url === "/api/admin/xray/generate-x25519") {
        return { success: true, privateKey: "NEW_PRIV", publicKey: "NEW_PUB" };
      }
      return { success: true };
    });

    render(
      <ManagedInboundEditor
        serverId={9}
        serverName="Oracle SJC"
        inboundTag="vless-reality"
        ipVersionHint="both"
        onSaved={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    const flowSelect = await screen.findByLabelText("VLESS 流控");
    fireEvent.change(flowSelect, { target: { value: "xtls-rprx-vision" } });
    fireEvent.click(screen.getByRole("button", { name: "重新生成 X25519 密钥对" }));
    await waitFor(() => expect(screen.getByLabelText("Reality Private Key")).toHaveValue("NEW_PRIV"));
    expect(screen.getByLabelText("Reality Public Key")).toHaveValue("NEW_PUB");

    fireEvent.click(screen.getByRole("button", { name: "保存入站配置" }));
    await waitFor(() => expect(post).toHaveBeenCalledWith(
      "/api/admin/remote/inbounds?server_id=9",
      expect.objectContaining({ action: "add", ip_version: "both" }),
      expect.anything(),
    ));

    const saveCall = post.mock.calls.find(([url]) => url === "/api/admin/remote/inbounds?server_id=9");
    expect(saveCall).toBeTruthy();
    const savedInbound = (saveCall![1] as { inbound: Record<string, unknown> }).inbound;
    const clients = (savedInbound.settings as { clients: Array<{ id: string; flow: string }> }).clients;
    expect(clients).toHaveLength(2);
    expect(clients[0].flow).toBe("xtls-rprx-vision");
    expect(clients[1].flow).toBe("xtls-rprx-vision");
    const reality = ((savedInbound.streamSettings as Record<string, unknown>).realitySettings as { privateKey: string; publicKey: string });
    expect(reality.privateKey).toBe("NEW_PRIV");
    expect(reality.publicKey).toBe("NEW_PUB");
    expect(post.mock.calls.some(([, body]) => (body as { action?: string } | undefined)?.action === "remove")).toBe(false);
  });
});
