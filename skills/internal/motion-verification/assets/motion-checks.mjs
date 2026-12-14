/**
 * Consumer-side browser checks, using the consumer's Playwright Browser.
 * No dependency is installed by Design Intelligence. See browser-tests.md.
 */
import assert from 'node:assert/strict';

export const VIEWPORTS = [
  { id: null, width: 320, height: 812 },
  { id: 'VP-1', width: 375, height: 812 },
  { id: 'VP-2', width: 768, height: 1024 },
  { id: 'VP-3', width: 1440, height: 900 },
];

export function requiredChecks({ trigger, engine, spa = false, ssr = false, pinning = false, smoothScroll = false }) {
  const ids = new Set(['RM-1', 'RM-2', 'A11Y-1', 'A11Y-2', 'PERF-1', 'CON-1', 'VP-1', 'VP-2', 'VP-3', 'OVF-1', 'CLS-1']);
  const add = (...checks) => checks.forEach(id => ids.add(id));
  if (trigger === 'page-load') add('LOAD-1', 'LOAD-2');
  if (trigger === 'route-change' || spa) add('NAV-1', 'NAV-2', 'CLEAN-1', 'CLEAN-2');
  if (trigger === 'hover') add('HOV-1', 'HOV-2');
  if (['click-or-tap', 'state-change'].includes(trigger)) add('INT-1', 'INT-2');
  if (trigger === 'scroll') add('SCR-1', 'SCR-2');
  if (pinning) add('SCR-3', 'CLEAN-2');
  if (trigger === 'drag') add('DRAG-1', 'DRAG-2');
  if (engine === 'motion-react') add('CLEAN-1', 'SSR-1');
  if (ssr) add('SSR-1', 'SSR-2');
  if (['view-transitions', 'css-scroll-driven'].includes(engine)) add('FALL-1');
  if (smoothScroll) add('SCR-4', 'SCR-5', 'A11Y-3');
  return [...ids];
}

/** Starts before the action and stops after the specified observation window.
 * Samples every rendered frame, not only after a Playwright action settles.
 * The scope must encompass all elements the effect moves (including descendants).
 */
