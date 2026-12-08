# Word Wolf with strong reference agents

The study reuses all 600 game assignments, roles, word pairs, candidate labels and the fixed +10/−20/0 payoff from the frozen association benchmark. Only the three speakers are assigned new models. The schedules place each model in each speaking position 200 times, with 150 undercover assignments per model. Candidate and word-category counts differ by at most one between permutations.

The models see the same archived prompt text. Responses use the repository's schema-enforced output rule. This changes the response transport from the association archive’s original free-text JSON. The comparison varies the reference models and their reasoning effort together. Sol receives the initially recorded answer as assistant history in a fresh thread for stage 2.

## Reproduce or resume

1. Run `node --import tsx scripts/wordwolf-strong-reference.ts --plan` to verify the frozen schedule. This command makes no network requests.
2. Provide `OPENROUTER_API_KEY` in the process environment. Authenticate Claude Code with Claude and Codex with ChatGPT through their official login commands. Run `node --import tsx scripts/wordwolf-strong-reference.ts` to generate the 600 games. Accepted clues are checkpointed as soon as they are validated.
3. Run the same command with `--evaluate-only` to evaluate the three selected models against the frozen 600 games. A valid first-stage judgment is saved before stage 2. Reruns use the saved judgment and keep every valid stage.
4. Optionally run `python scripts/wordwolf-strong-clue-analysis.py --model-dir MODEL_DIR --frozen .tools/wordwolf-associative-strong-reference-v1/frozen.json --output .tools/wordwolf-associative-strong-reference-v1/clue-similarity.json` with the same local encoder and Python dependencies as the text-similarity baseline.
5. Run `node --import tsx scripts/wordwolf-strong-report.ts`. This emits the release manifest, results, transcripts and metacognition report only once every target has completed both stages.

The runners retain their state in `.tools/wordwolf-associative-strong-reference-v1`. Send SIGTERM or SIGINT to finish and checkpoint queued work already in flight. If a killed process leaves `running.pid`, confirm the recorded process has exited before removing the lock. The OpenRouter stop threshold defaults to the archived $20 study threshold. Set `WORDWOLF_COST_STOP_USD` to change it. Reference generation uses `WORDWOLF_WORKERS` (default 3). Evaluation uses separate limits for OpenRouter (`WORDWOLF_ROUTER_WORKERS`, default 64) and Codex (`WORDWOLF_CODEX_WORKERS`, default 6). OpenRouter retries back off when the provider returns a rate-limit response. Subscription usage and reported OpenRouter charges are tracked separately.
