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
