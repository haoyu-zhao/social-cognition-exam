"""Render vector figures only where formal observations exist."""
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np
from pathlib import Path


def render(out, rows, analysis, curves):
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
    predictors={'fixed_task':'Task d′','fixed_m':'M-ratio','fixed_tom':'ToM d′'}
    def scatter_panels(tests, outcome, ylabel, filename):
        if not any(test['n'] for test in tests):
            return
        fig,axes=plt.subplots(1,3,figsize=(8.2,2.9),sharey=True)
        for ax,test in zip(axes,tests):
            for row in rows:
                if row['id'] in test['models']:
                    ax.scatter(row[test['name']],row[outcome],s=34,color=palette[row['family']],
                               edgecolors='0.3',linewidths=.5,label=row['name'])
            rho=test['rho']
            title=f"ρ = {rho:+.2f}" if rho is not None else "ρ pending"
            ax.set(xlabel=predictors[test['name']],title=f"{title}, n = {test['n']}")
            ax.margins(x=.23,y=.25)
        axes[0].set_ylabel(ylabel)
        handles={}
        for ax in axes:
            for handle,label in zip(*ax.get_legend_handles_labels()):
                handles[label]=handle
        fig.legend(handles.values(),handles.keys(),loc='lower center',bbox_to_anchor=(.5,-.08),
                   ncol=3,frameon=False,fontsize=8)
        save(fig,filename)

    scatter_panels(analysis['primary'],'average','Mean Hanabi score (40 games)','external-validity')
    by_size={p:[t for t in analysis['by_players'] if t['outcome']==f'p{p}'] for p in range(2,6)}
    for p,tests in by_size.items():
        if all(t['n']==len(rows) for t in tests):
            scatter_panels(tests,f'p{p}',f'{p}-player Hanabi score (10 games)',f'external-validity-{p}p')

    if any(t['rho'] is not None and t['n']==len(rows) for t in analysis['by_players']):
        fig,ax=plt.subplots(figsize=(7.2,3.2))
        for (key,label),marker,color in zip(predictors.items(),['o','s','^'],['#236895','#a24524','#496c42']):
            values=[]
            for tests in by_size.values():
                t=next(t for t in tests if t['name']==key)
                values.append(t['rho'] if t['n']==len(rows) and t['rho'] is not None else np.nan)
            ax.plot(list(by_size),values,marker=marker,color=color,label=label,linewidth=1.3)
        ax.axhline(0,color='0.7',lw=.7)
        ax.set(xticks=list(by_size),xlim=(1.75,5.25),ylim=(-1.13,1.13),yticks=[-1,-.5,0,.5,1],
               xlabel='Hanabi players',ylabel='Spearman rank correlation (ρ)')
        ax.legend(loc='upper right',frameon=False,ncol=3,fontsize=8)
        save(fig,'correlation-by-players')
    return files
