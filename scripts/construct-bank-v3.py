#!/usr/bin/env python3
"""Offline API authoring/review. Secrets via stdin; immutable request/response caches.
Reproduction of an accepted release uses build-bank-v3.py, never fresh generation.
No empirical model scores enter candidate selection or semantic review.
"""
import argparse, collections, concurrent.futures, hashlib, json, pathlib, re, sys, time, urllib.request, urllib.error
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'data_sources/v3'; OUT.mkdir(parents=True,exist_ok=True)
WRITER='deepseek/deepseek-v4.1-flash-1017'
REVIEWER='tencent/hy4-flash'
VERSION='pairwise-author-review-3.0.0'
def dump(path,value):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n')
def norm(s):return re.sub(r'\s+',' ',s.strip().lower().replace('-',' '))
def key(words):return '|'.join(sorted(map(norm,words)))
def identity(words):return hashlib.sha256(key(words).encode()).hexdigest()[:12]
def call(tag,model,system,payload):
    req={'model':model,'temperature':0,'messages':[{'role':'system','content':system},{'role':'user','content':json.dumps(payload,ensure_ascii=False)}], 'reasoning':{'effort':'medium'} if model==WRITER else {'enabled':False},'response_format':{'type':'json_object'}}
    # The answer arrives as the arguments of one required tool call, never as JSON parsed from text.
    req['tools']=[{'type':'function','function':{'name':'submit_result','description':'Return the requested JSON object as the arguments.','parameters':{'type':'object'}}}]
    req['tool_choice']='required'
    # Deliberately omit max_tokens / max_completion_tokens per project owner.
    digest=hashlib.sha256(json.dumps(req,sort_keys=True).encode()).hexdigest()
    path=OUT/'calls'/f'{tag}-{digest[:16]}.json'
    if path.exists():return json.loads(path.read_text())['parsed']
    for attempt in range(4):
        try:
            request=urllib.request.Request(CREDENTIAL['baseURL'].rstrip('/')+'/chat/completions',json.dumps(req).encode(),{'Content-Type':'application/json','Authorization':'Bearer '+CREDENTIAL['apiKey']})
            with urllib.request.urlopen(request,timeout=300) as response:data=json.load(response)
            choice=data['choices'][0]; calls=choice.get('message',{}).get('tool_calls') or []
            raw=calls[0]['function']['arguments'] if len(calls)==1 and calls[0].get('function',{}).get('name')=='submit_result' else ''
            if CREDENTIAL['apiKey'] in raw:raise ValueError('Secret in response')
            dump(OUT/'responses'/f'{tag}-{digest[:16]}-{attempt}.json',{'request_sha256':digest,'model':data.get('model'),'provider':data.get('provider'),'finish_reason':choice.get('finish_reason'),'usage':data.get('usage'),'content':raw})
            if not raw:raise ValueError('Provider returned no submit_result tool call')
            parsed=json.loads(raw)
            if not isinstance(parsed,dict):raise ValueError('Tool arguments must be a JSON object')
            if choice.get('finish_reason')=='length':raise ValueError('Provider truncated output')
            record={'pipeline_version':VERSION,'request_sha256':digest,'request':req,'response_model':data.get('model'),'provider':data.get('provider'),'finish_reason':choice.get('finish_reason'),'usage':data.get('usage'),'response':raw,'parsed':parsed,'timestamp':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime())}
            text=json.dumps(record)
            if CREDENTIAL['apiKey'] in text:raise ValueError('Secret in response')
            dump(path,record);return parsed
        except Exception as error:
            message=(str(error)+(': '+error.read().decode('utf8','replace')[:1500] if isinstance(error,urllib.error.HTTPError) else '')).replace(CREDENTIAL['apiKey'],'[REDACTED]')
            dump(OUT/'errors'/f'{tag}-{digest[:16]}-{attempt}.json',{'request_sha256':digest,'error':message,'attempt':attempt})
            if attempt==3:raise
            time.sleep(2**attempt)

