import {test,expect} from '@playwright/test';
test('play a keyless delivery, inspect a real recording, and explore both banks',async({page})=>{
 const posts:string[]=[];page.on('request',r=>{if(r.method()==='POST')posts.push(r.url());});
 await page.goto('./');await page.goto('./#/delivery/numeric');
 await expect(page.getByRole('button',{name:'Lock my three routes'})).toBeDisabled();
 for(const id of ['D1','D2','D3'])await page.getByRole('button',{name:id+' Route A',exact:true}).click();
 await page.getByRole('button',{name:'Lock my three routes'}).click();
 await page.getByLabel('Your message as D').fill('What did the reports say about A2?');
 await page.getByRole('button',{name:'Send to team'}).click();await page.getByRole('button',{name:'Pass this turn'}).click();
 await expect(page.getByRole('button',{name:'Lock inspections and deliver'})).toBeDisabled();
 for(const id of ['D1','A1','C3'])await page.getByRole('button',{name:'Inspect '+id,exact:true}).click();
 await expect(page.getByRole('button',{name:'Inspect B1',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Lock inspections and deliver'}).click();
 await expect(page.locator('.dl-outcome tbody tr')).toHaveCount(12);
 await page.getByRole('button',{name:'Play a new game'}).click();await expect(page.getByRole('button',{name:'Lock my three routes'})).toBeDisabled();
 await page.getByRole('link',{name:'Replay & prompts'}).click();await expect(page.getByLabel('Recorded game')).toBeVisible();
 await page.getByRole('combobox',{name:'Turn',exact:true}).selectOption('15');await expect(page.locator('.dl-outcome tbody tr')).toHaveCount(12);
 await page.getByText('Inspect exact player request and response').click();await expect(page.locator('details[open] pre')).toContainText('delivery_allocation');
 await page.getByRole('link',{name:'Dataset explorer'}).click();await page.getByRole('combobox',{name:'Dataset',exact:true}).selectOption('formal-candidate');await expect(page.getByRole('combobox',{name:'Game',exact:true}).locator('option')).toHaveCount(200);
 await page.getByRole('navigation',{name:'Delivery navigation'}).getByRole('link',{name:'Results',exact:true}).click();await expect(page.getByRole('heading',{name:'Development pilot results'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(posts).toEqual([]);
});
test('Chinese play instructions and human input',async({page})=>{
 await page.addInitScript(()=>{localStorage.setItem('mindfold-language','zh');});await page.goto('./#/delivery/numeric');
 await expect(page.getByRole('heading',{name:'为你的三项配送选择路线'})).toBeVisible();await expect(page.getByText(/可靠率 70% 表示/)).toBeVisible();
});
test('configured browser transport sends only each teammate’s view and forwards the human turn',async({page})=>{
 const received:{stage:string;who:string;prior:number}[]=[];
 await page.route('https://openrouter.ai/api/v1/chat/completions',async route=>{
   const req=route.request().postDataJSON(),v=JSON.parse(req.messages[1].content),stage=req.tools[0].function.name;
   expect(v.own_tasks).toHaveLength(3);expect(v.own_tasks.every((x:{task_id:string})=>x.task_id.startsWith(v.player))).toBe(true);
   expect(JSON.stringify(v)).not.toMatch(/safe_route|scripted|oracle_reward/);
   const initial=stage==='delivery_initial';
   if(initial){expect(v.conversation).toHaveLength(0);expect(v.own_tasks.every((x:object)=>!('locked_route' in x))).toBe(true);}
   if(v.round===2)expect(v.conversation.some((m:{text:string})=>m.text==='Please discuss C2')).toBe(true);
   received.push({stage,who:v.player,prior:v.conversation.length});
   const action=initial?{decisions:v.own_tasks.map((x:{task_id:string})=>({task_id:x.task_id,route:'A'}))}:{text:'Received.'};
   await route.fulfill({json:{model:req.model,choices:[{message:{tool_calls:[{function:{name:stage,arguments:JSON.stringify(action)}}]}}]}});
 });
 await page.goto('./#/settings');await page.locator('input[type=password]').first().fill('browser-test-placeholder');
 await page.evaluate(()=>{location.hash='/delivery/numeric';});await page.getByRole('button',{name:'Live AI teammates'}).click();
 for(const id of ['D1','D2','D3'])await page.getByRole('button',{name:id+' Route A',exact:true}).click();
 await page.getByRole('button',{name:'Lock my three routes'}).click();
 await page.getByLabel('Your message as D').fill('Please discuss C2');await page.getByRole('button',{name:'Send to team'}).click();
 await page.getByRole('button',{name:'Pass this turn'}).click();expect(received.map(x=>x.who)).toEqual(['A','B','C','A','B','C','A','B','C']);
 expect(received.map(x=>x.prior)).toEqual([0,0,0,0,1,2,4,5,6]);
});
