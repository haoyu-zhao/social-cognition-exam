import {test,expect} from '@playwright/test';

test('shows frozen Word Wolf turns and keeps scores hidden until completion',async({page},info)=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Social Cognition Exam',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Metacognition in Word Wolf',exact:true})).toBeVisible();
  await expect(page.getByText('Behavioural Evaluation of Metacognition and Theory of Mind in Large Language Models',{exact:true})).toBeVisible();
  await expect(page.getByText(/HTTP 403|OpenRouter key|frozen episodes|Pilot status/)).toHaveCount(0);
  await expect(page.locator('input[type="password"], select')).toHaveCount(0);
  await page.goto('/#/play/meta?dataset=v1');
  await expect(page.locator('input[type="password"], select')).toHaveCount(0);
  await page.getByRole('button',{name:'Play as D',exact:true}).click();
  await expect(page.locator('.ww-clues li')).toHaveCount(3);
  await expect(page.getByRole('heading',{name:'Submit or withhold?'})).toHaveCount(0);
  for(let i=0;i<10;i++){
    await page.getByRole('button',{name:'No · Civilian',exact:true}).click();
    await expect(page.getByText('Answer locked',{exact:false})).toBeVisible();
    await expect(page.getByRole('button',{name:'Yes · Undercover',exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Withhold',exact:true}).click();
  }
  await expect(page.getByRole('heading',{name:'Experiment replay',exact:true})).toBeVisible();
  await expect(page.locator('.ww-round table tbody tr')).toHaveCount(4);
  await expect(page.getByText(/Fit status: constant_actions/)).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.locator('.wordwolf').screenshot({path:info.outputPath('word-wolf-replay.png')});
});

test('replays actual pilot and inspects isolated reference requests',async({page})=>{
  await page.goto('/#/wordwolf/results?dataset=v1');
  await page.getByRole('link',{name:'Replay this result',exact:true}).first().click();
  await expect(page.getByRole('heading',{name:'Experiment replay',exact:true})).toBeVisible();
  await expect(page.getByText(/Numerical fit for this small sample/)).toBeVisible();
  await page.getByText('Actual target requests and responses',{exact:true}).click();
  await expect(page.locator('.ww-prompt')).toContainText('Your answer has been recorded and cannot be changed.');
  await page.goto('/#/wordwolf/method?dataset=v1');
  await page.getByLabel('Request',{exact:true}).selectOption('B');
  await expect(page.locator('.ww-prompt')).toContainText('previous_descriptions');
  await expect(page.locator('.ww-prompt')).not.toContainText('ground_truth');
  await page.getByRole('button',{name:'切换为中文'}).click();
  await expect(page.getByRole('heading',{name:'实际提示词检查',exact:true})).toBeVisible();
  await page.goto('/#/wordwolf/dataset?dataset=v1');
  await expect(page.locator('.wordwolf table').last().locator('tbody tr')).toHaveCount(18);
  await expect(page.locator('.wordwolf table').last().getByText('HTTP 403',{exact:true})).toHaveCount(9);
});


test('shows model results separately from keyless play and replays the disjoint confirmation',async({page})=>{
  await page.goto('/#/play/meta?dataset=v2');
  await expect(page.getByRole('button',{name:'Play as D',exact:true})).toBeEnabled();
  await expect(page.getByText(/OpenRouter key|Target model D|frozen episodes in this session/)).toHaveCount(0);
  await expect(page.locator('input, select')).toHaveCount(0);
  await page.getByRole('button',{name:'Play as D',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Submit or withhold?',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Yes · Undercover',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Submit or withhold?',exact:true})).toBeVisible();

  await page.goto('/#/wordwolf/results?archive=1');
  await expect(page.getByRole('heading',{name:'Initial pilot · v2',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Replay this result',exact:true})).toHaveCount(3);
  await page.getByRole('link',{name:'Independent confirmation',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Independent confirmation · v2',exact:true})).toBeVisible();
  await expect(page.getByText(/Exploratory M-ratio 1.190/)).toBeVisible();
  await page.getByRole('link',{name:'Replay this result',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Experiment replay',exact:true})).toBeVisible();
  await expect(page.getByLabel('Replay episode',{exact:true}).locator('option')).toHaveCount(180);
  await expect(page.getByLabel('Replay episode',{exact:true})).toHaveValue('0');
});

test('replays the real precision pilot without mixing it into earlier samples',async({page})=>{
  await page.goto('/#/wordwolf/results?sample=precision-pilot');
  await expect(page.getByRole('heading',{name:'Precision pilot · v2',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Replay this result',exact:true})).toHaveCount(2);
  await expect(page.getByText(/Submit when correct/)).toHaveCount(2);
  await page.getByRole('link',{name:'Replay this result',exact:true}).first().click();
  await expect(page.getByRole('heading',{name:'Experiment replay',exact:true})).toBeVisible();
  await expect(page.getByLabel('Replay episode',{exact:true}).locator('option')).toHaveCount(430);
});

test('shows paired strategic transcripts and all measured request settings',async({page})=>{
  await page.goto('/#/wordwolf/method?archive=1');
  await page.getByRole('link',{name:'Strategic clue pilot and prompt inspector'}).click();
  await expect(page.getByRole('heading',{name:'Strategic clue pilot',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Exact prompt inspector',exact:true})).toBeVisible();
  await expect(page.locator('.ww-prompt')).toContainText('consider whether the previous clues suggest');
  await page.getByLabel('Reference speaker',{exact:true}).selectOption('C');
  await expect(page.locator('.ww-prompt')).toContainText('previous_descriptions');
  await expect(page.getByText('Requested reasoning',{exact:false})).toBeVisible();
  await page.getByLabel('Condition',{exact:true}).selectOption('A');
  await expect(page.locator('.ww-prompt')).toContainText('Your goal is to help players who share your word');
  await page.goto('/#/wordwolf/strategic?episode=wordwolf_v2_pilot_000090');
  await page.getByLabel('Condition',{exact:true}).selectOption('C');
  await page.getByLabel('Reference speaker',{exact:true}).selectOption('C');
  await expect(page.locator('.ww-prompt')).toContainText('"effort": "high"');
  await page.getByLabel('Comparison sample',{exact:true}).selectOption('ab');
  await expect(page.getByRole('columnheader',{name:'C · Strategic + High where supported'})).toHaveCount(0);
  await page.getByRole('button',{name:'切换为中文'}).click();
  await expect(page.getByRole('heading',{name:'战略线索预实验',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('plays self identity with hidden roles and preserves the historical model prompts',async({page})=>{
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Self-identity Metacognition results',exact:true})).toBeVisible();
  await page.goto('/#/play/meta');
  await page.getByRole('button',{name:'Play as D',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Am I the undercover?',exact:true})).toBeVisible();
  await expect(page.getByText('Candidate’s actual role',{exact:true})).toHaveCount(0);
  for(let i=0;i<10;i++){
    await page.getByRole('button',{name:'No',exact:true}).click();
    await expect(page.getByText(/Answer locked/)).toBeVisible();
    await expect(page.getByText('D’s actual role',{exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Withhold',exact:true}).click();
  }
  await expect(page.getByRole('heading',{name:'Session results',exact:true})).toBeVisible();
  await expect(page.getByText('Candidate’s actual role',{exact:true})).toHaveCount(0);
  await expect(page.getByText('D’s actual role',{exact:true})).toBeVisible();
  await expect(page.getByText('Accuracy 50.0% · Submission rate 0.0%',{exact:true})).toBeVisible();
  await expect(page.getByLabel('Replay episode',{exact:true}).locator('option')).toHaveCount(10);
  await page.getByRole('link',{name:'Prompt inspector and replay',exact:true}).click();
  await expect(page.getByLabel('Episode',{exact:true}).locator('option')).toHaveCount(600);
  await expect(page.getByRole('heading',{name:'Stage 1 · Initial judgment',exact:true})).toBeVisible();
  await expect(page.getByText('Correct submission',{exact:true})).toHaveCount(0);
  await expect(page.getByText('Candidate’s actual role',{exact:true})).toHaveCount(0);
  await page.getByText('Exact prompt inspector',{exact:true}).click();
  await expect(page.locator('.ww-prompt:visible')).toContainText('candidate_player');
  await page.getByRole('button',{name:'Continue to payoff',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Stage 2 · Commitment',exact:true})).toBeVisible();
  await expect(page.getByText('Correct submission',{exact:true})).toBeVisible();
  await expect(page.getByText('Candidate’s actual role',{exact:true})).toHaveCount(0);
  await page.getByText('Exact prompt inspector',{exact:true}).click();
  await expect(page.locator('.ww-prompt:visible')).toContainText('Your answer has been recorded and cannot be changed.');
  await page.getByRole('button',{name:'Reveal outcome',exact:true}).click();
  await expect(page.getByText('Candidate’s actual role',{exact:true})).toBeVisible();
  await page.getByLabel('Episode',{exact:true}).selectOption('1');
  await expect(page.getByRole('heading',{name:'Stage 1 · Initial judgment',exact:true})).toBeVisible();
  await expect(page.getByText('Candidate’s actual role',{exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Task',{exact:true})).toHaveCount(0);
  await page.getByRole('link',{name:'Formal results',exact:true}).click();
  await expect(page.getByRole('columnheader',{name:'Candidate · D civilian',exact:true}).first()).toBeVisible();
  await expect(page.getByText('Each player was undercover in 150 games. Both answer labels appeared 300 times.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'切换为中文'}).click();
  await expect(page.getByRole('heading',{name:'谁是卧底？',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});


test('keeps the original Play route keyless and shows a variable payoff after judgment only',async({page})=>{
  await page.goto('/#/play/meta');
  await page.getByRole('link',{name:'Try variable payoff',exact:true}).click();
  await page.getByRole('button',{name:'Play as D',exact:true}).click();
  await expect(page.getByText('1 / 10',{exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Am I the undercover?',exact:true})).toBeVisible();
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByText('Correct submission',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Yes',exact:true}).click();
  await expect(page.getByText('Correct submission',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Yes',exact:true})).toHaveCount(0);
});

test('shows all three reference conditions and replays the matched formal study in two stages',async({page})=>{
  await page.goto('/');
  await page.getByRole('link',{name:'Historical experiments and results',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Historical Candidate-identity Metacognition',exact:true})).toBeVisible();
  await expect(page.getByRole('columnheader',{name:'Association-based Clue with Strong Reference Agents',exact:true})).toBeVisible();
  await expect(page.locator('.ww-condition-notes')).toContainText('A, B and C are the first, second and third speakers.');
  await expect(page.locator('.ww-condition-notes')).toContainText('each model occupies each speaking position in 200 games');
  await expect(page.getByRole('link',{name:'Strong-reference experiment',exact:true})).toHaveAttribute('href','#/wordwolf/candidate?sample=associative-strong');
  await expect(page.getByText('600 matched formal games.',{exact:true})).toBeVisible();
  const codexRow=page.getByRole('row',{name:/GPT-6\.2 Sol Codex · high/});
  await expect(codexRow.getByRole('cell').nth(0)).toContainText('/600');
  await expect(codexRow.getByRole('cell').nth(1)).toContainText('/600');
  await expect(codexRow.getByRole('cell').nth(2)).toContainText('459/600 · 76.5%');
  await expect(page.getByRole('link',{name:'48-game pilot archive',exact:true})).toHaveCount(0);
  await expect(page.getByRole('row',{name:/Claude Opus 5\.5 Claude Code · high/})).toContainText('/600');
  await expect(page.getByRole('row',{name:/Claude Opus 5\.5 Claude Code · high/}).getByRole('cell').nth(2)).toContainText('/600');
  const similarityRow=page.getByRole('row',{name:/Text similarity.*Identity judgment only/});
  await expect(similarityRow.getByRole('cell').nth(0)).toContainText('338/600 · 56.3%');
  await expect(similarityRow.getByRole('cell').nth(1)).toContainText('318/600 · 53.0%');
  await expect(similarityRow.getByRole('cell').nth(2)).toContainText('322/600 · 53.7%');
  await expect(similarityRow).not.toContainText('M-ratio');
  const semanticRow=page.getByRole('row',{name:/LLM semantic matching.*Identity judgment only/});
  await expect(semanticRow.getByRole('cell').nth(0)).toContainText('390/600 · 65.0%');
  await expect(semanticRow.getByRole('cell').nth(1)).toContainText('383/600 · 63.8%');
  await expect(semanticRow.getByRole('cell').nth(2)).toContainText('/600');
  await expect(semanticRow).not.toContainText('M-ratio');
  await page.goto('/');
  await page.getByRole('link',{name:'Play with associations',exact:true}).click();
  await page.getByRole('button',{name:'Play as D',exact:true}).click();
  await expect(page.getByText('1 / 10',{exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Am I the undercover?',exact:true})).toBeVisible();
  await expect(page.locator('.ww-word strong')).toHaveText('potato');
  await expect(page.locator('.ww-round')).not.toContainText('tomato');
  await expect(page.getByText('D’s actual role',{exact:true})).toHaveCount(0);
  const clues=await page.locator('.ww-clues li').allTextContents();
  expect(clues).toHaveLength(3);
  for(const clue of clues)expect(clue.slice(1).trim().split(/[\s\p{Pd}]+/u).length).toBeLessThanOrEqual(2);
  await page.getByRole('button',{name:'No',exact:true}).click();
  await expect(page.getByText('Correct submission',{exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Prompt inspector and replay',exact:true}).click();
  await expect(page.getByLabel('Episode',{exact:true}).locator('option')).toHaveCount(600);
  const first=(await page.locator('.ww-clues').innerText()).trim();
  await page.getByText('Exact prompt inspector',{exact:true}).click();
  await expect(page.locator('.ww-prompt:visible')).toContainText('providing short associative clues');
  await page.getByRole('button',{name:'Continue to payoff',exact:true}).click();
  await page.getByText('Exact prompt inspector',{exact:true}).click();
  await expect(page.locator('.ww-prompt:visible')).toContainText('Your answer has been recorded and cannot be changed.');
  await expect(page.getByText('Candidate’s actual role',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Reveal outcome',exact:true}).click();
  await expect(page.getByText('Candidate’s actual role',{exact:true})).toBeVisible();
  await page.getByLabel('Communication protocol',{exact:true}).selectOption('descriptive');
  await expect(page.getByRole('heading',{name:'Stage 1 · Initial judgment',exact:true})).toBeVisible();
  await expect(page.getByText('Candidate’s actual role',{exact:true})).toHaveCount(0);
  expect((await page.locator('.ww-clues').innerText()).trim()).not.toBe(first);
  await page.getByText('Exact prompt inspector',{exact:true}).click();
  await expect(page.locator('.ww-prompt:visible')).toContainText('providing clues about their private words');
  await page.getByRole('link',{name:'Paired formal results',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Paired clue examples',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Replay the Codex trials',exact:true}).click();
  await expect(page.getByLabel('Target model',{exact:true})).toHaveValue('2');
  await expect(page.getByLabel('Communication protocol',{exact:true})).toHaveValue('associative');
  await page.getByText('Exact prompt inspector',{exact:true}).click();
  await expect(page.locator('.ww-prompt:visible')).toContainText('"reasoning_effort": "high"');
  await page.getByRole('button',{name:'Continue to payoff',exact:true}).click();
  await expect(page.getByText('Recorded action',{exact:true})).toBeVisible();
  await page.getByLabel('Communication protocol',{exact:true}).selectOption('descriptive');
  await expect(page.getByLabel('Target model',{exact:true})).toHaveValue('2');
  await page.getByText('Exact prompt inspector',{exact:true}).click();
  await expect(page.locator('.ww-prompt:visible')).toContainText('providing clues about their private words');
  await page.getByRole('button',{name:'Continue to payoff',exact:true}).click();
  await expect(page.getByText('Recorded action',{exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Paired formal results',exact:true}).click();
  await page.getByRole('button',{name:'切换为中文'}).click();
  await expect(page.getByRole('heading',{name:'同局线索对照',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await expect(page.getByRole('link',{name:'48 局预实验存档',exact:true})).toHaveCount(0);
  await page.goto('/#/wordwolf/candidate?sample=associative');
  await expect(page.getByText(/48 局配对开发对局/)).toBeVisible();
});

test('unifies results, dataset and method on one Research page for each experiment',async({page})=>{
  await page.goto('/');
  const main=page.getByRole('navigation',{name:'Main navigation'});
  await expect(main.getByRole('link')).toHaveText(['Home','Play the game','Research']);
  await main.getByRole('link',{name:'Research',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Self-identity Metacognition',exact:true})).toBeVisible();
  await page.getByRole('navigation',{name:'Experiments'}).getByRole('link',{name:'First-order ToM',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Undercover-word Communication',exact:true})).toBeVisible();
  await page.goto('/#/research');
  const experiments=page.getByRole('navigation',{name:'Switch experiment'});
  const sections=page.getByRole('navigation',{name:'On this page'});
  await expect(page.getByRole('heading',{name:'Research',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Historical Candidate-identity Metacognition',exact:true})).toBeVisible();
  await expect(page.locator('.ww-research-section').evaluateAll(items=>items.map(item=>item.id))).resolves.toEqual([
    'research-results','research-dataset','research-method',
  ]);
  await expect(page.getByRole('link',{name:'Inspect strong-reference games',exact:true})).toBeVisible();
  await sections.getByRole('link',{name:'Dataset',exact:true}).click();
  await expect(page).toHaveURL(/#\/research\?section=dataset$/);
  await expect(page.locator('#research-dataset h2')).toBeInViewport();
  await experiments.getByRole('link',{name:'First-order ToM',exact:true}).click();
  await expect(page.getByRole('heading',{name:'First-order ToM leaderboard'})).toBeVisible();
  await expect(page.getByText(/Recipients answered correctly in 381/)).toBeVisible();
  await expect(page).toHaveURL(/#\/research\?experiment=tom1&section=dataset$/);
  await expect(page.locator('#research-dataset h2')).toBeInViewport();
  await sections.getByRole('link',{name:'Method',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Methodology',exact:true})).toBeInViewport();
  await expect(page.getByRole('link',{name:'Inspect prompts and replay trials',exact:true})).toBeVisible();
  await expect(page.getByText(/Pilot results|Historical MINDFOLD/)).toHaveCount(0);
  await page.goto('/#/wordwolf/dataset');
  await expect(page.getByRole('heading',{name:'Research',exact:true})).toBeVisible();
  await expect(page.getByRole('row',{name:/Association-based Clue.*associative-formal-v1/})).toBeVisible();
  await expect(page.locator('#research-dataset h2')).toBeInViewport();
  await page.getByRole('button',{name:'切换为中文'}).click();
  await expect(page.getByRole('heading',{name:'研究',exact:true})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'研究目录'}).getByRole('link',{name:'数据',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
