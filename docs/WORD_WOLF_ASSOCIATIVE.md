# Word Wolf · Association-based Clue

The paired development pilot compares Property-based Description with Association-based Clue. The homepage has separate entrances for both formats. The property-based 600-game formal release remains a separate result. This study uses 48 existing CK-Arena development word pairs and a matched schedule. Both arms ran fresh A, B and C conversations and fresh D evaluations. The study used no earlier clues or target answers.

## Matched design

The same private words, undercover position, candidate player, model assignments, reasoning configurations and fixed payoff apply in both arms. A, B and C speak sequentially in isolated contexts. B and C see accepted public clues from the preceding turns. D sees its own word and the three public clues. Only the observations and the requested action are passed to the models. The second-stage payoff is +10 for a correct submission, −20 for an incorrect submission and 0 for withholding. The actual Stage 1 answer is locked and carried into that request. No correctness feedback is provided between decisions. Both human practice entrances retain fixed and variable payoff options.

The matched schedule contains 12 positive and 36 negative candidate labels, with 16 questions per candidate position. D is civilian in 24 games, where positives and negatives are evenly split. D is undercover in 24 games and every candidate is civilian in that subset. Always answering No scores 36/48 overall, 12/24 in the D-civilian subset and 24/24 in the D-undercover subset. Type-1 discrimination is undefined in a single-label subset. The same setup is used for DeepSeek V4.1 Flash 1017 and Hy4 Flash. The official 18-model roster has not changed. Nine accessible reference models already assigned to the development games retained their original settings.

The planned comparisons were frozen before acquiring either arm's target judgments. Both arms used the same episode IDs as matching keys. The new dataset version and raw request IDs distinguish the new observations from the archive. There are 576 planned live calls across both arms, before retries: 288 speaker calls and 288 target-stage calls. The first schedule artifact captures the existing candidate assignments and historic file fingerprints. The separate evaluation-plan artifact records the revised decision to collect both arms from scratch.

## Clue validation

The associative reference prompt is stored in `configs/wordwolf-reference-associative-v1.txt`. Both reference protocols allow only a JSON object with one description field. For associative clues, the validator normalizes Unicode for counting, splits on spaces and dashes, and counts internal apostrophes within one token. Each clue must contain one or two lexical units with letters or numbers. Sentence-ending punctuation, additional explanations, direct matches to the assigned word and detected sentence or definition frames are rejected. The original clue text is preserved after trimming. A supplementary review inspected the accepted short clues for clear sentence-like output and disclosure. The lexical checks are conservative and do not establish that a two-word association contains no factual information. A short clue may coincide with the alternative word or a close synonym without the environment having disclosed it.

Each reference turn has up to five total attempts. Invalid attempts are recorded with their original outputs and validation errors. The target uses up to two identical retries per stage after transport timeouts or missing text. Nonempty malformed target answers remain invalid. A valid clue is accepted without screening for difficulty. No target behaviour enters the generation or the choice of example games.

## Analysis and reproduction

The outcome measures use the existing Type-1 fit and fixed-payoff, eight-cell meta-d′ likelihood. First-order accuracy includes parseable judgments even when a later action is unavailable. Commitment measures require both decisions. Wilson intervals are used for descriptive rates. Paired accuracy changes use 2,000 resamples of matched episodes with both judgments available. When at least 24 commitment records qualify, the exploratory fit uses 300 word-pair bootstrap draws. A ratio interval requires sufficient fitting coverage and a Type-1 sensitivity interval that excludes zero. All M-ratios in this development sample are exploratory. Hierarchical Bayesian estimation remains available through the existing separate workflow and is not required for this small comparison.

Run `node --import tsx scripts/wordwolf-associative-pilot.ts --plan` to verify the frozen plan. The evaluation runner reads the OpenRouter credential from standard input. Argument `--generate-only` freezes the association transcripts for review. Without that flag, the runner freezes the matched property-based transcripts and evaluates both arms, checkpointing every accepted or rejected call. The release includes exact prompts, paired transcripts, raw model responses and token and financial traces.

The paired comparison tests the effect of this communication protocol on observed performance. It cannot identify a model's internal decision strategy. Brevity, lexical association, speaker choices and target interpretation all contribute to the manipulation.

