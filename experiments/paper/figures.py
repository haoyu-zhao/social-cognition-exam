"""Render vector figures only where formal observations exist."""
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
import numpy as np
from pathlib import Path


def render(out, rows, primary, curves):
    plt.rcParams.update({'font.size':8,'pdf.fonttype':42,'svg.fonttype':'none','axes.spines.top':False,'axes.spines.right':False})
    plt.rcParams['svg.hashsalt']='thinking-about-thinking-formal-v1'
    families = sorted({r['family'] for r in rows})
    palette = dict(zip(families,plt.get_cmap('tab20').colors))
    files=[]
    def save(fig,name):
        path=Path('figures')/name
        (out/path.parent).mkdir(exist_ok=True)
        fig.tight_layout()
        for ext in ['svg','pdf']: fig.savefig(out/(str(path)+'.'+ext),bbox_inches='tight',metadata={'Creator':'Social Cognition Exam'})
        svg=out/(str(path)+'.svg')
        svg.write_text('\n'.join(line.rstrip() for line in svg.read_text().splitlines())+'\n')
        plt.close(fig)
        files.append(str(path))
    for name,metrics in [('metacognition',[('fixed_meta','Meta-d′'),('fixed_m','M-ratio')]),
                         ('theory-of-mind',[('fixed_tom','ToM d′'),('fixed_c','Criterion c')])]:
        models=[r for r in rows if any(r.get(k)!=None for k,_ in metrics)]
        if not models:continue
        fig,axes=plt.subplots(1,2,figsize=(7.2,max(2.,.28*len(models)+.8)),sharey=True)
        for ax,(k,label) in zip(axes,metrics):
            for i,r in enumerate(models):
                val=r.get(k)
                if val is None:continue
                ci=r.get(k+'_ci')
                if ci:ax.plot(ci,[i,i],color=palette[r['family']])
                ax.scatter(val,i,s=19,color=palette[r['family']])
            ax.set_xlabel(label);ax.axvline(0,color='0.7',lw=.6)
        axes[0].set_yticks(range(len(models)),[r['name'] for r in models]);save(fig,name)
    for name,group,xlabel,ylabel in [('variable-payoff','meta','Incorrect-submission penalty (points)','Submission rate'),('variable-cost','tom','Send cost (points)','Send rate')]:
        models=[r for r in rows if curves.get((r['id'],group))]
        if not models:continue
        fig,ax=plt.subplots(figsize=(7.2,3.2))
        for r in models:
            data=sorted(curves[r['id'],group])
            ax.plot(*zip(*data),marker='o',ms=3,label=r['name'],color=palette[r['family']])
        ax.set(xlabel=xlabel,ylabel=ylabel,ylim=(-.03,1.03));ax.legend(loc='upper left',bbox_to_anchor=(1,1),fontsize=6);save(fig,name)
    models=[r for r in rows if any(v is not None for v in r['mean'])]
    if models:
        fig,ax=plt.subplots(figsize=(7.2,3.2))
        for r in models:ax.plot(range(2,6),[np.nan if x is None else x for x in r['mean']],marker='o',label=r['name'],color=palette[r['family']])
        ax.set(xlabel='Players',ylabel='Mean Hanabi score',xticks=range(2,6),ylim=(0,25));ax.legend(loc='upper left',bbox_to_anchor=(1,1),fontsize=6);save(fig,'hanabi')
    if any(t['n'] for t in primary):
        fig,axes=plt.subplots(1,3,figsize=(7.2,2.8),sharey=True)
        for ax,test,label in zip(axes,primary,['Task d′','M-ratio','ToM d′']):
            for r in rows:
                if r['id'] in test['models']:ax.scatter(r[test['name']],r['average'],s=18,color=palette[r['family']])
            rho=test['rho']
            ax.set(xlabel=label,title=f"ρ = {rho:.2f}, n = {test['n']}" if rho is not None else f"ρ unavailable, n = {test['n']}")
        axes[0].set_ylabel('Mean Hanabi score')
        fig.legend(handles=[Line2D([],[],marker='o',ls='',color=palette[f],label=f) for f in families if any(r['family']==f and any(r['id'] in t['models'] for t in primary) for r in rows)],loc='upper center',bbox_to_anchor=(.5,1.1),ncol=4,fontsize=6)
        save(fig,'external-validity')
    return files
