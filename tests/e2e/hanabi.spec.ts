import {test,expect} from '@playwright/test';

test('four-player practice, language switch, protocol, formal release and development archive',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('mindfold-language','en'));
  await page.goto('/#/play');
  await page.getByRole('link',{name:'Play Hanabi',exact:true}).click();
  await expect(page.locator('.hb-hands section')).toHaveCount(4);
  await expect(page.locator('.hb-hands section').first().locator('.hb-card b')).toHaveText(['?','?','?','?']);
  await page.getByRole('button',{name:'Give a hint',exact:true}).click();
  await page.locator('.hb-actions button').first().click();
  await expect(page.getByText('Turn history (4)',{exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Evaluation Protocol',exact:true}).click();
  await expect(page.getByText(/120 formal games/)).toBeVisible();
  await expect(page.getByRole('link',{name:'Results & Correlation Analysis',exact:true})).toHaveCount(0);
  await page.getByRole('link',{name:'Results',exact:true}).click();
  await page.getByRole('navigation',{name:'Results by experiment'}).getByRole('link',{name:'Hanabi',exact:true}).click();
  await expect(page.locator('.study-results table').first().locator('tbody tr')).toHaveCount(3);
  await page.getByRole('button',{name:'切换为中文'}).click();
  await expect(page.getByRole('heading',{name:'实验结果'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.goto('/#/research-archive');
  await expect(page.getByRole('link',{name:'试玩协作配送'})).toBeVisible();
});
