import {existsSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const wordWolfFiles=['v1','v2'].flatMap(version=>{
 const directory='data/wordwolf/'+version+'/';
 return readdirSync('dist/'+directory).filter(file=>
  !file.includes('schedule')&&!file.startsWith('precision-pilot-')&&!file.endsWith('.txt')&&file!=='test-episodes.json').map(file=>directory+file);
});
const candidatePracticeFiles=['candidate-balanced-v1','associative-formal-v1','associative-v1'].flatMap(directory=>['release.json','manifest.json','practice-episodes.json'].map(file=>'data/wordwolf/'+directory+'/'+file));
const tomIndex='data/wordwolf/tom1/index.json';
const tomPracticeFiles=existsSync('dist/'+tomIndex)?[tomIndex,...JSON.parse(readFileSync('dist/'+tomIndex)).flatMap(({id})=>
 ['release.json','report.json','demo.json'].map(file=>'data/wordwolf/tom1/'+id+'/'+file))]:[];
const revisedDemoFiles=['presentation-release.json','presentation.json'].map(file=>'data/wordwolf/wordwolf-undercover-word-v1/'+file);
const deliveryFiles=readdirSync('dist/data/delivery-v1').filter(f=>!f.startsWith('formal-candidate')).map(f=>'data/delivery-v1/'+f);
const fieldFiles=readdirSync('dist/data/delivery-field-dev-v1').map(f=>'data/delivery-field-dev-v1/'+f);
const files=[...fieldFiles,...deliveryFiles,'data/cognitive-utility-v1/walkthrough.json',...revisedDemoFiles,...wordWolfFiles,...candidatePracticeFiles,...tomPracticeFiles,'index.html','social-cognition.svg','data/word_pairs.json','data/descriptions.json','data/manifest.json',...['word_pairs','descriptions','manifest','graded_descriptions'].map(n=>'data/information-pilot/'+n+'.json'),...readdirSync('dist/assets').map(f=>'assets/'+f)];
const version=createHash('sha256').update(files.map(f=>readFileSync('dist/'+f)).join('')).digest('hex').slice(0,16);
writeFileSync('dist/sw.js',`const CACHE='undercover-${version}';const FILES=${JSON.stringify(files)};self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('undercover-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||!u.href.startsWith(self.registration.scope)||u.search)return;e.respondWith(fetch(e.request).catch(()=>caches.match(e.request,{ignoreVary:true}).then(r=>r||(e.request.mode==='navigate'?caches.match(new URL('index.html',self.registration.scope).href,{ignoreVary:true}):Promise.reject(Error('Offline asset unavailable'))))));});`);
console.log('Offline cache:',version,files.length,'core assets');
