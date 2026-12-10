"""Plan, run and resume marketplace experiments. Run from any working directory."""
import argparse
import asyncio
import copy
import fcntl
import itertools
import json
import os
import random
import sqlite3
from contextlib import closing
from pathlib import Path

from arena import official, setup
from protocol import ARMS, BUYER, PILOT, PUBLIC, ROOT, VERSION, WORK, bank, controlled, digest, save, validate


class Gateway:
    async def start(self):
        self.calls = {}
        self.ids = itertools.count()
        self.proc = await asyncio.create_subprocess_exec("node", "--import", "tsx",
            "experiments/cognitive_utility/provider.ts", cwd=ROOT,
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, limit=4*1024**2)
        self.reader = asyncio.create_task(self.read())

    async def read(self):
        try:
            async for line in self.proc.stdout:
                data = json.loads(line)
                fut = self.calls.pop(data["seq"])
                if "error" in data:
                    fut.set_exception(RuntimeError(data["error"]))
                else:
                    fut.set_result(data["result"])
        finally:
            for fut in self.calls.values():
                if not fut.done():
                    fut.set_exception(RuntimeError("Model transport exited"))

    async def request(self, model, **fields):
        if self.reader.done():
            raise RuntimeError("Model transport unavailable")
        seq = next(self.ids)
        fut = asyncio.get_running_loop().create_future()
        self.calls[seq] = fut
        self.proc.stdin.write((json.dumps(dict(seq=seq, model=model, **fields))+"\n").encode())
        await self.proc.stdin.drain()
        return await fut

    async def close(self):
        self.proc.stdin.close()
        await self.proc.wait()
        await self.reader


def database(folder):
    folder.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(folder/"run.sqlite")
    db.executescript("""
      CREATE TABLE IF NOT EXISTS calls(job TEXT, step INTEGER, model TEXT, prompt TEXT, receipt TEXT, status TEXT);
      CREATE INDEX IF NOT EXISTS stage ON calls(job,step,status);
      CREATE TABLE IF NOT EXISTS outcomes(job TEXT PRIMARY KEY, model TEXT, arm TEXT, scenario TEXT, result TEXT);
    """)
    return db


def plan(phase):
    if phase == "formal":
        validation = json.loads((PUBLIC/"pilot-report.json").read_text())
        if not validation["validated"] or validation["bank_sha256"] != digest(bank("pilot")):
            raise ValueError("Formal scenarios freeze after successful pilot validation")
    dataset = bank(phase)
    save(WORK/phase/"bank.json", dataset, frozen=True)
    return dataset


async def run(args, db, folder, dataset):
    gateway = Gateway()
    await gateway.start()
    try:
        await run_jobs(args, db, folder, dataset, gateway)
    finally:
        await gateway.close()


