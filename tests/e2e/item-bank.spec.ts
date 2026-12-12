import {expect,test} from '@playwright/test';

test('formal item bank links difficulty to judgments, clues and original sources',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('mindfold-language','en'));
  await page.goto('/#/');
  await page.getByRole('link',{name:'Item bank',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Word Wolf item bank'})).toBeVisible();
  await page.getByRole('button',{name:/0\/3 models correct/}).click();
  await expect(page.locator('#ib-list [aria-live]')).toContainText('43 matching items');
  await page.getByRole('button',{name:'wrench / spanner'}).click();
  const item=page.locator('.ib-item[open]');
  await expect(item.locator('summary')).toContainText('0/3 correct');
  await expect(item.locator('.ib-clues')).toContainText('tighten bolt');
  await expect(item.locator('tbody tr')).toHaveCount(3);
  await expect(item.locator('.ib-origin a').first()).toHaveAttribute('href',/blob\/[0-9a-f]{40}\//);
  await page.getByRole('button',{name:'tomato / potato'}).click();
  await expect(item.locator('summary')).toContainText('3/3 correct');
  await item.getByLabel('Experiment').selectOption('tom');
  await item.getByLabel('Payoff').selectOption('1');
  await expect(item).toContainText('Send cost 1');
  await page.getByRole('button',{name:'切换为中文'}).click();
  await expect(item).toContainText('队友最终判断');
  await expect(item).toContainText('mashed');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
