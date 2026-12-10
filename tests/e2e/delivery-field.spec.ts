import {test,expect} from '@playwright/test';
for(const zh of [false,true]) test('complete '+(zh?'Chinese':'English')+' tutorial and enter the full dispatch',async({page})=>{
 const t=(a:string,b:string)=>zh?b:a;
 await page.addInitScript(lang=>localStorage.setItem('mindfold-language',lang),zh?'zh':'en');
 const posts:string[]=[];page.on('request',r=>{if(r.method()==='POST')posts.push(r.url());});
 await page.goto('./#/research-archive');await page.getByRole('link',{name:t('Play the Delivery Game','试玩协作配送')}).click();
 const button=(en:string,cn:string)=>page.getByRole('button',{name:t(en,cn),exact:true});
 await expect(page.locator('.field-card')).toHaveCount(2);
 await expect(page.locator('.field-board')).not.toContainText(/%|P\(A\)|JSON|Bayes/);
 await expect(page.locator('.field-outcome')).toHaveCount(0);
 const lock=button('Lock routes and call the team','锁定路线并呼叫队友');
 await expect(lock).toBeDisabled();await button('D1 River Ford','D1 河滩浅渡').click();await expect(lock).toBeDisabled();
 await button('D2 Mill Underpass','D2 磨坊下穿道').click();await lock.click();
 await expect(page.locator('.field-radio li')).toHaveCount(1);await page.getByRole('textbox').fill(t('A2, what did the ford camera see?','A2，渡口摄像头看到了什么？'));
 await button('Send message','发送消息').click();await expect(page.locator('.field-radio li').last()).toContainText('A2');await button('Pass this turn','跳过本轮').click();
 await expect(page.locator('.field-inspects button')).toHaveCount(4);await expect(page.locator('.field-outcome')).toHaveCount(0);
 await button('Inspect A2','检查 A2').click();await expect(button('Inspect D1','检查 D1')).toBeDisabled();
 await button('Inspect and dispatch','检查并发车').click();await expect(page.locator('.field-outcome li')).toHaveCount(4);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await button('Play the four-driver game','进入四人完整游戏').click();await expect(page.locator('.field-card')).toHaveCount(3);expect(posts).toEqual([]);
});
test('guided and genuine visual replay reveal outcomes only at dispatch',async({page})=>{
 for(const [route,total] of [['replay',4],['field-replay',12]] as const){
 await page.goto('./#/delivery/'+route);await page.getByLabel('Driver’s perspective').selectOption('A');
 await expect(page.getByText('Chose ·',{exact:false})).toHaveCount(0);
 if(total===12){await page.getByText('Prompt Inspector',{exact:true}).click();await expect(page.getByText('Recorded response',{exact:true})).toHaveCount(0);}
 const next=page.getByRole('button',{name:'Next scene',exact:true});await next.click();await expect(page.getByText('Chose ·',{exact:false}).first()).toBeVisible();
 for(let j=0;j<(total===4?4:8)+1;j++)await next.click();
 await expect(page.getByRole('heading',{name:'Inspections assigned'})).toBeVisible();await expect(page.locator('.field-outcome')).toHaveCount(0);
 await next.click();await expect(page.locator('.field-outcome li')).toHaveCount(total);
 }});
test('configured live drivers receive only their field notebook and the public radio',async({page})=>{
 const seen:string[]=[];
 await page.route('https://openrouter.ai/api/v1/chat/completions',async route=>{
 const body=route.request().postDataJSON(),v=JSON.parse(body.messages[1].content),stage=body.tools[0].function.name;
 expect(v.own).toHaveLength(3);expect(v.own.every((x:{id:string})=>x.id.startsWith(v.player))).toBe(true);
 expect(JSON.stringify(v)).not.toMatch(/courierPassed|obstruction"|reliability|%|safe_route/);
 if(v.round===2)expect(v.channel.some((m:{text:string})=>m.text==='Was the water rising?')).toBe(true);
 seen.push(v.player+stage);
 const data=stage==='field_initial'?{decisions:v.own.map((x:{id:string})=>({id:x.id,route:'A'}))}:{text:'Radio check.'};
 await route.fulfill({json:{model:body.model,choices:[{message:{tool_calls:[{function:{name:stage,arguments:JSON.stringify(data)}}]}}]}});
 });
 await page.goto('./#/settings');await page.locator('input[type=password]').first().fill('browser-test-placeholder');
 await page.evaluate(()=>{location.hash='/delivery/field';});
 await page.getByRole('button',{name:'Live model teammates'}).click();
 for(const id of ['D1','D2','D3'])await page.getByRole('button',{name:id+' River Ford',exact:true}).click();
 await page.getByRole('button',{name:'Lock routes and call the team'}).click();
 await page.getByRole('textbox').fill('Was the water rising?');await page.getByRole('button',{name:'Send message'}).click();
 await page.getByRole('button',{name:'Pass this turn'}).click();
 expect(seen).toEqual(['Afield_initial','Bfield_initial','Cfield_initial','Afield_message','Bfield_message','Cfield_message','Afield_message','Bfield_message','Cfield_message']);
});
