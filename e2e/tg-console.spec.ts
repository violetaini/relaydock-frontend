import { expect, test } from "@playwright/test";
import { settingsGetResponses } from "./mock-fixtures";

for (const [name, viewport] of Object.entries({ desktop: { width: 1640, height: 1000 }, mobile: { width: 390, height: 844 } })) {
  test("Telegram console connects to user management on " + name, async ({ page }, info) => {
    test.setTimeout(45_000);
    await page.setViewportSize(viewport);
    await page.addInitScript(() => { localStorage.setItem("arcway-session-token", "test-admin"); localStorage.setItem("arcway-theme", "dark"); });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const user = { username: "alice", nickname: "Alice", role: "user", is_active: true, telegram_bound: true, package_id: 7 };
    const invite = { code: "RENEW1234567", kind: "new", purpose: "renew", bind_username: "alice", package_id: 7, max_uses: 1, used_count: 0, usable: true };
    const activity = { code: invite.code, username: "alice", action: "renew", state: "success", at: "2026-11-29T06:00:00Z" };
    const expiresAt = "2099-11-30T06:00:00Z";
    let published = false;
    let withdrawn = false;
    let webDeleted = false;
    let webWithdrawn = false;
    let mixedMiniApp = true;
    let miniAppDeleted = false;
    let recallQueued = false;
    let recallDone = false;
    let editedWeb: { title: string; body: string; node_id: number; expires_at: string | null } | undefined;
    await page.route("**/api/**", async route => {
      const { pathname, searchParams } = new URL(route.request().url());
      if (pathname === "/api/admin/tgbot/announcements" && route.request().method() === "POST") {
        expect(route.request().postDataJSON()).toMatchObject({ node_id: 12, via_web: true, via_bot: true, body: "例行维护" });
        published = true;
        await route.fulfill({ json: { success: true, id: 1 } });
        return;
      }
      if (pathname === "/api/admin/tgbot/announcements/withdraw-web" && route.request().method() === "POST") {
        const id = route.request().postDataJSON().id;
        if (id === 2) webWithdrawn = true;
        else { expect(id).toBe(1); withdrawn = true; }
        await route.fulfill({ json: { success: true } });
        return;
      }
      if (pathname === "/api/admin/tgbot/announcements/web" && route.request().method() === "DELETE") {
        expect(searchParams.get("id")).toBe("2");
        webDeleted = true;
        await route.fulfill({ json: { success: true } });
        return;
      }
      if (pathname === "/api/admin/tgbot/announcements/web" && route.request().method() === "PUT") {
        expect(searchParams.get("id")).toBe("1");
        editedWeb = route.request().postDataJSON();
        expect(editedWeb).toEqual({ title: "维护提醒（网页更新）", body: "更新后的网页正文", node_id: 0, expires_at: null });
        await route.fulfill({ json: { success: true } });
        return;
      }
      if (pathname === "/api/admin/tgbot/announcements/miniapp" && route.request().method() === "DELETE") {
        const pure = searchParams.get("id") === "3";
        if (pure) miniAppDeleted = true;
        else { expect(searchParams.get("id")).toBe("1"); mixedMiniApp = false; }
        await route.fulfill({ json: { success: true, deleted: pure } });
        return;
      }
      if (pathname === "/api/admin/tgbot/announcements/recall" && route.request().method() === "POST") {
        expect(route.request().postDataJSON()).toEqual({ id: 1 });
        recallQueued = true;
        await route.fulfill({ status: 202, json: { success: true } });
        return;
      }
      const data: Record<string, unknown> = {
        ...settingsGetResponses,
        "/api/setup/status": { needs_setup: false },
        "/api/public/branding": { name: "RelayDock" },
        "/api/user/profile": { username: "admin", role: "admin", is_admin: true },
        "/api/user/permissions": { pages: ["users"] },
        "/api/admin/users/management": { users: [user], total: 1, counts: { total: 1, active: 1 }, page: 1, pages: 1, matching_usernames: ["alice"], filter_options: {} },
        "/api/admin/users/alice/management": { user, resources: [], records: [] },
        "/api/admin/users": { users: [user] },
        "/api/admin/packages": { packages: [{ id: 7, name: "月付", cycle_days: 30 }] },
        "/api/admin/nodes": { nodes: [{ id: 12, node_name: "香港 HKT", original_server: "HK Edge", protocol: "vless", tags: ["维护组"] }, { id: 13, node_name: "日本专线", original_server: "JP Edge", protocol: "trojan" }] },
        "/api/admin/tgbot/console": { running: true, enabled: true, bot_url: "https://t.me/example_bot", counts: { bound: 1, invites: 1, failed: 0 } },
        "/api/admin/tgbot/invites": { items: [invite] },
        "/api/admin/tgbot/activity": { invite, items: [activity] },
        "/api/admin/tgbot/account": { account: { telegram_id: "7654321", handle: "alice_tg", notify: true }, package_id: 7, items: [activity] },
        "/api/admin/tgbot/announcements": { overview: {
          total: Number(published) + Number(!webDeleted) + Number(!miniAppDeleted), active: 1, web_active: Number(!webWithdrawn),
          web_read: webDeleted ? 0 : 3, bot_sent: 0, bot_pending: Number(published), bot_failed: 0,
          miniapp_active: Number(!miniAppDeleted) + Number(published && mixedMiniApp),
        }, items: [
          ...(published ? [{
            id: 1, title: "维护提醒", body: "例行维护", node_id: 12, web: editedWeb, created_at: activity.at, expires_at: expiresAt,
            via_bot: true, via_miniapp: mixedMiniApp, via_web: true, web_withdrawn: withdrawn, web_read: 0, sent: 1, failed: 0, pending: Number(!recallQueued),
            bot_recall: { requested: recallQueued, available: Number(!recallQueued), pending: Number(recallQueued && !recallDone), deleted: Number(recallDone), failed: 0, expired: 0, untracked: 0 },
          }] : []),
          ...(!webDeleted ? [{ id: 2, title: "仅网页公告", body: "网页通知", created_at: activity.at, via_web: true, web_withdrawn: webWithdrawn, web_read: 3, sent: 0, failed: 0, pending: 0 }] : []),
          ...(!miniAppDeleted ? [{ id: 3, title: "仅小程序公告", body: "小程序通知", created_at: activity.at, via_miniapp: true }] : []),
        ] },
        "/api/admin/tgbot/announcements/preview": { recipients: searchParams.get("node_id") === "12" ? 1 : 0, web_recipients: 2 },
        "/api/admin/tgbot/announcements/recipients": { items: [{ username: "alice", state: recallQueued ? "cancelled" : "pending", at: activity.at }] },
      };
      await route.fulfill({ json: data[pathname] || {} });
    });
    await page.goto("/#/users?view=invites");
    await expect(page.getByRole("tab", { name: "TG 控制台" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("运行中", { exact: true })).toBeVisible();
    await expect(page.getByText(invite.code, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath("tg-console.png"), fullPage: true });
    await page.getByRole("button", { name: "查看使用记录 " + invite.code }).click();
    await page.getByRole("dialog").getByRole("link", { name: "alice" }).click();
    const userDetail = page.getByRole("dialog", { name: "Alice" });
    await expect(userDetail.getByRole("tab", { name: "Telegram" })).toHaveAttribute("aria-selected", "true");
    await expect(userDetail.getByText("@alice_tg")).toBeVisible();
    await userDetail.getByRole("button", { name: "发续期码" }).click();
    await expect(page.getByRole("dialog", { name: /为 alice 创建/ }).getByRole("combobox", { name: "续期套餐" })).toHaveValue("7");
    await page.keyboard.press("Escape");
    await expect(userDetail).toBeVisible();
    await userDetail.getByRole("link", { name: invite.code }).click();
    await expect(page.getByRole("dialog", { name: "邀请码 " + invite.code })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tab", { name: "TG 控制台" })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: "公告管理" }).click();
    await expect(page).toHaveURL(/#\/users\?view=announcements$/);
    await expect(page.getByRole("tab", { name: "公告管理" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("heading", { name: "Telegram Bot" })).toHaveCount(0);
    const overview = page.getByRole("region", { name: "公告总览" });
    await expect(overview.getByText("生效 Mini App 公告")).toBeVisible();
    await expect(overview.getByText("共 2 条公告")).toBeVisible();
    await page.getByRole("button", { name: "新建公告" }).click();
    await expect(page.getByRole("checkbox", { name: "网页登录弹窗" })).toBeChecked();
    await page.getByRole("checkbox", { name: "Bot 私信" }).check();
    await page.getByRole("checkbox", { name: "Mini App", exact: true }).check();
    await page.getByLabel("标题").fill("维护提醒");
    await page.getByLabel("正文").fill("例行维护");
    const audience = page.getByRole("button", { name: /^接收范围/ });
    await audience.click();
    const searchNodes = page.getByRole("searchbox", { name: "筛选节点" });
    await expect(searchNodes).toBeFocused();
    await searchNodes.fill("不存在的节点");
    await expect(page.getByText("没有匹配的节点")).toBeVisible();
    await searchNodes.fill("维护组 vless");
    await expect(page.getByRole("button", { name: /香港 HKT/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /日本专线/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(audience).toBeFocused();
    await expect(page.getByRole("dialog", { name: "新建公告" })).toBeVisible();
    await audience.click();
    await searchNodes.fill("HK Edge");
    await searchNodes.press("Enter");
    await expect(audience).toHaveAccessibleName(/香港 HKT/);
    await page.getByRole("button", { name: "预览发布" }).click();
    await expect(page.getByText("Bot 私信 · 1 位")).toBeVisible();
    await expect(page.getByText("网页登录弹窗 · 2 位")).toBeVisible();
    expect(published).toBe(false);
    await page.getByRole("button", { name: "确认发布" }).click();
    const mixed = page.locator(".tg-announcement-row").filter({ hasText: "维护提醒" });
    await expect(mixed.getByText("待发 1")).toBeVisible();
    await expect(mixed.getByText("网页已读 0")).toBeVisible();
    await expect(mixed.getByRole("button", { name: "编辑网页" })).toHaveCount(0);
    await mixed.getByRole("button", { name: "详情与编辑" }).click();
    const details = page.getByRole("dialog", { name: "维护提醒" });
    await expect(details.getByText("例行维护")).toBeVisible();
    await expect(details.getByText("发布时间")).toBeVisible();
    await expect(details.locator("time").first()).toHaveAttribute("datetime", activity.at);
    const webDetails = details.getByRole("region", { name: "网页弹窗" });
    await expect(webDetails.getByText("网页已读", { exact: true })).toBeVisible();
    await expect(webDetails.getByText("0 人", { exact: true })).toBeVisible();
    await expect(webDetails.getByText("当前符合范围", { exact: true })).toBeVisible();
    await expect(webDetails.getByText("2 人", { exact: true })).toBeVisible();
    await expect(webDetails.getByText("套餐包含 香港 HKT 的用户")).toBeVisible();
    await expect(webDetails.locator("time")).toHaveAttribute("datetime", expiresAt);
    const botDetails = details.getByRole("region", { name: "Bot 私信" });
    await expect(botDetails.getByText("待发", { exact: true })).toBeVisible();
    await expect(botDetails.getByText("1 人", { exact: true })).toHaveCount(2);
    await expect(details.getByRole("region", { name: "Mini App" }).getByText("暂无已读统计")).toBeVisible();
    await expect(details.getByRole("region", { name: "Bot 收件记录" }).getByRole("link", { name: "alice" })).toBeVisible();
    expect(await details.evaluate(dialog => dialog.scrollWidth - dialog.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath("announcement-details.png") });
    await details.getByRole("button", { name: "编辑网页" }).click();
    const editor = page.getByRole("dialog", { name: "编辑网页公告" });
    await expect(editor.getByLabel("标题")).toHaveValue("维护提醒");
    await expect(editor.getByLabel("正文")).toHaveValue("例行维护");
    await editor.getByLabel("标题").fill("维护提醒（网页更新）");
    await editor.getByLabel("正文").fill("更新后的网页正文");
    await editor.getByLabel("网页到期时间").fill("");
    await editor.getByRole("button", { name: /接收范围 香港 HKT/ }).click();
    await editor.getByRole("button", { name: "所有适用用户", exact: true }).click();
    await editor.getByRole("button", { name: "预览修改" }).click();
    await expect(editor.getByRole("heading", { name: "修改预览" })).toBeVisible();
    await expect(editor.getByText("所有适用用户")).toBeVisible();
    expect(editedWeb).toBeUndefined();
    await page.getByRole("button", { name: "保存修改" }).click();
    const updated = page.getByRole("dialog", { name: "维护提醒（网页更新）" });
    await expect(updated.getByText("更新后的网页正文")).toBeVisible();
    const updatedWeb = updated.getByRole("region", { name: "网页弹窗" });
    await expect(updatedWeb.getByText("所有适用用户")).toBeVisible();
    await expect(updatedWeb.getByText("长期有效")).toBeVisible();
    await expect(updated.getByRole("region", { name: "Bot 私信" }).getByText("套餐包含 香港 HKT 的用户")).toBeVisible();
    await expect(updated.getByRole("region", { name: "Bot 私信" }).locator("time")).toHaveAttribute("datetime", expiresAt);
    await updated.getByRole("button", { name: "关闭", exact: true }).click();
    await mixed.getByRole("button", { name: "仅移除 Mini App" }).click();
    await page.getByRole("button", { name: "确认移除" }).click();
    await expect(mixed.getByRole("button", { name: "仅移除 Mini App" })).toHaveCount(0);
    const miniapp = page.locator(".tg-announcement-row").filter({ hasText: "仅小程序公告" });
    await miniapp.getByRole("button", { name: "删除 Mini App 公告" }).click();
    await page.getByRole("button", { name: "确认移除" }).click();
    await expect(miniapp).toHaveCount(0);
    await expect(mixed.getByText("维护提醒（网页更新）", { exact: true })).toBeVisible();
    await expect(mixed.getByText("待发 1")).toBeVisible();
    await expect(mixed.getByRole("button", { name: "删除", exact: true })).toHaveCount(0);
    await mixed.getByRole("button", { name: "仅下架网页" }).click();
    await page.getByRole("button", { name: "确认下架" }).click();
    await expect(mixed.getByText("弹窗已下架", { exact: true })).toBeVisible();
    await expect(mixed.getByText("待发 1")).toBeVisible();
    const web = page.locator(".tg-announcement-row").filter({ hasText: "仅网页公告" });
    await web.getByRole("button", { name: "详情与编辑" }).click();
    const singleChannel = page.getByRole("dialog", { name: "仅网页公告" }).getByRole("region", { name: "网页弹窗" });
    await expect(singleChannel.getByText("当前符合范围", { exact: true })).toBeVisible();
    await expect(singleChannel.getByText("用户点击「我知道了」后计入已读", { exact: true })).toHaveCount(0);
    const read = await singleChannel.getByText("网页已读", { exact: true }).boundingBox();
    const scope = await singleChannel.getByText("发布范围", { exact: true }).boundingBox();
    const expiry = await singleChannel.getByText("到期时间", { exact: true }).boundingBox();
    const card = await singleChannel.boundingBox();
    if (!read || !scope || !expiry || !card) throw new Error("Announcement details layout is missing");
    if (name === "desktop") {
      expect(scope.x).toBeGreaterThan(card.x + card.width / 2);
      expect(expiry.x).toBeGreaterThan(scope.x + 100);
      const readField = singleChannel.getByText("网页已读", { exact: true }).locator("..");
      const scopeField = singleChannel.getByText("发布范围", { exact: true }).locator("..");
      const readStyle = await readField.evaluate(field => {
        const { backgroundColor, padding, borderRadius } = getComputedStyle(field);
        return { backgroundColor, padding, borderRadius, height: field.clientHeight };
      });
      expect(await scopeField.evaluate(field => {
        const { backgroundColor, padding, borderRadius } = getComputedStyle(field);
        return { backgroundColor, padding, borderRadius, height: field.clientHeight };
      })).toEqual(readStyle);
    } else {
      expect(scope.y).toBeGreaterThan(read.y + read.height);
      expect(expiry.y).toBeGreaterThan(scope.y + scope.height);
      expect(await singleChannel.evaluate(channel => channel.scrollWidth - channel.clientWidth)).toBeLessThanOrEqual(1);
    }
    await page.screenshot({ path: info.outputPath("announcement-details-web.png"), animations: "disabled" });
    await page.getByRole("dialog", { name: "仅网页公告" }).getByRole("button", { name: "关闭", exact: true }).click();
    await web.getByRole("button", { name: "立即下架" }).click();
    await page.getByRole("button", { name: "确认下架" }).click();
    await expect(web.getByText("弹窗已下架", { exact: true })).toBeVisible();
    await expect(web.getByText("网页已读 3")).toBeVisible();
    await web.getByRole("button", { name: "详情与编辑" }).click();
    const withdrawnDetails = page.getByRole("dialog", { name: "仅网页公告" });
    await expect(withdrawnDetails.getByText("已下架", { exact: true })).toBeVisible();
    await expect(withdrawnDetails.getByText("3 人", { exact: true })).toBeVisible();
    await expect(withdrawnDetails.getByText("当前符合范围")).toHaveCount(0);
    await withdrawnDetails.getByRole("button", { name: "关闭", exact: true }).click();
    await web.getByRole("button", { name: "删除", exact: true }).click();
    await page.getByRole("button", { name: "确认删除" }).click();
    await expect(web).toHaveCount(0);
    await expect(mixed.getByText("待发 1")).toBeVisible();
    await mixed.getByRole("button", { name: "撤回 Bot 私信" }).click();
    await page.getByRole("dialog", { name: "撤回 Bot 私信" }).getByRole("button", { name: "确认撤回" }).click();
    await expect(mixed.getByText("待撤回 1 条")).toBeVisible();
    await expect(mixed.getByText("待发 1")).toHaveCount(0);
    recallDone = true;
    await page.getByRole("button", { name: "刷新公告" }).click();
    await expect(mixed.getByText("已撤回 1 条")).toBeVisible();
    await mixed.getByRole("button", { name: "详情与编辑" }).click();
    await expect(page.getByRole("dialog").getByText("已停止投递", { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog").getByText("已取消投递", { exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
}

