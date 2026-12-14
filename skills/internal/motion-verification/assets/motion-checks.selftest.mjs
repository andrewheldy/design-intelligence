/**
 * Synthetic regression fixture. Run with consumer-installed Playwright:
 *   node --test motion-checks.selftest.mjs
 * Optional DI_CHROMIUM_PATH points to an existing Chromium executable.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { runMotionChecks, assertInstantMotion, requiredChecks, lifecycleCycles } from './motion-checks.mjs';

function fixture(mode) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Motion test fixture</title>
<style>
body { margin: 0; padding: 12px; font: 16px system-ui; }
#panel { position: absolute; top: 64px; left: 12px; width: 80px; height: 48px; opacity: 0; transform: translateX(16px); }
#panel.open { opacity: 1; transform: none; transition: transform 180ms ease-out, opacity 180ms ease-out; }
@media (prefers-reduced-motion: reduce) {
  #panel.open { transition: ${mode === 'reduced-motion' ? 'transform 180ms ease-out, opacity 180ms ease-out' : 'none'}; ${mode === 'stranded' ? 'opacity: 0;' : ''} }
}
${mode === 'overflow' ? '@media (max-width: 330px) { #panel.open { animation: overflow 180ms linear; } @keyframes overflow { 50% { transform: translateX(310px); } } }' : ''}
</style></head><body><button id="open">Open</button><div id="panel">Panel</div>
<script>
document.querySelector('#open').addEventListener('click', () => {
  document.querySelector('#panel').classList.add('open');
  ${mode === 'console' ? "console.error('fixture error');" : ''}
});
</script></body></html>`;
}

test('applicability includes baseline and specialized checks', () => {
  assert(requiredChecks({ trigger: 'scroll', engine: 'gsap', pinning: true, smoothScroll: true }).includes('CLEAN-2'));
  assert(requiredChecks({ trigger: 'drag', engine: 'motion-react', ssr: true }).includes('DRAG-2'));
  assert(requiredChecks({ trigger: 'route-change', engine: 'view-transitions' }).includes('FALL-1'));
  assert(!requiredChecks({ trigger: 'scroll', engine: 'css-scroll-driven' }).includes('SCR-3'));
});

test('instant-motion assertion rejects running animation and intermediate geometry', () => {
  const frame = (x, active = 0) => ({ active, rect: [x, 0, 80, 48], opacity: 1 });
  assert.doesNotThrow(() => assertInstantMotion({ samples: [frame(16), frame(0), frame(0)] }));
  assert.throws(() => assertInstantMotion({ samples: [frame(16), frame(8, 1), frame(0)] }), /animations ran/);
  assert.throws(() => assertInstantMotion({ samples: [frame(16), frame(8), frame(0)] }), /Intermediate/);
  assert.throws(() => assertInstantMotion({ samples: [{ active: 0, rect: null }, { active: 0, rect: null }] }), /No usable samples/);
});

test('Chromium detects real regressions and preserves coverage gaps', { timeout: 120000 }, async () => {
  const server = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(fixture(req.url.slice(1)));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.DI_CHROMIUM_PATH || undefined });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const config = mode => ({
      url: `${origin}/${mode}`, build: 'synthetic-fixture',
      applicability: { trigger: 'click-or-tap', engine: 'css-transition' },
      scope: '#panel', observationMs: 240,
      trigger: page => page.locator('#open').click(),
      assertEnd: async page => {
        assert.equal(await page.locator('#panel').evaluate(el => getComputedStyle(el).opacity), '1');
      },
      assertReducedMotion: assertInstantMotion,
      assertViewport: async (page, size) => {
        const box = await page.locator('#panel').boundingBox();
        assert(box && box.x >= 0 && box.x + box.width <= size.width);
      },
    });
    const status = (r, id) => r.checks.find(c => c.id === id).status;
    const good = await runMotionChecks(browser, config('good'));
    for (const id of ['RM-1', 'RM-2', 'VP-1', 'VP-2', 'VP-3', 'OVF-1', 'CLS-1', 'CON-1']) {
      assert.equal(status(good, id), 'pass', JSON.stringify(good.checks.find(c => c.id === id)));
    }
    for (const id of ['A11Y-1', 'A11Y-2', 'PERF-1', 'INT-1', 'INT-2']) assert.equal(status(good, id), 'not-verified');
    assert.equal(good.verdict, 'not-verified');
    for (const [mode, id] of [['reduced-motion','RM-1'],['stranded','RM-2'],['overflow','OVF-1'],['console','CON-1']]) {
      const report = await runMotionChecks(browser, config(mode));
      assert.equal(status(report, id), 'fail', JSON.stringify(report.checks.find(c => c.id === id)));
      assert.equal(report.verdict, 'fail');
      console.log(`Detected ${mode}: ${id}`);
    }

    const page = await browser.newPage();
    try {
      await page.goto(`${origin}/good`);
      await lifecycleCycles(page, {
        cycle: async p => { await p.evaluate(() => document.querySelector('#panel').classList.toggle('open')); await p.evaluate(() => document.querySelector('#panel').classList.toggle('open')); },
        settleMs: 0, readCounts: p => p.evaluate(() => ({ tracked: 0 }))
      });
      await assert.rejects(lifecycleCycles(page, {
        cycle: async p => { await p.reload(); },
        settleMs: 0, readCounts: p => p.evaluate(() => ({ tracked: 0 }))
      }), /Page reloaded/);
      await page.evaluate(() => { window.fixtureResourceCount = 0; });
      await assert.rejects(lifecycleCycles(page, {
        cycle: p => p.evaluate(() => window.fixtureResourceCount++),
        settleMs: 0, readCounts: p => p.evaluate(() => ({ tracked: window.fixtureResourceCount }))
      }), /grew from 0 to 1/);
    } finally { await page.close(); }
    console.log(`Browser: ${browser.browserType().name()} ${browser.version()}`);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
});
