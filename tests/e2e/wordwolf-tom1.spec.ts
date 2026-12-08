import {expect,test} from '@playwright/test';

test('shows both experiments and plays recorded ToM branches without exposing the initial answer early',async({page},info)=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Metacognition in Word Wolf',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'First-order Theory of Mind in Word Wolf',exact:true})).toBeVisible();
  const home=page.locator('.ww-home');
  await expect(home.locator('.ww-home-results h2')).toHaveText(['Metacognition results','First-order ToM results']);
  const results=home.getByRole('region',{name:'First-order ToM results'});
  await expect(results.getByRole('columnheader')).toHaveText(['Model','Fixed Payoff','Variable Payoff']);
  const deepseek=results.getByRole('row',{name:/DeepSeek V4.1 Flash/});
  await expect(deepseek.getByRole('cell').first()).toContainText('d′ 1.03');
  await expect(deepseek.getByRole('cell').last().locator('strong')).toHaveText('Joint d′ 1.13');
  await expect(deepseek.getByRole('cell').last()).toContainText('c₁–₅');
  await expect(deepseek.getByRole('cell').last()).toContainText('Send 33.5%');
  await expect(results.getByRole('row',{name:/Hy4 Flash/}).getByRole('cell').first()).toContainText('d′ 1.49');
  await expect(results.locator('tbody tr')).toHaveCount(4);
  for(const name of [/GPT-6\.2 Sol · Codex high/,/Claude Opus 5\.5 · Claude Code high/]){
    const cells=results.getByRole('row',{name}).getByRole('cell');
    await expect(cells.first()).toContainText('600 trials');
    await expect(cells.last()).toContainText('600 trials');
  }
  const comparison=home.locator('> section').last();
  await expect(comparison.getByRole('heading')).toHaveText('From monitoring our own judgments to understanding others’');
  await expect(comparison.getByRole('row',{name:/Does the target know the verified answer/}).locator('td')).toHaveText(['No','Yes']);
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
  await expect(page.locator('.ww-clues li')).toHaveCount(3);
  await expect(page.getByText('Recipient’s initial judgment',{exact:true})).toHaveCount(0);
  await expect(page.getByText('−2',{exact:true})).toBeVisible();
  await expect(page.locator('input[type=password]')).toHaveCount(0);
  for(let i=0;i<10;i++){
    await expect(page.getByText('Recipient’s initial judgment',{exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:i%2?'Withhold':'Send',exact:true}).click();
    await expect(page.getByText('Recipient’s initial judgment',{exact:true})).toBeVisible();
    await expect(page.getByText('Recipient’s actual final judgment',{exact:true})).toBeVisible();
    if(i===0)await page.locator('.ww-round').screenshot({path:info.outputPath('tom1-play.png')});
    await page.getByRole('button',{name:i===9?'See team score':'Next trial',exact:true}).click();
  }
  await expect(page.getByRole('heading',{name:/Team score/})).toBeVisible();
  await page.getByRole('link',{name:'Variable Payoff',exact:true}).click();
  await expect(page.getByText('Recipient’s initial judgment',{exact:true})).toHaveCount(0);
  await expect(page.locator('.ww-payoff').getByText(/−[1-5]/)).toBeVisible();
  await page.getByRole('button',{name:'切换为中文'}).click();
  await expect(page.getByRole('heading',{name:'一阶心智理论',exact:true})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'主导航'}).getByRole('link',{name:'试玩游戏',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'不发送',exact:true})).toBeVisible();
  await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.context().setOffline(true);
  await page.getByRole('link',{name:'固定收益',exact:true}).click();
  await page.getByRole('button',{name:'不发送',exact:true}).click();
  await expect(page.getByText('接收者的初始判断',{exact:true})).toBeVisible();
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
  await expect(page.getByRole('columnheader',{name:'Joint d′',exact:true})).toBeVisible();
  await expect(page.getByRole('img',{name:'Joint response criterion by send cost'})).toBeVisible();
  await expect(page.getByText(/Bootstrap p/)).toBeVisible();
  await page.getByText('Convergence and model adequacy',{exact:true}).click();
  await expect(page.getByRole('columnheader',{name:'Cost-specific ML d′'})).toBeVisible();
  await page.getByLabel('Sensitivity view',{exact:true}).selectOption('5');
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
