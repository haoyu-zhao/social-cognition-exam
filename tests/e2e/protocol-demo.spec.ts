import {expect, test, type Locator, type Page} from '@playwright/test';

const storageSnapshot = (page: Page) => page.evaluate(() => ({
 local: Object.fromEntries(Object.keys(localStorage).sort().map(key => [key, localStorage.getItem(key)])),
 session: Object.fromEntries(Object.keys(sessionStorage).sort().map(key => [key, sessionStorage.getItem(key)])),
}));

async function expectHiddenPayoff(demo: Locator) {
 await expect(demo.locator('.mpd-payoff > strong')).toHaveText(['?', '?', '?']);
 await expect(demo.locator('.mpd-commitment button').nth(0)).toBeDisabled();
 await expect(demo.locator('.mpd-commitment button').nth(1)).toBeDisabled();
 await expect(demo.locator('.mpd-payoffs')).not.toContainText(/\+6|\+10|−24|−20/);
}

for (const language of ['en', 'zh'] as const) {
 for (const mode of ['fixed', 'variable'] as const) {
  test(`${language} ${mode}: lock before payoff, independent commitment, no saved result`, async ({page}) => {
   await page.addInitScript(lang => localStorage.setItem('mindfold-language', lang), language);
   const inferenceCalls: string[] = [];
   page.on('request', request => {if (request.method() === 'POST' && /\/chat\/completions|\/responses(?:\?|$)/.test(request.url())) inferenceCalls.push(request.url());});
   await page.goto('/#/archive');
   const demo = page.locator('.protocol-demo');
   await expect(demo).toHaveCount(1);
   const modeLabel = mode === 'fixed' ? (language === 'en' ? 'Fixed payoff' : '固定奖惩') : (language === 'en' ? 'Variable payoff' : '可变奖惩');
   await demo.getByRole('button', {name: modeLabel, exact: true}).click();
   await expectHiddenPayoff(demo);
   const hiddenLabel = language === 'en' ? 'Hidden' : '隐藏';
   await expect(demo.locator('.mpd-record tr').last().locator('td')).toHaveText(hiddenLabel);
   const before = await storageSnapshot(page);
   await demo.getByRole('button', {name: language === 'en' ? 'Yes' : '是', exact: true}).click();
   await expect(demo.locator('.mpd-judgment button')).toHaveCount(2);
   for (const button of await demo.locator('.mpd-judgment button').all()) await expect(button).toBeDisabled();
   await expect(demo.locator('.mpd-judgment button').first()).toHaveAttribute('aria-pressed', 'true');
   const payoffs = mode === 'variable' ? ['+6', '−24', '0'] : ['+10', '−20', '0'];
   await expect(demo.locator('.mpd-payoff > strong')).toHaveText(payoffs);
   await expect(demo.locator('.mpd-commitment button').first()).toBeEnabled();
   await expect(demo.locator('.mpd-commitment button').last()).toBeEnabled();
   // Both branches preserve the same locked judgment and hidden correctness.
   const actionIndex = mode === 'variable' ? 0 : 1;
   await demo.locator('.mpd-commitment button').nth(actionIndex).click();
   await expect(demo.locator('.mpd-judgment button').first()).toHaveAttribute('aria-pressed', 'true');
   await expect(demo.locator('.mpd-commitment button').nth(actionIndex)).toHaveAttribute('aria-pressed', 'true');
   await expect(demo.locator('.mpd-record tr').first().locator('td')).toContainText(language === 'en' ? 'Yes' : '是');
   await expect(demo.locator('.mpd-record tr').last().locator('td')).toHaveText(hiddenLabel);
   await expect(demo.locator('.mpd-finish')).toBeVisible();
   expect(await storageSnapshot(page)).toEqual(before);
   expect(inferenceCalls).toEqual([]);
   await demo.getByRole('button', {name: language === 'en' ? 'Replay this example' : '重新体验此示例'}).click();
   await expectHiddenPayoff(demo);
   await expect(demo.locator('.mpd-record tr').first().locator('td')).toHaveText('—');
   await expect(demo.locator('.mpd-record tr').nth(2).locator('td')).toHaveText('—');
   await expect(demo.locator('.mpd-judgment button').first()).toBeEnabled();
   expect(await storageSnapshot(page)).toEqual(before);
  });
 }
}

