import { describe, expect, it } from "vitest";
import { parseOutboundShareURI } from "./outbound-uri";

describe("parseOutboundShareURI", () => {
  it("parses chitanda:// share URI with URL-encoded PSK and query params", () => {
    const res = parseOutboundShareURI(
      "chitanda://3TN40qa0lQpjVmFvp0E2blyBWvfCX4tv%2Bj8GGwRf9T0%3D@103.122.189.115:2133?server-id=hk&transport=stream&udp=true#%F0%9F%87%B9%F0%9F%87%BC%20%E5%8F%B0%E6%B9%BE%20FAST-LINE%2003%20%5BChitanda%5D",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.protocol).toBe("chitanda");
    expect(res.value.fields.address).toBe("103.122.189.115");
    expect(res.value.fields.port).toBe("2133");
    expect(res.value.fields.password).toBe("3TN40qa0lQpjVmFvp0E2blyBWvfCX4tv+j8GGwRf9T0=");
    expect(res.value.fields.chitandaServerID).toBe("hk");
    expect(res.value.fields.chitandaTransport).toBe("stream");
    expect(res.value.suggestedTag).toBe("chitanda-fast-line-03");
  });

  it("parses vless reality URI", () => {
    const res = parseOutboundShareURI(
      "vless://11111111-2222-3333-4444-555555555555@example.com:443?type=tcp&security=reality&sni=www.cloudflare.com&fp=chrome&pbk=PUBKEY&sid=abcd&flow=xtls-rprx-vision#Edge-JP",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.protocol).toBe("vless");
    expect(res.value.fields.address).toBe("example.com");
    expect(res.value.fields.port).toBe("443");
    expect(res.value.fields.security).toBe("reality");
    expect(res.value.fields.serverName).toBe("www.cloudflare.com");
    expect(res.value.fields.publicKey).toBe("PUBKEY");
    expect(res.value.fields.shortId).toBe("abcd");
    expect(res.value.fields.flow).toBe("xtls-rprx-vision");
  });

  it("parses vmess base64 JSON URI", () => {
    const payload = btoa(JSON.stringify({ v: "2", ps: "HK Node", add: "hk.example.com", port: "443", id: "abc-123", net: "ws", tls: "tls", sni: "hk.example.com", host: "hk.example.com", path: "/ws" }));
    const res = parseOutboundShareURI(`vmess://${payload}`);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.protocol).toBe("vmess");
    expect(res.value.fields.address).toBe("hk.example.com");
    expect(res.value.fields.network).toBe("ws");
    expect(res.value.fields.security).toBe("tls");
    expect(res.value.fields.path).toBe("/ws");
  });

  it("parses SIP002 shadowsocks URI with base64 credentials", () => {
    const creds = btoa("2022-blake3-aes-128-gcm:secret-key");
    const res = parseOutboundShareURI(`ss://${creds}@1.2.3.4:8388#SS-Node`);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.protocol).toBe("shadowsocks");
    expect(res.value.fields.method).toBe("2022-blake3-aes-128-gcm");
    expect(res.value.fields.password).toBe("secret-key");
    expect(res.value.fields.address).toBe("1.2.3.4");
    expect(res.value.fields.port).toBe("8388");
  });

  it("parses trojan and socks5 URIs", () => {
    const tr = parseOutboundShareURI("trojan://pw%21@t.example.com:443?sni=t.example.com&type=grpc&serviceName=svc#TR");
    expect(tr.ok).toBe(true);
    if (tr.ok) {
      expect(tr.value.protocol).toBe("trojan");
      expect(tr.value.fields.password).toBe("pw!");
      expect(tr.value.fields.network).toBe("grpc");
      expect(tr.value.fields.serviceName).toBe("svc");
    }

    const sk = parseOutboundShareURI("socks5://user:pass@127.0.0.1:1080#Local");
    expect(sk.ok).toBe(true);
    if (sk.ok) {
      expect(sk.value.protocol).toBe("socks");
      expect(sk.value.fields.socksUser).toBe("user");
      expect(sk.value.fields.socksPassword).toBe("pass");
    }
  });

  it("rejects unsupported or malformed URIs", () => {
    expect(parseOutboundShareURI("not-a-uri").ok).toBe(false);
    expect(parseOutboundShareURI("chitanda://@1.2.3.4:2133").ok).toBe(false);
    expect(parseOutboundShareURI("foo://bar@1.2.3.4:443").ok).toBe(false);
  });
});
