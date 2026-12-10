import {expect,test} from '@playwright/test';

test('shows both experiments and plays recorded ToM branches without exposing the initial answer early',async({page},info)=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Metacognition in Word Wolf',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'First-order Theory of Mind in Word Wolf',exact:true})).toBeVisible();
  const home=page.locator('.ww-home');
  await expect(home.getByRole('heading',{name:'Undercover-word Communication results'})).toBeVisible();
  await expect(home.getByText(/results are pending/)).toHaveCount(2);
  await expect(home.getByRole('row',{name:'D’s private information'}).locator('td')).toHaveText(['Own word','Own word and verified undercover word']);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const navigation=page.getByRole('navigation',{name:'Main navigation'});
  await expect(navigation.getByRole('link',{name:'Home',exact:true})).toHaveAttribute('aria-current','page');
  const play=navigation.getByRole('link',{name:'Play the game',exact:true});
  await expect(home.getByText('Thinking about my thinking',{exact:true})).toHaveCount(1);
  await expect(home.getByText('Thinking about your thinking',{exact:true})).toHaveCount(1);
  await expect(home.getByText(/^(Experiment I|Experiment II|Results & replay)$/)).toHaveCount(0);
  await play.click();
  await expect(page.getByRole('heading',{name:'Play Word Wolf',exact:true})).toBeVisible();
  await expect(play).toHaveAttribute('aria-current','page');
  await expect(page.locator('.ww-two-experiments > section > h2')).toHaveText([
    'Metacognition in Word Wolf','First-order Theory of Mind in Word Wolf',
  ]);
  await page.getByRole('link',{name:'Play with associations',exact:true}).click();
  await expect(page.getByRole('button',{name:'Play as D',exact:true})).toBeVisible();
  await play.click();
  await page.getByRole('link',{name:'Play First-order ToM',exact:true}).click();
  await expect(page.getByText(/Replay-based demonstration/)).toBeVisible();
  await expect(page.locator('.ww-clues li')).toHaveText(['Amashed','Bstarch','Cketchup']);
  await expect(page.locator('.ww-word strong')).toHaveText('potato');
  await expect(page.getByText('Player A',{exact:true})).toBeVisible();
  await expect(page.getByText('tomato',{exact:true})).toBeVisible();
  await expect(page.getByText('Teammate’s recorded initial judgment',{exact:true})).toHaveCount(0);
  await expect(page.getByText('Teammate’s private word',{exact:true})).toHaveCount(0);
  await expect(page.getByText('−2',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.getByRole('heading',{name:'False Alarm · Team reward +8',exact:true})).toBeVisible();
  await expect(page.getByText('Verified information: The undercover word is tomato.',{exact:true})).toBeVisible();
  await expect(page.getByText('Teammate’s recorded final judgment',{exact:true})).toBeVisible();
  await page.getByText('D’s prompt for this observation',{exact:true}).click();
  await expect(page.locator('.ww-prompt:visible')).not.toContainText('answer_role');
  await page.locator('.ww-round').screenshot({path:info.outputPath('tom1-play.png')});
  await page.getByRole('button',{name:'Try the other decision',exact:true}).click();
  await expect(page.getByText('Teammate’s private word',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Withhold',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Correct Rejection · Team reward +10',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Try variable payoff',exact:true}).click();
  await expect(page.locator('.ww-payoff').getByText('−3',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'切换为中文'}).click();
  await expect(page.getByRole('heading',{name:'分享卧底词',exact:true})).toBeVisible();
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.context().setOffline(true);
  await page.getByRole('link',{name:'使用固定奖惩',exact:true}).click();
  await page.getByRole('button',{name:'不发送',exact:true}).click();
  await expect(page.getByText('队友实际记录的最终判断',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('shows separate fixed and per-cost variable results with exact prompts and both genuine branches',async({page},info)=>{
  await page.goto('/#/wordwolf/tom1/results?payoff=fixed');
  await expect(page.getByRole('heading',{name:'First-order ToM leaderboard',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:/DeepSeek V4.1 Flash/})).toBeVisible();
  await expect(page.getByRole('link',{name:/Hy4 Flash/})).toBeVisible();
  await expect(page.getByRole('link',{name:/GPT-6\.2 Sol · Codex high/})).toBeVisible();
  await expect(page.getByRole('link',{name:/Claude Opus 5\.5 · Claude Code high/})).toBeVisible();
  await page.getByRole('link',{name:'Variable Payoff',exact:true}).click();
  await expect(page.getByRole('img',{name:'Communication rate by send cost'})).toBeVisible();
  await expect(page.getByRole('img',{name:'Observed hit and false-alarm rates by communication cost'})).toBeVisible();
  await page.getByLabel('Send cost',{exact:true}).selectOption('5');
  expect(await page.getByRole('row',{name:/DeepSeek/}).first().textContent()).toContain('120');
  await page.locator('.wordwolf').screenshot({path:info.outputPath('tom1-variable-results.png')});
  await page.getByRole('link',{name:/DeepSeek V4.1 Flash/}).click();
  await expect(page.getByRole('heading',{name:'Trial replay & Prompt Inspector',exact:true})).toBeVisible();
  await expect(page.getByLabel('Episode',{exact:true}).locator('option')).toHaveCount(600);
  const target=page.locator('details').filter({has:page.locator('summary',{hasText:/^Target decision$/})});
  await target.locator('summary').click();
  await expect(target.locator('pre')).toContainText('verified_information');
  await expect(target.locator('pre')).not.toContainText('recipient_initial_answer');
  await expect(target.locator('pre')).not.toContainText('recipient_final_answer');
  for(const branch of ['Send','Withhold']){
    const detail=page.locator('details').filter({has:page.locator('summary',{hasText:'Recipient final judgment · '+branch})});
    await detail.locator('summary').click();
    await expect(detail.locator('pre')).toContainText('Make your final judgment');
    if(branch==='Send')await expect(detail.locator('pre')).toContainText('You have received the following verified information');
    else await expect(detail.locator('pre')).not.toContainText('You have received the following verified information');
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
