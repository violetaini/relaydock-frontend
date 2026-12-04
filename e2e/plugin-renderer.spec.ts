import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("installed WebSSH renderer relays terminal I/O from its sandbox", async ({ page }) => {
  const archivePath = process.env.RELAYDOCK_PLUGIN_TEST_PACKAGE;
  test.skip(!archivePath, "Set RELAYDOCK_PLUGIN_TEST_PACKAGE to the published package file.");
  const archive = JSON.parse(await readFile(archivePath!, "utf8"));
  const hash = createHash("sha256").update(archive.script).digest("base64");
  await page.route("**/plugin-renderer-test", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><body><script>
      window.messages = [];
      const frame = document.createElement("iframe");
      frame.sandbox = "allow-scripts";
      frame.title = "Plugin terminal";
      frame.style = "width:720px;height:380px";
      frame.onload = () => {
        const {port1, port2} = new MessageChannel();
        window.terminalPort = port1;
        port1.onmessage = ({data}) => window.messages.push(data);
        frame.contentWindow.postMessage("relaydock-terminal-v1", "*", [port2]);
      };
      frame.src = "/plugin-renderer-frame";
      document.body.append(frame);
    </script></body>`,
  }));
  await page.route("**/plugin-renderer-frame", (route) => route.fulfill({
    contentType: "text/html; charset=utf-8",
    headers: {
      "Content-Security-Policy": `sandbox allow-scripts; default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; frame-ancestors 'self'; form-action 'none'; base-uri 'none'`,
      "X-Frame-Options": "SAMEORIGIN",
    },
    body: `<!doctype html><html><head><meta charset=utf-8><style>${archive.style}</style></head><body><div id=terminal></div><script>${archive.script}</script></body></html>`,
  }));

  await page.goto("/plugin-renderer-test");
  type ParentPage = Window & { messages: { type: string; data?: string; cols?: number }[]; terminalPort: MessagePort };
  await page.waitForFunction(() => (window as unknown as ParentPage).messages.some((message) => message.type === "ready"));
  await page.evaluate(() => {
    const { terminalPort } = window as unknown as ParentPage;
    terminalPort.postMessage({ type: "status", online: true });
    const bytes = new TextEncoder().encode("relaydock-terminal-smoke").buffer;
    terminalPort.postMessage({ type: "output", data: bytes }, [bytes]);
  });
  const terminal = page.frameLocator("iframe");
  await expect(terminal.locator(".xterm-rows")).toContainText("relaydock-terminal-smoke");
  await terminal.locator(".xterm-helper-textarea").press("x");
  await page.waitForFunction(() => {
    const { messages } = window as unknown as ParentPage;
    return messages.some((message) => message.type === "input" && message.data === "x") &&
      messages.some((message) => message.type === "size" && (message.cols ?? 0) > 0);
  });
  const frame = page.frames().find((candidate) => candidate.url().endsWith("/plugin-renderer-frame"))!;
  expect(await frame.evaluate(() => {
    try {
      void parent.document;
      return false;
    } catch {
      return true;
    }
  })).toBe(true);
});