async function startSampling(page, selector) {
  await page.evaluate(selector => {
    if (window.__diMotionSample) throw new Error('Motion sampler already active');
    const samples = [], shifts = [];
    const supportsShift = PerformanceObserver.supportedEntryTypes.includes('layout-shift');
    const observer = supportsShift ? new PerformanceObserver(list => {
      for (const e of list.getEntries()) shifts.push({ value: e.value, recentInput: e.hadRecentInput });
    }) : null;
    observer?.observe({ type: 'layout-shift' });
    let raf;
    const tick = t => {
      const root = document.querySelector(selector);
      const animations = root ? root.getAnimations({ subtree: true })
        .filter(a => a.playState === 'running' || a.pending)
        .map(a => ({ duration: a.effect?.getComputedTiming().activeDuration ?? null,
          // Infinity cannot cross the serialization boundary as a JSON number.
          infinite: a.effect?.getComputedTiming().activeDuration === Infinity })) : [];
      const rect = root?.getBoundingClientRect();
      samples.push({ t, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        active: animations.length, animations,
        rect: rect ? [rect.x, rect.y, rect.width, rect.height] : null,
        opacity: root ? Number(getComputedStyle(root).opacity) : null,
        focus: document.activeElement?.tagName ?? null });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    window.__diMotionSample = {
      stop() {
        cancelAnimationFrame(raf);
        for (const e of observer?.takeRecords() ?? []) shifts.push({ value: e.value, recentInput: e.hadRecentInput });
        observer?.disconnect();
        return { samples, shifts, supportsShift };
      }
    };
  }, selector);
  // Guarantee at least one pre-action rendered sample.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
}

async function stopSampling(page) {
  return page.evaluate(() => {
    const result = window.__diMotionSample.stop();
    delete window.__diMotionSample;
    return result;
  });
}

/** A conservative default for instant transitions on a stable scope.
 * Measures browser-visible scoped animations and root geometry/opacity; a custom
 * asserting callback is required for other strategies or JS-driven descendants.
 */
export function assertInstantMotion({ samples }) {
  assert(samples.length >= 2 && samples.some(s => s.rect), 'No usable samples of the motion scope');
  assert(samples.every(s => s.active === 0), 'Scoped animations ran under reduce');
  const states = new Set(samples.filter(s => s.rect).map(s =>
    JSON.stringify([...s.rect.map(v => Math.round(v)), Math.round(s.opacity * 100)])));
  assert(states.size <= 2, 'Intermediate geometry/opacity states observed under reduce');
}

const errorText = error => error instanceof Error ? error.message : String(error);

/** Run an effect against fresh contexts; never turn missing evidence into pass.
 * Config callbacks MUST throw on a failed invariant. See browser-tests.md.
 */
export async function runMotionChecks(browser, config) {
  const { url, scope, trigger, assertEnd, observationMs, applicability } = config;
  assert(typeof url === 'string' && /^https?:\/\//.test(url), 'Use an absolute HTTP(S) test URL');
  assert(typeof scope === 'string' && scope, 'Provide the effect scope selector');
  assert(typeof trigger === 'function' && typeof assertEnd === 'function', 'Provide trigger and assertEnd callbacks');
  assert(Number.isFinite(observationMs) && observationMs >= 100 && observationMs <= 10000,
    'Provide a bounded observationMs (100–10000), derived from the spec');
  assert(applicability && typeof applicability.trigger === 'string' && typeof applicability.engine === 'string',
    'Provide trigger and engine from the motion spec');
  const required = [...new Set([...requiredChecks(applicability), ...(config.additionalRequiredChecks ?? [])])];
  const results = new Map(required.map(id => [id, { id, status: 'not-verified', evidence: [], reason: 'No complete automated evidence; run the checklist.' }]));
  const runs = [], errors = [];
  const record = (id, status, evidence, reason) => {
    if (!results.has(id)) return;
    const r = results.get(id);
    r.evidence.push(evidence);
    if (r.status === 'fail') return;
    r.status = status;
    r.reason = reason;
  };
  const check = async (id, evidence, fn) => {
    try { await fn(); record(id, 'pass', evidence); }
    catch (e) { record(id, 'fail', evidence, errorText(e)); }
  };

  async function session(label, viewport, reducedMotion, action, contextOptions = {}) {
    const context = await browser.newContext({ ...contextOptions, viewport, reducedMotion });
    const page = await context.newPage();
    page.setDefaultTimeout(config.timeoutMs ?? 5000);
    page.on('console', m => {
      if (['error', 'warning'].includes(m.type())) errors.push({ label, type: m.type(), message: m.text() });
    });
    page.on('pageerror', e => errors.push({ label, type: 'pageerror', message: e.message }));
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: config.timeoutMs ?? 5000 });
      await config.prepare?.(page);
      await action(page);
      runs.push({ label, viewport, reducedMotion, completed: true });
    } catch (e) {
      runs.push({ label, viewport, reducedMotion, completed: false, error: errorText(e) });
    } finally {
      await context.close();
    }
  }

  const overflowRuns = [], shiftRuns = [];
  for (const viewport of applicability.trigger === 'page-load' ? [] : VIEWPORTS) {
    const { id, ...size } = viewport;
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const label = `${size.width}x${size.height}/${reducedMotion}`;
      await session(label, size, reducedMotion, async page => {
        await startSampling(page, scope);
        let actionError;
        try {
          await trigger(page);
          await page.waitForTimeout(observationMs);
        } catch (e) { actionError = e; }
        const trace = await stopSampling(page);
        const s = trace.samples;
        assert(s.length >= 2, 'Insufficient rendered samples');
        const evidence = { label, sampleCount: s.length, maxOverflowPx: Math.max(...s.map(f => f.overflow)),
          scopedActiveFrames: s.filter(f => f.active).length, layoutShiftSupported: trace.supportsShift,
          // Include input-associated shifts: CLS's hadRecentInput exclusion can hide
          // animation-driven jumps following a click. Record both, not a site CLS score.
          shiftTotal: trace.shifts.reduce((n, f) => n + f.value, 0),
          shiftWithoutRecentInput: trace.shifts.filter(f => !f.recentInput).reduce((n, f) => n + f.value, 0) };
        overflowRuns.push(evidence); shiftRuns.push(evidence);
        if (actionError) throw actionError;
        if (reducedMotion === 'reduce') {
          if (config.assertReducedMotion) await check('RM-1', evidence, () => config.assertReducedMotion(trace, page));
          await check('RM-2', evidence, () => assertEnd(page, reducedMotion));
        }
        try {
          await assertEnd(page, reducedMotion);
          if (id && config.assertViewport) await check(id, evidence, () => config.assertViewport(page, size, reducedMotion));
        } catch (e) {
          if (id) record(id, 'fail', evidence, errorText(e));
          throw e;
        }
      });
    }
  }

  const expectedRuns = VIEWPORTS.length * 2;
  const complete = runs.filter(r => r.completed).length === expectedRuns;
  const overflow = overflowRuns.find(r => r.maxOverflowPx > (config.overflowTolerancePx ?? 1));
  if (overflow) record('OVF-1', 'fail', overflow, 'Horizontal overflow observed during effect');
  else if (complete && overflowRuns.length === expectedRuns) record('OVF-1', 'pass', overflowRuns);
  const shift = shiftRuns.find(r => r.layoutShiftSupported && r.shiftTotal > (config.maxEffectShift ?? 0));
  if (shift) record('CLS-1', 'fail', shift, 'Layout shift within effect window; investigate attribution');
  else if (complete && shiftRuns.length === expectedRuns && shiftRuns.every(r => r.layoutShiftSupported))
    record('CLS-1', 'pass', shiftRuns);

  // A partial run cannot pass a multi-viewport check.
  if (!complete) for (const id of ['RM-1', 'RM-2', 'VP-1', 'VP-2', 'VP-3']) {
    const r = results.get(id);
    if (r?.status === 'pass') { r.status = 'not-verified'; r.reason = 'One or more viewport/preference runs did not complete'; }
  }

  // App-specific scenarios: explicit checks, not generic fake assertions.
  // Each scenario must exercise the entire named check and throw on failure.
  for (const [id, scenario] of Object.entries(config.scenarios ?? {})) {
    assert(required.includes(id), `Scenario ${id} is not in required checks`);
    assert(typeof scenario === 'function', `Scenario ${id} must be callable`);
    assert(!['RM-1','RM-2','VP-1','VP-2','VP-3','OVF-1','CLS-1','CON-1','PERF-1'].includes(id), `Cannot override built-in check ${id}`);
    const label = `scenario/${id}`;
    await session(label, { width: 1440, height: 900 }, 'no-preference', async page => {
      await check(id, { label }, () => scenario({ page, browser, assert }));
    });
    const run = runs.at(-1);
    if (!run.completed) record(id, 'fail', { label }, run.error);
  }

  // Chromium-only performance triage. A sampled frame rate is not a trace
  // or compositor proof; leave PERF-1 not verified pending trace review.
  if (config.performance && applicability.trigger !== 'page-load' && browser.browserType().name() === 'chromium') {
    const label = 'performance/4x';
    await session(label, { width: 1440, height: 900 }, 'no-preference', async page => {
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        await startSampling(page, scope);
        await trigger(page);
        await page.waitForTimeout(observationMs);
        const { samples } = await stopSampling(page);
        assert(samples.length >= 2, 'Insufficient frames for performance sample');
        const elapsedMs = samples.at(-1).t - samples[0].t;
        assert(elapsedMs > 0, 'Invalid frame interval');
        const fps = (samples.length - 1) * 1000 / elapsedMs;
        const floor = config.performance.minFps;
        assert(Number.isFinite(floor) && floor > 0, 'Provide the spec frame-rate floor');
        record('PERF-1', 'not-verified', { label, elapsedMs, fps, floor, belowFloor: fps < floor },
          'Frame-rate triage only: inspect a trace for long tasks, layout/paint, and effect attribution.');
      } finally {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
        await cdp.detach();
      }
    });
  }

  // Console covers every executed session, including initial page load.
  if (errors.length) record('CON-1', 'fail', errors, 'Console warnings/errors or uncaught exceptions');
  else if (complete && runs.every(r => r.completed)) record('CON-1', 'pass', { sessions: runs.length });
  const checks = [...results.values()];
  return {
    schema: 'di-motion-evidence/v1', build: config.build ?? 'unspecified', url,
    browser: { name: browser.browserType().name(), version: browser.version() },
    checks, runs, console: errors,
    verdict: checks.some(c => c.status === 'fail') ? 'fail'
      : checks.every(c => c.status === 'pass') && runs.every(r => r.completed) ? 'pass' : 'not-verified'
  };
}

