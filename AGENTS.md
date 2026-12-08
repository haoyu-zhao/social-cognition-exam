# Agent notes

## Model calls use tool calls

Every model request in this project returns its answer through a schema-enforced tool call. Do not ask a model to write JSON in free text and then parse it.

- Target stages: `evaluateEpisode` (`src/wordwolf/evaluation.ts`) calls `record_judgment`, then `choose_action` (`src/wordwolf/toolcall.ts`).
- Reference speakers: `give_clue` (`clueTool`).
- OpenRouter: `callRouterTool` (`src/wordwolf/openrouter.ts`), function calling with `tool_choice: "required"`. The text-returning `callRouter` no longer exists.
- Browser runner: `requestStructured` in `src/core/api.ts` takes the response tool as a required argument; `requestChat` rejects requests without one.
- Subscription clients: `scripts/wordwolf-toolcall-run.ts --backend claude|codex|openrouter [--property]`. Claude Code uses `--json-schema` and Codex App Server uses the turn `outputSchema`. Use `--freeze --release <name>` to publish.
- When a stage fails, retry only that stage. A retried commitment must never sample the judgment again.
- Results published before the tool-call protocol keep their free-text records. Do not rerun them unless asked.