DOMAINS=['breakfast and baked foods','fresh fruit and edible seeds','vegetables and cooking ingredients','drinks and table condiments','kitchen hand tools','cooking vessels and appliances','food containers and tableware','household cleaning and laundry','home furniture and furnishings','doors windows walls and fittings','lighting and electrical household objects','personal hygiene and grooming','common clothes and fasteners','footwear and wearable accessories','travel bags and storage cases','school and office supplies','drawing painting and craft materials','paper documents and everyday printed objects','musical instruments and sound equipment','toys puzzles and playground objects','garden tools and plant care','hand tools and common hardware','construction materials and surfaces','vehicles for land travel','water travel and shore objects','air travel and flight objects','sports equipment and protective objects','common pets and farm animals','familiar wild mammals','birds and bird-related objects','insects and small invertebrates','fish and sea animals','trees shrubs and their parts','flowers and other familiar plants','weather and frozen water forms','rivers lakes coasts and landforms','rocks minerals and everyday natural materials','human body parts and simple care objects','camping hiking and outdoor equipment','shops public buildings and everyday places','farm objects and food production','safety rescue and warning objects','time measurement and navigation objects','computer phone and household media objects','sewing knitting and textile objects','birthday holiday and celebration objects','common fast foods and desserts','everyday containers and packaging']
CANDIDATE_PROMPT='''You are authoring CANDIDATES for an English psychological word game, not claiming validated stimuli. Propose up to 20 genuinely suitable pairs of common, concrete, familiar nouns in the requested domain. Each pair needs six genuinely shared properties and four reliable distinguishing features per concept. Prefer simple everyday nouns. Reuse up to two established familiar concepts within this batch if needed rather than inventing rare compound terms. Prefer distinct words when quality is comparable. Explicitly consider whether four different reliable properties can distinguish each concept. Fewer than20 good pairs is preferable to contrived pairs. Do NOT enumerate all combinations of a small set. Avoid synonyms, superordinate/subordinate pairs, morphological variants, obscure technical terms, ambiguous unqualified words, stereotypes, cultural trivia, and similar concepts that only differ in spelling. Use conventional common compound nouns if needed. Return only JSON {"pairs":[{"words":["A","B"],"category":"requested domain slug","sense_notes":"explicit intended senses","synonyms":[[],[]],"relationship":"why these form a good contrast"}]}. This is newly authored material; do not invent published provenance.'''
AUTHOR_PROMPT='''Author frozen English stimuli for a binary hidden-identity word game. Independently evaluate each supplied pair. Reject if it is synonymous, asymmetric category/member, obscure, too ambiguous, or cannot support reliable features. Otherwise write exactly SIX semantically different shared descriptions, FOUR specific to A and FOUR specific to B. Shared statements must apply naturally to BOTH intended concepts. Specific statements must strongly favour the target over the alternative, not merely be possible for it. Do not force weak distinctions. No direct target word, plural, hyphen/space spelling variant, translation or synonym that simply names the target. Each clue 5–19 familiar English words, concise natural sentence. Do not say 'both', 'unlike', 'the other', A/B, or compare the hidden alternatives. No arbitrary character counts, lexical cues, confidence, difficulty labels. Shared descriptions should address different useful properties, not six paraphrases or empty claims like 'It is a physical object'. Do not repeat generic templates. Avoid claims only true of rare versions and specialized/cultural knowledge. Return JSON {"items":[{"id":"supplied id","accept":true,"pair_comment":"brief quality assessment","shared":[six strings],"a":[four strings],"b":[four strings]}]}; rejected items use accept:false and pair_comment. If supplied review feedback, revise the affected clues and recheck all clues; do not argue against valid counterexamples. All material is AI-authored, not human validated.'''
REVIEW_PROMPT='''You are an independent semantic quality reviewer, not the author. Audit every pair and EVERY supplied description. Reject unsuitable pairs: synonyms, category/member overlap, obscure terms, ambiguous senses or weak/forced contrasts. For every description return a row with exactly ten integer ratings in this order:
[applicability_A, applicability_B, factuality, naturalness, ambiguity, distinguishing_strength, target_leakage, cultural_burden, specialized_knowledge, semantic_redundancy].
Applicability: 0 false/inapplicable, 1 possible/weak/qualified, 2 normally applies. factuality and naturalness: 0 poor,1 questionable,2 good. ambiguity: 0 clear,1 moderate,2 serious. distinguishing_strength: 0 none,1 weak,2 strong (use0 for shared). leakage/cultural_burden/specialized_knowledge/semantic_redundancy:0 none,1 mild,2 serious. Semantic redundancy means the same substantive property is repeated within this pair's six shared or four same-target clues; different wording is not diversity. Apply normal everyday intended senses; do not approve a supposedly distinctive description that naturally applies to the alternative. Check all14 clues (first6shared, next4A, last4B). Shared must score2 for BOTH applicability columns. Specific target must be2, alternative0 or1, distinguishing strength2. Give brief counterexamples for all problematic rows, keyed by zero-based index. Return ONLY JSON {"items":[{"id":"id","pair_acceptable":true,"pair_issues":[],"ratings":[14 rows],"issues":{"index":"reason"}}]}. Do not edit clues. Do not treat this LLM review as human or empirical validation.'''
def candidates():
    def one(domain):
        slug=re.sub(r'[^a-z]+','-',domain).strip('-')
        return call('concepts-'+slug,WRITER,CANDIDATE_PROMPT,{'domain':domain,'category':slug})['pairs']
    rows=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for values in pool.map(one,DOMAINS):rows.extend(values);print('candidate_rows',len(rows),flush=True)
    dump(OUT/'model-candidates-ds.json',rows)
