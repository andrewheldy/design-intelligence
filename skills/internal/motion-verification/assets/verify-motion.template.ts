/**
 * Consumer template. Copy this AND motion-checks.mjs into tests/motion/.
 * Fill in design-specific assertions from the validated motion spec.
 * Run: npx playwright test tests/motion/verify-motion.spec.ts
 *
 * The automated subset is a regression gate, NOT the complete ship verdict.
 * The attached report lists outstanding checklist/Skydive review items.
 */
import { test, expect, type Page } from '@playwright/test';
// The portable helper is JS and intentionally has no runtime dependencies.
// @ts-ignore -- consumer may supply its own declaration
import { runMotionChecks, assertInstantMotion, rapidRepeat } from './motion-checks.mjs';

test('motion regression: automated subset', async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const url = process.env.MOTION_TEST_URL;
  if (!url) throw new Error('Set MOTION_TEST_URL to the exact build/page under test');
  const scope = '[data-testid="motion-target"]';
  const trigger = '[data-testid="motion-trigger"]';
  const assertEnd = async (page: Page) => {
    // Example only: replace with the spec's exact functional/resting state.
    await expect(page.locator(scope)).toBeVisible();
    await expect(page.locator(scope)).toHaveCSS('opacity', '1');
  };
  const report = await runMotionChecks(browser, {
    build: process.env.MOTION_BUILD_ID ?? 'unspecified',
    url, scope,
    // From your motion spec; include spa, ssr, pinning, smoothScroll if applicable.
    applicability: { trigger: 'click-or-tap', engine: 'css-transition' },
    // Set the full verification.required_checks list from the spec.
    additionalRequiredChecks: [],
    // Derive from the spec's complete effect window; not a universal duration.
    observationMs: 500,
    trigger: (page: Page) => page.locator(trigger).click(),
    assertEnd,
    // Only appropriate for an instant strategy on a stable scope. Implement
    // the actual spec assertion for substitute/retain-essential/JS motion.
    assertReducedMotion: assertInstantMotion,
    // Supply the component-specific layout and legibility assertions before
    // enabling these gates. A bounding box alone cannot prove absence of overlap.
    // assertViewport: async (page: Page, size, preference) => { ... },
    performance: { minFps: 60 }, // replace with the spec's floor
    scenarios: {
      // Example for a click that always opens (not a toggle). Change expected
      // state/interval/settle to the spec's interruption behavior.
      'INT-1': ({ page }: { page: Page }) => rapidRepeat(page, {
        action: (p: Page) => p.locator(trigger).click(),
        assertFinal: assertEnd, scope, intervalMs: 20, settleMs: 500,
      }),
      // Add exact scenario callbacks for INT-2, keyboard, SPA lifecycle, etc.
    },
  });
  await testInfo.attach('motion-evidence.json', {
    body: JSON.stringify(report, null, 2), contentType: 'application/json',
  });
  expect(report.runs.filter((r: { completed: boolean }) => !r.completed), 'incomplete runs').toEqual([]);
  expect(report.checks.filter((r: { status: string }) => r.status === 'fail'), 'failed checks').toEqual([]);
  for (const id of ['RM-1', 'RM-2', 'OVF-1', 'CLS-1', 'CON-1']) {
    expect(report.checks.find((r: { id: string }) => r.id === id)?.status, id).toBe('pass');
  }
  // Never claim full verification just because this test passes.
});
