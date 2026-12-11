# Thinking about Thinking

Formal evaluation snapshot, 2026-12-11T16:23:52+00:00.

Completed Hanabi games: 120/120. Smoke tests are excluded.

- DeepSeek V4.1 Flash 1017 achieved 78.8% initial accuracy in 600 games, with task d′ 1.606, meta-d′ 1.690 and M-ratio 1.052. It submitted 91.3% of judgments. The supplementary table gives fit status and uncertainty.
- DeepSeek V4.1 Flash 1017 had fixed-cost ToM d′ 0.679 and criterion -0.910.
- Hy4 Flash achieved 81.2% initial accuracy in 600 games, with task d′ 1.782, meta-d′ 2.579 and M-ratio 1.448. It submitted 91.8% of judgments. The supplementary table gives fit status and uncertainty.
- Hy4 Flash had fixed-cost ToM d′ 0.443 and criterion -1.003.
- GPT-6.2 Sol achieved 86.0% initial accuracy in 600 games, with task d′ 2.296, meta-d′ 2.812 and M-ratio 1.225. It submitted 89.3% of judgments. The supplementary table gives fit status and uncertainty.
- GPT-6.2 Sol had fixed-cost ToM d′ 1.221 and criterion 0.225.

Primary model-level correlations:

- fixed_task: n = 3, rho = 0.500, Holm-adjusted p = 1.000.
- fixed_m: n = 3, rho = 1.000, Holm-adjusted p = 1.000.
- fixed_tom: n = 3, rho = -0.500, Holm-adjusted p = 1.000.

The supplement reports exact included configurations, partial and leave-family-out analyses. Missing measurements and non-estimable fits remain blank. The number of model configurations limits precision. Homogeneous self-play also involves memory, game strategy and general reasoning. Observational associations cannot establish causation.
