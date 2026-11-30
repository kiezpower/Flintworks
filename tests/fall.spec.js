// Fall damage grows with the height of the fall: nothing for a jump or a short drop, then more
// the deeper it goes (before, the falling speed topped out and every deep fall cost the same):
// npm test
import { expect, test } from '@playwright/test';

async function setup(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('flintworks-lang', 'de');
  });
  await page.reload();
  await page.waitForFunction(() => window.__ww);
  await page.click('#veilGo');
  // (the story intro plays first: skipped like a player would, after its first moment)
  const skip = page.locator('.introSkip');
  if (await skip.isVisible().catch(() => false)) {
    await page.waitForTimeout(600);
    await skip.click();
  }
  await page.waitForFunction(() => window.__ww.state === 'play');
  await page.evaluate(() => {
    const w = window.__ww,
      { mat, W, AIR, EARTH, paint } = w.world;
    w.endTutorial();
    // flat field x 200..900, ground at y 200
    for (let x = 200; x < 900; x++)
      for (let y = 0; y < 230; y++) {
        mat[y * W + x] = y < 200 ? AIR : EARTH;
        paint(y * W + x);
      }
    w.crew.splice(1);
    w.animals.length = 0;
    w.trees.length = 0;
    w.vehicles.length = 0;
    w.items.length = 0;
  });
  return errors;
}

test('the deeper the fall, the more it hurts; a jump and a short drop are free', async ({ page }) => {
  const errors = await setup(page);
  const r = await page.evaluate(() => {
    const w = window.__ww,
      c = w.crew[0],
      out = {};
    // dropped from h px above the ground (feet at y 200), until it lies still again
    for (const h of [20, 40, 60, 100, 150]) {
      Object.assign(c, { x: 450, y: 190 - h, vx: 0, vy: 0, energy: 100, tumble: false, dead: false, safeT: 0, fallH: 0 });
      w.step(240);
      out[h] = Math.round(100 - c.energy);
    }
    // a jump on flat ground
    Object.assign(c, { x: 450, y: 190, vx: 0, vy: 0, energy: 100, tumble: false, fallH: 0 });
    w.step(5);
    w.keys.u = 1;
    w.step(3);
    w.keys.u = 0;
    w.step(60);
    out.jump = Math.round(100 - c.energy);
    // set down somewhere lower (a respawn, the way down): no fall counted
    Object.assign(c, { x: 450, y: 30, vx: 0, vy: 0, energy: 100, tumble: false, fallH: 0 });
    w.step(1);
    c.y = 188;
    w.step(60);
    out.moved = Math.round(100 - c.energy);
    return out;
  });
  console.log(JSON.stringify(r));
  expect(r[20]).toBe(0);
  expect(r[40]).toBe(0);
  expect(r.jump).toBe(0);
  expect(r.moved).toBe(0);
  expect(r[60]).toBeGreaterThan(0);
  expect(r[100]).toBeGreaterThan(r[60] + 15);
  expect(r[150]).toBeGreaterThan(r[100] + 15);
  expect(errors).toEqual([]);
});
