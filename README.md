# The Second Turing Test: Can Machines Think About Thinking?

**MINDFOLD — A Game of Hidden Beliefs**

[Public research demo](https://haoyu-zhao.github.io/undercover-arena/) · [Protocols and prompts](docs/PROTOCOL.md) · [Dataset](docs/DATASET.md) · [Scoring](docs/SCORING.md) · [Joint estimator](docs/JOINT-METAD.md) · [Executed verification](docs/TEST_REPORT.md)

A static React/TypeScript research website for metacognition, first-order Theory of Mind and second-order Theory of Mind. The principle is **Controlled Information, Autonomous Behaviour**. Human metacognition, offline scripted tutorials, scoring, exports and replay require no backend. Genuine multi-agent interaction uses independently configured LLM APIs; all experimental control and scoring remain in the browser.

## What is implemented

- Fixed Payoff (+10/−20/0) and Variable Payoff (+27/−3, +15/−15, +10/−20, +6/−24, +1/−29; withholding 0). Both lock the initial judgment before revealing numerical payoff. No trial-level feedback, new evidence, confidence question or instructed submission strategy.
- Reusable five-stage React/CSS/SVG protocol demonstration on the homepage, metacognition introduction and Method page. Demonstration choices never become results. [Editable publication SVG](public/figures/metacognition-protocol.svg).
- 600 unique unordered word pairs, 1,121 word forms and 8,400 pair-specific frozen descriptions, exact provenance, licensed source extracts, searchable explorer, automated structural checks and documented AI review. No human validation or empirical difficulty calibration is claimed.
- Standard sampling without replacement, balanced identities, deterministic payoff schedules; separately labelled matched/counterfactual sampling with cluster-aware uncertainty. Configurable trial counts and multiple seeds. Over-capacity requests fail instead of repeating pairs silently.
- Independent A/B/C contexts, actual model-generated messages and autonomous recipient decisions in both ToM protocols. Human A can interact with API partners. Offline scripted tutorials and synthetic/oracle baselines remain separate.
- Standard binary meta-d′ MLE checked against metadpy; proposed joint multi-criterion MLE checked against an independent SciPy optimizer and synthetic parameter recovery. M-ratio is the primary metacognitive metric. Constant policies remain in the dataset with explicit non-estimability reasons.
- Numerical visualisations, actual four-/eight-cell counts, conditional rates, payoff-specific ROC points, fitted criteria, diagnostics and pair-bootstrap intervals. Rewards are never combined with psychological scores.
- Real OpenAI-compatible API configuration, per-role models/keys, temperature/reasoning/token controls, timeout/retries/concurrency, connection testing, batch pause/resume/cancel, invalid-output logs, usage and provider/configured cost reporting.
- Separate protocol leaderboards, published real logs, shareable public replay links, private local IndexedDB runs, JSON/CSV exports and validated import. English/Chinese interface, light default, responsive layout, hash routing and offline cache.

## Run and verify

Node 22 and Python 3.12 are used in validation. The website itself does not require Python.

```sh
npm ci
npm run dev
npm run data:validate
npm run data:generate
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Reference checks:

```sh
python3 -m venv .venv
.venv/bin/pip install -r reference/requirements.txt
.venv/bin/python reference/oracle.py --output reference/golden.json
.venv/bin/python reference/joint_oracle.py
npm test
```

Rebuild the current bank with `python3 scripts/build-bank-v3.py`; the v2 rebuilder remains available for archive verification in a separate output directory. Its release timestamp is fixed; generated JSON and manifests are deterministic. Do not change frozen stimuli in place after an evaluation: create a new dataset version and archive the previous bank. See [DATASET.md](docs/DATASET.md).

## Using real APIs

Open API Settings and enter a compatible base URL, exact model ID and key. The default is `deepseek/deepseek-v4.1-flash-1017` through OpenRouter, with reasoning disabled, temperature 0 and no client output-token cap (provider defaults and hard limits still apply). Provider availability/pricing can change; the verified catalog snapshot is in `evidence/model-catalog.json`. B and C can inherit A's configuration or use independent endpoints and models. No call occurs until the user starts a test. Keys remain in memory and clear on reload; they are omitted/redacted from logs, persistence, exports and URLs.

Direct browser access requires provider CORS support. An optional [restricted local proxy](docs/PROXY.md) is provided. It is unrelated to human gameplay or metric computation. Pause/resume is within the current page session; browser reload clears credentials and does not resume in-flight requests. Completed/cancelled runs persist locally and can be exported; failed-trial retries form a new run.

Five additional uncapped runs investigate prompt/inference settings on v2 and a separate two-family v3 pilot. See [the executed v3 report](docs/V3_RELEASE_REPORT.md) and [the prompt audit](docs/PROMPT_AUDIT.md). These are separate dataset versions, not a pooled ranking.

Four historical published browser API checks contain 100 valid trials each: Fixed Payoff, Variable Payoff, autonomous ToM1 and autonomous ToM2. Their actual messages, model budgets, raw decisions and rewards can be inspected. Historical 12-trial checks remain archived under bank 1.0.0; do not combine them with Phase II.

## Research scope

This is an executable research protocol and numerical implementation, not a validated psychological instrument. Variable payoff, constant payoff range and joint estimation are proposed extensions inspired by SDT; Fleming & Lau (2014) does not validate them. The second-order task uses consequential prediction as a behavioural proxy and may permit lower-order shortcuts. Successful behaviour is not evidence of an internal ToM mechanism.

The reconstructed bank uses pair-specific descriptions and concept graph matching. Its exact vocabulary, description reuse and review statistics are published in `public/data/diagnostics.json`; lexical uniqueness does not establish semantic independence. Historical v2 used 237 word forms and 1,026 distinct description texts and remains byte-for-byte archived. Public stimuli permit inspection and contamination. Chinese translates the interface; formal stimuli/prompts remain English and are not a validated Chinese instrument. Sample sizes and ranking safeguards are configurable engineering heuristics, not power-analysis conclusions. See the protocol and scoring limitations before using results in research.

## Deployment and license

GitHub Pages runs data validation, deterministic regeneration, reference checks, unit tests, production build and desktop/mobile browser tests before publishing. The existing repository and URL are retained. [Deployment details](docs/DEPLOYMENT.md).

Heavy builds, Python fits and Chromium runs were performed on `huawei-uk:~/undercover-arena`; the Mac keeps source and review artifacts, not dependency trees. Code is MIT. Authored data/descriptions are CC0-1.0; imported pair records retain Apache-2.0 or CC-BY-4.0 attribution. See individual provenance and notices instead of treating the mixed bank as entirely CC0.

## Prompt and clue diagnosis

The [behavior-log investigation](docs/PROMPT_AND_CLUE_DIAGNOSIS.md) documents actual paired API comparisons, the clear-rule and disjoint-example prompt, and why improved task accuracy does not by itself identify M-ratio. Main stimuli and scoring remain frozen; development materials and historical prompt versions are explicit.

## Social Cognition Exam · Thinking about Thinking

Thinking about Thinking benchmarks metacognition and theory of mind in large language models. The [Social Cognition Exam homepage](https://haoyu-zhao.github.io/social-cognition-exam/) presents two behavioural experiments in four-player Word Wolf. The previous project address and its published result links remain accessible.
[Method, source versions and pilot results](docs/WORD_WOLF.md) document the
licensed original word-pair import, balanced schedules, elicited sequential
transcripts, access restrictions and reproducible metrics. Historical MINDFOLD
experiments remain available at `#/archive`; existing published result links
continue to identify their original datasets and protocols.

The [nine-model wordwolf v2 revision](docs/WORD_WOLF_V2.md) records the revised roster, complete schedule and owner-operated evaluation.

The [original candidate-identification study](docs/WORD_WOLF_STRATEGIC.md#formal-600-game-candidate-experiment) used the 600-game v2 test schedule and remains available as an archive.

The [balanced Word Wolf release](docs/WORD_WOLF_STRATEGIC.md#balanced-600-game-release) uses 600 new live-generated reference conversations, with 150 undercover assignments per player and 300 positive and 300 negative candidate labels. The homepage Play button draws 10 of its games for keyless practice.

The [association-based clue pilot](docs/WORD_WOLF_ASSOCIATIVE.md) compares two freshly generated communication protocols on 48 matched development games. Both Word Wolf practice entrances and the [formal comparison on the same 600 games](https://haoyu-zhao.github.io/social-cognition-exam/#/wordwolf/candidate?sample=associative-formal) are available on the homepage.

### First-order Theory of Mind

The [First-order ToM protocol](docs/WORD_WOLF_TOM1.md) measures whether a model selectively pays to correct another player’s mistaken judgment. The fixed and variable communication costs use the same archived recipient judgments and independent final responses. The [keyless demo](https://haoyu-zhao.github.io/social-cognition-exam/#/wordwolf/tom1/play), [leaderboard](https://haoyu-zhao.github.io/social-cognition-exam/#/wordwolf/tom1/results), and [trial replay](https://haoyu-zhao.github.io/social-cognition-exam/#/wordwolf/tom1/replay) use the checksummed release.