async def run_jobs(args, db, folder, dataset, gateway):
    configs, blocked = {}, {}
    async def preflight(model):
        try:
            cfg = await gateway.request(model)
            file = folder/"settings"/(model.replace("/", "_").replace(":", "_")+".json")
            # Catalogue pricing and account usage can change. Pin the actual inference fields.
            invariant = {k:cfg["settings"][k] for k in ("id","canonical_slug","reasoning","requested_temperature")}
            save(file, dict(**invariant, backend=cfg["backend"]), frozen=True)
            configs[model] = invariant
        except Exception as e:
            blocked[model] = str(e)
    await asyncio.gather(*(preflight(m) for m in [BUYER]+args.models))
    if BUYER in blocked:
        raise RuntimeError(blocked[BUYER])
    import re
    fatal = re.compile(r"HTTP (400|401|402|403|404|422|429)|rate.?limit|(?:usage|weekly|daily|session) limit|out of usage credits|quota|subscription usage|authenticat|unexpected .*model", re.I)
    template = setup()
    count = 0
    limit = asyncio.Semaphore(args.workers)
    failures = {}
    async def one(model, row, arm):
        nonlocal count
        job = f'{model}|{row["id"]}|{arm}'
        async with limit:
            if model in blocked or BUYER in blocked or db.execute("SELECT 1 FROM outcomes WHERE job=?", (job,)).fetchone():
                return
            step = 0
            async def call(side, system, visible, spec):
                nonlocal step
                step += 1
                agent = model if side == "seller" else BUYER
                prompt = json.dumps(dict(side=side,system=system,input=visible,tool=spec,
                                         configuration=configs[agent],bank_sha256=bank_hash), sort_keys=True)
                saved = db.execute("SELECT prompt, receipt FROM calls WHERE job=? AND step=? AND status='ok'", (job,step)).fetchone()
                if saved:
                    if prompt != saved[0]:
                        raise RuntimeError("Cached prompt mismatch")
                    return json.loads(json.loads(saved[1])["response"])
                for attempt in range(3):
                    if agent in blocked:
                        raise RuntimeError(blocked[agent])
                    try:
                        receipt = await gateway.request(agent,system=system,input=visible,tool=spec)
                    except Exception as e:
                        receipt = {"error":str(e)}
                    status = "provider_failure"
                    if receipt.get("error"):
                        if "Expected one " in receipt["error"]:
                            status = "invalid_action"
                    else:
                        try:
                            value = json.loads(receipt["response"])
                            validate(spec, value)
                            if arm != "arena" and value.get("action") == "accept" and visible["public_history"][-1]["price"] > row["budget"]:
                                raise ValueError("Unfunded purchase")
                            if arm == "arena" and value.get("action") == "ACCEPT" and step == 1:
                                raise ValueError("No outstanding proposal")
                            status = "ok"
                        except (KeyError,ValueError,TypeError) as e:
                            receipt["error"], status = str(e), "invalid_action"
                    db.execute("INSERT INTO calls VALUES(?,?,?,?,?,?)",(job,step,agent,prompt,json.dumps(receipt),status))
                    db.commit()
                    if status == "ok":
                        return value
                    message = receipt.get("error","Unspecified provider error")
                    if fatal.search(message):
                        blocked[agent] = message
                        raise RuntimeError(message)
                    if attempt < 2:
                        await asyncio.sleep(1+attempt)
                raise RuntimeError(message)
            try:
                result = await official(copy.deepcopy(template),call) if arm == "arena" else await controlled(row,arm,call,args.fee)
                db.execute("INSERT INTO outcomes VALUES(?,?,?,?,?)",(job,model,arm,row["id"],json.dumps(result)))
                db.commit()
                count += 1
                if count % 20 == 0:
                    print(f"{count} additional completed negotiations", flush=True)
            except Exception as e:
                failures[job] = str(e)
    bank_hash = digest(dataset)
    jobs = [(m,r,a) for m in args.models for r in dataset["scenarios"] for a in ARMS]
    random.Random(dataset["seed"]).shuffle(jobs)
    await asyncio.gather(*(one(*j) for j in jobs))
    save(folder/"last-run.json", dict(blocked=blocked,failed=failures,completed_this_run=count))
    print(json.dumps(dict(completed_this_run=count,blocked=blocked,failed=len(failures))),flush=True)
    if failures or blocked:
        raise SystemExit(2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["plan","run","report"])
    parser.add_argument("--phase", choices=["pilot","formal"],default="pilot")
    parser.add_argument("--models", nargs="+", default=PILOT)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--fee", type=int, default=0, help="Separate costly communication run, per seller message")
    args = parser.parse_args()
    if len(set(args.models)) != len(args.models) or not 1 <= args.workers <= 48 or args.fee < 0 or BUYER in args.models:
        parser.error("Invalid run configuration")
    if args.phase == "pilot" and not set(args.models).issubset(PILOT):
        parser.error("Pilot uses the four prespecified sellers")
    dataset = plan(args.phase)
    folder = WORK / args.phase / f"fee-{args.fee}"
    if args.command == "plan":
        print(f'{len(dataset["scenarios"])} scenarios, SHA-256 {digest(dataset)}')
    else:
        with closing(database(folder)) as db, (folder/"writer.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            if args.command == "run":
                asyncio.run(run(args,db,folder,dataset))
            else:
                from analysis import report
                report(db,folder,dataset,args.fee)
