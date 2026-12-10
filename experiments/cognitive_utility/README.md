# Practical validation — Cognitive Utility

Open the homepage and choose **Development alternative · Marketplace negotiation** to open the multi-turn negotiation replay from NegotiationArena. The opening offer is visible on entry. Step through the counteroffer and the seller’s decision. The three single-offer controls are grouped below the main task. The static site works without a key. The practice game uses a scripted buyer, a projector costing 40, buyer valuation 85 and budget 80. Its two-question conversation is a teaching example. The replay tab shows actual autonomous decisions. All three controlled recordings use the same frozen projector scenario. The sellers differ across examples. They illustrate information flow and settlement and cannot establish a performance difference.

## Environment

The seller and buyer receive separate role-specific views. Direct pricing, the frozen purchasing report and the two-exchange conversation share a single terminal offer and an autonomous purchase decision. The report uses a coarse, noisy demand signal and a purchasing requirement. The buyer can voluntarily disclose its information in dialogue. Reading a report and conducting two exchanges involve different amounts of language and inference. Private economic values enter scoring only after the purchase decision. Communication costs zero in the primary design. The seller earns price less cost on a sale, the buyer earns valuation less price, and each earns zero on a failed sale. A separately identified costly run charges the seller per message even if no sale occurs.

The original arm imports BuySellGame, its prompts, public-message formatter, termination and inventory-delta scorer from [the paper branch](https://github.com/vinid/NegotiationArena/tree/d35a7a3aa0d94c2d49f1d6ac13c5f931851abf12). Each episode repeats the paper's X setup, with cost 40, valuation 60, buyer funds 100, seller first, four proposals per participant instructed, and ten alternating turns. The adapter translates structured actions to the engine’s tagged wire format. It omits private reasoning fields. A first-turn rejection for which the paper engine emits no score remains unscored in this arm. The original setup has its own market parameters and is excluded from matched gains.

## Offline verification

From the repository root, run the following. Python 3.10+ and the existing npm dependencies are required. Set NEGOTIATION_ARENA to a checkout of the pinned revision with its Python dependencies importable to include the upstream conformance test.

```sh
python3 experiments/cognitive_utility/run.py plan
python3 -m unittest discover -s experiments/cognitive_utility
npm run build
npx playwright test tests/e2e/cognitive-utility.spec.ts
```

The 30-scenario pilot seed is cognitive-utility-v1/pilot. The scenario bank and standardised reports are generated before calls. The runner stores the pinned bank, role-specific prompts, accepted actions, errors, observed usage and settlements in .tools/cognitive-utility-v1. The run command requires explicit invocation and never starts from the website or CI. It uses a single SQLite writer, caches successful stages, checks cached inputs, and separates invalid responses, transport failures and genuine rejected trades. OpenRouter uses WORDWOLF_OPENROUTER_KEY. The GPT and Claude participants use the authenticated CLI subscription clients. The fixed buyer is qwen/qwen3-next-80b-a3b-instruct. The four pilot sellers and allowed conditions are defined in protocol.py. run.py report reads the checkpoint database without making model calls.

The website contains four completed examples exported with export_demo.py. The exporter checks every accepted action against its receipt and recomputes both payoffs before writing the walkthrough. The paper scoring conformance test uses an actual counteroffer. Formal evaluation and the formal scenario freeze await pilot review. The public examples carry no model ranking or cognitive correlation.
