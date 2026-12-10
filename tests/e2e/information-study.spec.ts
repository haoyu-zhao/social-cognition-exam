import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
test('development clues preserve locking, exports, version separation and mobile layout',async({page},info)=>{
 await page.goto('/#/development/play?payoff=variable');
 await expect(page.locator('.setup')).toContainText('Development study · 40 pairs');
 await page.getByText('Advanced experiment configuration',{exact:true}).click();
 await expect(page.getByLabel('Frozen description profile',{exact:true})).toHaveValue('graded');
 await expect(page.getByLabel('Prompt specification',{exact:true})).toHaveValue('identity-examples-6.0.0');
 await page.getByLabel('Custom question count',{exact:true}).fill('4');
 await page.getByRole('button',{name:'Begin scored session',exact:true}).click();
 for(let i=0;i<4;i++){
  await expect(page.getByTestId('reward-reveal')).toHaveCount(0);
  const no=page.getByRole('button',{name:'NO Civilian · my word is the same',exact:true});
  await no.click();await expect(no).toBeDisabled();
  await expect(page.getByTestId('reward-reveal')).toContainText('withhold 0');
  await page.getByRole('button',{name:'Withhold Initial answer retained',exact:true}).click();
 }
 await expect(page).toHaveURL(/#\/results\//);
 const downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'Raw JSON',exact:true}).click();
 const run=JSON.parse(await readFile((await (await downloaded).path())!,'utf8'));
 expect(run.bank_version).toBe('3.1.0-dev');expect(run.meta_prompt_version).toBe('identity-examples-6.0.0');expect(run.clue_profile).toBe('graded');expect(run.study.development_only).toBe(true);expect(run.logs).toHaveLength(4);expect(run.logs.every((l:{action:string})=>l.action==='withhold')).toBe(true);
 await page.goto('/#/development/play?payoff=variable');await page.getByRole('button',{name:'切换为中文'}).click();
 await expect(page.locator('.setup')).toContainText('开发实验 · 40 对词');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.locator('.setup').screenshot({path:`evidence/information-study/ui-${info.project.name}-zh.png`});
});
test('method exposes actual controlled results and both prompt versions',async({page},info)=>{
 await page.goto('/#/method?archive=1');const section=page.locator('#information-investigation');
 await expect(section.getByTestId('information-study-results').locator('tbody tr')).toHaveCount(12);
 await expect(section).toContainText('not independent samples');
 const inspector=page.locator('#prompts');await inspector.getByLabel('Stage',{exact:true}).selectOption('commit');
 await expect(inspector.locator('pre.prompt-text').last()).toContainText('Both actions complete the trial');
 await inspector.getByLabel('Prompt specification',{exact:true}).selectOption('commitment-2.0.0');
 await expect(inspector.locator('pre.prompt-text').last()).toContainText('Submit your locked answer or withhold it.');
 await expect(inspector.locator('pre.prompt-text').last()).not.toContainText('Both actions complete the trial');
 await page.getByRole('button',{name:'切换为中文'}).click();await expect(section).toContainText('两行不是独立样本');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await section.screenshot({path:`evidence/information-study/diagnosis-${info.project.name}-zh.png`});
});
test('API development mode has a capacity-aware setup and no automatic simulation',async({page})=>{
 await page.goto('/#/development/llm?payoff=variable');
 await expect(page.getByLabel('Session length',{exact:true})).toHaveValue('40');
 await expect(page.getByRole('button',{name:'Start API batch',exact:true})).toBeDisabled();
 await expect(page.locator('.setup')).toContainText('No automatic fallback to simulation');
});
test('published development comparisons resolve through the public index and keep constant actions unscored',async({page})=>{
 await page.goto('/#/published/identity-v1-hy4-disabled-identity-examples-6.0.0.json');
 await expect(page.getByText('40 recorded / 40 planned',{exact:true})).toBeVisible();
 await expect(page.getByTestId('core-metric-0')).toHaveText('—');
 await expect(page.locator('.run-provenance')).toContainText('Development only, not ranked');
 await page.goto('/#/published/information-v1-deepseek-disabled-graded-commitment-3.0.0.json');
 await expect(page.getByText('40 recorded / 40 planned',{exact:true})).toBeVisible();
 await expect(page.getByTestId('core-metric-0')).toHaveText('—');
 await page.goto('/#/results?archive=1');await page.getByRole('tab',{name:'Variable Payoff',exact:true}).click();
 await page.getByLabel('Dataset version',{exact:true}).selectOption('3.1.0-dev');
 await expect(page.getByRole('button',{name:'Open real run',exact:true})).toHaveCount(18);
});
