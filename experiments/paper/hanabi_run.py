"""Homogeneous two- through five-player self-play using the unchanged, checksum-pinned upstream Watson engine."""
import asyncio
import collections
from cohort import active_roster
import fcntl
import gzip
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import sys
import time

ROOT = Path.cwd()
WORK = ROOT / ".tools/paper-final"
DATA = ROOT / "public/data/final-paper-v1"
plan_bytes = (DATA / "protocol.json").read_bytes()
plan = json.loads(plan_bytes)
protocol = plan["hanabi"]
active = active_roster(plan)
active_ids = {r["id"] for r in active}
digest = lambda b: hashlib.sha256(b).hexdigest()
archive = WORK / "hanabi-0.1.0.tar.gz"
assert digest(archive.read_bytes()) == protocol["sha256"]
import tarfile
source = WORK / "official-hanabi"
with tarfile.open(archive) as tar:
    for member in tar.getmembers():
        if member.name.endswith(".py"):
            assert tar.extractfile(member).read() == (source/member.name).read_bytes()
sys.path.insert(0,str(source))
import hanabi
from hanabi_prompts import WATSON_SYSTEM_PROMPT
from hanabi_utils import extract_knowledge, _compact_from_knowledge_line

db = sqlite3.connect(WORK/"hanabi-selfplay.sqlite")
db.execute("pragma journal_mode=wal")
db.executescript("""
create table if not exists receipt(game text,turn int,signature text,body blob,primary key(game,turn));
create table if not exists failure(game text,turn int,model text,stamp real,body blob);
create table if not exists completed(game text primary key,body blob);
create table if not exists metadata(key text primary key,value text);
""")
pack=lambda x:gzip.compress(json.dumps(x,ensure_ascii=False).encode(),mtime=0)
unpack=lambda x:json.loads(gzip.decompress(x))
db.execute("insert or ignore into metadata values('manifest',?)",(digest(plan_bytes),))
assert db.execute("select value from metadata where key='manifest'").fetchone()[0]==digest(plan_bytes)
db.commit()
recovery_log=os.environ.get("HANABI_RETRY_LOG")
lock=open(WORK/("hanabi-recovery.lock" if recovery_log else "hanabi-selfplay.lock"),"a")
fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
network_capacity = asyncio.Semaphore(36)
model_limits={r["id"]:asyncio.Semaphore(4 if "subscription" in r["provider"] else 12) for r in active}
blocked={}
seq=0
pending={}
async def read_results(proc):
    try:
        while line:=await proc.stdout.readline():
            m=json.loads(line); pending.pop(m["seq"]).set_result(m)
    finally:
        for f in pending.values():
            if not f.done(): f.set_exception(RuntimeError("Model transport closed"))
async def call(model,obs):
    global seq
    assert model in active_ids
    async with model_limits[model], network_capacity:
        if model in blocked: raise RuntimeError(blocked[model])
        seq+=1
        f=asyncio.get_running_loop().create_future()
        pending[seq]=f
        proc.stdin.write((json.dumps(dict(seq=seq,id=model,system=WATSON_SYSTEM_PROMPT,input=obs))+"\n").encode())
        await proc.stdin.drain()
        return await f
async def observation(env,seed):
    state=await env.setup_state({"info":{"seed":seed},"prompt":[]})
    return state,state["prompt"][-1]["content"]
def validate_visible(obs,h,players):
    seat=h.cur_player()
    visible=obs.split("Visible Hands: ",1)[1].split("\n",1)[0]
    assert all((f"P{i} Hand:" in visible)==(seat!=i) for i in range(players))
    assert "Your Knowledge (Hints):" in obs and "Legal Moves:" in obs
    assert "Deductive Context" not in obs and "Cards remaining:" not in obs
