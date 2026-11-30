import { expect, test } from "@playwright/test";
import { settingsGetResponses } from "./mock-fixtures";

test("ordinary users can defer and acknowledge website announcements across logins", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("arcway-session-token", "test-member"));
  let reads = 0;
  let admin = false;
  let withdrawn = false;
  let noticeTitle = "维护通知";
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/user/announcements" && request.method() === "POST") {
      expect(request.postDataJSON()).toEqual({ id: 1 });
      reads++;
      await route.fulfill({ json: { success: true } });
      return;
    }
    const data: Record<string, unknown> = {
      ...settingsGetResponses,
      "/api/setup/status": { needs_setup: false },
      "/api/public/branding": { name: "RelayDock", default_theme: "flat" },
      "/api/user/profile": { username: admin ? "operator" : "member", role: admin ? "admin" : "user", is_admin: admin },
      "/api/user/permissions": { pages: [] },
      "/api/user/announcements": { announcement: reads || withdrawn ? null : { id: 1, title: noticeTitle, body: "明日维护。\n请提前保存配置。" } },
      "/api/admin/tgbot/console": { enabled: false, running: false, counts: { bound: 0, invites: 0, failed: 0 } },
      "/api/admin/tgbot/announcements": { items: [] },
    };
    await route.fulfill({ json: data[path] || {} });
  });

  await page.goto("/#/dashboard");
  const navigation = page.getByRole("navigation", { name: "主导航" });
  await expect(navigation.getByRole("button", { name: "流量信息", exact: true })).toBeAttached();
  const notice = page.getByRole("dialog", { name: "维护通知" });
  await expect(notice).toBeVisible();
  await expect(notice.getByText(/提前保存配置/)).toBeVisible();
  await notice.getByRole("button", { name: "稍后阅读" }).click();
  await expect(notice).toHaveCount(0);
  expect(reads).toBe(0);
  await page.reload();
  await notice.getByRole("button", { name: "我知道了" }).click();
  await expect(notice).toHaveCount(0);
  expect(reads).toBe(1);
  await page.reload();
  await expect(navigation.getByRole("button", { name: "流量信息", exact: true })).toBeAttached();
  await expect(notice).toHaveCount(0);

  reads = 0;
  await page.reload();
  await expect(notice).toBeVisible();
  noticeTitle = "更新后的维护通知";
  const updatedNotice = page.getByRole("dialog", { name: noticeTitle });
  await expect(updatedNotice).toBeVisible({ timeout: 8_000 });
  withdrawn = true;
  await expect(updatedNotice).toHaveCount(0, { timeout: 8_000 });
  expect(reads).toBe(0);

  admin = true;
  withdrawn = false;
  noticeTitle = "维护通知";
  await page.reload();
  await expect(navigation.getByRole("button", { name: "运营总览", exact: true })).toBeAttached();
  await expect(notice).toHaveCount(0);
  await page.getByRole("button", { name: "公告管理" }).click();
  await expect(page).toHaveURL(/#\/users\?view=announcements$/);
  await expect(page.getByRole("tab", { name: "公告管理" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "新建公告" })).toBeVisible();
  await page.goto("/#/users?view=invites&tab=announcements");
  await expect(page.getByRole("tab", { name: "公告管理" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "新建公告" })).toBeVisible();
});