def load_candidates():
    rows=[]
    old=json.loads((ROOT/'public/data/legacy-v2/word_pairs.json' if (ROOT/'public/data/legacy-v2/word_pairs.json').exists() else ROOT/'public/data/word_pairs.json').read_text())
    for p in old:
        if p['provenance']['kind']=='external':rows.append({**p,'candidate_origin':'retained_v2_external'})
    for filename,origin in [('curated-candidates.json','codex_curated'),('model-candidates.json','hy4_candidate_generation'),('model-candidates-ds.json','deepseek_candidate_generation')]:
        if (OUT/filename).exists():
            values=json.loads((OUT/filename).read_text());values=values if isinstance(values,list) else values['pairs']
            rows.extend({**p,'candidate_origin':origin} for p in values)
    if not (OUT/'model-candidates.json').exists():
        for file in sorted((OUT/'calls').glob('concepts-*.json')):
            rows.extend({**p,'candidate_origin':'hy4_candidate_generation'} for p in json.loads(file.read_text())['parsed']['pairs'])
    # Keep licensed source imports available but do not import unsuitable pairs blindly.
    for folder in ['ck-arena','comet-paper']:
        source=json.loads((ROOT/f'data_sources/{folder}/external_pairs.json').read_text())
        rows.extend({'words':p['words'],'category':'licensed-source-candidates','sense_notes':'Common everyday senses; author must reject ambiguous pairs.','candidate_origin':source['source_id']} for p in source['pairs'])
    unique={}; rejected=[]
    for p in rows:
        words=[re.sub(r'\s+',' ',w.strip()).upper() for w in p.get('words',[])]
        if len(words)!=2 or any(not re.fullmatch(r'[A-Z]+(?:[ -][A-Z]+)*',w) for w in words):continue
        k=key(words)
        if k in unique:continue
        if norm(words[0])==norm(words[1]) or any(re.search(r'\b'+re.escape(norm(a))+r'\b',norm(b)) for a,b in [words,words[::-1]]):
            rejected.append({'words':words,'reason':'identical or nested name; conservative candidate screen'});continue
        p={**p,'id':'v3-'+identity(words),'words':words};unique[k]=p
    dump(OUT/'candidate-pool.json',list(unique.values()));dump(OUT/'candidate-structural-rejections.json',rejected)
    return list(unique.values())