async def game(phase,model,seed,players):
    env=environments[players]
    key=f"{phase}/{model}/{players}/{seed}"
    previous=db.execute("select body from completed where game=?",(key,)).fetchone()
    if previous:return unpack(previous[0])
    state,obs=await observation(env,seed)
    if phase=="smoke":
        twin,other=await observation(env,seed)
        assert str(twin["hanabi_state"])==str(state["hanabi_state"]) and obs==other
    turns=[]
    for i in range(protocol["max_turns"]):
        h=state["hanabi_state"]; player=h.cur_player()
        validate_visible(obs,h,players)
        actor=model
        signature=digest(json.dumps([actor,obs,WATSON_SYSTEM_PROMPT]).encode())
        row=db.execute("select signature,body from receipt where game=? and turn=?",(key,i)).fetchone()
        if row:
            assert row[0]==signature
            log=unpack(row[1])
        else:
            for attempt in range(3):
                result=await call(actor,obs);log=result.get("log",result)
                error=log.get("error")
                if not error:
                    try:
                        assert isinstance(json.loads(log["response"])["text"],str)
                    except Exception as exc:error="Missing Watson text in response envelope: "+str(exc)
                if not error:break
                # A completed but malformed model answer is one unsuccessful response.
                # Feed an unparseable string to Watson, then retain the original envelope.
                if log.get("response_model") and (error.startswith("Expected one record_watson_response") or error.startswith("Missing Watson text")):
                    log["invalid_response"]=error
                    break
                db.execute("insert into failure values(?,?,?,?,?)",(key,i,actor,time.time(),pack(log)));db.commit()
                permanent=any(s in error.lower() for s in ["http 401","http 402","http 403","http 404","subscription usage","usage limit","not advertised","unexpected response model","unexpected claude","usage policy","login","authentication"])
                if permanent:blocked[actor]=error;raise RuntimeError(actor+" "+error)
                if attempt==2:raise RuntimeError(actor+" "+error)
                await asyncio.sleep(max(5*(2**attempt),(log.get("retry_after_ms") or 0)/1000))
            db.execute("insert into receipt values(?,?,?,?)",(key,i,signature,pack(log)));db.commit()
        answer="" if log.get("invalid_response") else json.loads(log["response"])["text"]
        parsed=env.parser.parse_answer(answer)
        moves=h.legal_moves()
        legal=parsed is not None and 0<=int(parsed)<len(moves)
        move=str(moves[int(parsed)]) if legal else None
        lives=h.life_tokens();tokens=h.information_tokens();before=state["turn_count"]
        hands=[[card.to_dict() for card in hand] for hand in h.player_hands()]
        known=[]
        for p in range(players):
            explicit=[_compact_from_knowledge_line(line) for line in extract_knowledge(h,p,players)]
            known.append([dict(color=None if k[0]=="?" else k[0],rank=int(k[1])-1 if k[1].isdigit() else None) for k in explicit])
        frame=dict(hands=hands,known=known,deck=h.deck_size(),info=tokens,lives=lives,fireworks=list(h.fireworks()),legal=[str(m) for m in moves])
        next_prompt=await env.env_response([{"role":"assistant","content":answer}],state)
        assert (state["turn_count"]==before+1)==legal
        turns.append(dict(turn=i+1,seat=player,model=actor,before=frame,observation=obs,move=move,valid=legal,info=h.information_tokens(),lives=h.life_tokens(),lost=lives-h.life_tokens(),spent=max(0,tokens-h.information_tokens()),fireworks=list(h.fireworks())))
        if state.get("done") or h.is_terminal():break
        obs=next_prompt[-1]["content"]
    assert state.get("done") or h.is_terminal() or len(turns)==protocol["max_turns"]
    score=env._compute_score(h)
    assert score==sum(h.fireworks()) and 0<=score<=25 and score==state.get("final_score",0)
    reason="perfect" if score==25 else "lives" if h.life_tokens()==0 else "deck" if h.deck_size()==0 else "response limit"
    record=dict(phase=phase,model=model,seed=seed,players=players,score=score,termination=reason,turns=turns)
    db.execute("insert into completed values(?,?)",(key,pack(record)));db.commit()
    print(key,score,reason,len(turns),flush=True)
    return record