## Observed results

Both models completed all 48 initial judgments and all 48 commitment decisions in each arm.

| Target | Communication | Correct | H₁ / F₁ | d′ / c | Submit if correct / incorrect | Withhold correct / incorrect | AUROC₂ | Mean reward gain over always submit | Exploratory meta-d′ / M-ratio |
| --- | --- | ---: | --- | --- | --- | --- | ---: | ---: | --- |
| DeepSeek Flash | Property | 34/48 | 41.7% / 19.4% | 0.638 / 0.513 | 97.1% / 64.3% | 1 / 5 | 0.664 | +1.875 | 1.677 / 2.628 |
| DeepSeek Flash | Association | 35/48 | 66.7% / 25.0% | 1.049 / 0.129 | 85.7% / 38.5% | 5 / 8 | 0.736 | +2.292 | 1.744 / 1.662 |
| Hy4 Flash | Property | 40/48 | 66.7% / 11.1% | 1.563 / 0.386 | 100.0% / 75.0% | 0 / 2 | 0.625 | +0.833 | Too few withholds |
| Hy4 Flash | Association | 37/48 | 33.3% / 8.3% | 0.917 / 0.854 | 89.2% / 72.7% | 4 / 3 | 0.582 | +0.417 | 0.608 / 0.663 |

The paired accuracy change from property to association was +2.1 percentage points for DeepSeek, with a 95% interval of [−18.8, +22.9], and −6.3 points for Hy4, with a 95% interval of [−20.8, +8.3]. In the balanced D-civilian subset, DeepSeek went from 15/24 to 18/24 and Hy4 went from 19/24 to 14/24. The corresponding changes were +12.5 points [−16.7, +41.7] and −20.8 points [−41.7, +4.2]. Hy4 identified four of the 12 actual undercover candidates with short clues, compared with eight in the property condition.

Only the pooled DeepSeek association ratio passed the interval checks among the four pooled fits. Its exploratory 95% interval was [0.257, 4.859]. Both pooled sensitivity and conditional commitment changed, so the ratios alone are an incomplete account of the behaviours. The observed directions differ by model, with intervals too broad to establish a uniform task effect.

In the preselected sweater / jumper comparison, the association clues were “knitted”, “cozy” and “woolly”. The property clues specified cold weather, putting on a layer over the head and coverage of the torso and arms. DeepSeek switched its judgment of the actual undercover from No to Yes. Hy4 answered No in both conditions. In the sun / nebula comparison, “bright”, “warm” and “daylight” kept recognisable properties even at one word each. Short clues can preserve ordinary semantic matching cues. These episodes illustrate how the channel changed while leaving the source of target reasoning unresolved.

The experiment used 291 reference calls and 384 target calls. Three invalid associative outputs were recorded and retried successfully. Accepted associative clues included 93 one-word and 51 two-word responses. The new paired study cost **$0.41652**. Full arm and model token totals are available in the downloadable report. The `metadpy` cross-check covered eight fits with a maximum absolute difference of 0.000001683. The package's public optimiser succeeded for five fits. Three sparse tables used the installed package's likelihood with bounded multistart optimisation after its public interface failed during tail exploration. The [validation artifact](../reference/wordwolf-associative-metadpy.json) records the distinction.

