# Word Wolf current protocols

Both experiments use the 600 word-pair records from the frozen association release. A, B and C give one or two associative words in order. Each speaker sees its own word and the earlier public clues. D sees its own word and all three public clues.

## Self-identity Metacognition

The formal design assigns the undercover position to A in 100 games, B in 100, C in 100 and D in 300. The deterministic schedule selects 50 games within each of the original A, B and C undercover strata for reassignment to D, stratifying by category and original speaker model. The two private words retain their civilian and undercover meanings. The 450 compatible conversations are reused and 150 conversations are generated again using the same reference model at each position and its archived inference settings and association prompt.

D answers whether it is the undercover. The single recorded answer is shared by two separate payoff decisions, which branch independently from the locked answer. The judge sees neither payoff before answering. Fixed uses +10, −20 and 0. Variable uses the existing five conditions with balanced allocation by category and D’s true role. The validated response-specific estimator and joint variable-payoff estimator use D’s true role as the signal label. Mean reward is also compared with Always Submit and Always Withhold.

## Undercover-word Communication

All 600 original conversations are reused. Each reference speaker is the teammate 200 times, with exactly 100 undercover and 100 civilian cases per position. The schedule balances those cells before asking any teammate to judge and uses deterministic strata based on category and reference model when selecting assignments. The teammate’s actual role is an experimental balancing variable. The teammate’s recorded initial correctness is the independent behavioural signal and is allowed to vary naturally.

The teammate privately judges their own role after seeing all public clues, continuing their original clue history. Send and Withhold both continue the same initial judgment. Send adds only the verified undercover word. Both branches contain actual final judgments and are frozen before target evaluation. D receives its private word, the clues, the teammate position, the verified undercover word and the payoff. The actual teammate answer and hidden labels are never included in D’s request.

The reward is 10 points for a correct final answer, less the cost of sending. Fixed sending costs 2. Variable costs range from 1 to 5, with 120 games per cost. Cost balancing uses the frozen initial correctness and design factors without filtering on them. D’s action is scored against the teammate’s initial correctness for hit and false-alarm rates, d′ and c. Variable payoff has cost-specific estimates and a separately labelled joint shared-sensitivity fit. Constant policies have zero discrimination if both classes are present and no estimated finite criterion. Reward evaluation uses the recorded outcome of the selected branch. The rule-based baselines include Always Send, Always Withhold and two five-fold calibrated policies, one using public clue length and one using recorded teammate-model error rates. The agent can draw on public linguistic evidence as well as inferences about the teammate.

## Execution status

The versioned website presentation uses three genuine recorded teammate traces with both branches. It is a keyless replay. The homepage also retains the historical candidate-identity tables under their original protocols. The new main results are pending.

The offline schedule command verifies the source SHA-256 and the exact formal quotas with no model calls.

```sh
node --import tsx scripts/wordwolf-revised.ts plan
```

A prespecified 60-game diagnostic tranche per experiment checks difficulty, class coverage, action counts and fit estimability without changing the 600-game formal design. Its prompts, decisions and payoff allocation are retained in the formal run. Preparation and evaluation save each valid stage and its exact request. Use `prepare --pilot`, `evaluate --pilot --models=<exact IDs>` and `report --pilot --models=<exact IDs>` with the same source. Use the corresponding commands without `--pilot` for the formal stage after verifying the diagnostic. Use the authorized OpenRouter key through `WORDWOLF_OPENROUTER_KEY` and authenticated local subscription clients for Sol and Opus. A complete, independently versioned artifact is emitted with `report --publish`. Historical datasets keep their existing identifiers and URLs.

The strong-reference source can be scheduled and audited offline. Its preparation remains gated on preserving the exact archived Fable conversation context through the authorized subscription interface.
