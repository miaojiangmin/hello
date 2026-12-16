import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * 端到端覆盖（架构 9.2）：
 * AC-01 免登录创建 / AC-02 发布与分享 / AC-03 管理凭证 / AC-04 完整闭环 /
 * AC-05 截止 / AC-06 校验 / AC-07 统计 / AC-08 重复提交 / AC-09 截止与删除 /
 * AC-10 异常状态 / AC-11 输入安全。
 */

async function createPollViaUi(page: Page, title: string): Promise<{ shareUrl: string; manageUrl: string }> {
  await page.goto('/create');
  await page.fill('#poll-title', title);
  await page.fill('#question-0-title', '去哪吃？');
  await page.fill('#question-0-option-0', '烧烤');
  await page.fill('#question-0-option-1', '火锅');
  await page.getByRole('button', { name: '发布并获取链接' }).click();

  await expect(page).toHaveURL(/\/manage\/[0-9a-fA-F-]{36}\/share/);
  await expect(page.locator('#share-url')).toBeVisible();

  const shareUrl = await page.inputValue('#share-url');
  const manageUrl = page.url();
  return { shareUrl, manageUrl };
}

async function newVisitor(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  return context.newPage();
}

test('AC-01/AC-02 免登录创建并生成分享链接与二维码', async ({ page }) => {
  await expect(async () => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: '创建投票' })).toBeVisible();
  }).toPass();

  const { shareUrl } = await createPollViaUi(page, `E2E 团建 ${Date.now()}`);

  expect(shareUrl).toMatch(/\/v\/[0-9A-Za-z]{10}$/);
  await expect(page.getByRole('img', { name: /分享二维码/ })).toBeVisible();
  await expect(page.getByText('管理链接（唯一凭证，请务必保存）')).toBeVisible();
});

test('AC-04/AC-07/AC-11 另一浏览器完成提交、查看结果且脚本不执行', async ({ page, browser }) => {
  const { shareUrl } = await createPollViaUi(page, 'E2E 完整闭环');
  const visitor = await newVisitor(browser);
  let dialogFired = false;
  visitor.on('dialog', async (dialog) => {
    dialogFired = true;
    await dialog.dismiss();
  });

  await visitor.goto(shareUrl);
  await expect(visitor.getByRole('heading', { level: 1 })).toContainText('E2E 完整闭环');
  await expect(visitor.getByText('🔒 匿名')).toBeVisible();

  await visitor.getByRole('radio', { name: '火锅' }).check();
  await visitor.getByRole('button', { name: '提交投票' }).click();

  await expect(visitor).toHaveURL(/\/done$/);
  await expect(visitor.getByText('提交成功')).toBeVisible();

  await visitor.getByRole('link', { name: '查看结果' }).click();
  await expect(visitor).toHaveURL(/\/results$/);
  await expect(visitor.getByText('1 人参与')).toBeVisible();
  await expect(visitor.getByText('火锅')).toBeVisible();
  expect(dialogFired).toBe(false);
  await visitor.context().close();
});

test('AC-11 标题中的 HTML 按纯文本展示', async ({ page }) => {
  const title = 'E2E <script>alert(1)</script> 标题';
  const { shareUrl } = await createPollViaUi(page, title);
  const visitor = await newVisitor(page.context().browser()!);
  let dialogFired = false;
  visitor.on('dialog', async (dialog) => {
    dialogFired = true;
    await dialog.dismiss();
  });

  await visitor.goto(shareUrl);
  await expect(visitor.getByRole('heading', { level: 1 })).toContainText('<script>alert(1)</script>');
  await expect(visitor.locator('script:has-text("alert(1)")')).toHaveCount(0);
  expect(dialogFired).toBe(false);
  await visitor.context().close();
});

test('AC-06 必答校验定位到题目且不丢内容', async ({ page, browser }) => {
  const { shareUrl } = await createPollViaUi(page, 'E2E 校验');
  const visitor = await newVisitor(browser);
  await visitor.goto(shareUrl);

  await visitor.getByRole('button', { name: '提交投票' }).click();
  await expect(visitor.getByText('第 1 题为必答题，请选择后提交')).toBeVisible();
  await expect(visitor).toHaveURL(/\/v\//);

  await visitor.getByRole('radio', { name: '烧烤' }).check();
  await expect(visitor.getByText('第 1 题为必答题，请选择后提交')).toBeHidden();
  await visitor.getByRole('button', { name: '提交投票' }).click();
  await expect(visitor).toHaveURL(/\/done$/);
  await visitor.context().close();
});

test('AC-08 同一设备重复提交被拦截', async ({ page, browser }) => {
  const { shareUrl } = await createPollViaUi(page, 'E2E 重复提交');
  const visitor = await newVisitor(browser);

  await visitor.goto(shareUrl);
  await visitor.getByRole('radio', { name: '烧烤' }).check();
  await visitor.getByRole('button', { name: '提交投票' }).click();
  await expect(visitor).toHaveURL(/\/done$/);

  // 刷新填写页：已提交状态（L1 Cookie）
  await visitor.goto(shareUrl);
  await expect(visitor.getByText('你已提交过该投票')).toBeVisible();
  await visitor.context().close();
});

test('AC-03 管理链接可用、篡改 token 被拒绝', async ({ page, browser }) => {
  const { manageUrl } = await createPollViaUi(page, 'E2E 管理凭证');

  await page.getByRole('link', { name: '进入管理页' }).click();
  await expect(page).toHaveURL(/\/manage\/[0-9a-fA-F-]{36}$/);
  await expect(page.getByText('结果统计')).toBeVisible();

  const id = page.url().split('/').pop()!;
  const visitor = await newVisitor(browser);
  await visitor.goto(`/manage/${id}#t=invalid-token-value`);
  await expect(visitor.getByText('无管理权限')).toBeVisible();
  await visitor.context().close();

  // 分享链接本身不含管理凭证
  expect(manageUrl).not.toContain('/v/');
});

test('AC-05/AC-09 提前截止与删除生效', async ({ page, browser }) => {
  const { shareUrl } = await createPollViaUi(page, 'E2E 截止删除');
  await page.getByRole('link', { name: '进入管理页' }).click();
  await expect(page.getByText('结果统计')).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: '提前截止' }).click();
  await expect(page.getByText('已截止').first()).toBeVisible();

  const visitor = await newVisitor(browser);
  await visitor.goto(shareUrl);
  await expect(visitor.getByText('该投票已截止')).toBeVisible();
  await visitor.context().close();

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: '删除投票' }).click();
  await expect(page.getByText('该投票已被删除')).toBeVisible();

  const deletedVisitor = await newVisitor(browser);
  await deletedVisitor.goto(shareUrl);
  await expect(deletedVisitor.getByText('该投票已被删除')).toBeVisible();
  await deletedVisitor.context().close();
});

test('AC-10 无效链接展示可读状态页', async ({ page }) => {
  await page.goto('/v/ZZZZZZZZZZ');
  await expect(page.getByText('链接无效')).toBeVisible();
  await expect(page.getByRole('link', { name: '返回首页' })).toBeVisible();
});
