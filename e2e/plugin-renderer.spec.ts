import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("installed WebSSH renderer relays terminal I/O from its sandbox", async ({ page }, testInfo) => {
  const archivePath = process.env.RELAYDOCK_PLUGIN_TEST_PACKAGE;
  test.skip(!archivePath, "Set RELAYDOCK_PLUGIN_TEST_PACKAGE to the published package file.");
  const archive = JSON.parse(await readFile(archivePath!, "utf8"));
  const hash = createHash("sha256").update(archive.script).digest("base64");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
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
        port1.onmessage = async ({data}) => {
          window.messages.push(data);
          if (document.activeElement !== frame || !navigator.userActivation.isActive) return;
          if (data.type === "clipboard-copy") {
            await navigator.clipboard.writeText(data.data);
            port1.postMessage({ type: "clipboard-copied", id: data.id });
          }
          if (data.type === "clipboard-paste") {
            port1.postMessage({ type: "clipboard-text", data: await navigator.clipboard.readText() });
          }
        };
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
  const frame = page.frames().find((candidate) => candidate.url().endsWith("/plugin-renderer-frame"))!;
  expect(await frame.evaluate(() => {
    try {
      void parent.document;
      return false;
    } catch {
      return true;
    }
  })).toBe(true);

  const rows = terminal.locator(".xterm-rows");
  const screen = terminal.locator(".xterm-screen");
  await page.evaluate(async () => {
    await navigator.clipboard.writeText("right click paste");
    await new Promise<void>((resolve) => {
      const timer = window.setInterval(() => {
        if (navigator.userActivation.isActive) return;
        window.clearInterval(timer);
        resolve();
      }, 50);
    });
  });
  await screen.click({ button: "right", position: { x: 5, y: 6 } });
  await page.waitForFunction(() => (window as unknown as ParentPage).messages.some(
    (message) => message.type === "input" && message.data === "right click paste",
  ));

  const firstRow = rows.locator(":scope > div").first();
  const rect = (await firstRow.boundingBox())!;
  await page.mouse.move(rect.x + 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + 185, rect.y + rect.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(screen.locator(".xterm-selection > div")).not.toHaveCount(0);
  await screen.click({ button: "right", position: { x: 32, y: 6 } });
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^relaydock-terminal/);
  await expect(screen.locator(".xterm-selection > div")).toHaveCount(0);
  const requests = await page.evaluate(() => (window as unknown as ParentPage).messages.map(({ type }) => type));
  expect(requests.filter((type) => type === "clipboard-paste")).toHaveLength(1);
  expect(requests.filter((type) => type === "clipboard-copy")).toHaveLength(1);
  await terminal.locator(".xterm-helper-textarea").press("x");
  await page.waitForFunction(() => {
    const { messages } = window as unknown as ParentPage;
    return messages.some((message) => message.type === "input" && message.data === "x") &&
      messages.some((message) => message.type === "size" && (message.cols ?? 0) > 0);
  });

  const terminalInput = terminal.locator(".xterm-helper-textarea");
  await terminalInput.press("Enter");
  await page.waitForFunction(() => (window as unknown as ParentPage).messages.some(
    (message) => message.type === "input" && message.data === "\r",
  ));
  await page.evaluate(() => {
    const { messages, terminalPort } = window as unknown as ParentPage;
    messages.length = 0;
    terminalPort.postMessage({ type: "status", online: false });
    terminalPort.postMessage({
      type: "host-state", disconnected: true, terminalState: "idle",
      canReconnect: true, canReconnectOnEnter: true, messageText: "终端内按 Enter 立即重连。",
    });
  });
  await expect(terminal.getByRole("button", { name: "重新连接" })).toBeVisible();
  await expect(terminalInput).toHaveAttribute("readonly", "");
  await terminalInput.press("Shift+Enter");
  await terminalInput.press("Enter");
  await expect.poll(() => page.evaluate(() => (window as unknown as ParentPage).messages
    .filter((message) => message.type === "connect" || message.type === "input")))
    .toEqual([{ type: "connect", via: "enter" }]);

  await page.evaluate(() => {
    const { terminalPort } = window as unknown as ParentPage;
    terminalPort.postMessage({
      type: "host-state", disconnected: true, terminalState: "idle", manualDisconnected: true,
      canReconnect: true, canReconnectOnEnter: false, messageText: "已手动断开连接",
    });
  });
  await expect(terminal.getByText("已手动断开连接")).toBeVisible();
  await terminalInput.press("Enter");
  await terminal.getByRole("button", { name: "重新连接" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as ParentPage).messages
    .filter((message) => message.type === "connect" || message.type === "input")))
    .toEqual([{ type: "connect", via: "enter" }, { type: "connect" }]);

  if (!archive.style.includes(".rd-input-preview")) return;
  await page.evaluate(() => {
    const { terminalPort, messages } = window as unknown as ParentPage;
    messages.length = 0;
    terminalPort.postMessage({ type: "host-state", terminalState: "online",
      statusLabel: "已连接", statusTone: "is-online", serverName: "Home" });
    terminalPort.postMessage({ type: "status", online: true });
    terminalPort.postMessage({ type: "rtt", ms: 213 });
  });
  const badge = terminal.locator(".rd-identity .rd-rtt");
  await expect(badge).toHaveText("213 ms");
  await expect(badge).toHaveAttribute("data-tone", "medium");
  // Flush the renderer before exercising keystrokes against the next prompt.
  const output = async (data: string) => {
    await page.evaluate((text) => {
      const { terminalPort } = window as unknown as ParentPage;
      const bytes = new TextEncoder().encode(text).buffer;
      terminalPort.postMessage({ type: "output", data: bytes }, [bytes]);
    }, data);
    await frame.evaluate(() => new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));
  };
  const preview = terminal.locator(".rd-input-preview");
  await output("~ # ");
  const accelerated = await frame.evaluate(() =>
    document.querySelector(".xterm-screen canvas") !== null);
  testInfo.annotations.push({ type: "renderer", description: accelerated ? "WebGL" : "DOM" });
  if (!accelerated) await expect(rows).toContainText("~ #");
  await terminalInput.pressSequentially("ping");
  await expect(preview).toBeHidden();
  await output("p");
  await expect(preview).toHaveText("ing");
  await expect(preview).toBeVisible();
  await terminalInput.pressSequentially(" 8.8.8.8");
  await expect(preview).toHaveText("ing 8.8.8.8");
  await page.locator("iframe").screenshot({ path: testInfo.outputPath("webssh-preview.png") });
  await output("ing 8.8.8.8");
  await expect(preview).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as unknown as ParentPage).messages
    .filter((message) => message.type === "input").map((message) => message.data).join("")))
    .toBe("ping 8.8.8.8");
  await page.locator("iframe").screenshot({ path: testInfo.outputPath("webssh-rtt.png") });
  if (!accelerated) await expect(rows).toContainText("~ # ping 8.8.8.8");
  await terminalInput.press("Enter");
  await output("\r\nPassword: ");
  await terminalInput.pressSequentially("ab");
  await output("a");
  await terminalInput.press("c");
  await expect(preview).toBeHidden();
  await output("\r\n~ # ");
  await terminalInput.pressSequentially("ls");
  await output("l");
  await expect(preview).toBeVisible();
  await output("\x1b[2K\r");
  await expect(preview).toBeHidden();
  await page.evaluate(() => (window as unknown as ParentPage).terminalPort.postMessage({ type: "status", online: false }));
  await expect(badge).toBeHidden();
});

