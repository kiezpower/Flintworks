import { roleOf, activeSkill, digFactor, heroEvent } from './heroskills.js';
import { wallContext } from './fort.js';
import { hasGift, shrineContext } from './shrines.js';
import { hoardContext } from './hoards.js';
import { potionContext, shroomContext } from './potions.js';
import { addTomb } from './tombs.js';
import { torchContext } from './torches.js';
import { crateContext } from './crate.js';
import { petContext } from './pets.js';
import { fishContext } from './fishing.js';
import { merchantContext } from './merchant.js';
import { farmContext } from './farm.js';
import { igniteNear } from './fire.js';
import { canShoot, hasBow, shoot, strikeAhead, swing, swordContext } from './combat.js';
import { hasTool, pickTier } from './tools.js';
import { register } from './commands.js';
import { onDig } from './hazards.js';
import { buzz } from './sound.js';
import { chestNear, openChest } from './treasure.js';
import { addFloat } from './floats.js';
import { track } from './profile.js';
import { addStat } from './stats.js';
import { FX_PAL, dust, glint, splash } from './effects.js';
import { insideB, midMat, moveBody, overlap, sel_, spawnItem, unstuck } from './entities.js';
import { ev } from './analytics.js';
import { darkness } from './weather.js';
import { isAbsent, inputOf } from './players.js';
import { vehicleContext } from './vehicles/index.js';
import { climbContext, rampHere, setDigTest, updHook } from './climb.js';
import { sfx } from './sound.js';
import { G, builds, crew, flashes, lorries, parts, trees } from './state.js';
import { toast } from './ui.js';
import {
  ACID,
  AIR,
  COAL,
  EARTH,
  GEM,
  GLASS,
  GOLD,
  GRANITE,
  H,
  LAVA,
  OIL,
  LIQ,
  LOAM,
  ORE,
  PLANK,
  ROCK,
  SAND,
  W,
  WATER,
  bg,
  clamp,
  boxFree,
  cssOf,
  free,
  markFresh,
  mat,
  paint,
  rnd,
  setPlat,
  solid,
  surf,
  getDeepGate,
} from './world.js';

// ---- Digger ----
const COYOTE = 6, // frames after leaving the ground in which a jump still counts
  JUMP_BUF = 7; // frames a jump pressed in the air is kept for the landing
function hurt(c, a, silent) {
  if (isAbsent(c)) return;
  if (c.dead || c.puppet || G.netClient) return; // in multiplayer only the host deals damage
  if (hasGift(c, 'tough')) a *= 0.67; // (a gift of the shrines, shrines.js)
  if (roleOf(c) === 'nora' && activeSkill(c)) { const reduction = c.heroQuick ? 0.1 : 0.3; heroEvent(c, 'guard', a * reduction); a *= 1 - reduction; }
  c.energy -= a;
  if (G.tut && c.energy < 20) c.energy = 20; // nobody gets exhausted in the tutorial
  if (a >= 5) {
    addFloat(c.x + 3, c.y - 3, '-' + Math.round(a), '#ff6a5a');
    if (c === sel_()) buzz(40 + Math.min(120, a * 4));
  }
  c.hurt = 12;
  if (!silent && a > 3) sfx('hurt', c.x, c.y);
  if (c.energy <= 0) killDigger(c);
}
function killDigger(c) {
  if (isAbsent(c)) return;
  c.dead = true;
  c.energy = 0;
  c.deadT = 0;
  c.tumble = false;
  c.climb = c.hangle = false;
  const tomb = addTomb(c); // (a gravestone marks where the bag fell out, tombs.js)
  // the own Wühler gave out: how deep, how far into the round, by night or day (analytics.js)
  if (c === sel_() && !G.tut)
    ev('digger_down', {
      mode: String(G.mode),
      depth: Math.max(0, Math.round(c.y - surf[Math.max(0, Math.min(W - 1, Math.floor(c.x)))])),
      sec: Math.round((G.playTicks || 0) / 60),
      night: darkness() > 0.3,
    });
  for (const t of c.inv) {
    const it = spawnItem(t, c.x + 2, c.y + 2, (rnd() - 0.5) * 1.5, -1.2, 30);
    if (tomb && it) it.tomb = tomb;
  }
  c.inv = [];
  toast('{name} ist erschöpft', { name: c.name });
  G.onKill?.(c);
  sfx('hurt', c.x, c.y);
}
// Fall damage by the height of the fall (pixels from the highest point of the fall to the
// landing), not by the speed: the speed tops out after about 60 px, so every deeper fall used
// to cost the same. Nothing up to FALL_SAFE (a jump, a step down, a short drop); then
// FALL_DMG per pixel: 60 px about 11, 100 px about 41, 150 px about 79, some 180 px knock you out
const FALL_SAFE = 45,
  FALL_DMG = 0.75,
  FALL_TUMBLE = 60;
// the pixels fallen so far in this fall, counted as the body moves (a Wühler set somewhere else –
// a respawn, a lift, the way down – falls no height): back to 0 while standing, swimming or going up
function fallTrack(c, still) {
  if (still || c.vy <= 0) c.fallH = 0;
}
function fallMoved(c, y0) {
  if (c.y > y0) c.fallH = (c.fallH || 0) + (c.y - y0);
}
const fallHeight = c => c.fallH || 0;
function fallDamage(c, h) {
  if (h <= FALL_SAFE || hasGift(c, 'feather')) return 0;
  return (h - FALL_SAFE) * FALL_DMG * (roleOf(c) === 'juna' ? (activeSkill(c) && c.heroQuick ? 0.4 : 0.8) : 1);
}
// a landing on the ground: the damage of the fall, and a hard one throws you over; true if it hurt
function landFall(c) {
  const fh = fallHeight(c),
    d = fallDamage(c, fh);
  c.fallH = 0;
  if (d <= 0) return false;
  hurt(c, d);
  if (fh > FALL_TUMBLE) startTumble(c, c.vx, -0.8);
  else sfx('thud', c.x, c.y);
  return true;
}
function startTumble(c, vx, vy) {
  if (c.dead) return;
  c.tumble = true;
  c.climb = c.hangle = false;
  c.digging = false;
  c.chop = null;
  c.bridge = null;
  c.getup = 0;
  c.vx = vx;
  c.vy = vy;
}
// rock behind the gate in the depth (world.js getDeepGate: free play only) needs the diamond pick
const deepRock = (x, y) => {
  const d = getDeepGate();
  return !!d && y - surf[Math.max(0, Math.min(W - 1, x | 0))] > d && !hasTool('dpick');
};
// a player pushing (or digging) into deep rock with the steel pick: now and then a word why it
// does not give
function gateHint(c, dir) {
  if (c.pid == null || c.pid !== G.myId || !hasTool('pick') || (G.playTicks || 0) - (G.gateHintT ?? -9999) < 1200) return;
  const x = Math.floor(c.x + 3 + dir * 5),
    y = Math.floor(c.y + 5);
  if (x < 0 || x >= W || y < 0 || y >= H || mat[y * W + x] !== ROCK || !deepRock(x, y)) return;
  G.gateHintT = G.playTicks || 0;
  toast('Tiefenfels: Hier kommt nur die Diamanthacke durch (Burg → Forschung „Härten“)');
}
// (x, y given: the gate in the depth counts too)
const diggable = (m, x, y) =>
  m === EARTH ||
  m === SAND ||
  m === GOLD ||
  m === LOAM ||
  m === ORE ||
  m === COAL ||
  m === GEM ||
  m === GLASS ||
  (m === ROCK && hasTool('pick') && (x === undefined || !deepRock(x, y)));
