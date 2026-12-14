# Reusable browser tests

The canonical checklist and the motion spec still define the ship gate. This runner automates **evidence collection**, not the entire reviewer verdict. It is not another agent, package, engine, service, or MCP server.

## Consumer setup

1. Read the pinned Design Intelligence ref, validate the consumer motion spec, and resolve the actual build and URL.
2. Copy `assets/motion-checks.mjs` and `assets/verify-motion.template.ts` into the consumer's test directory (rename the latter to `verify-motion.spec.ts`). Use the consumer's existing Playwright installation. No new dependencies are added to this repository.
3. Replace the examples with the actual trigger, exact functional end-state assertion, effect scope (CSS selector), observation window derived from the spec, and reduced-motion assertion. Supply the entered engine, trigger, applicable flags, and **all** ids from the spec's `verification.required_checks`.
4. Add app-specific viewport assertions (including overlap, clipping, text legibility, travel distance); add scenario callbacks for specialized checklist ids. A callback must exercise every acceptance criterion and throw on a violation. A missing callback is a coverage gap, not a pass.
5. Run from the consumer's root:

   ```sh
   MOTION_TEST_URL=http://localhost:3000/example MOTION_BUILD_ID=<commit> npx playwright test tests/motion/verify-motion.spec.ts
   ```

   The template attaches `motion-evidence.json`. For teams using plain Playwright, import `runMotionChecks` directly and pass an existing Browser; save the returned report. In either case inspect both `checks` and `runs`.

The automated subset can pass independently; a report with any `not-verified` required check is not a ship approval. Use the existing checklist and reviewer to close gaps with separate evidence. Do not discard unresolved checks, silently mark exceptions, or overwrite failed checks with visual opinions.

## Coverage and bounds

| Check | Mechanism / limitation |
|---|---|
| RM-1 | Pre-trigger rendered-frame sampling of scoped Web Animations, root geometry, and opacity; `assertInstantMotion` is appropriate only for instant motion on a stable scoped element. Supply a spec-specific assertion for substitutes, retained motion, descendant-only JS motion, or other properties. |
| RM-2 | Consumer end-state assertion; visibility alone can miss an opacity-zero target. |
| VP-1/2/3 | Fresh contexts at 375×812, 768×1024, 1440×900 with both preference states; project supplies layout and legibility checks. |
| OVF-1 | Rendered-frame overflow sampling, including 320×812, using a disclosed default 1px subpixel tolerance. |
| CLS-1 | Layout-shift entry sum inside the effect window, including recent-input entries that standard CLS excludes. Default threshold zero (override only with justified spec/attribution). This is not the site's Core Web Vitals CLS. If unsupported the result is not verified. |
| CON-1 | Console errors, warnings and uncaught exceptions from before navigation through every executed session; investigate any finding rather than auto-ignore. |
| INT-1 | `rapidRepeat` helper: 10 genuine actions, configured interruption timing, spec-specific final-state assertion, scoped animation idle check. |
| CLEAN-1/2 | `lifecycleCycles` helper: five actual same-document mount/unmount or navigation cycles; assert measured resource counts against baseline on every cycle. Supply animation, ScrollTrigger and listener counters as applicable. Reloading does not test SPA leaks. |
| PERF-1 | Optional Chromium-only 4× CPU-throttled frame-rate sample; triage only. Requires actual performance trace and attribution for a complete check; it remains not verified. |
| A11Y-1/2, INT-2, load/nav/scroll/drag/SSR/fallback and other ids | Scenario-specific assertions or explicit review against the checklist. No generic default pass. |

The baseline runner observes same-document effects initiated after setup. Cold page-load and document-replacing navigation require a dedicated scenario/test that instruments before navigation; these are not covered by the baseline sampler. CSS/WAAPI instrumentation is not proof about canvas, video, WebGL, or arbitrary JavaScript animations; use the appropriate renderer-specific evidence. Do not infer shipping Safari coverage from Playwright WebKit.

Result states: `pass`, `fail`, `not-verified`. Only known applicable rules are included, plus the explicit spec ids. Pinning checks are selected when pinning is used; non-pinning scroll effects do not need SCR-3 (see checklist). A failure stays a failure. Incomplete runs cannot yield a full PASS.

## Skydive-assisted visual review (experimental)

OpenAI's [December 14, 2026 announcement](https://openai.com/index/meet-skydive/) introduces a live computer-use interface in the ChatGPT macOS desktop app. It is not a documented callable browser-test runner or CI API in that announcement. Use it as an **optional interactive operator** for the manual review layer, not as a replacement for deterministic assertions, a new provider dependency, or a basis for unattended CI.

When available on an eligible Mac:

1. Open the exact build in the browser and the generated evidence report in an adjacent window. Use a local/staging environment and synthetic test inputs; do not modify live customer accounts.
2. Start Skydive and give it the prompt below. Allow it to navigate the browser, interact with the preview, and annotate observations. Interrupt on unexpected navigation, auth prompts, or destructive actions.
3. Exercise both normal and reduced-motion preferences (using OS/browser devtools controls where available), keyboard traversal, repeated and reversed interactions, and target viewport sizes. Verify the actual preference and viewport, not just the UI control.
4. Record the real screen/video/trace evidence where possible, with check id, build, viewport, preference, reproduction steps, observation, and expected behavior.
5. Review findings with the existing motion reviewer and rerun the failed deterministic checks. Visual review may close visually observable criteria only; no claim of FPS, leak cleanup, frame-accurate behavior, or compositor-only animation without corresponding instrumentation.

### Session prompt

> Act as the operator for the existing Design Intelligence motion-verification checklist. Use the supplied build URL, motion spec, and motion-evidence.json. Focus on unresolved applicable checks and obvious visual defects. First confirm build, browser, viewport, and motion preference. Walk the exact interaction, then keyboard activation and focus, rapid reversal, smaller viewports, and reduced motion as applicable. Stay inside the approved preview. For each check, report observed vs expected, exact reproduction steps, viewport/preference, and evidence. Use PASS only for criteria directly observed in a suitable live session, FAIL for observed violations, and NOT VERIFIED if evidence is missing. Do not change the implementation, publish, authenticate, or override a failing automated check. Stop after one pass and one targeted retest per finding. Return findings to the existing motion reviewer.

## Regression fixture

`motion-checks.selftest.mjs` uses local synthetic HTML to exercise clean and intentionally broken cases. Run it from a directory with Playwright installed:

```sh
node --test motion-checks.selftest.mjs
```

Set `DI_CHROMIUM_PATH` only if using an existing compatible browser executable. The fixture requires Chromium and intentionally fails if it is absent; no skipped browser run is a pass. Keep the self-test isolated from production projects and real customer data.