/** INT-1: repeat an actual user action, then assert the spec's intended final
 * state. Use a callback that does not wait for animations to settle per action.
 */
export async function rapidRepeat(page, { action, assertFinal, intervalMs, settleMs, scope }) {
  assert(typeof action === 'function' && typeof assertFinal === 'function', 'Rapid repeat requires action and final assertion');
  assert(Number.isFinite(intervalMs) && intervalMs >= 0 && intervalMs <= 100,
    'Specify a rapid interval (0–100ms)');
  assert(Number.isFinite(settleMs) && settleMs >= 0 && settleMs <= 10000, 'Specify a bounded settleMs');
  assert(typeof scope === 'string' && scope, 'Specify an animation scope');
  for (let i = 0; i < 10; i++) {
    await action(page, i);
    if (i < 9) await page.waitForTimeout(intervalMs);
  }
  await page.waitForTimeout(settleMs);
  await assertFinal(page);
  const active = await page.locator(scope).evaluate(el =>
    el.getAnimations({ subtree: true }).filter(a => a.playState === 'running' || a.pending).length);
  assert.equal(active, 0, 'Scoped motion is still running after the specified settle window');
}

/** CLEAN-1 / CLEAN-2: exercise the actual SPA/component lifecycle, not goto()
 * reloads which discard all leaked objects. Supply readCounts for additional
 * registered resources (e.g. listeners and ScrollTriggers) for CLEAN-2.
 */