const digAtPx = (x, y) => diggable(mat[Math.floor(y) * W + Math.floor(x)], Math.floor(x), Math.floor(y));
setDigTest(digAtPx);
// how hard each material is to dig: the Wühler gets through sand quickest, ore and gems slowest,
// and swings the pick more slowly in hard ground (earth = 1 keeps the old pace; rock needs the
// steel pick, which is faster anyway)
const HARD = { [SAND]: 0.75, [EARTH]: 1, [LOAM]: 1.2, [GOLD]: 1.15, [COAL]: 1.25, [ORE]: 1.4, [GEM]: 1.5, [ROCK]: 1.7, [GLASS]: 1.1 };
// automatic digging: walking into earth digs, stick down digs down-slanted, stick up under an
// earth ceiling digs up-slanted. The test looks at exactly the area the next dig stroke would
// remove (same centre and radius as in updDigger), so digging continues as long as there is
// earth in that direction. Returns 'up' or 'side' when climbing/hanging must be ended.
// One dig stroke clears the Wühler's body box (with rounded corners) moved a few pixels along
// the dig direction. Clearing the whole body outline means no corner of earth is left
// that could catch head or feet. slope = height change per pixel forward (same up and down).
// effective steepness ends up the same both ways (gravity pulls down, stepping up is slower)
const SLOPE_DOWN = 0.12,
  SLOPE_UP = 0.38;
