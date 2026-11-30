# Current Codex model and execution guide

Use this reference to recommend a model and reasoning effort for the implementing agent. Base the choice on the task, current OpenAI guidance, the models actually available in the active Codex runtime, and the local cost policy below. Do not assume that API availability guarantees availability in every Codex plan, client, workspace, or rollout.

## Local cost policy

Do not recommend or select any Astra model in generated prompts. Astra is intentionally excluded because its usage cost is too high for this workflow. Use the best available non-Astra model instead. A later user request may override this policy only when it explicitly asks to use Astra despite the additional cost.

## Current general-purpose models

OpenAI currently recommends these model families for ChatGPT Work and Codex:

| Model | Model ID | Documented role | Recommend for |
| --- | --- | --- | --- |
| GPT-6.2 Sol | `gpt-6.2-sol` | Efficient everyday work | Default for most repository implementation, bug fixes, feature work, document drafting, and multistep workflows |
| GPT-6.1 Terra | `gpt-6.1-terra` | Visual reasoning and computer use | Tasks centered on screenshots, charts, browser or desktop navigation, precise computer use, or focused fixes grounded in visual evidence |
| GPT-6 Luna | `gpt-6-luna` | Frequent, bounded tasks | Small edits, field extraction, routine triage, simple repeatable automations, and other clear high-volume work |

For most Codex tasks, start with `gpt-6.2-sol`. Increase its reasoning effort when complexity or required output quality warrants more work. Prefer `gpt-6-luna` for small repeatable work and `gpt-6.1-terra` when visual reasoning or computer use is central. The implementing chat may choose another non-Astra model exposed by the active runtime when current OpenAI documentation identifies it as a better fit.

Availability, tools, reasoning settings, and usage limits vary by product and model version. Before recommending an exact ID:

1. Use the current runtime model catalog when it is supplied by Codex.
2. Choose the best available model whose documented role matches the task.
3. Never recommend a model that the current runtime marks unavailable or unsupported.
4. When availability is unknown, use the documented default and tell the implementing agent to confirm it is selectable.

Do not use a larger version number as a proxy for token usage or cost. Model choice, input size, output size, reasoning effort, tool calls, and iteration count all affect usage. Select the lightest model and effort likely to meet the task's quality bar.

## Reasoning effort

The current OpenAI model catalog documents these API reasoning efforts for the locally allowed models:

- `gpt-6.2-sol`: `low`, `medium`, `high`, `xhigh`, and `max`.
- `gpt-6.1-terra` and `gpt-6-luna`: `none`, `low`, `medium`, `high`, `xhigh`, and `max`.

Codex may expose a different subset or additional runtime-specific settings. Recommend only an effort supported by the selected model in the active runtime.

| Effort | Recommend for |
| --- | --- |
| `none` | Purely mechanical or latency-critical work when the selected model and runtime support it |
| `low` | Clear, bounded edits, extraction, routine triage, and straightforward execution |
| `medium` | Default for ordinary implementation, debugging, feature work, and tasks needing balanced judgment |
| `high` | Difficult debugging, architecture, security-sensitive work, or complex planning |
| `xhigh` | Open-ended, deeply investigative, or multistep work that must weigh tradeoffs and revise its approach |
| `max` | Exceptional quality-first tasks where the expected benefit justifies the highest latency and token use |

Start at the lowest effort likely to satisfy the request. Increase effort for complexity, ambiguity, risk, or evaluation evidence—not merely because a stronger setting exists.

## Codex execution modes

These are workflow controls, not model IDs or API reasoning parameters.

- **Default Mode:** Use for small, self-contained work that can be completed safely in one focused pass.
- **Plan Mode:** Use for bounded work with multiple dependent steps, affected layers, meaningful tradeoffs, or material risk that benefits from reviewing the approach before implementation.
- **Goal Mode:** Use for a sustained outcome likely to require several iterations or turns while preserving a stable completion objective.
- Do not recommend Plan Mode and Goal Mode together. Use Plan Mode for deciding a risky approach; use Goal Mode when the accepted outcome needs sustained follow-through.

## Selection defaults for generated prompts

- Small, clear, repeatable task: `gpt-6-luna` with `low`, Default Mode.
- Visual or computer-use task: `gpt-6.1-terra` with `medium`, using the mode warranted by scope.
- Typical repository task: `gpt-6.2-sol` with `medium`, Default Mode; use Plan Mode when dependencies, tradeoffs, or risk are meaningful.
- Complex, ambiguous, or quality-critical task: `gpt-6.2-sol` with `high`, Plan Mode.
- Planning and reviewing a feature: `gpt-6.2-sol` with `high`, Plan Mode for planning and Default Mode for the review pass.
- Long-running, multi-iteration objective: `gpt-6.2-sol` with `high`, Goal Mode; use `xhigh` only when the task clearly justifies the extra usage.

Treat these as starting points. The implementing chat must make the final selection from the non-Astra models in the active Codex model catalog using the task's modality, complexity, quality requirements, latency, cost sensitivity, and documented model strengths.

## Sources

Verified November 30, 2026 from official OpenAI documentation:

- [OpenAI model selection](https://developers.openai.com/api/docs/guides/model-selection)
- [OpenAI model catalog](https://developers.openai.com/api/docs/models)
- [OpenAI API changelog](https://developers.openai.com/api/docs/changelog)
- [OpenAI Codex model catalog behavior](https://github.com/openai/codex/blob/main/codex-rs/models-manager/src/manager.rs)
