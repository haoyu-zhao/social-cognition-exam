# Natural-language delivery development study

The two-driver orientation at `#/delivery` has four deliveries, one inspection and scripted radio replies. The full natural-language game at `#/delivery/field` has four drivers, twelve trips, three inspections and two radio rounds. It supports offline or configured live teammates. In each game the visitor plays D. All initial routes lock before the radio opens. Inspections automatically correct only selected trips. The score is ten points per completed trip, counted once for the team. English and Chinese views describe the same physical observations. Free-text recordings retain the speakers’ original English.

## World and evidence

Each trip goes to a different local road network, with a ford and an underpass. The vehicle type, weather trend and maintenance activity are sampled independently. The ford has three depth levels (tyre, hub, above hub). The underpass has three clearance levels (full, low beam, obstructed). A low van can ford tyre depth and pass a low beam. The high-clearance truck can ford hub depth and requires full overhead clearance. Feasibility follows from comparing the vehicle and the road. Both traits matter even when the two drivers receive identical texts.

The two dawn states have independent uniform priors over their three levels. Each state remains at its starting level with mass 0.53, moves one step with the reported local trend with mass 0.40, or one step against it with mass 0.07. Endpoints absorb excess moves. Flood runoff and installing supports worsen depth and clearance respectively. Sampling conditions these dawn and dispatch state pairs on exactly one feasible route for the vehicle entering service.

The public survey describes the dawn obstruction level with probability 0.81 of observing its actual level. The private camera describes the water level at dawn or at dispatch with fidelity 0.83. Incorrect three-level readings choose uniformly between the other levels. A private courier describes whether a specified tall truck or low van got through the underpass at the reported time, with binary fidelity 0.88. The courier’s vehicle, the two timestamps and observation noise are sampled independently, given the states. The templates name the actual time, vehicle, and observational content. Reports can conflict. Rates, hidden states and posterior probabilities are only accessible in researcher records. The GitHub Pages client is a demonstration, with inspectable static assets. Scientific model calls receive only the projected player view and use isolated contexts.

The exact observer marginalises over the two dawn and two dispatch states under the conditioned generative model. Public-difficulty and full-evidence policies rank the error risk of their own most probable choice. They assume drivers follow those choices, without reading any actual hidden locks. For an inspection tie the trip ID breaks ties. Development seed 7193841 yields 12 twelve-trip games. The separate tutorial seed 73142 yields four trips. No formal natural-language bank has been generated.

## Paired pilot

The first two development games were specified in the runner before the model was called. Four isolated GPT-6.2 Sol High seats use the Codex subscription via the existing schema-enforced transport. Each game has four independent route decisions, one independent public-only D route probe, a no-radio allocation, a peer-report-file allocation, eight public messages, and a final radio allocation. Each allocation condition starts from the same four actual initial decisions. The independent probe never changes those locks or appears in the subsequent requests. The report-file condition contains the verbatim private evidence of A/B/C without their choices or explanations. All conditions have one binding allocation call. Radio play additionally gives D two utterances and may disclose a different amount of evidence. Sampling variability, extra processing and evidence differences all limit a social-cognitive interpretation.

Both games began at 110/120. D alone earned 110 in both. D reading the complete reports earned 120 and 110. D on the radio earned 120 in both. In field-01, the radio and report-only choices differed only in order. In field-02, D inspected its own D2 after discussing its conflicting late observations. The evidence-only analytic policy achieved 120 twice. Overall, 23 of 24 model choices agreed with full-evidence MAP. D changed two of six route decisions between the public-only and private-report calls. Full-evidence predicted error was below 10% for 119 of the 144 generated trips. These games validate information flow and objective scoring. They leave little headroom and cannot distinguish a specific benefit of understanding teammates from interpreting and exchanging road information. Independent model configurations and replicated conditions would be needed to test predictive validity.

## Reproduce

From the repository root:

```sh
node --import tsx scripts/field-development.ts
node --import tsx scripts/field-validation.ts
npx vitest run tests/delivery-field.test.ts
npm run build
npx playwright test tests/e2e/delivery-field.spec.ts
```

The bank and validation scripts reproduce the published files and refuse to replace changed contents. The validation replays the schedule, reconstructs exact requests, checks individual response schemas and computes all scores offline. The pilot runner is development-only and uses the existing isolated subscription transport with `WORDWOLF_CODEX_BIN`. It caches each accepted schema-validated response by the hash of its model and request. All 32 actual calls, visible observations, actions, latencies and usage receipts are in `public/data/delivery-field-dev-v1/recordings.json`. In the scripted walkthrough, D1 follows its dawn bulletin for the initial lock. Reassessing that lock with the later camera observation directs the inspection to D1. This illustrates a correction without altering any genuine recording. The visual replay shows the selected driver’s private observations, its locked choices, successive public messages, D’s allocation, then ground truth and the outcome. Raw requests are accessible through the optional inspector. The numerical protocol, its data, its pilot and its baselines are preserved separately.