// the ceiling of a dug tunnel is a little uneven: up to two more rows of earth come away,
// the same for every stroke over a spot (it depends on the place only, so all players agree)
const hash1 = i => (Math.imul(i ^ 0x5bd1e995, 0x9e3779b1) >>> 22) / 1023;
function ceilBump(x) {
  const i = x >> 2,
    f = (x & 3) / 4,
    a = hash1(i),
    v = a + (hash1(i + 1) - a) * f * f * (3 - 2 * f);
  return v < 0.45 ? 0 : v < 0.8 ? 1 : 2;
}
function strokeCells(c, dir, slope, fn, ahead = 4, bumps = false) {
  const ox = c.x + dir * ahead,
    oy = c.y + slope * ahead;
  // the box sweeps from where the body is now to where it will be, so nothing between
  // the two positions (above the head when going up, below the feet when going down) is left
  // (sideways only when going up: digging down, the floor under the current position stays)
  const x0 = Math.floor((slope < 0 ? Math.min(c.x, ox) : ox) - 0.5),
    x1 = Math.ceil((slope < 0 ? Math.max(c.x, ox) : ox) + 6.5),
    y0 = Math.floor(Math.min(c.y, oy) - 1),
    // going straight or up, the floor below the feet stays
    y1 = slope <= 0 ? Math.floor(c.y + 9.5) : Math.ceil(Math.max(c.y, oy) + 9.5);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      // round the corners a little so tunnels look dug, not cut
      const cx = x < x0 + 1 ? x0 + 1 - x : x > x1 - 1 ? x - (x1 - 1) : 0,
        cy = y < y0 + 1 ? y0 + 1 - y : y > y1 - 1 ? y - (y1 - 1) : 0;
      if (cx && cy) continue;
      fn(x, y);
    }
  if (bumps)
    for (let x = x0 + 1; x < x1; x++) for (let y = y0 - ceilBump(x); y < y0; y++) fn(x, y);
}
// returns how hard the earth removed by this stroke was on average (0: nothing removed)
function digStroke(c, dir, slope) {
  let n = 0,
    h = 0;
  strokeCells(c, dir, slope, (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const m = digCell(x, y, true, c);
    if (m && c.pid != null) addStat(c.pid, 'dig');
    if (m) {
      n++;
      h += HARD[m];
      if (HARD[m] >= (HARD[c.digM] || 0) || n === 1) c.digM = m;
    }
  }, 4, true);
  spawnFromDig(c.x + 3 + dir * 6, c.y + 5 + slope * 6, c);
  return n ? h / n : 0;
}
// how much diggable earth the next stroke would remove (rows below yMax ignored)
function digZone(c, dir, slope, yMax) {
  let n = 0;
  // while already digging, look a bit further: the edge of the tunnel moves only half a
  // pixel per frame, so the next few pixels decide whether to carry on
  strokeCells(
    c,
    dir,
    slope,
    (x, y) => {
      if (y <= c.y + yMax && digAtPx(x, y)) n++;
    },
    c.digging ? 7 : 4,
  );
  return n;
}
function wantsDig(c, I) {
  if (c.tumble || c.bridge || c.chop || c.dead) return false;
  // on a lift's platform the stick up and down steers the cab (buildings.js liftUpd):
  // only digging sideways, out into the walls of the shaft, works there
  const onLift = builds.some(b => b.cs && b.done && onCase(c, b.cs));
  if (onLift && Math.abs(I.ax) < Math.abs(I.ay)) return false;
  const grounded = !free(c.x, c.y + 2, 6, 10);
  const hold = grounded || c.climb || c.hangle;
  const dir = Math.abs(I.ax) > 0.3 ? Math.sign(I.ax) : c.face;
  if (I.ay < -0.4) {
    // only under an earth ceiling (in a tunnel, also when hanging or climbing):
    // out in the open, up still means jump
    let ceiling = false;
    for (let dy = 1; dy <= 4 && !ceiling; dy++)
      for (const dx of [1, 3, 5]) if (digAtPx(c.x + dx, c.y - dy)) ceiling = true;
    // keep digging upwards once started, and dig instead of climbing up an earth wall
    const wall = Math.abs(I.ax) > 0.3 && !free(c.x + dir * 0.7, c.y, 6, 10) && !free(c.x + dir * 0.7, c.y - 3, 6, 10);
    const go = ceiling || c.digging || wall || (c.climb && Math.abs(I.ax) > 0.3);
    if (go && (hold || c.digging) && digZone(c, dir, -SLOPE_UP, 4) >= (c.digging ? 1 : 3)) return 'up';
    // no way up here: pushing up and sideways into a wall still digs sideways
    if (Math.abs(I.ax) < 0.35) return false;
  }
  // keep going while the last stroke still finds earth (no flicker on/off); after a short
  // pause (a step back, a look round) digging goes on at once
  const recent = G.frame - (c.digEnd ?? -999) < 30;
  const need = c.digging || recent ? 1 : 3;
  // digging down needs the stick clearly pointing down: a thumb that slips a bit while
  // walking must not start a hole
  if (I.ay > 0.55 && I.ay > Math.abs(I.ax) * 0.5)
    return grounded && !c.hangle && digZone(c, dir, SLOPE_DOWN, 99) >= need;
  // a ramp up out of a pit goes on until the feet are at the height of the ledge (also in the
  // moments a stroke lifts the Wühler off the ground)
  if (c.ramp && c.y + 10 <= c.ramp.top + 1) c.ramp = null; // arrived: walk on
  const R = c.ramp;
  if (R && (c.digging || recent) && Math.abs(I.ax) > 0.35 && R.dir === dir && c.y + 10 > R.top + 1)
    // (the whole body: near the top the head is already out in the air)
    if (digZone(c, dir, -SLOPE_UP, 9) >= 1) return 'ramp';
  if (!c.digging && !recent) c.ramp = null;
  if (Math.abs(I.ax) > 0.35 && hold) {
    // dig when the way is blocked (a wall or a ledge too high to step onto) and you keep
    // pushing for a moment – a short bump against a step does not dig yet
    const blocked = !free(c.x + dir * 0.7, c.y, 6, 10) && !free(c.x + dir * 0.7, c.y - 3, 6, 10);
    c.pushT = blocked ? (c.pushT || 0) + 1 : 0;
    const push = blocked && (recent || c.pushT > (G.jumpBtn ? 18 : 8));
    // in a pit or a cave (below the surface) an earth wall too high for a jump: dig a ramp up
    // instead of a tunnel straight in (climb.js)
    // (not from a lift's cab: there the shaft wall goes up to the surface, and you want a tunnel)
    if (push && !c.digging && !onLift && c.y > surf[Math.max(0, Math.min(W - 1, Math.floor(c.x + 3)))] + 12) {
      const L = rampHere(c, dir);
      if (L && digZone(c, dir, -SLOPE_UP, 4) >= 3) {
        c.ramp = { dir, top: L.top };
        return 'ramp';
      }
    }
    if (c.digging || push) return digZone(c, dir, 0, 9) >= 2 ? 'side' : false;
  } else c.pushT = 0;
  return false;
}
function digAt(cx, cy, r) {
  const r2 = r * r;
  for (let y = Math.floor(cy - r); y <= cy + r; y++) {
    if (y < 0 || y >= H) continue;
    for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      if (x < 0 || x >= W) continue;
      const dx = x + 0.5 - cx,
        dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > r2) continue;
      digCell(x, y);
    }
  }
  spawnFromDig(cx, cy);
}
// colours of the cells dug last (taken from the texture, so crumbs match the ground)
const crumbCols = [];
let crumbN = 0;
const CRUMB = {
  [EARTH]: '#7d5230',
  [SAND]: '#d9b56a',
  [LOAM]: '#b07a45',
  [ORE]: '#9a5a46',
  [COAL]: '#3b3735',
  [GEM]: '#b6f6ff',
  [GOLD]: '#ffe066',
  [ROCK]: '#8a847c',
  [GLASS]: '#d2f2ee',
};
// removes one cell of diggable earth and returns its material (0 if nothing was dug).
// paced: a Wühler's stroke, whose pace already follows the hardness; other diggers (machines)
// chip through rock only now and then. acc: who collects the dust for nuggets, ore and coal
// (the Wühler or machine digging; the world for the rest), so loot falls where it was dug
function digCell(x, y, paced = false, acc = G) {
  const i = y * W + x,
    m = mat[i];
  if (m === ROCK) {
    if (deepRock(x, y)) return 0;
    if (!hasTool('pick') || (!paced && rnd() > 0.3)) return 0;
  } else if (m !== EARTH && m !== SAND && m !== GOLD && m !== LOAM && m !== ORE && m !== COAL && m !== GEM && m !== GLASS) return 0;
  // a Wühler's stroke throws its crumbs on the strike (see digHit); it only notes their colours
  if (paced) {
    if (rnd() < 0.2) crumbCols[crumbN++ & 7] = cssOf(i);
  } else if (rnd() < 0.14)
    parts.push({
      x,
      y,
      vx: (rnd() - 0.5) * 1.4,
      vy: -rnd() * 1.2,
      l: 20 + rnd() * 10,
      c: CRUMB[m],
      s: rnd() < 0.3 ? 2 : 1,
    });
  if (m === GOLD) {
    acc.goldDust = (acc.goldDust || 0) + 1;
    // the last bit of a vein: what is left over makes a nugget if it is at least half of one
    const gs = goldStep(x, y);
    if (acc.goldDust % gs >= gs / 2 && !goldNear(x, y)) acc.veinEnd = true;
    if (!paced && rnd() < 0.25) parts.push({ x, y, vx: (rnd() - 0.5) * 1.2, vy: -rnd() * 1.4, l: 25, c: '#ffe066', b: 1 });
  } else if (m === EARTH) acc.earthDug = (acc.earthDug || 0) + 1;
  else if (m === LOAM) acc.loamDug = (acc.loamDug || 0) + 1;
  else if (m === ORE) acc.oreDug = (acc.oreDug || 0) + 1;
  else if (m === COAL) acc.coalDug = (acc.coalDug || 0) + 1;
  else if (m === GEM) acc.gemDug = (acc.gemDug || 0) + 1;
  heroEvent(acc, 'dig');
  mat[i] = AIR;
  bg[i] = 1;
  markFresh(i);
  paint(i);
  onDig(x, y);
  return m;
}
const SCALE = [1, 1.125, 1.25, 1.333, 1.5, 1.667, 1.875, 2];
// any gold left around a cell that is being dug (the cell itself not counted)
function goldNear(x, y) {
  for (let yy = Math.max(0, y - 3); yy <= Math.min(H - 1, y + 3); yy++)
    for (let xx = Math.max(0, x - 3); xx <= Math.min(W - 1, x + 3); xx++)
      if (mat[yy * W + xx] === GOLD && (xx !== x || yy !== y)) return true;
  return false;
}
// how many dug gold pixels make a nugget: in free play the deeper the richer (like SteamWorld
// Dig: going deep pays): 16 near the surface, 14 from 20 m, 12 from 40 m, 10 from 60 m down
function goldStep(x, y) {
  if (!G.richDeep) return 16;
  const d = y - surf[Math.max(0, Math.min(W - 1, Math.round(x)))];
  return d >= 240 ? 10 : d >= 160 ? 12 : d >= 80 ? 14 : 16;
}
function spawnFromDig(cx, cy, acc = G) {
  const step = goldStep(cx, cy);
  if (acc.veinEnd) {
    acc.veinEnd = false;
    if (acc.goldDust % step >= step / 2) acc.goldDust += step - (acc.goldDust % step);
    else acc.goldDust -= acc.goldDust % step;
  }
  while (acc.goldDust >= step) {
    acc.goldDust -= step;
    spawnItem('nug', cx - 1, cy - 1, (rnd() - 0.5) * 1.5, -1.4, 10);
    // the nugget pops out with a flash; nuggets in quick succession climb up the scale
    flashes.push({ x: cx, y: cy, r: 5, l: 6 });
    glint(cx, cy);
    acc.nugN = G.frame - (acc.nugT ?? -999) < 150 ? Math.min(7, (acc.nugN || 0) + 1) : 0;
    acc.nugT = G.frame;
    sfx('nug', cx, cy, 1, SCALE[acc.nugN]);
  }
  if (acc.oreDug >= 45) {
    acc.oreDug = 0;
    spawnItem('ore', cx - 1, cy - 2, rnd() - 0.5, -1, 20);
    sfx('pick', cx, cy);
  }
  if (acc.coalDug >= (G.coalStep || 45)) {
    acc.coalDug = 0;
    spawnItem('coal', cx - 1, cy - 2, rnd() - 0.5, -1, 20);
    sfx('pick', cx, cy);
  }
  if (acc.gemDug >= 24) {
    acc.gemDug = 0;
    spawnItem('gem', cx - 1, cy - 2, rnd() - 0.5, -1.2, 10);
    track('gem');
    sfx('coin', cx, cy);
  }
  if (acc.loamDug >= 90) {
    acc.loamDug = 0;
    spawnItem('loam', cx - 2, cy - 2, rnd() - 0.5, -1, 20);
  }
  if (acc.earthDug >= 260) {
    acc.earthDug = 0;
    spawnItem(rnd() < 0.3 ? 'flint' : 'rock', cx - 1, cy - 2, rnd() - 0.5, -1, 30);
  }
}
// what else comes off with the strike: sand and coal dust, sparks from hard stone
const DUST = {
  [SAND]: { n: 3, c: ['rgba(232,206,150,0.35)', 'rgba(215,186,128,0.3)'], s: 2, g: -0.004, l: 35 },
  [EARTH]: { n: 1, c: ['rgba(120,84,52,0.3)'], s: 2, g: -0.003, l: 25 },
  [LOAM]: { n: 1, c: ['rgba(150,104,62,0.3)'], s: 2, g: -0.003, l: 25 },
  [COAL]: { n: 3, c: ['rgba(38,34,32,0.5)', 'rgba(60,56,52,0.4)'], s: 2, g: -0.003, l: 40 },
  [ORE]: { n: 2, c: ['#ffd27a', '#fff3c0'], s: 1, g: 0.05, l: 7, spark: 1 },
  [GEM]: { n: 2, c: ['#d8fbff', '#ffffff'], s: 1, g: 0.03, l: 9, spark: 1 },
  [ROCK]: { n: 3, c: ['#fff3c0', '#ffd27a', '#ffffff'], s: 1, g: 0.05, l: 7, spark: 1 },
  [GRANITE]: { n: 3, c: ['#fff3c0', '#ffd27a'], s: 1, g: 0.05, l: 7, spark: 1 },
};
const DIGSND = { [SAND]: 'digSand', [LOAM]: 'digLoam', [COAL]: 'digCoal', [ORE]: 'digOre', [GEM]: 'digOre', [ROCK]: 'digRock', [GRANITE]: 'digRock', [GLASS]: 'digRock' };
// the moment the pick strikes: sound, a shake in rock, a short buzz on the phone
const STRIKE = 0.6;
// frames of one swing of the pick in earth (longer in hard ground); only the look and the sound:
// the push into the face averages out over a swing, so the digging pace stays the same (was 11)
const DIG_BEAT = 18;
function digHit(c, slope) {
  const fx = c.x + 3 + c.face * 6,
    fy = c.y + 5 + slope * 6;
  let m = mat[Math.floor(fy) * W + Math.floor(fx)];
  if (!HARD[m] && m !== GRANITE) m = c.digM || EARTH;
  sfx(DIGSND[m] || 'dig', c.x, c.y);
  if (m === GOLD || m === GEM) {
    sfx('ting', c.x, c.y);
    glint(fx, fy);
  }
  // crumbs fly back from the face, plus dust, sparks or soot depending on the ground
  const full = parts.length < (G.res === 1 ? 300 : 700);
  const n = full ? 3 + Math.floor(rnd() * 3) : 1;
  for (let k = 0; k < n; k++)
    parts.push({
      x: fx + (rnd() - 0.5) * 3,
      y: fy + (rnd() - 0.5) * 6,
      vx: -c.face * (0.3 + rnd() * 0.9),
      vy: -0.4 - rnd() * 1.1,
      l: 45 + rnd() * 30,
      c: crumbCols[Math.floor(rnd() * Math.min(8, crumbN))] || CRUMB[m] || CRUMB[EARTH],
      s: rnd() < 0.4 ? 2 : 1,
      b: 1,
    });
  if (full) {
    const fx2 = DUST[m];
    if (fx2)
      for (let k = 0; k < fx2.n; k++)
        parts.push({
          x: fx + (rnd() - 0.5) * 2,
          y: fy + (rnd() - 0.5) * 5,
          vx: fx2.spark ? (rnd() - 0.5) * 2.4 : -c.face * rnd() * 0.4 + (rnd() - 0.5) * 0.2,
          vy: fx2.spark ? -rnd() * 1.4 : -0.1 - rnd() * 0.2,
          l: fx2.l + rnd() * 10,
          c: fx2.c[k % fx2.c.length],
          s: fx2.s,
          g: fx2.g,
        });
  }
  if (c === sel_()) {
    if (m === ROCK || m === GRANITE) G.shake = Math.max(G.shake, 1.1);
    buzz(m === ROCK || m === GRANITE ? 14 : 7);
  }
}
function nearTree(c) {
  for (const t of trees) {
    if (t.fall) continue;
    if (Math.abs(c.x + 3 - t.x) < 8 && Math.abs(c.y + 10 - t.gy) < 5) return t;
  }
  return null;
}
const NOIN = { ax: 0, ay: 0, dig: false, jumpP: false, jumpUp: false, throwP: false, actP: false };
// share of the old digging pace for the players' Wühler (and bots), over the whole stroke
const DIG_PACE = 0.8;
// top walking speeds in landscape pixels per frame (was 1.05 for everyone)
const WALK = 0.85,
  HELPER_WALK = 0.6;
