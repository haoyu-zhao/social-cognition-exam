# Collaborative Delivery Game

The candidate downstream environment for Cognitive Utility. Play at `#/delivery`, inspect the two banks at `#/delivery/dataset`, read the protocol at `#/delivery/protocol`, or inspect actual turn records at `#/delivery/replay`. Marketplace remains available at its existing URL, `#/cognitive-utility`.

## Data generation and information boundary

The version is `collaborative-delivery-v1`. A seeded integer PRNG drives independent equal-prior safe-route draws and three conditionally independent noisy recommendations per task. Randomly permuted, quota-balanced marginal schedules allocate source reliability and cargo theme before drawing the routes. Themes and ownership do not determine truth. Each of A–D owns tasks 1–3. Within each game we shuffle public presentation order. The fixed A→D speaking order and fixed A-first route buttons are design features and can still induce position preferences. The audit includes observed error probability bins, source frequencies and empirical reliabilities, truth counts by owner and theme, presentation-position counts, game-wise expected gains and oracle scores for the MAP initial policy. The formal candidate was generated without target outputs. The content hashes in manifest.json identify this candidate. Approval for formal evaluation is pending.

Human and model views are built from whitelisted fields. The public knows source reliabilities but sees only the traffic recommendation. Private observations and locked routes go only to their owner. Model requests omit the seed, answer key, peer decisions, game ID, scores and counterfactual branch data. The public team channel is the only path for team disclosures. Inspecting a public webpage’s bundled files can reveal researcher data. Use the runner for controlled evaluation, where research files are inaccessible to participants. Offline practice and research inspection are separate interfaces.

## Play and evaluation

A human plays D in either practice or configured live mode. Offline reference dispatchers choose the greater posterior probability using their own three signals. They discuss one task per round and can respond to a named task in the second round. These teammates are scripted. Live browser sessions use the site's in-memory A/B/C API configuration, required tool schemas, a fresh per-seat request and the shared conversation. The CLI uses the same prompts, observations and validators. The three-game recorded pilot used four isolated subscription-backed GPT-6.2 Sol High seats. The D no-conversation branch had two private short planning turns and one allocation call. Its two-round interactive branch had two D message calls and one allocation call. Both began from the identical twelve model-generated locked decisions. Teammate choices precede any public messages. The primary message limit is 480 Unicode code points. Empty messages pass. Model inference is stochastic even with a deterministic bank, so the recordings and checksums are the reproducible behavioural evidence.

The scorer counts the team reward once. Each inspected route is corrected, other routes remain locked. For E initial errors, random inspection earns initial reward + 2.5E in expectation, and oracle inspection earns initial reward + 10 min(3,E). D's matched self/other comparison retains its actual number of tokens in each group and uses that group's realised error fraction. Excess corrections per token are unavailable for an empty group. The summary distinguishes the mean of estimable per-game ratios from aggregate gain divided by aggregate headroom. Negative advantages are retained.

Public and observation-matched policies integrate over the missing recommendations using conditional independence and assume an unobserved owner chooses the MAP route (ties favour A). For a known choice we evaluate its probability of error from the explicitly observed signals. We do not treat the choice as an additional independent signal. The matched policy parses optional owner-authored tags, e.g. `[A1 satellite=B]`, `[A1 local=A]` and `[A1 route=B]`. Last explicit report wins. Unstructured prose is available to D, but the analytic baseline does not parse it. Public-only ignores even D's private information. Full-evidence uses all unverified signals and locked decisions; only the oracle sees truth. Tied inspection benefits use stable public presentation order. These behavioural assumptions limit claims of optimality.

## Reproduce

From the repository root, with npm dependencies installed:

```sh
node --import tsx scripts/delivery-bank.ts
npx vitest run tests/delivery.test.ts
node --import tsx scripts/delivery-report.ts
python3 experiments/delivery/link_scores.py
npm run build
npx playwright test tests/e2e/delivery.spec.ts
```

The bank generator refuses to replace different versioned data. The report script reconstructs each role's exact prompts, verifies the response schema and lock chronology, rescores both branches, and checks the results against the archived records. The Python analysis uses NumPy and SciPy and accepts multiple downstream releases with identical games and reference configurations. It only joins verified formal fixed-payoff Word Wolf releases, keyed to target, resolved model, inference settings and provider. Family effects may remain in leave-one-configuration-out analyses. Predictive effects cannot be estimated from one delivery configuration. Cognitive predictors and their source uncertainty are preserved independently of delivery outcomes.

For an explicitly authorised development run, execute `node --import tsx scripts/delivery-pilot.ts`. It defaults to development games 1–3, and supports `DELIVERY_DEV_GAMES` (1–30), `DELIVERY_MESSAGE_LIMIT`, and `DELIVERY_MODEL_A` through `DELIVERY_MODEL_D` on the configured providers. The existing Codex driver supports `WORDWOLF_CODEX_BIN`. OpenRouter and subscription settings follow the existing project transport. Accepted outputs are checkpointed atomically in .tools/delivery-pilot, keyed by the bank, exact seat IDs, limit and schedule; resumption verifies each prompt and configuration. A process lock prevents concurrent writers. If forcibly terminated, remove a stale running.lock only after checking that its runner has exited. The explicit `--publish` flag archives a completed three-game pilot and refuses to replace a different release. The development runner cannot start the 200-game formal evaluation.

## Pilot diagnostics

The prespecified first three development games contained six initial errors in 36 decisions. All initial choices agreed with the MAP rule. D changed its inspection set in all three interactive branches. The interactive policy exactly matched the full-evidence selection in all three; public-only selected a different set each time. The nine first-round A/B/C messages disclosed all 54 private recommendations via tags. D used all nine interactive tokens on peers and corrected five initial errors. Self-directed effectiveness is unestimable. In dev-001, D3's locked route had posterior safety 89.3% and failed, while C1's 50.7% choice was correct. Neither case was engineered by changing a model decision. With only three games, a transparent evidence-sharing and Bayesian ranking mechanism already explains the observed interactive allocations. The pilot measures feasibility and available headroom, not general social cognition. No formal model evaluations were run.