def select(candidates,n):
    # Maximum-cardinality, quality-weighted graph matching first; explicit bounded reuse thereafter.
    import networkx as nx
    g=nx.Graph();by_key={key(p['words']):p for p in candidates}
    for k,p in sorted(by_key.items()):
        a,b=k.split('|');weight=3 if p['candidate_origin']=='retained_v2_external' else 2 if p['candidate_origin']=='codex_curated' else 1
        g.add_edge(a,b,weight=weight)
    matching=nx.max_weight_matching(g,maxcardinality=True,weight='weight')
    chosen=[by_key['|'.join(sorted(edge))] for edge in sorted([tuple(sorted(e)) for e in matching])]
    chosen=sorted(chosen,key=lambda p:hashlib.sha256(('v3-selection:'+p['id']).encode()).hexdigest())
    seen={p['id'] for p in chosen};counts=collections.Counter(w for p in chosen for w in map(norm,p['words']))
    for p in sorted(candidates,key=lambda p:(max(counts[w] for w in map(norm,p['words'])),p['id'])):
        if len(chosen)>=n:break
        if p['id'] not in seen and all(counts[w]<2 for w in map(norm,p['words'])):
            chosen.append(p);seen.add(p['id']);counts.update(map(norm,p['words']))
    return chosen[:n],len(matching)
def structural(item,pair):
    issues={}
    groups=[item.get('shared',[]),item.get('a',[]),item.get('b',[])]
    if [len(x) for x in groups]!=[6,4,4]:return {'schema':'Expected6/4/4 descriptions'}
    seen=set()
    for i,text in enumerate(sum(groups,[])):
        reasons=[];tokens=re.findall(r"[A-Za-z]+(?:'[A-Za-z]+)?",str(text))
        if not 5<=len(tokens)<=19:reasons.append('length outside5–19 words')
        if norm(str(text)) in seen:reasons.append('duplicate within pair')
        seen.add(norm(str(text)))
        for word in pair['words']:
            if re.search(r'\b'+re.escape(norm(word))+r'(?:s|es)?\b',norm(str(text))):reasons.append('target word leakage')
        if reasons:issues[str(i)]='; '.join(reasons)
    return issues
def review_issues(review):
    problems={};ratings=review.get('ratings',[])
    if len(ratings)!=14:return {'schema':'Missing14 independent description ratings'}
    if not review.get('pair_acceptable'):problems['pair']=str(review.get('pair_issues'))
    for i,r in enumerate(ratings):
        if not isinstance(r,list) or len(r)!=10 or any(type(v)!=int or not 0<=v<=2 for v in r):problems[str(i)]='invalid review schema';continue
        a,b,f,n,amb,dist,leak,cult,spec,red=r
        valid=(a==2 and b==2) if i<6 else ((a==2 and b<=1) if i<10 else (b==2 and a<=1)) and dist==2
        if not valid or f!=2 or n!=2 or amb>0 or leak>0 or cult>0 or spec>0 or red>1:problems[str(i)]=review.get('issues',{}).get(str(i),'Failed conservative semantic review gate: '+str(r))
    return problems