function updDigger(c, I) {
  // wooden stairs and bridges hold the Wühler only from above (see setPlat)
  if (c.dropT > 0) c.dropT--;
  setPlat(c.vy < 0 || c.dropT > 0 ? 2 : 1);
  updBody(c, I);
  setPlat(0);
}
function updBody(c, I) {
  if (c.ride != null && !c.dead) return; // sitting in a vehicle: the vehicle moves it
  // (automatic digging is part of a player's input; helpers dig on purpose)
  // (pushing or digging against deep rock: why it does not give)
  if ((I.dig || Math.abs(I.ax) > 0.35) && !c.dead) gateHint(c, Math.abs(I.ax) > 0.3 ? Math.sign(I.ax) : c.face);
  if (I.auto && !I.dig && !c.dead) {
    const d = wantsDig(c, I);
    if (d) {
      I.dig = true;
      // pushing up into earth digs upwards instead of jumping or grabbing the ceiling
      if (d === 'up') I.jumpP = I.jumpUp = false;
      // a ramp out of a pit: the same slant as pushing up and sideways
      if (d === 'ramp') I = { ...I, ay: -0.8, jumpP: false, jumpUp: false };
      // digging wins over climbing or hanging when you push into earth
      if (d === 'up' || d === 'side' || d === 'ramp') c.hangle = c.climb = false;
    }
  }
  if (c.dead) {
    c.deadT++;
    c.vy = Math.min(c.vy + 0.17, 4);
    moveBody(c, c.vx * 0.9, c.vy, 0);
    c.vx *= 0.9;
    return;
  }
  if (c.hurt > 0) c.hurt--;
  if (c.safeT > 0) c.safeT--;
  unstuck(c);
  const mBody = midMat(c, 0.6),
    mHead = midMat(c, 0.1),
    mFeet = midMat(c, 0.95);
  const inLiq = LIQ[mBody],
    headLiq = LIQ[mHead];
  if (inLiq && !c.wasLiq && c.vy > 1) {
    splash(c.x + 1, c.y + 5, 10);
    sfx('splash', c.x, c.y);
  }
  c.wasLiq = inLiq;
  if (mBody === LAVA || mFeet === LAVA) {
    hurt(c, 1.1, true);
    if (G.frame % 20 === 0) sfx('hurt', c.x, c.y);
    if (!c.tumble && rnd() < 0.04) {
      c.vy = -2.6;
    }
    if (rnd() < 0.3)
      parts.push({ x: c.x + rnd() * 6, y: c.y + rnd() * 10, vx: 0, vy: -0.6, l: 15, c: '#ffb03a', g: -0.01 });
  }
  if (mBody === ACID || mHead === ACID) hurt(c, 0.3, true);
  if ((mBody === LAVA || mFeet === LAVA) && c.burn < 120) c.burn = 240;
  // a burning Wühler in oil sets it alight (fire.js)
  if (c.burn > 0 && (mBody === OIL || mFeet === OIL)) igniteNear(c.x + 3, c.y + 9, 2);
  if (c.burn > 0) {
    c.burn -= roleOf(c) === 'nora' ? 1.25 : 1;
    hurt(c, 0.12, true);
    if (rnd() < 0.5)
      parts.push({
        x: c.x + rnd() * 6,
        y: c.y + rnd() * 8,
        vx: (rnd() - 0.5) * 0.3,
        vy: -0.5 - rnd() * 0.5,
        l: 12,
        l0: 12,
        pal: FX_PAL.spark,
        g: -0.01,
      });
    if (mBody === WATER || mHead === WATER || (G.rainT > 0 && rnd() < 0.01)) {
      c.burn = 0;
      sfx('hiss', c.x, c.y);
      for (let q = 0; q < 6; q++)
        parts.push({ x: c.x + 3, y: c.y + 2, vx: (rnd() - 0.5) * 0.5, vy: -0.6, l: 30, c: '#e8eef2', g: -0.004 });
    }
    if (G.frame % 40 === 0) sfx('crackle', c.x, c.y);
  }
  // a spider's poison (objects.js): costs about ten energy over three seconds (bubbles: render.js)
  if (c.poison > 0) {
    c.poison -= roleOf(c) === 'nora' ? 1.25 : 1;
    hurt(c, 0.055, true);
  }
  // frost from the ice king's shards (iceking.js): slower for three seconds
  if (c.frost > 0) {
    c.frost--;
    if (G.frame % 8 === 0 && parts.length < 1400) parts.push({ x: c.x + rnd() * 6, y: c.y + rnd() * 8, vx: 0, vy: -0.2, l: 16, c: '#e6f6ff' });
  }
  if (headLiq) {
    c.breath -= hasGift(c, 'lung') ? 0.067 : 0.2;
    if (c.breath <= 0) {
      c.breath = 0;
      hurt(c, 0.35, true);
    }
  } else c.breath = Math.min(100, c.breath + 1.5);
  if (c.dead) return;
  // AI for idle diggers: get out of liquids
  if (I === NOIN && headLiq) I = { ...NOIN, ay: -1 };

  if (c.tumble) {
    c.vy = Math.min(c.vy + 0.17, 4.5);
    if (inLiq) {
      c.vx *= 0.92;
      c.vy *= 0.92;
    }
    const vx0 = c.vx,
      vy0 = c.vy;
    fallTrack(c, inLiq);
    const ty0 = c.y;
    const [bx, by] = moveBody(c, c.vx, c.vy, 0);
    fallMoved(c, ty0);
    if (bx) c.vx = -vx0 * 0.4;
    if (by) {
      // (tumbling down a long way hurts by the height too; the bounces start a fresh fall)
      const d = fallDamage(c, fallHeight(c));
      if (d > 0) hurt(c, d);
      c.fallH = 0;
      c.vy = vy0 > 1 ? -vy0 * 0.3 : 0;
      c.vx *= 0.8;
    }
    c.rot += c.vx * 0.35 + (by ? 0 : 0.08 * Math.sign(c.vx || 1));
    const onG = !free(c.x, c.y + 1, 6, 10);
    if (onG && Math.abs(c.vx) < 0.35 && Math.abs(c.vy) < 0.6) {
      c.getup++;
      c.vx *= 0.7;
      if (c.getup > 30) {
        c.tumble = false;
        c.rot = 0;
      }
    }
    if (inLiq) {
      c.getup += 2;
      if (c.getup > 30) {
        c.tumble = false;
        c.rot = 0;
      }
    }
    return;
  }
  // the grappling hook pulls the Wühler up onto a ledge (climb.js)
  // (held by the hook, a wall or a ceiling: a fall so far does not count on)
  if (updHook(c, I)) return void (c.fallH = 0);
  // bridge building
  if (c.bridge) {
    const b = c.bridge;
    b.n++;
    if (b.n % 2 === 0) {
      const k = b.n / 2,
        x = Math.floor(b.x0 + c.face * k),
        y = Math.floor(b.y0 + b.dy * k);
      for (let t = 0; t < b.th; t++) {
        const yy = y + t;
        if (x >= 0 && x < W && yy >= 0 && yy < H) {
          const i = yy * W + x;
          if (mat[i] === AIR || LIQ[mat[i]]) {
            mat[i] = b.m;
            paint(i);
          }
        }
      }
      if (k % 4 === 0) sfx('hammer', c.x, c.y);
    }
    if (b.n >= b.len || (Math.abs(I.ax) > 0.5 && Math.sign(I.ax) !== c.face) || I.jumpP) c.bridge = null;
    c.vx = c.vy = 0;
    c.anim += 0.2;
    return;
  }
  // chopping
  if (c.chop) {
    const t = c.chop;
    if (t.fall || Math.abs(I.ax) > 0.5 || I.jumpP || I.dig) {
      c.chop = null;
    } else {
      c.face = Math.sign(t.x - (c.x + 3)) || c.face;
      t.hp--;
      c.anim += 0.25;
      if (G.frame % 14 === 0) {
        sfx('chop', c.x, c.y);
        for (let q = 0; q < 3; q++)
          parts.push({ x: t.x, y: t.gy - 4, vx: (rnd() - 0.5) * 1.5, vy: -rnd() * 1.2, l: 20, c: '#d9b98a' });
      }
      if (t.hp <= 0) {
        t.fall = c.face;
        track('chop');
        c.chop = null;
        sfx('creak', t.x, t.gy);
      }
      c.vx = 0;
    }
    if (c.chop) return;
  }
  // pushing down while standing on a wooden stair or bridge: drop through it
  if (I.ay > 0.55 && Math.abs(I.ax) < 0.5 && !c.climb && !c.hangle && !c.dropT && !free(c.x, c.y + 1, 6, 10)) {
    setPlat(2);
    if (free(c.x, c.y + 1, 6, 10)) {
      c.dropT = 10;
      I = { ...I, dig: false };
    } else setPlat(1);
  }
  // a monster right in front: the dig button – or walking into it with automatic digging –
  // strikes it with the pick (or the sword) instead of digging on (combat.js)
  if (c.pid != null && !c.climb && !c.hangle && (I.dig || (I.auto && Math.abs(I.ax) > 0.35))) {
    const f = Math.abs(I.ax) > 0.25 ? Math.sign(I.ax) : c.face;
    if (strikeAhead(c, f)) {
      if (c.digging) c.digEnd = G.frame;
      c.digging = false;
      I = { ...I, dig: false };
    }
  }
  const contact = !boxFree(c.x - 3, c.y - 3, 12, 16);
  if (I.dig && contact && !c.climb && !c.hangle) {
    // Classic digging: only horizontal or slanted, never straight up/down
    if (Math.abs(I.ax) > 0.25) c.face = Math.sign(I.ax);
    // snap to three directions: straight, slanted down, slanted up (same steepness)
    const mag = Math.hypot(I.ax, I.ay);
    const raw = mag < 0.3 ? 0 : Math.atan2(I.ay, Math.max(0.001, Math.abs(I.ax)));
    // (helpers pass their own slope: they may dig down more steeply to reach ore)
    let slope = I.slope !== undefined ? I.slope : raw > 0.45 ? SLOPE_DOWN : raw < -0.45 ? -SLOPE_UP : 0;
    // the first blow comes right away; after a moment's break the beat just goes on
    if (!c.digging && !(G.frame - (c.digEnd ?? -99) < 20)) {
      c.digPh = 0.45;
      c.digH = 1;
    }
    // a player's tunnel bends into a new direction over a few strokes instead of a sharp kink
    if (I.slope === undefined) {
      if (c.digging && c.digF === c.face) slope = c.digS += (slope - c.digS) * 0.3;
      c.digS = slope;
      c.digF = c.face;
    }
    const len = Math.hypot(1, slope);
    c.digging = true;
    c.digDir = [c.face / len, slope / len];
    const h = digStroke(c, c.face, slope);
    if (h) c.digH += (h - c.digH) * 0.3;
    c.vx = c.vy = 0;
    // the pick swings in a beat (longer in hard ground): wind up, strike, and after the strike
    // the Wühler pushes on into the loosened earth; on average as fast as the material allows
    const ph0 = c.digPh;
    // (G.digBoost: sharper picks from the Kristallstollen, free play alone only)
    // (the diamond pick: hard ground – rock, ore, coal, gems – half as fast again, tools.js)
    const tier = pickTier() === 2 && c.digH > 1.1 ? 1.5 : 1;
    // (DIG_PACE: the players' Wühler and bots dig at a calmer pace; the helpers keep theirs)
    const pace = c.pid != null ? DIG_PACE : 1;
    c.digPh += (pace * digFactor(c, c.digH <= 1.1) * (G.digBoost || 1) * tier * (hasGift(c, 'dig') ? 1.4 : 1) * (c.digT > 0 ? 1.5 : 1)) / (DIG_BEAT * c.digH);
    if (c.digPh >= 1) c.digPh -= 1;
    if (ph0 < STRIKE && c.digPh >= STRIKE) digHit(c, slope);
    // gold and gems just ahead glitter in the face before the pick gets there
    if (G.frame % 6 === 0) {
      const gx = Math.floor(c.x + 3 + c.face * (7 + rnd() * 8)),
        gy = Math.floor(c.y + rnd() * 10 + slope * 8),
        gm = gx >= 0 && gx < W && gy >= 0 && gy < H ? mat[gy * W + gx] : AIR;
      if (gm === GOLD || gm === GEM) parts.push({ x: gx, y: gy, vx: 0, vy: 0, l: 10, c: '#fffbe0', g: 0 });
    }
    const surge = c.digPh >= STRIKE && c.digPh < STRIKE + 0.25 ? 1.9 : 0.7;
    const sp = (((hasTool('pick') ? 0.8 : 0.55) * tier * pace) / c.digH) * surge * (G.digBoost || 1) * digFactor(c, c.digH <= 1.1);
    moveBody(c, (c.face * sp) / len, (slope * sp) / len, 3);
    c.anim += 0.3;
    return;
  }
  if (c.digging) c.digEnd = G.frame;
  c.digging = false;
  if (c.climb || c.hangle) c.fallH = 0;
  if (c.climb) {
    climbUpd(c, I);
    return;
  }
  if (c.hangle) {
    hangleUpd(c, I);
    return;
  }

  const onG = !free(c.x, c.y + 1, 6, 10);
  // frames in the air, for the jump and fall poses (diggerhi.js); a step down does not count
  c.airT = onG || inLiq ? 0 : (c.airT || 0) + 1;
  // walking pace: the players' Wühler WALK, the helpers clearly slower on the ground (HELPER_WALK;
  // in the air they keep the old pace, so the jumps of their planned paths still reach)
  const helper = c.pid == null && !c.bot;
  let tvx = Math.abs(I.ax) < 0.25 ? 0 : I.ax * (inLiq ? 0.6 : helper && !onG ? 1.05 : helper ? HELPER_WALK : WALK) * (c.frost > 0 ? 0.55 : 1);
  // starting off from standing, and stopping from a run, for the poses (diggerhi.js)
  if (onG && Math.abs(I.ax) > 0.25 && Math.abs(c.vx) < 0.15 && G.frame - (c.startF ?? -99) > 12) c.startF = G.frame;
  if (onG && Math.abs(I.ax) < 0.25 && Math.abs(c.vx) > 0.7 && G.frame - (c.stopF ?? -99) > 12) c.stopF = G.frame;
  if (Math.abs(I.ax) > 0.25) {
    // turning round from a run: the boots skid
    if (onG && Math.sign(I.ax) !== c.face && Math.abs(c.vx) > 0.7) dust(c.x + 3 - c.face * 2, c.y + 9, 2, '#b89a76');
    if (Math.sign(I.ax) !== c.face) c.turnF = G.frame; // (a turn frame follows, diggerhi.js)
    c.face = Math.sign(I.ax);
  }
  if (roleOf(c) === 'bruno' && activeSkill(c) && !c.heroQuick && c.inv.length >= 4) tvx *= 1.25;
  // (right after a monster's strike the Wühler steers in the air as on the ground: the push is
  // a shove, not a throw, so you can strike back or dodge at once; objects.js)
  const shoved = c.safeT > 40 && Math.abs(I.ax) > 0.25;
  c.vx += (tvx - c.vx) * (onG || shoved ? 0.4 : inLiq ? 0.15 : 0.1);
  if (inLiq) {
    c.vy += 0.04;
    c.vy *= 0.9;
    if (I.ay < -0.4) c.vy -= 0.12;
    if (I.ay > 0.4) c.vy += 0.06;
  } else c.vy = Math.min(c.vy + 0.17, 4.5);
  let jumped = false;
  const riding = builds.some(b => b.cs && b.done && onCase(c, b.cs));
  // forgiving jumps for the players (like Celeste and SteamWorld Dig): a few frames after running
  // off an edge a jump still counts ("coyote time"), and a jump pressed just before landing is
  // done on landing. Helpers and bots jump as before, so their paths and the levels stay the same
  const player = c.pid != null && !c.bot;
  if (onG) c.lastG = G.frame;
  const coyote = player && !onG && !inLiq && c.vy >= 0 && G.frame - (c.lastG ?? -99) <= COYOTE;
  if (player && I.jumpP && !onG && !inLiq && !coyote) c.jBuf = G.frame;
  const buffered = player && onG && !riding && G.frame - (c.jBuf ?? -99) <= JUMP_BUF;
  if ((I.jumpP && !(riding && I.jumpUp)) || buffered) {
    if (onG || coyote) {
      c.vy = -2.55;
      jumped = true;
      c.lastG = c.jBuf = -99;
      sfx('jump', c.x, c.y);
    } else if (inLiq) {
      c.vy = -1.8;
      jumped = true;
    }
  }
  const fallV = c.vy;
  // (a fall that ended exactly on the ground's edge, with nothing in the way of the last step:
  // its landing counts now, before the count starts afresh)
  if (onG && !inLiq && c.fallH > 0) landFall(c);
  fallTrack(c, onG || inLiq);
  setPlat(c.vy < 0 || c.dropT > 0 ? 2 : 1);
  const fy0 = c.y;
  let [bx, by] = moveBody(c, c.vx, c.vy, onG ? 3 : 0);
  fallMoved(c, fy0);
  if (bx && onG && tvx && !inLiq) {
    // walked under a wooden stair until it reaches the feet: step up onto it
    setPlat(2);
    const stair = free(c.x + c.face, c.y, 6, 10);
    setPlat(1);
    if (stair)
      for (let u = 4; u <= 8; u++)
        if (free(c.x + c.face, c.y - u, 6, 10)) {
          c.x += c.face;
          c.y -= u;
          bx = false;
          break;
        }
  }
  if (by && fallV > 1.6) {
    c.sqT = G.frame;
    if (fallV <= 3.9) sfx('land', c.x, c.y);
  }
  // every landing puffs a little dust, a hard one a lot
  if (by && fallV > 1.2) dust(c.x, c.y + 9, Math.max(2, Math.round(fallV * 2)), '#b89a76');
  if (by) {
    // (the fall's damage: landFall; a bump against a ceiling may hang you from it)
    if (!landFall(c) && G.climbOn && fallV < -1 && !inLiq && !boxFree(c.x, c.y - 1, 6, 1)) {
      // hanging from ceilings and climbing walls are optional (off by default)
      c.hangle = true;
      c.vx = c.vy = 0;
      return;
    }
    c.vy = 0;
  }
  if (bx) {
    if (G.climbOn && !inLiq && Math.abs(I.ax) > 0.3) {
      c.climb = true;
      c.face = Math.sign(I.ax);
    }
    c.vx = 0;
  }
  if (onG && !jumped && c.vy >= 0 && free(c.x, c.y + 1, 6, 10)) {
    for (let s = 1; s <= 3; s++)
      if (!free(c.x, c.y + s + 1, 6, 10)) {
        c.y += s;
        break;
      }
  }
  if (onG) c.anim += Math.abs(c.vx) * 0.35;
  else if (inLiq) c.anim += 0.12;
  if (onG && Math.abs(c.vx) > 0.8 && G.frame % 12 === 0) {
    dust(c.x, c.y + 9, 1, '#b89a76');
    sfx('step', c.x, c.y, 0.6);
  }
}
function climbUpd(c, I) {
  const f = c.face,
    sideX = f > 0 ? Math.floor(c.x) + 6 : Math.floor(c.x) - 1,
    y0 = Math.floor(c.y);
  let wall = false;
  for (let yy = y0; yy < y0 + 10; yy++)
    if (solid(sideX, yy)) {
      wall = true;
      break;
    }
  if (!wall) {
    c.climb = false;
    if (free(c.x + f * 2, c.y, 6, 10)) c.x += f * 2;
    c.vx = f * 0.6;
    c.vy = -0.4;
    return;
  }
  if (I.jumpP && !I.jumpUp) {
    c.climb = false;
    c.face = -f;
    c.vx = -f * 1.6;
    c.vy = -2.1;
    sfx('jump', c.x, c.y);
    return;
  }
  if (I.ax * f < -0.4) {
    c.climb = false;
    c.vx = -f * 0.6;
    return;
  }
  const up = I.ay < -0.3 || I.ax * f > 0.3,
    down = I.ay > 0.4;
  if (up) {
    if (free(c.x, c.y - 0.7, 6, 10)) {
      c.y -= 0.7;
      c.anim += 0.25;
    } else if (!boxFree(c.x, c.y - 1, 6, 1)) {
      c.climb = false;
      c.hangle = true;
    }
  } else if (down) {
    if (free(c.x, c.y + 0.7, 6, 10)) {
      c.y += 0.7;
      c.anim += 0.25;
    } else c.climb = false;
  }
  c.vx = c.vy = 0;
}
function hangleUpd(c, I) {
  c.vx = c.vy = 0;
  if (I.ay > 0.4 || (I.jumpP && !I.jumpUp)) {
    c.hangle = false;
    c.vy = 0.5;
    return;
  }
  const ceil = x => {
    const x0 = Math.floor(x),
      y = Math.floor(c.y) - 1;
    for (let xx = x0 + 1; xx < x0 + 5; xx++) if (solid(xx, y)) return true;
    return false;
  };
  if (!ceil(c.x)) {
    c.hangle = false;
    return;
  }
  if (Math.abs(I.ax) > 0.3) {
    const s = Math.sign(I.ax) * 0.6;
    c.face = Math.sign(I.ax);
    if (free(c.x + s, c.y, 6, 10) && ceil(c.x + s)) {
      c.x += s;
      c.anim += 0.2;
    } else if (!free(c.x + s, c.y, 6, 10)) {
      c.hangle = false;
      c.climb = true;
    }
  }
}
function onCase(e, cs) {
  return !e.climb && Math.abs(e.y + e.h - cs.y) < 1.5 && e.x + e.w > cs.x && e.x < cs.x + 12;
}
function doThrow(c, I) {
  // a weapon chosen in the hotbar: the button uses it, whatever is in the bag (like Terraria)
  if (c.wield && !hasTool(c.wield)) c.wield = null;
  if (I.throwP && c.wield === 'sword' && c.ride == null && !c.climb && !c.tumble) return swing(c);
  // (the bow chosen: a press of E shoots the way you walk; on a touch screen the button sends
  // its own 'shoot' command with the direction it was dragged, see input.js)
  if (I.throwP && c.wield === 'bow' && !c.climb && !c.tumble && hasBow(c))
    return shootOrTip(c, { ax: 0, ay: 0, aim: true });
  if (I.throwP && !c.inv.length && !c.climb && !c.tumble && hasBow(c)) return shootOrTip(c, I);
  if (!I.throwP || !c.inv.length || c.climb || c.tumble) return;
  if (c.ride != null) return; // vehicles use Throw themselves (catapult, airship)
  let vx = c.face * 2.5 + c.vx * 0.5,
    vy = -2;
  if (I.ay < -0.4) {
    vx = c.face * 1.4;
    vy = -3.2;
  } else if (I.ay > 0.4) {
    vx = c.face * 0.5;
    vy = 0;
  }
  throwItem(c, vx, vy);
}
function throwItem(c, vx, vy) {
  if (c.isel >= c.inv.length) c.isel = c.inv.length - 1;
  const t = c.inv.splice(c.isel, 1)[0];
  if (c.isel >= c.inv.length) c.isel = Math.max(0, c.inv.length - 1);
  const it = spawnItem(t, c.x + 2 + c.face * 3, c.y + 1, vx, vy, 40, c);
  if (t === 'flint') it.armed = true;
  if (t === 'tnt') it.fuse = 110;
  c.throwF = G.frame; // visual release/follow-through; the item already follows its original flight
  sfx('throw', c.x, c.y);
}
// An aimed throw (the "Wurf" button dragged like an aiming stick, see input.js): the thing in
// hand flies in the dragged direction; a long drag throws farther than a short one
const TOSS_MIN = 1.6,
  TOSS_MAX = 3.8;
