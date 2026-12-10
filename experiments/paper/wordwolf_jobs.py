"""Resume exact formal cells independently, with one owner per checkpoint directory."""
import concurrent.futures as cf
import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import hashlib

root=Path('.tools/wordwolf-revised-v1')
work=Path('.tools/paper-final')
plan=json.loads(Path('public/data/final-paper-v1/protocol.json').read_bytes())
lock=(work/'wordwolf.lock').open('w')
fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
wrapper=os.environ.get('PAPER_REVISED_WRAPPER')
def command(*args):
    return ([sys.executable,wrapper] if wrapper else ['node','--import','tsx','scripts/wordwolf-revised.ts'])+list(args)
def run(label,args):
    with (work/(label+'.log')).open('a') as log:
        return subprocess.run(command(*args),stdout=log,stderr=subprocess.STDOUT).returncode
protocols={'meta':'wordwolf-self-identity-v1','tom':'wordwolf-undercover-word-v1'}
def pipeline(exp):
    path=root/'formal'/protocols[exp]/'games.json'
    for tries in range(4):
        if path.exists():break
        run('prepare-'+exp,['prepare','--paper','--experiment',exp,'--workers','6'])
        if not path.exists():time.sleep(15*(tries+1))
    if not path.exists():print(exp,'dataset incomplete',flush=True);return
    print(exp,'dataset frozen',hashlib.sha256(path.read_bytes()).hexdigest(),flush=True)
    eligible=[r for r in plan['roster'] if r['settings'] and r['catalog_status']!='unavailable']
    # Evaluate cheaper archived calls first, and let independent providers progress concurrently.
    eligible.sort(key=lambda r:(r['model'] not in ('tencent/hy4-flash','deepseek/deepseek-v4.1-flash-1017'),r['provider']!='OpenRouter'))
    def target(r):
        slug=r['model'].replace('/','_').replace(':','_')
        jobs='3' if r['provider']!='OpenRouter' else '6'
        for attempt in range(3):
            label=exp+'-'+slug
            code=run(label,['evaluate','--paper','--experiment',exp,'--models',r['model'],'--workers',jobs])
            if code==0:
                code=run('report-'+label,['report','--paper','--experiment',exp,'--models',r['model']])
                break
            log=(work/(label+'.log')).read_text()[-5000:].lower()
            if any(k in log for k in ['http 403','http 402','http 401','subscription usage','usage limit','not advertised','configured api budget reached','not logged in','quota','access policy']):break
            time.sleep(20*(attempt+1))
        print(exp,r['model'],code,flush=True)
    with cf.ThreadPoolExecutor(6) as pool:list(pool.map(target,eligible))
with cf.ThreadPoolExecutor(2) as pool:list(pool.map(pipeline,protocols))