test("monitoring charts render the published archive and follow the public visibility flag", async ({ page }, testInfo) => {
  const path = process.env.RELAYDOCK_MONITORING_TEST_PACKAGE;
  test.skip(!path, "Set RELAYDOCK_MONITORING_TEST_PACKAGE to the monitoring archive file.");
  const archive = JSON.parse(await readFile(path!, "utf8"));
  const hash = createHash("sha256").update(archive.script).digest("base64");
  let shared = false;
  let chartRequests = 0;
  let rendererRequested = false;
  let releaseInitialHistory!: () => void;
  const initialHistory = new Promise<void>((resolve) => { releaseInitialHistory = resolve; });
  const nodeKey = "a".repeat(32);
  const nodeName = "测试节点 Singapore-International-Edge-Primary-01";
  const from = 1786027200;
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname) {
      case "/api/setup/status":
        return route.fulfill({ json: { needs_setup: false } });
      case "/api/public/probe-servers":
        return route.fulfill({ json: { enabled: true, title: "测试探针", show_name: true, show_monitoring: shared,
          show_cpu: true, show_memory: true, show_disk: true,
          servers: [{ name: nodeName, online: true, monitoring_key: shared ? nodeKey : undefined,
            cpu_pct: 30, mem_used: 618475290624, mem_total: 1099511627776,
            disk_used: 2531811155968, disk_total: 9895604649984, traffic_used: 12345678901234,
            upload_speed: 1234567890, download_speed: 12345678901 }] } });
      case "/api/public/probe-monitoring":
        chartRequests++;
        expect(url.searchParams.get("node")).toBe(nodeKey);
        expect(url.searchParams.get("detail")).toBe("1");
        if (chartRequests === 1) await initialHistory;
        return route.fulfill({ json: {
          from, to: from + 900, step: 60,
          node: { name: nodeName, online: true, country_code: "JP", cpu_pct: 30, mem_used: 512, mem_total: 1024 },
          visible: { cpu: true, memory: true, disk: false, speed: true },
          points: [
            { at: from, cpu: 0, memory: 31, cloudflare: 18, cloudflare_failure: 0, download: 524288 },
            { at: from + 60, cpu: 42, memory: 35, cloudflare: 23, cloudflare_failure: 0, download: 734003 },
            { at: from + 180, cpu: 30, memory: 35, cloudflare_failure: 1, download: 1030042 },
          ],
        } });
      case "/api/plugins/monitoring/renderer":
        rendererRequested = true;
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          headers: {
            "Content-Security-Policy": "sandbox allow-scripts; default-src 'none'; script-src 'sha256-" + hash +
              "'; style-src 'unsafe-inline'; frame-ancestors 'self'; form-action 'none'; base-uri 'none'",
            "X-Frame-Options": "SAMEORIGIN",
          },
          body: "<!doctype html><html><head><meta charset=utf-8><style>" + archive.style +
            "</style></head><body><main id=charts></main><script>" + archive.script + "</script></body></html>",
        });
      default:
        return route.fulfill({ json: {} });
    }
  });
  await page.goto("/?probe=1");
  await expect(page.getByRole("heading", { name: "测试探针" })).toBeVisible();
  const detailLink = page.getByRole("link", { name: `查看 ${nodeName} 的监控详情` });
  await expect(detailLink).toHaveCount(0);
  expect(chartRequests).toBe(0);

  shared = true;
  await page.reload();
  await detailLink.click();
  await expect(page).toHaveURL(new RegExp("node=" + nodeKey));
  await expect(page.getByRole("heading", { name: nodeName, exact: true })).toBeVisible();
  try {
    await expect(page.getByRole("status", { name: "正在加载图表数据" })).toBeVisible();
    await expect.poll(() => [chartRequests, rendererRequested]).toEqual([1, true]);
  } finally {
    releaseInitialHistory();
  }
  await expect(page.getByRole("heading", { name: "详细信息" })).toBeVisible();
  const frame = page.frameLocator('iframe[title="延迟与性能历史图表"]');
  await expect(frame.getByRole("heading", { name: "CPU", exact: true })).toBeVisible();
  await expect(page.getByRole("status", { name: "正在加载图表数据" })).toHaveCount(0);
  await expect(frame.getByRole("heading", { name: "网络", exact: true })).toBeVisible();
  await expect(frame.getByRole("heading", { name: "磁盘", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "延迟", exact: true }).click();
  await expect(frame.getByRole("button", { name: /Cloudflare/ })).toBeVisible();
  await expect(frame.getByRole("button", { name: "平滑" })).toBeVisible();
  expect(chartRequests).toBe(1);
  await expect(frame.getByRole("heading", { name: "CPU", exact: true })).toHaveCount(0);
  await Promise.all([
    page.waitForRequest((request) => request.url().includes("range=4h")),
    page.getByRole("button", { name: "4 小时", exact: true }).click(),
  ]);
  await expect(page.getByRole("status", { name: "正在加载图表数据" })).toHaveCount(0);
  await page.getByRole("button", { name: "近 15 分钟", exact: true }).click();
  await expect(page.getByRole("status", { name: "正在加载图表数据" })).toHaveCount(0);
  expect(chartRequests).toBe(2);
  await page.reload();
  await expect(page.getByRole("heading", { name: nodeName, exact: true })).toBeVisible();
  await page.setViewportSize({ width: 420, height: 780 });
  await expect(frame.getByRole("heading", { name: "网络", exact: true })).toBeVisible();
  const bounds = await page.locator("iframe").boundingBox();
  expect(bounds?.width).toBeLessThan(420);
  expect(bounds?.height).toBeGreaterThan(400);
  await page.getByRole("button", { name: "延迟", exact: true }).click();
  await expect(frame.getByRole("button", { name: "平滑" })).toBeVisible();
  for (const width of [320, 360, 390, 420, 460]) {
    await page.setViewportSize({ width, height: 780 });
    expect(await page.locator(".monitoring-overview dl").evaluate((list) =>
      getComputedStyle(list).gridTemplateColumns.split(" ").length)).toBe(2);
    const title = await page.getByRole("heading", { name: nodeName, exact: true }).boundingBox();
    const status = await page.locator(".monitoring-status").boundingBox();
    expect(title!.x + title!.width).toBeLessThan(status!.x);
    expect(Math.abs(title!.y + title!.height / 2 - status!.y - status!.height / 2)).toBeLessThan(1);
    const ranges = page.getByRole("group", { name: "时间范围" });
    const centers = await ranges.getByRole("button").evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().top));
    expect(new Set(centers).size).toBe(1);
    await page.getByRole("button", { name: "自定义", exact: true }).click();
    const start = (await page.getByLabel("开始时间").boundingBox())!;
    const end = (await page.getByLabel("结束时间").boundingBox())!;
    const apply = (await page.getByRole("button", { name: "应用时间范围" }).boundingBox())!;
    expect([end.x, end.width]).toEqual([start.x, start.width]);
    expect([apply.x, apply.width]).toEqual([start.x, start.width]);
    expect(start.y).toBeLessThan(end.y);
    expect(end.y).toBeLessThan(apply.y);
    await expect(ranges.getByRole("button", { pressed: true })).toHaveCount(1);

    const smooth = (await frame.getByRole("button", { name: "平滑" }).boundingBox())!;
    const connect = (await frame.getByRole("button", { name: "连接断点" }).boundingBox())!;
    const hide = (await frame.getByRole("button", { name: "隐藏全部" }).boundingBox())!;
    const zoom = (await frame.getByRole("button", { name: "四分之一" }).boundingBox())!;
    expect(smooth.y).toBe(connect.y);
    expect(hide.y).toBe(zoom.y);
    expect(hide.width).toBe(zoom.width);
    expect(smooth.y).toBeLessThan(hide.y);
    await page.getByRole("button", { name: "近 15 分钟", exact: true }).click();
    if (width === 390) await page.locator(".public-probe-content").screenshot({ path: testInfo.outputPath("mobile-detail.png"), animations: "disabled" });
  }

  await page.setViewportSize({ width: 320, height: 780 });
  await page.getByRole("link", { name: "返回节点列表" }).click();
  await expect(detailLink).toBeVisible();
  await expect(page.locator('iframe[title="延迟与性能历史图表"]')).toHaveCount(0);
  const heading = (await page.getByRole("heading", { name: "测试探针" }).boundingBox())!;
  const menu = page.getByRole("button", { name: "探针菜单" });
  const menuBounds = (await menu.boundingBox())!;
  expect(heading.y + heading.height / 2).toBeCloseTo(menuBounds.y + menuBounds.height / 2);
  const search = page.getByPlaceholder("搜索节点...");
  await page.getByRole("button", { name: "快速搜索" }).click();
  await expect(search).toBeFocused();
  const searchBounds = (await search.boundingBox())!;
  const sortBounds = (await page.getByRole("combobox", { name: "节点排序" }).boundingBox())!;
  expect(searchBounds.y).toBeCloseTo(sortBounds.y, -1);
  expect(searchBounds.x + searchBounds.width).toBeLessThan(sortBounds.x);
  await menu.click();
  await expect(page.getByRole("button", { name: "列表视图" })).toBeVisible();
  await page.getByRole("button", { name: "列表视图" }).click();
  await expect(page.locator(".public-probe-grid")).toHaveClass(/is-list/);
  await expect(menu).toHaveAttribute("aria-expanded", "false");

  for (const width of [320, 360, 390, 420, 460]) {
    await page.setViewportSize({ width, height: 780 });
    for (const grid of [".public-probe-summary", ".public-probe-metrics"]) {
      const cells = page.locator(grid).locator(":scope > *");
      const rows = await cells.evaluateAll((items) => items.map((item) => (item as HTMLElement).offsetTop));
      expect(rows).toHaveLength(4);
      expect(rows[0]).toBe(rows[1]);
      expect(rows[2]).toBe(rows[3]);
      expect(rows[0]).toBeLessThan(rows[2]);
    }
    const clipped = await page.locator(".public-probe-metric-detail, .public-probe-summary-body strong").evaluateAll(
      (items) => items.some((item) => item.scrollWidth > item.clientWidth + 1));
    expect(clipped).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width === 390) {
      await page.mouse.move(0, 0);
      await page.locator(".public-probe-content").screenshot({ path: testInfo.outputPath("mobile-list.png"), animations: "disabled" });
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(menu).toBeHidden();
  await expect(page.getByRole("button", { name: "网格视图" })).toBeVisible();
});
