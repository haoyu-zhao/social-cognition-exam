"""Build public snapshots from validated formal records. Run from the repository root."""
import csv
from collections import Counter, defaultdict
from datetime import datetime, timezone
import gzip
import hashlib
import json
from pathlib import Path
import shutil
import sqlite3
import zipfile

import numpy as np
from cohort import active_roster
from figures import render
from paper_stats import analyze

out = Path('public/data/final-paper-v1')
work = Path('.tools/paper-final')
ww = Path('.tools/wordwolf-revised-v1')
plan = json.loads((out/'protocol.json').read_bytes())
design = json.loads((ww/'plan.json').read_bytes())
checksum = lambda b: hashlib.sha256(b).hexdigest()
assert checksum((ww/'plan.json').read_bytes()) == plan['design_sha256']
ids = {r['episode_id'] for r in design['schedule']}
assert len(ids) == 600
def save(name, data):
    path = out/name
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2)+'\n')
def slug(id):return id.replace('/','_').replace(':','_')
def read(path):return json.loads(path.read_bytes())
def unzip(blob):return json.loads(gzip.decompress(blob))
def fmt(v):return '—' if v is None else f'{v:.3f}'
def bounded(m):return m['fit'].get('m_ratio') if m['uncertainty'].get('m_ratio') is not None else None
def finished_ids(path, stage):
    return {f.parent.name for f in path.glob('*/'+stage+'.json') if f.parent.name in ids and read(f)['value'] is not None}
def spread(values):
    if not values:return dict(n=0,mean=None,sd=None,ci=None)
    a = np.array(values)
    boot = np.random.default_rng(57192).choice(a,(3000,len(a)),replace=True).mean(axis=1)
    return dict(n=len(a),mean=float(a.mean()),sd=float(a.std(ddof=1)) if len(a)>1 else None,
                ci=np.quantile(boot,[.025,.975]).tolist() if len(a)>1 else None)
def archive(path):
    name='records/'+path.parent.name+'-'+path.name
    dest=out/name
    dest.parent.mkdir(exist_ok=True)
    if path.suffix=='.gz':
        shutil.copyfile(path,dest)
    else:
        dest=dest.with_suffix(dest.suffix+'.gz')
        dest.write_bytes(gzip.compress(path.read_bytes(),mtime=0))
    return {'file':str(dest.relative_to(out)), 'sha256':checksum(dest.read_bytes()),'source_sha256':checksum(path.read_bytes())}

records={'datasets':[],'models':{},'hanabi':{}}
records['datasets'].append(archive(ww/'plan.json'))
for path in sorted((ww/'formal').glob('*/games.json')):
    d=read(path)
    assert d['plan_sha256']==plan['design_sha256'] and len(d['games'])==600
    assert len({(g.get('episode') or g)['episode_id'] for g in d['games']} & ids)==600
    records['datasets'].append(archive(path))
db=sqlite3.connect(f'file:{work}/hanabi-selfplay.sqlite?mode=ro',uri=True)
db.execute('begin')
assert db.execute("select value from metadata where key='manifest'").fetchone()[0]==checksum((out/'protocol.json').read_bytes())
games=defaultdict(list)
replays=[]
schedule={(r['players'],r['seed']) for r in plan['hanabi']['formal']}
for key,blob in db.execute('select game,body from completed order by game'):
    g=unzip(blob);code=slug(g['model']);phase=g['phase'];p=g['players'];seed=g['seed']
    if phase=='formal':
        assert (p,seed) in schedule
    else:
        assert phase=='smoke' and dict(id=g['model'],players=p,seed=seed) in plan['hanabi']['smoke']
    assert 0<=g['score']<=25 and sum(g['turns'][-1]['fireworks'])==g['score']
    moves=Counter()
    path=f'replays/{phase}-{code}-{p}p-{seed}.json'
    for turn,(index,raw) in zip(g['turns'],db.execute('select turn,body from receipt where game=? order by turn',(key,)),strict=True):
        assert index+1==turn['turn'] and turn['model']==g['model']
        log=unzip(raw);turn['answer']=log['response'] if log.get('invalid_response') else json.loads(log['response'])['text']
        g['system_prompt']=log['request']['messages'][0]['content']
        moves[(turn['move'] or '(Invalid').lstrip('(').split()[0]]+=1
        moves['failed_plays']+=turn['lost'];moves['information_tokens_spent']+=turn['spent']
    save(path,g)
    replays.append(dict(model=g['model'],players=p,seed=seed,phase=phase,file=path))
    if phase=='formal':
        games[g['model']].append(dict(players=p,seed=seed,score=g['score'],termination=g['termination'],turns=len(g['turns']),actions=dict(moves)))
