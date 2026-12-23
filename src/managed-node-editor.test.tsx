import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { NodeEditor, type WorkbenchNode } from "./nodes-workbench";

vi.hoisted(() => {
  (globalThis as unknown as { process: { env: { NODE_ENV?: string } } }).process.env.NODE_ENV = "test";
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const managedNode: WorkbenchNode = {
  id: 9,
  raw_url: "",
  node_name: "HK Premium",
  protocol: "vless",
  parsed_config: JSON.stringify({ name: "HK Premium", type: "vless", server: "hk.example.com", port: 443 }),
  clash_config: JSON.stringify({ name: "HK Premium", type: "vless", server: "hk.example.com", port: 443 }),
  enabled: true,
  tag: "香港",
  tags: ["香港"],
  original_server: "edge-hk",
  original_domain: "",
  inbound_tag: "vless-443",
};

describe("managed node editor", () => {
  it("saves an eligible managed node without publishing it to a self-service catalog", async () => {
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    const complete = vi.fn();
    render(<NodeEditor node={managedNode} onClose={vi.fn()} onComplete={complete} />);

    expect(screen.queryByRole("switch", { name: "创建后发布到用户自助目录" })).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "允许获授权用户自助开通" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "保存节点" }));

    await waitFor(() => expect(complete).toHaveBeenCalledWith("节点已更新"));
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith("/api/admin/nodes/9", expect.anything());
    expect(post).not.toHaveBeenCalled();
  });

  it("saves a node without a managed server and inbound without publishing it", async () => {
    const put = vi.spyOn(api, "put").mockResolvedValue({ success: true });
    const post = vi.spyOn(api, "post").mockResolvedValue({ success: true });
    const complete = vi.fn();
    render(<NodeEditor node={{ ...managedNode, original_server: "", inbound_tag: "" }} onClose={vi.fn()} onComplete={complete} />);
    fireEvent.click(screen.getByRole("button", { name: "保存节点" }));
    await waitFor(() => expect(complete).toHaveBeenCalledWith("节点已更新"));
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith("/api/admin/nodes/9", expect.anything());
    expect(post).not.toHaveBeenCalled();
  });
});