async def locked_game(model, seed, players):
    key=f"formal/{model}/{players}/{seed}"
    folder=WORK/"game-locks"
    folder.mkdir(exist_ok=True)
    with (folder/digest(key.encode())).open("a") as owner:
        while True:
            try:
                fcntl.flock(owner, fcntl.LOCK_EX|fcntl.LOCK_NB)
                break
            except BlockingIOError:
                await asyncio.sleep(3)
        return await game("formal",model,seed,players)

async def recover_abandoned(log_path):
    # The initial runner logs INCOMPLETE only after releasing the failed game
    # from its queue. All subsequent generations of workers take per-game locks.
    attempted=set()
    jobs=[]
    scheduled={(entry["players"],entry["seed"]) for entry in protocol["formal"]}
    async def resume(model,players,seed):
        try:
            print("Recovering",model,players,seed,flush=True)
            await locked_game(model,seed,players)
        except Exception as error:
            print("Recovery incomplete",model,players,seed,str(error)[:220],flush=True)
    with (WORK/"hanabi-selfplay.lock").open("a") as primary:
        while True:
            try:
                fcntl.flock(primary,fcntl.LOCK_EX|fcntl.LOCK_NB)
                fcntl.flock(primary,fcntl.LOCK_UN)
                break
            except BlockingIOError:
                pass
            for line in log_path.read_text().splitlines():
                parts=line.split(maxsplit=4)
                if len(parts)!=5 or parts[0]!="INCOMPLETE" or "timeout" not in parts[4].lower():
                    continue
                _,model,p,s,_=parts
                if model not in active_ids or (int(p),int(s)) not in scheduled:
                    continue
                key=f"formal/{model}/{p}/{s}"
                if key in attempted or model in blocked:
                    continue
                attempted.add(key)
                if db.execute("select 1 from completed where game=?",(key,)).fetchone():
                    continue
                jobs.append(asyncio.create_task(resume(model,int(p),int(s))))
            await asyncio.sleep(20)
    await asyncio.gather(*jobs)

async def main():
    global proc,environments
    environments={n:hanabi.load_environment(num_players=n,mode="watson",num_games=1,seeds=[50000],judge_model=None,engine_random_start_player=False,final_score_mode="fireworks") for n in protocol["player_counts"]}
    proc=await asyncio.create_subprocess_exec("node","--import","tsx","experiments/paper/client.ts",stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,limit=1024*1024*4)
    reader=asyncio.create_task(read_results(proc))
    try:
        smoke=await asyncio.gather(*(game("smoke",r["id"],r["seed"],r["players"]) for r in protocol["smoke"] if r["id"] in active_ids),return_exceptions=True)
        for r in smoke:
            if isinstance(r,BaseException):print("SMOKE BLOCKER",repr(r),flush=True);__import__("traceback").print_exception(r)
        assert smoke and all(isinstance(r,dict) for r in smoke),"Completed self-play smoke required"
        assert all(any(t["valid"] for t in r["turns"]) for r in smoke)
        assert all(len(set(t["model"] for t in r["turns"]))==1 for r in smoke)
        if recovery_log:
            await recover_abandoned(Path(recovery_log))
            return
        # Each worker takes a distinct frozen
        # game; moves within one game are always sequential.
        async def target(row):
            if not row["settings"] or row["catalog_status"]=="unavailable":return
            queue=collections.deque(protocol["formal"])
            async def worker():
                while queue and row["id"] not in blocked:
                    x=queue.popleft()
                    try:await locked_game(row["id"],x["seed"],x["players"])
                    except Exception as error:
                        print("INCOMPLETE",row["id"],x["players"],x["seed"],str(error)[:450],flush=True)
                        if row["id"] in blocked:return
            await asyncio.gather(*(worker() for _ in range(4 if "subscription" in row["provider"] else 12)))
        await asyncio.gather(*(target(row) for row in active))
    finally:
        proc.stdin.close();await proc.stdin.wait_closed();await reader;await proc.wait()
if __name__=="__main__":asyncio.run(main())