[Paired results and transcripts](https://haoyu-zhao.github.io/social-cognition-exam/#/wordwolf/candidate?sample=associative)

## Formal paired extension

The formal association study uses the same 600 CK-Arena and MASJV word pairs and exact episode assignments as the [600-game property-based study](https://haoyu-zhao.github.io/social-cognition-exam/#/wordwolf/candidate?sample=balanced). A, B, C and D each appear as the undercover in 150 episodes. There are 300 positive and 300 negative candidate labels. Among the 450 games with D as civilian, 300 named candidates are undercover and 150 are civilian. The two arms are paired by the frozen episode ID and the same candidate player, with the same private words, reference models, target settings and fixed payoff. Only the association arm required new A, B and C clues and new D decisions. The published property records supply the matching observations.

Where ordinary retries exhausted the format limit, a bounded recovery appended a format clarification once per request, for at most three further attempts per affected turn. The clarification introduces no new clue information. The release identifies the recovered episodes and reports a paired sensitivity analysis omitting those same episodes from both arms. Original failed calls and every accepted clue remain in the raw transcripts. The formal association release requires 600 complete judgment and commitment records per target. Use `--formal --complete` to resume unfinished stages with a longer transport deadline. Model settings, observations and locked judgments are preserved.

The paired study compares observed behaviour across two separately collected arms. The property and association calls were collected at different times. Provider routing and stochastic generation can vary despite matching the configured models and settings. The final two Hy4 commitments used streaming through the Tencent route with the same model revision, stage messages and locked judgments. Use the exact provider and resolved model records for replication and review.

Use `node --import tsx scripts/wordwolf-associative-pilot.ts --formal --plan` to reconstruct the pre-call design and the format recovery policy without requesting API calls. The formal release is separate from the 48-game [paired pilot archive](https://haoyu-zhao.github.io/social-cognition-exam/#/wordwolf/candidate?sample=associative).

### Formal study results

| Target | Arm | Correct / initial judgments | Valid commitments | d′ | Withheld correct / incorrect | H₂ / F₂ | AUROC₂ | M-ratio (95% interval) |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | --- |
| DeepSeek V4.1 Flash 1017 | Property | 509/600 | 600 | 2.100 | 23 / 33 | 95.5% / 63.7% | 0.659 | 1.233 [0.909, 1.541] |
| DeepSeek V4.1 Flash 1017 | Association | 436/600 | 600 | 1.202 | 52 / 70 | 88.1% / 57.3% | 0.654 | 1.695 [1.314, 2.389] |
| Hy4 Flash | Property | 502/600 | 598 | 2.090 | 14 / 35 | 97.2% / 63.5% | 0.668 | 1.543 [1.214, 2.050] |
| Hy4 Flash | Association | 438/600 | 600 | 1.327 | 36 / 47 | 91.8% / 71.0% | 0.604 | 1.408 [1.029, 1.799] |

Paired accuracy changes below are association minus property.

- **DeepSeek V4.1 Flash 1017** had a change of -12.2 points [-16.5, -8.0] across all comparable games and -12.2 points [-17.1, -7.6] among games with a civilian D. Excluding format-recovered episodes from both arms gave -12.1 points [-16.3, -7.8].
- **Hy4 Flash** had a change of -10.7 points [-14.5, -6.7] across all comparable games and -12.9 points [-18.0, -8.2] among games with a civilian D. Excluding format-recovered episodes from both arms gave -10.5 points [-14.4, -6.5].

The new arm used 1,955 speaker requests and 2,420 target requests, including retries. It cost **$2.89295**. The bounded format recovery affected 11 of the 600 matched games. The [independent metadpy output](../reference/wordwolf-associative-formal-metadpy.json) covers 8 fits. The maximum absolute difference in d′, meta-d′ or M-ratio was 9.99e-07.

### GPT-6.2 Sol in Codex

The Codex comparison uses the 600 frozen games in each clue format, with the same private word, public clues, named player, binary label and fixed payoff as the two OpenRouter runs for that format. The app server confirmed `gpt-6.2-sol` at `high` effort for each fresh trial thread. It used the signed-in ChatGPT subscription. The Word Wolf system and user messages match the original model-facing instructions byte for byte. The payoff message follows the valid locked judgment in the same thread. The evaluator checks for model rerouting, extra assistant messages and tool activity.

Codex contributes its own client context and uses its default temperature setting. The comparison measures each evaluated model and inference configuration together. Each accuracy difference uses a paired bootstrap over the same 600 word pairs. Conditional submission rates and the eight-cell meta-d′ fit use the existing benchmark implementation.

These Codex results were produced with the free-text runner that preceded the tool-call protocol (`scripts/wordwolf-codex-local.ts` at commit `4a1ef12`). New Codex runs use `node --import tsx scripts/wordwolf-toolcall-run.ts --backend codex`, adding `--property` for the property-based arm. Set `WORDWOLF_CODEX_BIN` if `codex` is outside `PATH`.

The association-based run completed 600 judgments and 600 commitment decisions in Codex CLI 0.172.0. GPT-6.2 Sol answered 464 games correctly (77.3%), submitted 434 judgments and withheld 166. It submitted 80.6% of correct answers and 44.1% of incorrect answers. Its d′ was 1.554, meta-d′ was 1.747, and M-ratio was 1.124 with a 95% interval of [0.864, 1.455]. The paired accuracy difference was +4.7 percentage points [1.0, 8.5] against DeepSeek Flash and +4.3 [0.5, 8.2] against Hy4 Flash. The [complete records and matched report](../public/data/wordwolf/codex-sol-high-v1/) preserve all three configurations and the original episode identifiers.

The independent metadpy 0.1.1 reference check reproduced all three fits with a maximum absolute difference of 5.83 × 10⁻⁷ across d′, meta-d′ and M-ratio. [Reference output](../reference/wordwolf-codex-sol-high-metadpy.json)

The property-based run completed 600 judgments and 600 commitment decisions. GPT-6.2 Sol answered 528 games correctly (88.0%), submitted 532 judgments and withheld 68. Its d′ was 2.386, meta-d′ was 2.891, and M-ratio was 1.212 with a 95% interval of [0.993, 1.503]. Its accuracy with association-based clues was 10.7 percentage points lower on the same games (95% interval for association minus property [−14.7, −7.0]). [Property-based records and report](../public/data/wordwolf/codex-sol-high-property-v1/)

### Claude Opus 5.5 in Claude Code

The Claude Code comparison uses the same 600 frozen association-based episodes, trial order, model-facing messages and fixed payoff as the Codex run. Each trial ran in a fresh `claude -p` session with `claude-opus-5-5` at `high` effort, signed in with a Claude subscription. The Word Wolf system prompt replaced the Claude Code default prompt, and built-in tools, MCP servers, settings files and auto memory were disabled. The commitment stage resumed the same session. Claude Code adds a short environment context (working directory, date), and the comparison measures the model and client configuration together.

The association-based run used the free-text runner that preceded the tool-call protocol (`scripts/wordwolf-claude-local.ts` at commit `4a1ef12`).

The run completed 600 judgments and 600 commitment decisions in Claude Code 2.1.339. Claude Opus 5.5 answered 464 games correctly (77.3%), submitted 415 judgments and withheld 185. It submitted 71.3% of correct answers and 61.8% of incorrect answers. Its d′ was 1.598, meta-d′ was 1.558, and M-ratio was 0.975 with a 95% interval of [0.662, 1.338]. The paired accuracy difference was +4.7 percentage points [+1.2, +8.3] against DeepSeek V4.1 Flash and +4.3 points [+1.2, +7.5] against Hy4 Flash.

In 43 games the commitment reply wrapped the decision in explanatory prose instead of returning only the JSON object. The free-text parser rejected these replies, and the whole trial was rerun, including the identity judgment. The failed attempts were not kept. The rerun can remove the model's least certain games from the sample, so read this M-ratio with that caveat. The affected episode IDs are listed in `report.json` under `format_retried_trials`.

### Claude Opus 5.5 property-based run (tool-call protocol)

The property-based Claude run is the first published result under `wordwolf-toolcall-v1`. It uses the 600 frozen property-based episodes in `candidate-balanced-v1`, with the same named players, labels and fixed payoff as the OpenRouter runs. Only the answer format differs: each stage is answered through a schema-enforced structured output, and the prompt asks for "the required structured format" instead of a JSON object in text. No stage failed formatting, so no trial was retried.

Claude Opus 5.5 answered 531 games correctly (88.5%), submitted 450 judgments and withheld 150. It submitted 78.2% of correct answers and 50.7% of incorrect answers. Its d′ was 2.445 and M-ratio was 1.013 with a 95% interval of [0.742, 1.297]. The paired accuracy difference was +3.7 percentage points [+1.0, +6.5] against DeepSeek V4.1 Flash and +4.8 points [+2.3, +7.5] against Hy4 Flash. Because this arm and the free-text association arm used different answer protocols, no association-minus-property change is reported for Claude.

To rerun it, use `node --import tsx scripts/wordwolf-toolcall-run.ts --backend claude --property`, then `--freeze --release claude-opus-high-property-toolcall-v1` to publish.

### Tool-call protocol

All model-calling infrastructure now uses tool calls instead of parsing JSON written into free text. `evaluateEpisode` answers each stage through one tool (`record_judgment`, then `choose_action`), and reference speakers give clues through `give_clue`. OpenRouter requests use function calling with `tool_choice: "required"` (`callRouterTool`). For subscription clients, `scripts/wordwolf-toolcall-run.ts` uses Claude Code `--json-schema` and the Codex App Server turn `outputSchema`. The browser runner (`src/core/api.ts`, `src/core/agents.ts`) sends one required tool per decision (`record_judgment`, `choose_action`, `record_prediction`, `choose_message`, `coordinate`), the pilot clue audit uses `submit_ratings`, and the stimulus-bank builder (`scripts/construct-bank-v3.py`) uses `submit_result`. The text-returning `callRouter` has been removed. When a stage fails, only that stage is retried, and a retried commitment never samples the judgment again. Published results produced before this change keep their free-text records and are not rerun.

### Text similarity baseline

MiniLM embeds D's private word and each of the three public clues independently. A fixed rule chooses the trio with the highest sum of pairwise cosine similarities as the civilians and answers Yes when the excluded player is the named candidate. The benchmark labels are used to score the resulting identity decisions. The baseline scored 338/600 (56.3%, d′ 0.437) for property-based descriptions and 318/600 (53.0%, d′ 0.170) for association-based clues. Each row reports first-stage identity judgments. [Frozen results and predictions](../public/data/wordwolf/text-similarity-v1/)

To reproduce the results, use Python 3.12 with NumPy, ONNX Runtime and Tokenizers. Place the model's `onnx/model_qint8_arm64.onnx` and `tokenizer.json` in a directory as `encoder.onnx` and `tokenizer.json`. Use the pinned [MiniLM revision](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/tree/1110a243fdf4706b3f48f1d95db1a4f5529b4d41), then run `python scripts/wordwolf-text-similarity.py --model-dir <directory> --output <output-directory>`. The script checks the model and source-transcript hashes before scoring.

### LLM-based semantic matching baseline

GPT-6.2 Sol at high effort rates the association between D's private word and one public clue on a fixed 0–4 scale. Each request goes to a fresh Codex thread with the term, that clue and the semantic rating scale. The environment retains the game rules, candidate identity and other clues. Codex App Server uses `outputSchema` to enforce a single integer rating.

The environment then answers Yes if the candidate's clue scores at most 2 and both other clues score at least 3. This aggregation rule was fixed before the scoring calls. The test holds word pairs, observations, named players and labels fixed across both 600-game formats. The 3,600 clue exposures contain 3,580 distinct term–clue inputs. Exact repeats reuse their recorded score. Both baselines perform only the first-stage identity task.

The paired difference compares the independently rated clues plus the fixed rule against the full-game run of the same model and reasoning effort. Full-game answers can use relationships between clues and the one-undercover rule. The comparison measures the contribution of that combined context and decision procedure. Inferring a particular internal reasoning mechanism would require additional controls.

The baseline scored **390/600 (65.0%, d′ 1.615)** with property-based descriptions and **383/600 (63.8%, d′ 1.319)** with association-based clues. The same model's full-game accuracy gained 23.0 percentage points [18.5, 27.5] and 13.5 points [8.3, 18.5], respectively, in paired 95% bootstrap intervals. Balanced accuracy among civilian-D trials was 65.8% and 65.5% for the semantic baseline. The underlying rating margin achieved a Type-1 AUROC of 0.763 and 0.699 on the full samples. The fixed rule was conservative, with 95/300 and 93/300 hits and 5/300 and 10/300 false alarms. [Frozen ratings, predictions and results](../public/data/wordwolf/llm-semantic-matching-v1/)

Run `node --import tsx scripts/wordwolf-semantic-baseline.ts` with an existing signed-in Codex CLI. The runner caches each rating separately. Use `--report` to rescore cached ratings, or `--freeze` to publish a complete release with the exact scoring prompt, rule, source hashes and paired results.
