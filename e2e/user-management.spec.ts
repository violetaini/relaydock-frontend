import { expect, test } from "@playwright/test";
import { settingsGetResponses } from "./mock-fixtures";

for (const viewport of [{ name: "desktop", width: 2200, height: 1050 }, { name: "mobile", width: 390, height: 844 }]) test(`user management on ${viewport.name}`, async ({ page }, info) => {
 await page.setViewportSize(viewport);
 await page.addInitScript(() => { localStorage.setItem("arcway-session-token", "user-design-test"); localStorage.setItem("arcway-theme", "dark"); });
 const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
 let moduleOnly=false;
 let renewed = false;
 const renewalTarget = { username: "xiaofan", kind: "package", id: 1, name: "全球优质加速套餐",
  before: "2026-12-02T12:00:00Z", after: "2027-01-01T12:00:00Z" };
 const resource = (kind: string, id: number, name: string, used: number, limit: number, source = "manual") => ({ kind, id, name, used, limit, source, expires_at: "2026-12-02T12:00:00Z", reset: "每月 1 日重置", state: "active", related: kind === "subscription" || kind === "package", note: kind === "subscription" ? "订阅关联用量；共享凭据无法区分具体通过哪份订阅使用" : "" });
 const users = [
  { username: "xiaofan", nickname: "小凡", email: "xiaofan@example.com", role: "user", is_active: true, created_at: "2026-11-20T10:00:00Z", package_id: 1, package_name: "全球优质加速套餐", traffic_used: 86.4 * 1024 ** 3, user_short_code: "member", nearest_expiry: "2026-12-02T12:00:00Z", resources: [resource("server", 1, "香港 HKT", 72 * 1024 ** 3, 100 * 1024 ** 3, "package"), resource("node", 2, "日本专线", 14.4 * 1024 ** 3, 50 * 1024 ** 3, "package"), resource("subscription", 3, "全球优选", 86.4 * 1024 ** 3, 0, "package")] },
  { username: "haru", nickname: "Haru", email: "haru@example.com", role: "user", is_active: true, created_at: "2026-11-16T10:00:00Z", traffic_used: 23.5 * 1024 ** 3, user_short_code: "haru01", resources: [resource("server", 1, "香港 HKT", 20 * 1024 ** 3, 100 * 1024 ** 3), resource("node", 2, "日本专线", 3.5 * 1024 ** 3, 50 * 1024 ** 3)] },
  { username: "yuki", nickname: "Yuki", email: "yuki@example.com", role: "user", is_active: false, service_state: "paused", created_at: "2026-10-12T10:00:00Z", traffic_used: 4 * 1024 ** 3, resources: [], nearest_expiry: "2026-11-20T12:00:00Z" },
 ];
 await page.route("**/api/**", async route => {
  const url = new URL(route.request().url());
  const path = url.pathname;
  const segment = url.searchParams.get("segment");
  const listUsers = segment === "due" ? users.slice(0, 1) : segment === "renewal" ? [users[0], users[2]] : users;
  const data: Record<string, unknown> = { ...settingsGetResponses,
   "/api/setup/status": { needs_setup: false }, "/api/public/branding": { name: "RelayDock", default_theme: "flat" },
   "/api/user/profile": { username: "admin", nickname: "管理员", role: "admin", is_admin: true }, "/api/user/permissions": { pages: ["users"] },
   "/api/admin/users/management": { users: listUsers, total: listUsers.length, counts: { total: 3, active: 2 }, page: 1, pages: 1,
    matching_usernames: listUsers.map(v => v.username), filter_options: { server: [{ id: 1, name: "香港 HKT" }], node: [{ id: 2, name: "日本专线" }], subscription: [{ id: 3, name: "全球优选" }], package: [{ id: 1, name: "全球优质加速套餐" }] },
    dashboard: { renewal: 2, restricted: 0, sync_issues: 0, today: "2026-11-28", due: 1, expired: 1, quota: 0, exhausted: 0, unassigned: 1, new: 0,
     traffic: [208, 272, 238, 315, 303, 413, 381].map((gb, index) => ({ date: `2026-11-${22 + index}`, bytes: gb * 1024 ** 3 })) } },
   "/api/admin/users/xiaofan/management": { overview: {
    quota_layers:[
     {key:"package",title:"套餐总量",total:1,items:[{kind:"package",id:1,name:"全球优质加速套餐",used:86.4*1024**3,limit:200*1024**3}]},
     {key:"module",title:"模块额度",total:2,items:[{kind:"server",id:0,name:"服务器模块",used:72*1024**3,limit:100*1024**3},{kind:"node",id:0,name:"节点模块",used:14.4*1024**3,limit:50*1024**3}]},
     {key:"resource",title:"单独资源",total:2,items:[{kind:"server",id:1,name:"香港 HKT",used:72*1024**3,limit:100*1024**3},{kind:"node",id:2,name:"日本专线",used:14.4*1024**3,limit:50*1024**3}]},
    ],
    billed_bytes:users[0].traffic_used,activity:{connections:12,active_nodes:2,reported_at:"2026-11-27T04:00:00Z",reporting_servers:1,expected_servers:1,complete:true,max_age_seconds:90},
    expiry:{kind:"package",id:1,name:"全球优质加速套餐",at:"2026-12-02T12:00:00Z",days:5,expired:false},limited_resources:2,unlimited_resources:0,near_limit:0,over_limit:0,unconfirmed:0,billing_resources:2,
    alerts:[{code:"expiring",severity:"warn",kind:"package",id:1,name:"全球优质加速套餐",message:"将在 5 天内到期，请及时安排续期。",tab:"resources"}],top_usage:users[0].resources.filter(v=>v.kind!=="subscription")
   }, user: users[0], resources: [...users[0].resources, resource("package", 1, "全球优质加速套餐", 0, 0, "package")], records: [...Array.from({length:9},()=>({actor:"package",action:"grant.materialized",kind:"server_grant",at:"2026-11-27T05:55:35Z"})), { actor: "admin", action: "batch_append", kind: "server", at: "2026-11-26T10:00:00Z" }], as_of: "2026-11-27T04:00:00Z", usage_note: "总用量来自用户计费记录，订阅及套餐关联用量不重复累加。各资源按自己的重置周期统计。" },
   "/api/admin/users/xiaofan/subscription-delivery": { token: "mock-token", subscriptions: [{ id: -1, type: "package", name: "全球优质加速套餐", filename: "__package__" }] },
   "/api/admin/users/management/operations": { items: [{ id: 1, username: "xiaofan", actor: "admin", action: "renew", created_at: "2026-11-28T00:00:00Z", details: { outcome: "completed", resource_kind: "package" } }, { id: 2, username: "haru", actor: "admin", action: "revoke", created_at: "2026-11-27T00:00:00Z", details: { outcome: "pending", resource_kind: "server" } }] },
   "/api/admin/nodes": { nodes: [{ id: 2, node_name: "日本专线", enabled: true, direct_grant_eligible: true }] },
   "/api/admin/remote-servers": { servers: [{ id: 1, name: "香港 HKT" }] },
   "/api/admin/subscribe-files": { files: [{ id: 3, name: "全球优选" }] },
   "/api/admin/packages": { packages: [{ id: 1, name: "全球优质加速套餐" }] },
  };
  if (path === "/api/admin/users/management/renewal") {
   const body = route.request().postDataJSON();
   if (body.preview) {
    expect(body).toEqual({ usernames: ["xiaofan"], days: 30, preview: true });
    await route.fulfill({ json: { targets: [renewalTarget], skipped: [], as_of: "2026-11-28T00:00:00Z" } });
   } else {
    expect(body).toMatchObject({ days: 30, target: renewalTarget });
    renewed = true;
    await route.fulfill({ json: { target: renewalTarget } });
   }
   return;
  }
  if (path === "/api/admin/users/management/batch") { await route.fulfill({ json: { success: true, results: users.slice(0, 1).map(v => ({ username: v.username, status: "ready" })) } }); return; }
  if(moduleOnly && path==="/api/admin/users/xiaofan/management"){
   const detail=data[path] as {overview:{quota_layers:unknown[]}};
   detail.overview.quota_layers=[
    {key:"package",title:"套餐总量",total:1,items:[{kind:"package",id:1,name:"全球优质加速套餐",used:80271,limit:0}]},
    {key:"module",title:"模块额度",total:2,items:[{kind:"node",id:0,name:"节点模块",used:80271,limit:300*1024**3},{kind:"server",id:0,name:"服务器模块",used:0,limit:200*1024**3}]},
    {key:"resource",title:"单独资源",total:2,items:[{kind:"node",id:1,name:"香港 HKT",used:80271,limit:0,limit_note:"受节点模块额度约束"},{kind:"server",id:2,name:"日本服务器",used:0,limit:0,limit_note:"受服务器模块额度约束"}]},
   ];
  }
  await route.fulfill({ json: data[path] || {} });
 });
 await page.goto("/#/users");
 await expect(page.getByRole("heading", { name: "用户管理" })).toBeVisible();
 const directory = page.locator(".um-directory");
 const views = directory.getByRole("group", { name: "用户列表视图" });
 await expect(views.getByRole("button", { name: /^全部用户，3 位/ })).toHaveAttribute("aria-pressed", "true");
 await expect(directory.getByRole("table", { name: "普通用户" })).toBeVisible();
 if (viewport.name === "desktop") {
  const actions = directory.locator("tbody .um-actions-column").first();
  const firstAction = actions.getByRole("button", { name: "为 小凡 续期" });
  const lastAction = actions.getByLabel("小凡 的更多操作");
  await expect(firstAction).toBeVisible();
  await expect(lastAction).toBeVisible();
  const cell = (await actions.boundingBox())!;
  const first = (await firstAction.boundingBox())!;
  const last = (await lastAction.boundingBox())!;
  expect(cell.width - (last.x + last.width - first.x)).toBeLessThanOrEqual(40);
  expect(cell.x + cell.width - last.x - last.width).toBeLessThanOrEqual(20);
 }
 const search = await directory.getByRole("textbox", { name: "搜索用户" }).boundingBox();
 const directoryBox = await directory.boundingBox();
 const count = await directory.locator(".um-directory-count").boundingBox();
 const sort = await directory.getByRole("combobox", { name: "用户排序" }).boundingBox();
 const direction = await directory.getByRole("button", { name: /当前.*序，点击切换/ }).boundingBox();
 expect(count!.y + count!.height).toBeLessThan(search!.y);
 expect(Math.abs(sort!.y - direction!.y)).toBeLessThanOrEqual(1);
 expect(Math.abs(sort!.height - direction!.height)).toBeLessThanOrEqual(1);
 if (viewport.name === "desktop") {
  const filter = await directory.getByRole("button", { name: "筛选", exact: true }).boundingBox();
  expect(count!.x).toBeGreaterThan(directoryBox!.x + directoryBox!.width / 2);
  expect(Math.abs(sort!.y - filter!.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(sort!.height - filter!.height)).toBeLessThanOrEqual(1);
  expect(sort!.x).toBeGreaterThan(filter!.x + filter!.width);
 }
 expect(search!.x - directoryBox!.x).toBeLessThan(60);
 expect((await directory.getByRole("table").boundingBox())!.y).toBeLessThan(search!.y + 210);
 const dashboard = page.getByRole("region", { name: "运营总览" });
 await expect(dashboard.getByRole("heading", { name: "计费流量趋势" })).toBeVisible();
 await expect(dashboard.getByRole("heading", { name: "需要处理" })).toBeVisible();
 await expect(dashboard.getByRole("img", { name: /近 7 天节点计费流量/ })).toBeVisible();
 expect((await dashboard.boundingBox())!.y + (await dashboard.boundingBox())!.height).toBeLessThan(directoryBox!.y + 1);
 await dashboard.getByRole("button", { name: "30 天" }).click();
 await expect(dashboard.getByRole("img", { name: /近 30 天节点计费流量/ })).toBeVisible();
 await dashboard.getByRole("button", { name: /^7 天内到期/ }).click();
 await expect(directory.getByText("1 位匹配用户")).toBeVisible();
 await expect(views.getByRole("button", { name: /^待续期，2 位/ })).toHaveAttribute("aria-pressed", "true");
 await views.getByRole("button", { name: /^全部用户，3 位/ }).click();
 await expect(page.getByText("服务暂停", { exact: true })).toBeVisible();
 await expect(page.getByRole("button", { name: /^全球优质加速套餐/ })).toBeVisible();
 expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
 await page.screenshot({ path: info.outputPath("users-list.png"), fullPage: true });
 await directory.getByRole("textbox", { name: "搜索用户" }).fill("xiaofan");
 await views.getByRole("button", { name: /待续期，2 位/ }).click();
 await expect(directory.getByRole("textbox", { name: "搜索用户" })).toHaveValue("xiaofan");
 await directory.getByRole("button", { name: "清空搜索" }).click();
 await page.getByRole("group", { name: "快捷筛选" }).getByRole("button", { name: "7 天内到期" }).click();
 await expect(page.getByText("1 位匹配用户")).toBeVisible();
 await expect(page.getByRole("button", { name: /Haru.*haru@example/ })).toHaveCount(0);
 await page.getByRole("button", { name: "移除筛选 7 天内到期" }).click();
 await expect(page.getByRole("button", { name: /Haru.*haru@example/ })).toBeVisible();
 await page.getByRole("button", { name: "为 小凡 续期" }).click();
 const quick = page.getByRole("dialog");
 await quick.getByRole("button", { name: "预览续期" }).click();
 await expect(quick.getByText("2026/12/2 → 2027/1/1")).toBeVisible();
 expect(renewed).toBe(false);
 await quick.getByRole("button", { name: "确认续期" }).click();
 await expect(quick.getByText("已延长至 2027/1/1")).toBeVisible();
 expect(renewed).toBe(true);
 await quick.getByRole("button", { name: "完成" }).click();
 await page.getByLabel("小凡 的更多操作").click();
 await page.getByRole("button", { name: "查看用户订阅" }).click();
 await quick.getByRole("button", { name: "全球优质加速套餐" }).click();
 await expect(quick.getByLabel("订阅地址")).toHaveValue(/package-subscribe\?token=mock-token&t=clashmeta/);
 await quick.getByRole("button", { name: "关闭" }).click();
 await quick.getByRole("button", { name: "关闭" }).click();
 await page.getByRole("button", { name: "操作记录", exact: true }).click();
 const renewalRecord = page.locator(".um-operation-item").filter({ hasText: "续期" });
 await expect(renewalRecord).toContainText("1 项已完成");
 await renewalRecord.locator("summary").click();
 await expect(renewalRecord).toContainText("xiaofan · 套餐");
 const revokeRecord = page.locator(".um-operation-item").filter({ hasText: "撤销授权" });
 await expect(revokeRecord).toContainText("1 项待同步");
 await page.getByRole("button", { name: "返回用户列表", exact: true }).click();
 await page.getByRole("button", { name: "筛选", exact: true }).click();
 await expect(page.getByLabel("注册开始日期")).toBeVisible();
 await page.screenshot({ path: info.outputPath("users-filters.png"), fullPage: true });
 await page.getByRole("button", { name: /小凡.*xiaofan@example/ }).click();
 const dialog = page.getByRole("dialog");
 await expect(dialog.getByText("计费用量", { exact: true })).toBeVisible();
 await expect(dialog.getByText("主要用量来源",{exact:true})).toBeVisible();
 await expect(dialog.locator(".um-resource-card")).toHaveCount(0);
 await expect(dialog.getByText("授权概览",{exact:true})).toHaveCount(0);
 await expect(dialog.getByLabel("当前连接情况")).toContainText("12");
 await expect(dialog.getByRole("button",{name:"查看流量预警"})).toContainText("流量预警");
 await expect(dialog.getByRole("button",{name:"查看流量预警"})).toHaveAttribute("title",/80%.*全部下级资源/);
 await page.evaluate(()=>document.fonts.ready.then(()=>undefined));
 await dialog.evaluate(element=>element.getAnimations().forEach(animation=>animation.finish()));
 const header=dialog.locator(".dialog-header");
 await expect(header.getByText("已启用",{exact:true})).toBeVisible();
 await expect(header).toContainText("注册于 2026/11/20");
 const headerBox=await header.boundingBox(),avatarBox=await header.locator(".um-detail-avatar").boundingBox();
 expect(avatarBox!.x-headerBox!.x).toBeGreaterThanOrEqual(24);
 expect(avatarBox!.y-headerBox!.y).toBeGreaterThanOrEqual(24);
 expect((await header.getByRole("heading").boundingBox())!.y-headerBox!.y).toBeGreaterThanOrEqual(24);
 const identityBox=await header.locator("p").boundingBox();
 expect(headerBox!.y+headerBox!.height-identityBox!.y-identityBox!.height).toBeGreaterThanOrEqual(24);
 if(viewport.name==="desktop"){
  const tabs=await dialog.locator(".um-detail-tabs").boundingBox(),actions=await dialog.locator(".um-detail-actions").boundingBox();
  expect(Math.abs(tabs!.y+tabs!.height/2-actions!.y-actions!.height/2)).toBeLessThanOrEqual(1);
  const title=await header.getByRole("heading").boundingBox(),status=await header.getByText("已启用",{exact:true}).boundingBox();
  expect(Math.abs(title!.y+title!.height/2-status!.y-status!.height/2)).toBeLessThanOrEqual(1);
 }
 const usagePanel=dialog.locator(".uo-usage-panel"),alertsPanel=dialog.locator(".uo-alerts-panel");
 const usageBox=await usagePanel.boundingBox(),alertsBox=await alertsPanel.boundingBox();
 if(viewport.name==="desktop"){
  expect(Math.abs(usageBox!.height-alertsBox!.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(usageBox!.y-alertsBox!.y)).toBeLessThanOrEqual(1);
 }else{
  expect(alertsBox!.y+alertsBox!.height).toBeLessThanOrEqual(usageBox!.y+1);
 }
 expect(await dialog.locator(".uo-metric-heading").first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);
 expect(await usagePanel.locator("h3").evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
 expect(await alertsPanel.locator(".uo-alert small").first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(13);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 await page.screenshot({ path: info.outputPath("users-detail.png"), fullPage: false, animations: "disabled" });
 const quotaSummary=dialog.getByRole("region",{name:/分层用量/});
 await expect(quotaSummary).toBeVisible();
 await expect(quotaSummary.getByRole("progressbar")).toHaveCount(5);
 await quotaSummary.scrollIntoViewIfNeeded();
 await page.screenshot({path:info.outputPath("users-tiered-quota.png"),fullPage:false,animations:"disabled"});
 await expect(dialog.getByRole("heading", {name:"小凡",exact:true})).toBeVisible();
 await expect(dialog.locator(".dialog-header")).toContainText("@xiaofan · xiaofan@example.com");
 await dialog.getByRole("tab",{name:"操作记录",exact:true}).click();
 const activity=dialog.getByRole("list",{name:"用户授权操作记录"});
 await expect(activity.getByRole("listitem")).toHaveCount(2);
 await expect(activity).toContainText("系统按套餐配置同步服务器授权。");
 await expect(activity).toContainText("已合并 9 条同步记录");
 await expect(activity).toContainText("追加服务器授权");
 await expect(activity).toContainText("操作人：admin");
 await expect(activity).not.toContainText("grant.materialized");
 await expect(activity).not.toContainText("server_grant");
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 await page.screenshot({path:info.outputPath("users-activity.png"),fullPage:false,animations:"disabled"});
 await dialog.getByRole("tab",{name:"概览",exact:true}).click();
 await dialog.getByRole("button",{name:/全球优质加速套餐：将在/}).click();
 await expect(dialog.getByRole("tab",{name:"授权资源"})).toHaveAttribute("aria-selected","true");
 await expect(dialog.getByRole("button",{name:"套餐",exact:true})).toHaveClass(/is-active/);
 await dialog.getByRole("tab",{name:"概览",exact:true}).click();
 await dialog.getByRole("tab", { name: "流量明细" }).click();
 await expect(dialog.getByRole("progressbar")).toHaveCount(2);
 await page.screenshot({ path: info.outputPath("users-traffic.png"), fullPage: true });
 expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
 moduleOnly=true;
 await dialog.getByRole("tab",{name:"概览",exact:true}).click();
 await dialog.getByRole("button",{name:"刷新用户详情"}).click();
 const actualQuota=dialog.getByRole("region",{name:/分层用量/});
 await expect(actualQuota).toContainText("78.4 KB/ 300 GB");
 await expect(actualQuota).toContainText("0 B/ 200 GB");
 await expect(actualQuota.locator(".uo-quota-layer")).toHaveCount(3);
 await expect(actualQuota.getByRole("progressbar")).toHaveCount(2);
 await expect(actualQuota).toContainText("总量不限");
 await expect(actualQuota).toContainText("受节点模块额度约束");
 await expect(actualQuota).not.toContainText("剩余 0 B");
 await actualQuota.scrollIntoViewIfNeeded();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
 await page.screenshot({path:info.outputPath("users-module-only.png"),fullPage:false,animations:"disabled"});
 await dialog.getByRole("button", { name: "管理授权" }).click();
 const wizard = page.getByRole("dialog");
 await expect(wizard.getByLabel("日本专线", { exact: true })).toBeVisible();
 await wizard.getByLabel("日本专线", { exact: true }).check();
 await wizard.getByRole("button", { name: "下一步" }).click();
 await wizard.getByLabel("每用户资源额度").fill("100");
 await page.screenshot({ path: info.outputPath("users-batch-limits.png"), fullPage: true });
 await wizard.getByRole("button", { name: "预览变更" }).click();
 await expect(wizard.getByRole("button", { name: "确认应用" })).toBeEnabled();
 expect(errors).toEqual([]);
});