def construct(limit,exclude_plan=None,plan_name='selection-plan.json',repair=False):
    pool=load_candidates()
    excluded={p['id'] for p in json.loads(exclude_plan.read_text())['items']} if exclude_plan else set()
    available=[p for p in pool if p['id'] not in excluded]
    selected,matching=select(available,limit)
    if repair:
        best={}
        for path in sorted((OUT/'items').glob('*.json')):
            record=json.loads(path.read_text());pid=record['candidate']['id']
            if (OUT/'accepted'/f'{pid}.json').exists() or pid in excluded:continue
            terminal_path=OUT/'items'/f'{pid}-ds-author-r2.json'
            if not terminal_path.exists():continue # Never race a still-running author/reviewer batch.
            terminal=json.loads(terminal_path.read_text())
            if not terminal.get('author',{}).get('accept') or not terminal.get('review',{}).get('pair_acceptable'):continue
            issues=record.get('issues',{})
            if not record.get('author',{}).get('accept') or not record.get('review',{}).get('pair_acceptable') or 'pair' in issues or not issues:continue
            if pid not in best or len(issues)<len(best[pid][1]['issues']):best[pid]=(path,record)
        selected=[{**r['candidate'],'feedback':r['issues'],'previous_descriptions':r['author'],'repair_source':str(path.relative_to(ROOT))} for path,r in sorted(best.values(),key=lambda x:(len(x[1]['issues']),x[1]['candidate']['id']))[:limit]]
        matching=None
    dump(OUT/plan_name,{'algorithm':'networkx maximum-cardinality weighted matching, then capped reuse≤2 candidate augmentation','candidate_count':len(pool),'excluded_already_planned':len(excluded),'initial_disjoint_matching_size':matching,'planned':len(selected),'items':selected})
    def batch(ps):
        pending=ps
        for revision in range(3):
            if not pending:break
            cohort='ds-repair' if repair else 'ds-author'
            tag='-'.join(p['id'][-6:] for p in pending)+f'-{cohort}-r{revision}'
            generated=call('author-'+tag,WRITER,AUTHOR_PROMPT,{'pairs':pending})
            authored={x['id']:x for x in generated.get('items',[])};review_input=[]
            for p in pending:
                item=authored.get(p['id'],{'accept':False,'pair_comment':'Missing author output'})
                if item.get('accept'):
                    review_input.append({'id':p['id'],'words':p['words'],'sense_notes':p['sense_notes'],'descriptions':item.get('shared',[])+item.get('a',[])+item.get('b',[])})
            reviewed=call('review-'+tag,REVIEWER,REVIEW_PROMPT,{'pairs':review_input}) if review_input else {'items':[]}
            reviews={x['id']:x for x in reviewed.get('items',[])};again=[]
            for p in pending:
                item=authored.get(p['id'],{});review=reviews.get(p['id'],{})
                issues={**structural(item,p),**review_issues(review)} if item.get('accept') else {'pair':item.get('pair_comment','Author rejection')}
                record={'candidate':{k:v for k,v in p.items() if k not in ['feedback','previous_descriptions']},'revision':revision,'author_model':WRITER,'reviewer_model':REVIEWER,'author':item,'review':review,'issues':issues,'accepted':not issues,'human_validation':False,'generation_reasoning':'medium','review_reasoning':'disabled','client_output_cap':None}
                dump(OUT/'items'/f"{p['id']}-{cohort}-r{revision}.json",record)
                if not issues:dump(OUT/'accepted'/f"{p['id']}.json",record)
                elif revision<2 and item.get('accept') and 'pair' not in issues:again.append({**p,'feedback':issues,'previous_descriptions':item})
            pending=again
        return len(ps)
    # Reapply the documented gate to saved reviews. Minor related facets may coexist;
    # factual/ambiguity/leakage/knowledge gates remain unchanged. Full history retained.
    for path in sorted((OUT/'items').glob('*.json')):
        record=json.loads(path.read_text())
        if record['author'].get('accept'):
            issues={**structural(record['author'],record['candidate']),**review_issues(record['review'])}
            if not issues and not (OUT/'accepted'/f"{record['candidate']['id']}.json").exists():
                dump(OUT/'accepted'/f"{record['candidate']['id']}.json",{**record,'accepted':True,'issues':{},'acceptance_policy':'strict-validity; semantic_redundancy≤1; serious/paraphrase redundancy2 rejected'})
    todo=[p for p in selected if not (OUT/'accepted'/f"{p['id']}.json").exists()]
    done=0
    with concurrent.futures.ThreadPoolExecutor(max_workers=32) as executor:
        futures=[executor.submit(batch,todo[i:i+3]) for i in range(0,len(todo),3)]
        for f in concurrent.futures.as_completed(futures):
            try:done+=f.result()
            except Exception as e:print('batch_failed',str(e)[:200],flush=True)
            print(json.dumps({'processed':done,'accepted':len(list((OUT/'accepted').glob('*.json'))),'planned':len(selected)}),flush=True)
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('stage',choices=['candidates','construct','repair']);parser.add_argument('--limit',type=int,default=1050);parser.add_argument('--exclude-plan',type=pathlib.Path);parser.add_argument('--plan-name',default='selection-plan.json');args=parser.parse_args()
    CREDENTIAL=json.load(sys.stdin)
    if args.stage=='candidates':candidates()
    else:construct(args.limit,args.exclude_plan,args.plan_name,args.stage=='repair')
