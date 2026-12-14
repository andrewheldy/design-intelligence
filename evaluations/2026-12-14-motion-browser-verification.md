# Evaluation: reusable motion browser checks + Skydive-assisted review

**Date:** 2026-12-14 · **Evaluator:** ChatGPT · **Status:** experimental implementation, pending real-browser fixture verification

## Identity / inspection

- Canonical product source: https://openai.com/index/meet-skydive/ (OpenAI, dated 2026-12-14).
- Skydive is a live desktop computer-use product on eligible macOS ChatGPT accounts. No callable Skydive browser-runner/CI API was documented in the announcement. Do not install, register as a motion engine, or add a provider abstraction on this evidence.
- Existing repo files inspected: `AGENTS.md`, `README.md`, `harness/README.md`, `harness/validate.mjs`, `agents/motion-reviewer.md`, `skills/internal/motion-director/SKILL.md`, `skills/internal/motion-audit/SKILL.md`, `skills/internal/motion-verification/SKILL.md`, `assets/verify-motion.template.ts` and `references/verification-checklist.md` within that verification skill.

## Fit and revision

The existing template sampled reduced motion only after settling, used a context method that is not the Playwright Page media API, assumed reloads prove SPA cleanup, and gave FPS counts with no actual elapsed-time normalization. Missing project assertions could appear to pass. Extend the existing verification skill instead of adding a new one. Keep project execution in the consumer, no dependencies or new agent in the canonical repository.

The new JS helper uses fresh reduced/default browser contexts, rendered-frame sampling, exact consumer callbacks, conservative incomplete-coverage states, and same-document lifecycle assertions. The TypeScript template acts as a consumer adapter. Skydive is experimental visual-review assistance only; it cannot replace a browser trace or deterministic assertions.

## Evidence

- Ran Node syntax check on `motion-checks.mjs`.
- Ran two pure regression tests (required check selection and instant-motion sampled-state assertion): **2 passed**.
- Attempted the browser fixture with Playwright and system Chromium. Launch failed because the configured Chromium wrapper's executable was absent; the actual browser regressions remain **not run** in this environment.
- The fixture contains a clean baseline and intentionally broken reduced-motion, stranded end-state, transient overflow, console error, and same-document cleanup scenarios. Execute it in a browser-enabled consumer or disposable test workspace before adopting the runner.
- No Skydive session was executed; review prompt and integration are a proposal, not evidence of automation.

## Decision

No registry or architecture changes. Keep the extension reviewable on a branch; run the real-browser fixture before promotion. Do not certify any project motion until its required checklist evidence has been collected.