const canToss = c =>
  !!c && !c.dead && c.ride == null && !c.climb && !c.tumble && c.inv.length > 0 && !c.wield;
function tossVel(c, a) {
  const m = Math.hypot(a.ax, a.ay) || 1,
    sp = TOSS_MIN + (TOSS_MAX - TOSS_MIN) * clamp(a.p ?? 1, 0, 1);
  return [(a.ax / m) * sp, (a.ay / m) * sp];
}
register('toss', (c, { dx = 0, dy = 0, p = 1 } = {}) => {
  if (!canToss(c)) return;
  if (Math.hypot(dx, dy) < 0.3) return doThrow(c, { ...NOIN, throwP: true });
  if (Math.abs(dx) > 0.2) c.face = Math.sign(dx);
  const [vx, vy] = tossVel(c, { ax: dx, ay: dy, p });
  throwItem(c, vx, vy);
});
// where an aimed throw would fly (the dotted line while aiming): steps like updItems in the air
function tossPath(c, a) {
  const f = Math.abs(a.ax) > 0.2 ? Math.sign(a.ax) : c.face;
  let x = c.x + 2 + f * 3 + 1,
    y = c.y + 2;
  let [vx, vy] = tossVel(c, a);
  const pts = [];
  for (let t = 0; t < 90; t++) {
    vy += 0.15;
    x += vx;
    y += vy;
    if (solid(Math.floor(x), Math.floor(y))) break;
    if (t % 2 === 1) pts.push([x, y]);
  }
  return { pts, end: [x, y] };
}