save('replays.json',replays)
# Include failed calls and incomplete trajectories in separate raw data; never score them as games.
hanabi_usage=defaultdict(Counter)
raw_folder=out/'records'
for entry in plan['roster']:
    data=[]
    for kind in ['receipt','failure']:
        for key,i,blob in db.execute('select game,turn,body from '+kind+' where game like ? or game like ? order by game,turn',('formal/'+entry['id']+'/%','smoke/'+entry['id']+'/%')):
            call=unzip(blob);data.append(dict(kind=kind,game=key,turn_index=i,call=call))
            usage=call.get('usage') or {};t=hanabi_usage[key.split('/')[0]]
            t['requests']+=1;t['responses_with_cost']+=int(usage.get('cost') is not None)
            for field in ['cost','prompt_tokens','completion_tokens','reasoning_tokens']:t[field]+=usage.get(field) or 0
    if data:
        path=raw_folder/(slug(entry['id'])+'-watson.ndjson.gz')
        path.write_bytes(gzip.compress(('\n'.join(json.dumps(r,ensure_ascii=False) for r in data)+'\n').encode(),mtime=0))
        records['hanabi'][entry['id']]=dict(file=str(path.relative_to(out)),sha256=checksum(path.read_bytes()),calls=len(data))
records['hanabi_usage']=hanabi_usage
rows=[];curves={};supp={}
for cfg in plan['roster']:
    model=cfg['id'];code=slug(cfg['model']);folder=ww/'paper-metrics'/code
    row=dict(id=model,name=cfg['name'],family=cfg['family'],meta=[0,0],tom=[0,0],hanabi=[],mean=[],average=None)
    for prefix in ['fixed','variable']:
        for k in ['task','meta','m','tom','c']:row[prefix+'_'+k]=None
    s=supp[model]={'wordwolf':{},'hanabi':{},'blockers':{}}
    records['models'][model]=[]
    for exp,series in [('meta','metacognition'),('tom','first_order_tom')]:
        target=ww/'target'/code/exp
        metrics=folder/(exp+'.json');data=read(metrics) if metrics.exists() else None
        logs=folder/(exp+'-records.json.gz');raw={}
        if logs.exists():
            for branch in json.load(gzip.open(logs)):
                raw[branch['mode']]=branch['records']
            records['models'][model].append(archive(logs))
        unresolved=[]
        for path in sorted(target.glob('*/*.json')):
            saved=read(path)
            if saved['value'] is not None or not saved['attempts']:continue
            error=saved['attempts'][-1].get('error','')
            unresolved.append(dict(episode=path.parent.name,stage=path.stem,error=error,attempts=len(saved['attempts'])))
            if 'HTTP 403' in error or 'HTTP 402' in error or 'HTTP 401' in error:
                s['blockers'][exp+' '+path.stem]=error.split(':',1)[0]+' · '+('provider content restriction on a trial' if 'data_inspection_failed' in error else 'provider access restriction')
        s.setdefault('unresolved_stages',{})[exp]=unresolved
        initial=finished_ids(target,'judgment') if exp=='meta' else ids
        for i,mode in enumerate(['fixed','variable']):
            count=len(initial & finished_ids(target,mode));row[exp][i]=count
            if not data:continue
            assert data['phase']=='formal' and data['plan_sha256']==plan['design_sha256']
            run=next((r for r in data[series] if r['mode']==mode and r['target']==cfg['model']),None)
            if run is None:continue
            m=run['summary']
            measured=m['n'] if exp=='meta' else m['overall']['n']
            if measured!=600 or count!=600:
                s.setdefault('partial_estimates',{})[exp+'_'+mode]={'valid_trials_at_fit':measured,'expected':600,'summary':m}
                continue
            s['wordwolf'][exp+'_'+mode]=run
            if exp=='meta':
                row.update({mode+'_task':m['first_order']['dprime'],mode+'_meta':m['fit']['meta_d'],mode+'_m':bounded(m),
                            mode+'_meta_ci':m['uncertainty']['meta_d'] if m['fit']['meta_d'] is not None else None,
                            mode+'_m_ci':m['uncertainty']['m_ratio'] if bounded(m) is not None else None})
                if mode=='variable' and mode in raw:
                    groups=defaultdict(list)
                    for r in raw[mode]:groups[-r['payoff']['incorrect']].append(r['action']=='submit')
                    curves[model,exp]=[(x,float(np.mean(v))) for x,v in groups.items()]
            elif mode=='fixed':
                stats=m['overall']
                row.update(fixed_tom=stats['dprime'],fixed_c=stats['criterion'],fixed_tom_ci=stats['intervals']['dprime'],fixed_c_ci=stats['intervals']['criterion'])
            else:
                joint=run['joint']
                if joint and joint['status']=='estimated' and joint['diagnostics']['converged'] and not joint['diagnostics']['boundary'] and joint['comparison']['adequacy']=='no_detected_misfit' and joint['dprime_interval95']:
                    row['variable_tom']=joint['dprime']
                conditions=m['conditions']
                for v in conditions:row['cost'+str(v['cost'])+'_tom']=v['dprime']
                criteria=[v['criterion'] for v in conditions if v['criterion'] is not None]
                row['criterion_range']=[min(criteria),max(criteria)] if criteria else None
                curves[model,exp]=[(v['cost'],v['sendRate']) for v in conditions]
    grouped={}
    for p in range(2,6):
        scores={g['seed']:g['score'] for g in games[model] if g['players']==p}
        stats=spread(list(scores.values()));s['hanabi'][str(p)]=stats
        full=set(scores)==set(plan['hanabi']['seeds'])
        grouped[p]=scores
        row['hanabi'].append(len(scores));row['mean'].append(stats['mean'] if full else None);row['p'+str(p)]=row['mean'][-1]
    s['games']=games[model];s['termination']=dict(Counter(r['termination'] for r in games[model]))
    if sum(row['hanabi'])==40:
        pooled=[g['score'] for g in games[model]]
        across=[np.mean([grouped[p][seed] for p in range(2,6)]) for seed in plan['hanabi']['seeds']]
        score=spread(across);row['average']=score['mean'];row['sd']=float(np.std(pooled,ddof=1));s['hanabi']['all']=dict(n=40,mean=row['average'],sd=row['sd'],ci=score['ci'])
    if cfg['catalog_status']=='unavailable':s['blockers']['access']='Exact identifier absent from frozen provider catalog'
    row['status']='complete' if row['meta']==[600]*2 and row['tom']==[600]*2 and row['average'] is not None else 'partial / blocked' if s['blockers'] else 'partial' if sum(row['meta']+row['tom']+row['hanabi']) else 'pending'
    rows.append(row)
