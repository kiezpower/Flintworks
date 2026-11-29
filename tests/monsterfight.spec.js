// Fights with monsters stay fair: a strike pushes the Wühler away without knocking it down, a short
// grace follows (no touching, no next strike), the monster backs off, and every kind can be
// outrun: npm test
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

test('a monster strike pushes the Wühler away without stunning it, then a short grace follows', async ({ page }) => {
  const errors = await setup(page);
  const r = await page.evaluate(() => {
    const w = window.__ww,
      c = w.crew[0];
    Object.assign(c, { x: 450, y: 190, vx: 0, vy: 0, energy: 100, tumble: false, dead: false, safeT: 0 });
    const m = w.mkAnimal('monster', 0, 0);
    Object.assign(m, { x: c.x + 3 - m.w / 2, y: 200 - m.h });
    w.animals.push(m);
    w.step(2);
    const out = { tumble: c.tumble, grace: c.safeT > 0, hit: 100 - c.energy, back: m.back > 0 };
    // standing still in the monster: no more damage during the grace
    const e = c.energy;
    w.step(30);
    out.during = e - c.energy;
    return out;
  });
  expect(r.tumble).toBe(false);
  expect(r.grace).toBe(true);
  expect(r.back).toBe(true);
  expect(r.hit).toBeGreaterThanOrEqual(10);
  expect(r.during).toBe(0);
  expect(errors).toEqual([]);
});

test('every walking monster can be outrun', async ({ page }) => {
  const errors = await setup(page);
  const r = await page.evaluate(() => {
    const w = window.__ww,
      c = w.crew[0],
      out = {};
    for (const kind of ['monster', 'spider', 'crawler', 'golem']) {
      w.animals.length = 0;
      Object.assign(c, { x: 500, y: 190, vx: 0, vy: 0, energy: 100, tumble: false, dead: false, safeT: 0, face: 1 });
      const m = w.mkAnimal(kind, 0, 0);
      Object.assign(m, { x: 470, y: 200 - m.h });
      w.animals.push(m);
      w.step(5);
      const gap0 = c.x - m.x;
      w.keys.r = 1;
      w.step(240);
      w.keys.r = 0;
      out[kind] = Math.round(c.x - m.x - gap0);
    }
    return out;
  });
  for (const k of Object.keys(r)) expect(r[k], k).toBeGreaterThan(30);
  expect(errors).toEqual([]);
});

test('without a sword the pick strikes a monster in front: from the action button and the dig key', async ({ page }) => {
  const errors = await setup(page);
  const r = await page.evaluate(() => {
    const w = window.__ww,
      c = w.crew[0];
    Object.assign(c, { x: 450, y: 190, vx: 0, vy: 0, energy: 100, tumble: false, dead: false, safeT: 0, face: 1, swingCd: 0 });
    const m = w.mkAnimal('spider', 0, 0);
    Object.assign(m, { x: c.x + 9, y: 200 - m.h });
    w.animals.push(m);
    const cx = w.context(c);
    const out = { label: cx.label };
    let hp = m.hp;
    cx.fn();
    out.button = hp - m.hp;
    out.backs = m.back > 0;
    // the dig key at a monster in front strikes again once the pick is ready (no digging into it)
    Object.assign(m, { x: c.x + 9, y: 200 - m.h, vx: 0, back: 0 });
    c.swingCd = 0;
    hp = m.hp;
    w.keys.dig = 1;
    w.step(1);
    w.keys.dig = 0;
    out.key = hp - m.hp;
    out.digging = !!c.digging;
    return out;
  });
  expect(r).toEqual({ label: 'Zuschlagen', button: 12, backs: true, key: 12, digging: false });
  expect(errors).toEqual([]);
});

test('a strike is a shove: the Wühler steers straight back towards the monster', async ({ page }) => {
  const errors = await setup(page);
  const r = await page.evaluate(() => {
    const w = window.__ww,
      c = w.crew[0];
    Object.assign(c, { x: 450, y: 190, vx: 0, vy: 0, energy: 100, tumble: false, dead: false, safeT: 0, face: -1 });
    const m = w.mkAnimal('monster', 0, 0);
    Object.assign(m, { x: c.x - 4, y: 200 - m.h });
    w.animals.push(m);
    w.step(1);
    const pushed = c.vx;
    // pushing back towards the monster at once
    w.keys.l = 1;
    w.step(6);
    w.keys.l = 0;
    return { pushed, after: c.vx };
  });
  expect(r.pushed).toBeGreaterThan(0);
  expect(r.pushed).toBeLessThan(1.5);
  expect(r.after).toBeLessThan(0);
  expect(errors).toEqual([]);
});

test('the spider crouches before it leaps, a hit then stops the leap, and after a bite it backs off longer than the grace', async ({ page }) => {
  const errors = await setup(page);
  const r = await page.evaluate(() => {
    const w = window.__ww,
      c = w.crew[0];
    Object.assign(c, { x: 500, y: 190, vx: 0, vy: 0, energy: 100, tumble: false, dead: false, safeT: 0, face: -1, swingCd: 0 });
    const sp = w.mkAnimal('spider', 0, 0);
    Object.assign(sp, { x: 460, y: 200 - sp.h, leapCd: 0, atk: 0 });
    w.animals.push(sp);
    let crouchAt = -1,
      leapAt = -1;
    for (let f = 0; f < 60 && leapAt < 0; f++) {
      w.step(1);
      if (crouchAt < 0 && sp.crouch > 0) crouchAt = f;
      if (sp.vy < -1 && Math.abs(sp.vx) > 1.2) leapAt = f;
    }
    const out = { crouched: crouchAt >= 0, wait: leapAt - crouchAt };
    // a second spider, struck while it crouches: no leap
    w.animals.length = 0;
    Object.assign(c, { x: 500, y: 190, vx: 0, vy: 0, safeT: 0, face: -1, swingCd: 0 });
    const s2 = w.mkAnimal('spider', 0, 0);
    Object.assign(s2, { x: 488, y: 200 - s2.h, crouch: 10, leapCd: 150 });
    w.animals.push(s2);
    w.combat.swordContext(c).fn();
    out.stopped = !s2.crouch;
    // a bite: the spider backs off for longer than the Wühler's grace
    w.animals.length = 0;
    Object.assign(c, { x: 500, y: 190, vx: 0, vy: 0, safeT: 0 });
    const s3 = w.mkAnimal('spider', 0, 0);
    Object.assign(s3, { x: c.x + 3 - s3.w / 2, y: 200 - s3.h, leapCd: 150 });
    w.animals.push(s3);
    w.step(1);
    out.back = s3.back;
    out.grace = c.safeT;
    return out;
  });
  expect(r.crouched).toBe(true);
  expect(r.wait).toBeGreaterThanOrEqual(20);
  expect(r.stopped).toBe(true);
  expect(r.back).toBeGreaterThan(r.grace);
  expect(errors).toEqual([]);
});