// the "Schießen" button let go: dx/dy is where it was dragged (0, 0: a plain tap)
register('shoot', (c, { dx = 0, dy = 0 } = {}) => {
  if (c.dead || c.wield !== 'bow' || c.climb || c.tumble || !hasBow(c)) return;
  const m = Math.hypot(dx, dy);
  shootOrTip(c, m > 0.3 ? { ax: dx / m, ay: dy / m, aim: true } : { ax: 0, ay: 0, aim: true });
});
function shootOrTip(c, I) {
  if (canShoot(c)) return shoot(c, I);
  // a bow but no arrows: say where to get them (not more often than once a second)
  if (!(G.frame - (c.quiverTip ?? -1e9) < 60)) {
    c.quiverTip = G.frame;
    toast('Köcher leer – Pfeile in der Burg unter „Ausrüstung“ herstellen');
  }
}

// ---- Context action ----
function lorryNear(c) {
  return lorries.find(L => overlap(c, L, 3)) || null;
}
function context(c) {
  if (!c || c.dead) return { label: '—' };
  if (G.tutCtx?.(c)) return G.tutCtx(c); // (a spot of the tutorial: bridge, hearth; tutsteps.js)
  // vehicles: getting out and stopping the rail laying come first, getting in after the castle
  const vc = vehicleContext(c);
  if (vc && (c.ride != null || c.laying)) return vc;
  const sw = swordContext(c);
  if (sw) return sw;
  // (ui: a panel that opens on the device of the player who pressed the button)
  if (insideB(c, G.base)) return { label: 'Burg', ui: 'base' };
  // next to the wandering trader: his stall (merchant.js)
  const mc = merchantContext(c);
  if (mc) return mc;
  // on a ripe field: harvest (farm.js)
  const hv = farmContext(c);
  if (hv) return hv;
  if (vc) return vc;
  // at a shrine deep down: take its gift (shrines.js)
  const sh = shrineContext(c);
  if (sh) return sh;
  // at a storage chest deep down: put in or take out (crate.js)
  const cr = crateContext(c);
  if (cr) return cr;
  // at a great hoard (hoards.js; before a mushroom beside it)
  const hc = hoardContext(c);
  if (hc) return hc;
  // a glowing mushroom on a cave floor: pick it (potions.js)
  const pk = shroomContext(c);
  if (pk) return pk;
  // next to a lift's shaft, the cab somewhere else: call it here
  const lc = liftCall(c);
  if (lc) return lc;
  const ch = chestNear(c);
  if (ch) return { label: 'Öffnen', fn: () => openChest(ch) };
  const L = lorryNear(c);
  if (L) return { label: 'Lore', fn: () => lorryAct(c, L) };
  // next to a Fluffel with bread or a fish: feed it, and it comes along (pets.js)
  const pc = petContext(c);
  if (pc) return pc;
  // at water with a fishing rod: cast, or pull in (fishing.js; before a tree on the bank)
  const fc = fishContext(c);
  if (fc) return fc;
  // a potion chosen in the bag: drink it (potions.js; before climbing and felling)
  const po = potionContext(c);
  if (po) return po;
  // a torch in the hand, at a wall: set it (torches.js; before climbing and felling)
  const tc = torchContext(c);
  if (tc) return tc;
  const t = nearTree(c);
  if (t && !free(c.x, c.y + 1, 6, 10))
    return {
      label: 'Fällen',
      fn: () => {
        c.chop = t;
      },
    };
  // right at a wall: up onto it, to shoot from there (fort.js)
  const wc = wallContext(c);
  if (wc) return wc;
  // stuck below a ledge too high for a jump: stairs (climb.js)
  const up = climbContext(c);
  if (up) return up;
  const it = c.inv[c.isel];
  if (it === 'loam') return { label: 'Brücke', fn: () => startBridge(c, LOAM) };
  if (it === 'plank') return { label: 'Brücke', fn: () => startBridge(c, PLANK) };
  if (it === 'tnt')
    return {
      label: 'Zünden',
      fn: () => {
        c.inv.splice(c.isel, 1);
        const s = spawnItem('tnt', c.x + 2, c.y + 6, 0, 0, 999, c);
        s.fuse = 150;
        toast('Lauf!');
        sfx('fuse', c.x, c.y);
      },
    };
  return { label: 'Bauen', ui: 'build' };
}
// ---- calling the lift ----
// Standing at the top of the shaft or in a tunnel that meets it (the cab elsewhere), the action
// button calls the cab to your feet; it can only come as deep as it has already dug.
function liftCall(c) {
  if (c.ride != null || c.climb || c.hangle || c.tumble) return null;
  if (free(c.x, c.y + 2, 6, 10)) return null; // (on the ground)
  const feet = c.y + c.h;
  for (const b of builds) {
    const cs = b.cs;
    if (!cs || !b.done || onCase(c, cs)) continue;
    // beside the shaft (or at its rim), within a few pixels
    if (c.x + c.w < cs.x - 4 || c.x > cs.x + 16) continue;
    if (feet < cs.home - 3 || feet > (b.deep ?? cs.home) + 3) continue;
    // (at the rim up top: the cab's resting place)
    const to = feet < cs.home + 4 ? cs.home : Math.min(b.deep ?? cs.home, feet);
    if (Math.abs(to - cs.y) < 3 && b.call == null) continue; // (already here)
    return {
      label: 'Rufen',
      fn: () => {
        b.call = to;
        toast('Der Fahrstuhl kommt');
        sfx('lift', b.x, cs.y);
      },
    };
  }
  return null;
}
function startBridge(c, m) {
  if (c.climb || c.hangle || c.tumble) return;
  c.inv.splice(c.isel, 1);
  if (c.isel >= c.inv.length) c.isel = Math.max(0, c.inv.length - 1);
  const I = inputOf(c.pid);
  const dy = I.ay < -0.4 ? -0.5 : I.ay > 0.4 ? 0.5 : 0;
  c.bridge = {
    n: 0,
    x0: c.x + 3 + c.face * 4,
    y0: c.y + 10,
    dy,
    m,
    len: m === PLANK ? 84 : 56,
    th: m === PLANK ? 2 : 3,
  };
}
function lorryAct(c, L) {
  if (c.inv.length) {
    const n = Math.min(c.inv.length, 25 - L.items.length);
    if (n <= 0) {
      toast('Lore ist voll');
      return;
    }
    L.items.push(...c.inv.splice(0, n));
    c.isel = 0;
    toast('{n} Sachen in die Lore', { n });
    sfx('pick', c.x, c.y);
  } else if (L.items.length) {
    const n = Math.min(5, L.items.length);
    c.inv.push(...L.items.splice(L.items.length - n, n));
    toast('{n} Sachen genommen', { n });
    sfx('pick', c.x, c.y);
  } else toast('Lore ist leer');
}

export {
  gateHint,
  HARD,
  goldStep,
  canToss,
  tossPath,
  diggable,
  digZone,
  wantsDig,
  NOIN,
  climbUpd,
  context,
  digAt,
  digCell,
  doThrow,
  hangleUpd,
  hurt,
  killDigger,
  lorryAct,
  lorryNear,
  nearTree,
  onCase,
  liftCall,
  spawnFromDig,
  startBridge,
  startTumble,
  updDigger,
};