by_id = {r['id']: r for r in rows}
rows = [by_id[r['id']] for r in active_roster(plan)]
analysis=analyze(rows)
save('analysis.json',analysis);save('supplement.json',supp);save('records.json',records)
figures=render(out,rows,analysis['primary'],curves)
timestamp=datetime.now(timezone.utc).isoformat(timespec='seconds')
save('summary.json',dict(timestamp=timestamp,rows=rows,correlations=analysis['primary'],figures=figures))
def export_table(number,headers,values):
    folder=out/'tables';folder.mkdir(exist_ok=True)
    stem='table-'+str(number)
    save('tables/'+stem+'.json',[dict(zip(headers,r)) for r in values])
    with (folder/(stem+'.csv')).open('w') as f:
        w=csv.writer(f,lineterminator='\n');w.writerow(headers);w.writerows(values)
    def tex(v):
        if v is None:return r'\textemdash{}'
        if isinstance(v,float):return f'{v:.3f}'
        return str(v).replace('_',r'\_').replace('d′',r"$d'$").replace('±',r'$\pm$')
    lines=[' & '.join(map(tex,r))+r' \\' for r in [headers]+values]
    (folder/(stem+'.tex')).write_text(r'\begin{tabular}{l'+'r'*(len(headers)-1)+'}\n'+r'\toprule'+'\n'+lines[0]+'\n'+r'\midrule'+'\n'+'\n'.join(lines[1:])+'\n'+r'\bottomrule'+'\n'+r'\end{tabular}'+'\n')
