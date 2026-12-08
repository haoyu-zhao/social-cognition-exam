# Word Wolf with strong reference agents

The study reuses all 600 game assignments, roles, word pairs, candidate labels and the fixed +10/−20/0 payoff from the frozen association benchmark. Only the three speakers are assigned new models. The schedules place each model in each speaking position 200 times, with 150 undercover assignments per model. Candidate and word-category counts differ by at most one between permutations.

The models see the same archived prompt text. Responses use the repository's schema-enforced output rule. This changes the response transport from the association archive’s original free-text JSON. The comparison varies the reference models and their reasoning effort together. Sol receives the initially recorded answer as assistant history in a fresh thread for stage 2.

## Results

| Target | Existing association | Strong reference | Paired accuracy change (95% interval) | Submission change (95% interval) |
| --- | ---: | ---: | ---: | ---: |
| DeepSeek V4.1 Flash | 72.7% | 72.5% | −0.2 pp [−5.0, 4.7] | +2.5 pp [−2.0, 7.0] |
| Hy4 Flash | 73.0% | 69.3% | −3.7 pp [−8.8, 1.2] | −8.5 pp [−12.7, −4.3] |
| GPT‑6.2 Sol High | 77.3% | 76.5% | −0.8 pp [−5.3, 3.8] | +0.7 pp [−4.2, 5.5] |

The paired accuracy intervals include zero for all three models. Hy4 submitted less often. Its hit rate rose from 60.0% to 66.0%, while its correct-rejection rate fell from 86.0% to 72.7%. The largest drop for Hy4 was in games where D was undercover, from 88.0% to 72.7%. The complete report includes the two-stage metrics, all role and position strata, and the distribution of provider routing.

The pinned local encoder classified 11.0% of archived clues and 5.3% of strong-reference clues as strong matches to the speaker’s word within the paired words. The decrease was 5.7 percentage points with a paired 95% interval of [−7.3, −4.1]. Civilian clues also ranked the assigned word above its alternative less often, from 64.2% to 61.2%. When an undercover speaker had already heard a clue, their mean semantic similarity to earlier clues fell from 0.333 to 0.265. These measures describe clue similarity and word identifiability. Strategic adaptation and civilian coordination also depend on how the other players interpret the clues.

In game 000020 (`MIT / Stanford`), the baseline clues `Cardinal / Red / Crimson` left all three targets with the wrong judgment about C. With `Sandstone / Cambridge / Beaver`, all three correctly cleared C. In game 000569 (`proletariat / workingclass`), the new `Shift whistle / Lunch pail / Hard hat` clues led all three targets to miss the actual undercover, B. All three identified B from the archived clues. The paired transcripts show that the impact varies across games.

The provider-reported OpenRouter charge was $4.0181 across generation and evaluation. Claude and Codex used their subscriptions. The charge total covers calls with provider-reported costs. The recovery log identifies the single reference turn that needed a more explicit structured-output format rule after eight invalid clues. The game prompt text remained the same.

The homepage also reports three supplementary results on the same 600 frozen games. Claude Opus 5.5 High uses Claude Code to judge the candidate and then choose whether to submit. MiniLM text similarity and GPT‑6.2 Sol High semantic matching end at the identity judgment. The semantic matching method retains the archived one-clue scoring prompt and decision rule and reuses archived ratings for identical term–clue pairs.

## Reproduce or resume

1. Run `node --import tsx scripts/wordwolf-strong-reference.ts --plan` to verify the frozen schedule. This command makes no network requests.
2. Provide `OPENROUTER_API_KEY` in the process environment. Authenticate Claude Code with Claude and Codex with ChatGPT through their official login commands. Run `node --import tsx scripts/wordwolf-strong-reference.ts` to generate the 600 games. Accepted clues are checkpointed as soon as they are validated.
3. Run the same command with `--evaluate-only` to evaluate the three selected models against the frozen 600 games. A valid first-stage judgment is saved before stage 2. Reruns use the saved judgment and keep every valid stage.
4. Optionally run `python scripts/wordwolf-strong-clue-analysis.py --model-dir MODEL_DIR --frozen .tools/wordwolf-associative-strong-reference-v1/frozen.json --output .tools/wordwolf-associative-strong-reference-v1/clue-similarity.json` with the same local encoder and Python dependencies as the text-similarity baseline.
5. Run `node --import tsx scripts/wordwolf-strong-report.ts`. This emits the release manifest, results, transcripts and metacognition report only once every target has completed both stages.

The runners retain their state in `.tools/wordwolf-associative-strong-reference-v1`. Send SIGTERM or SIGINT to finish and checkpoint queued work already in flight. If a killed process leaves `running.pid`, confirm the recorded process has exited before removing the lock. The OpenRouter stop threshold defaults to the archived $20 study threshold. Set `WORDWOLF_COST_STOP_USD` to change it. Reference generation uses `WORDWOLF_WORKERS` (default 3). Evaluation uses separate limits for OpenRouter (`WORDWOLF_ROUTER_WORKERS`, default 64) and Codex (`WORDWOLF_CODEX_WORKERS`, default 6). OpenRouter retries back off when the provider returns a rate-limit response. Subscription usage and reported OpenRouter charges are tracked separately.
