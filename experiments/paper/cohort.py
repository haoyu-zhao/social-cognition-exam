"""Explicit target allowlist for the current formal evaluation tranche."""
import json
from pathlib import Path


def active_roster(plan):
    cohort = json.loads(Path('public/data/final-paper-v1/active-cohort.json').read_bytes())
    keys = cohort['models']
    roster = {r['id']: r for r in plan['roster']}
    if not keys or len(keys) != len(set(keys)) or set(keys) - roster.keys():
        raise ValueError('Invalid target model allowlist')
    return [roster[key] for key in keys]