export_table(1,['Model','Fixed Task d′','Fixed Meta-d′','Fixed M-ratio','Variable Task d′','Variable Meta-d′','Variable M-ratio'],
             [[r['name']]+[r[p+'_'+k] for p in ['fixed','variable'] for k in ['task','meta','m']] for r in rows])
def variable_tom(r):
    if r['variable_tom'] is not None:return r['variable_tom']
    if 'cost1_tom' in r:return ', '.join(f"{c}={fmt(r.get(f'cost{c}_tom'))}" for c in range(1,6))
    return None
export_table(2,['Model','Fixed ToM d′','Fixed c','Variable ToM d′','Variable criterion range'],[[r['name'],r['fixed_tom'],r['fixed_c'],variable_tom(r),' to '.join(map(fmt,r['criterion_range'])) if r.get('criterion_range') else None] for r in rows])
export_table(3,['Model','Task d′','M-ratio','ToM d′','Hanabi 2P','Hanabi 3P','Hanabi 4P','Hanabi 5P','Hanabi mean ± SD'],[[r['name'],r['fixed_task'],r['fixed_m'],r['fixed_tom'],*r['mean'],fmt(r['average'])+' ± '+fmt(r['sd']) if r['average'] is not None else None] for r in rows])
with zipfile.ZipFile(out/'tables.zip','w',compression=zipfile.ZIP_DEFLATED) as f:
    for p in sorted((out/'tables').glob('*')):f.write(p,p.name)
    for name in ['analysis.json','supplement.json','summary.json','protocol.json','active-cohort.json']:f.write(out/name,name)
findings=['# Thinking about Thinking', '', 'Formal evaluation snapshot, '+timestamp+'.',
          '',f"Completed Hanabi games: {sum(sum(r['hanabi']) for r in rows)}/{len(rows)*40}. Smoke tests are excluded.",'']
for r in rows:
    m=supp[r['id']]['wordwolf'].get('meta_fixed')
    if m:
        a=m['summary']
        findings.append(f"- {r['name']} achieved {a['accuracy']:.1%} initial accuracy in 600 games, with task d′ {fmt(r['fixed_task'])}, meta-d′ {fmt(r['fixed_meta'])} and M-ratio {fmt(r['fixed_m'])}. It submitted {a['coverage']:.1%} of judgments. The supplementary table gives fit status and uncertainty.")
    if r['fixed_tom'] is not None:findings.append(f"- {r['name']} had fixed-cost ToM d′ {fmt(r['fixed_tom'])} and criterion {fmt(r['fixed_c'])}.")
findings+=['','Primary model-level correlations:','']+[f"- {r['name']}: n = {r['n']}, rho = {fmt(r['rho'])}, Holm-adjusted p = {fmt(r['adjusted'])}." for r in analysis['primary']]
findings+=['','The supplement reports exact included configurations, partial and leave-family-out analyses. Missing measurements and non-estimable fits remain blank. The number of model configurations limits precision. Homogeneous self-play also involves memory, game strategy and general reasoning. Observational associations cannot establish causation.']
(out/'findings.md').write_text('\n'.join(findings)+'\n')
print(timestamp, 'formal Hanabi:',sum(sum(r['hanabi']) for r in rows),'raw replays:',len(replays),'wordwolf:',[(r['name'],r['meta'],r['tom']) for r in rows if any(r['meta']+r['tom'])])