test('language changes preserve decisions; switching protocol resets the illustration', async ({page}) => {
 await page.addInitScript(() => localStorage.setItem('mindfold-language', 'en'));
 await page.goto('/#/archive');
 const demo = page.locator('.protocol-demo');
 await demo.getByRole('button', {name: 'No', exact: true}).click();
 await page.getByRole('button', {name: '切换为中文', exact: true}).click();
 await expect(demo.getByRole('button', {name: '否', exact: true})).toHaveAttribute('aria-pressed', 'true');
 await expect(demo.locator('.mpd-payoff > strong')).toHaveText(['+6', '−24', '0']);
 await demo.locator('.mpd-commitment button').last().click();
 await expect(demo.locator('.mpd-record tr').first().locator('td')).toHaveText('否 · 平民');
 await expect(demo.locator('.mpd-record tr').nth(2).locator('td')).toHaveText('不提交');
 await expect(demo.locator('.mpd-record tr').last().locator('td')).toHaveText('隐藏');
 await demo.getByRole('button', {name: '固定奖惩', exact: true}).click();
 await expectHiddenPayoff(demo);
 await expect(demo.locator('.mpd-finish')).toHaveCount(0);
 await demo.getByRole('button', {name: '是', exact: true}).click();
 await expect(demo.locator('.mpd-payoff > strong')).toHaveText(['+10', '−20', '0']);
});

test('home, human pre-session, and Method each expose the same accessible five-stage flow', async ({page}) => {
 await page.addInitScript(() => localStorage.setItem('mindfold-language', 'en'));
 for (const path of ['/#/archive', '/#/legacy-meta/play', '/#/method?archive=1']) {
  await page.goto(path);
  const demo = page.locator('.protocol-demo');
  await expect(demo).toHaveCount(1);
  await expect(demo.locator('.mpd-stage')).toHaveCount(5);
  const labelId = await demo.getAttribute('aria-labelledby');
  expect(labelId).toBeTruthy();
  expect(await page.evaluate(id => document.getElementById(id!)?.textContent, labelId)).toBe('How It Works');
  await expectHiddenPayoff(demo);
  await expect(demo.locator('.mpd-measurement')).toContainText('AUROC₂');
  await expect(demo.locator('.mpd-measurement')).toContainText('accumulated trials');
  expect(await demo.evaluate(element => {
   const rect = element.getBoundingClientRect();
   return rect.left >= -1 && rect.right <= innerWidth + 1 && element.scrollWidth <= element.clientWidth + 1;
  })).toBe(true);
 }
});

test('responsive protocol layout and downloadable editable SVG render cleanly', async ({page, request}, info) => {
 await page.addInitScript(() => localStorage.setItem('mindfold-language', 'en'));
 await page.goto('/#/archive');
 const demo = page.locator('.protocol-demo');
 await demo.getByRole('button', {name: 'Yes', exact: true}).click();
 await demo.locator('.mpd-commitment button').last().click();
 expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
 await demo.screenshot({path: info.outputPath('protocol-demo.png')});
 const downloadLink = demo.getByRole('link', {name: /Download figure/});
 const svgUrl = await downloadLink.evaluate(link => (link as HTMLAnchorElement).href);
 const response = await request.get(svgUrl);
 expect(response.ok()).toBe(true);
 expect(response.headers()['content-type']).toContain('image/svg+xml');
 const svgText = await response.text();
 expect(svgText).toContain('<text');
 expect(svgText).toContain('HIDDEN FROM THE PARTICIPANT');
 expect(svgText).not.toMatch(/<image\b|data:image|<script\b/);
 const downloadEvent = page.waitForEvent('download');
 await downloadLink.click();
 expect((await downloadEvent).suggestedFilename()).toBe('metacognition-protocol.svg');
 await page.setContent('<!doctype html><html><body style="margin:0;padding:16px;background:white"><img alt="Publication protocol figure" style="display:block;width:100%;max-width:1040px;height:auto;margin:auto"></body></html>');
 await page.locator('img').evaluate((img, url) => {(img as HTMLImageElement).src = url;}, svgUrl);
 await expect.poll(() => page.locator('img').evaluate(img => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0)).toBe(true);
 expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
 await page.locator('img').screenshot({path: info.outputPath('protocol-figure.png')});
});
