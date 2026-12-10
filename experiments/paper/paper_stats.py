"""Configuration-level, complete-case, prespecified external validity analyses."""
from itertools import permutations
import hashlib
import numpy as np
from scipy.stats import rankdata


def coefficient(a, partial=False):
    ranked = rankdata(a, axis=0)
    x, y = ranked[:, 0], ranked[:, 1]
    if partial:
        z = np.column_stack((np.ones(len(x)), ranked[:, 2]))
        if np.linalg.matrix_rank(z) != 2:
            return None
        x = x - z @ np.linalg.lstsq(z, x, rcond=None)[0]
        y = y - z @ np.linalg.lstsq(z, y, rcond=None)[0]
    return corr(x, y)


def corr(x, y):
    x, y = x - x.mean(), y - y.mean()
    scale = np.linalg.norm(x) * np.linalg.norm(y)
    return float(np.clip(x @ y / scale, -1, 1)) if scale > 1e-10 else None


def association(rows, key, outcome='average', partial=False, omit=None):
    keys = [key, outcome] + (['fixed_task'] if partial else [])
    valid = [r for r in rows if r['family'] != omit and all(r.get(k) is not None for k in keys)]
    n = len(valid)
    result = dict(name=key, outcome=outcome, control='fixed_task' if partial else None,
                  omitted_family=omit, models=[r['id'] for r in valid], n=n, rho=None, ci=None, p=None, adjusted=None)
    if n < (4 if partial else 3):
        return result
    a = np.array([[r[k] for k in keys] for r in valid])
    value = coefficient(a, partial)
    if value is None:
        return result
    result['rho'] = value
    seed = int(hashlib.sha256(str((key,outcome,partial,omit)).encode()).hexdigest()[:8],16)
    rng = np.random.default_rng(seed)
    draws = [coefficient(a[rng.integers(n, size=n)], partial) for _ in range(2000)]
    usable = [v for v in draws if v is not None]
    if len(usable) >= .8 * len(draws):
        result['ci'] = np.quantile(usable,[.025,.975]).tolist()
    ranked = rankdata(a,axis=0)
    x, y = ranked[:,0], ranked[:,1]
    if partial:
        z = np.column_stack((np.ones(n),ranked[:,2]))
        resid = np.eye(n) - z @ np.linalg.pinv(z)
        x, y = resid @ x, resid @ y
    exact = n <= 8
    idx = permutations(range(n)) if exact else (rng.permutation(n) for _ in range(9999))
    extreme = total = 0
    for p in idx:
        shuffled = y[list(p)]
        score = corr(x, resid @ shuffled if partial else shuffled)
        if score is not None:
            extreme += abs(score) >= abs(value) - 1e-11
            total += 1
    if total:
        result['p'] = (int(extreme) + int(not exact)) / (total + int(not exact))
    return result


def analyze(rows):
    predictors = ['fixed_task','fixed_m','fixed_tom']
    primary = [association(rows, k) for k in predictors]
    prior = 0
    for i,r in enumerate(sorted((r for r in primary if r['p'] is not None),key=lambda r:r['p'])):
        prior = max(prior, min(1.,(3-i)*r['p']))
        r['adjusted'] = prior
    return dict(primary=primary, partial=[association(rows,k,partial=True) for k in predictors[1:]],
                by_players=[association(rows,k,f'p{p}') for k in predictors for p in range(2,6)],
                variable=[association(rows,k) for k in ['variable_task','variable_m','variable_tom']+
                          [f'cost{c}_tom' for c in range(1,6)]],
                leave_family_out=[association(rows,k,omit=f) for f in sorted({r['family'] for r in rows}) for k in predictors],
                method='One observation per exact configuration. Complete cases per analysis. Equal weights across four complete ten-game groups. Spearman rank correlation; ties use mean ranks. Model-resampled percentile 95% intervals with at least 80% defined draws. Two-sided permutation tests, exact through eight configurations, otherwise 9,999 permutations. Partial tests permute reduced-model rank residuals. Holm adjustment for three primary tests. Family exclusions are sensitivity analyses; model bootstrap intervals do not remove within-family dependence.')