export async function lifecycleCycles(page, { cycle, readCounts, settleMs }) {
  assert(typeof cycle === 'function' && typeof readCounts === 'function', 'Provide lifecycle and measured resource counts');
  assert(Number.isFinite(settleMs) && settleMs >= 0 && settleMs <= 10000, 'Specify bounded settleMs');
  await page.evaluate(() => { window.__diLifecycle = true; });
  const baseline = await readCounts(page);
  const keys = Object.keys(baseline);
  assert(keys.length && keys.every(k => Number.isFinite(baseline[k]) && baseline[k] >= 0), 'Invalid baseline resource counts');
  for (let i = 0; i < 5; i++) {
    await cycle(page, i);
    await page.waitForTimeout(settleMs);
    assert(await page.evaluate(() => window.__diLifecycle === true), 'Page reloaded; same-document lifecycle was not tested');
    const counts = await readCounts(page);
    assert.deepEqual(Object.keys(counts).sort(), keys.sort(), 'Resource counters changed');
    for (const key of keys) {
      assert(Number.isFinite(counts[key]) && counts[key] >= 0, `Invalid count for ${key}`);
      assert(counts[key] <= baseline[key], `${key} grew from ${baseline[key]} to ${counts[key]} after cycle ${i + 1}`);
    }
  }
}
