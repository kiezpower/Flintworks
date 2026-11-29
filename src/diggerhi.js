import { minerAction, mobilityAction, minerIdentity } from './mineractions.js';
// In-game Wühler at double resolution: the lobby portrait art (16×20 texels = 8×10 landscape
// pixels) with animated legs, arms for climbing and hanging, tools and the held item.
import { drawMinerFrame, minerCap } from './minerart.js';
import { digTool } from './digtool.js';
import { heroPal } from './heroes.js';
import { outfitPal, parseSkin } from './skins.js';
import { ART, FIXED, hatRects } from './portrait.js';
import { shade } from './render.js';
import { ICOL, itemIcon } from './sprites.js';
import { G } from './state.js';
import { GEM, GRANITE, ORE, ROCK, SAND, rnd } from './world.js';

// leg rows for stand / stride / stand / passing (built on first use: portrait.js and this
// module import each other indirectly, so ART may not exist yet at load time)
let BODY, LEGS;
function init() {
  BODY = ART.slice(0, 16);
  LEGS = [
    ART.slice(16),
    ['...oPpppppppo...', '..oPpo....oppo..', '..oBBxo...oBBxo.', '..ooooo...ooooo.'],
    ART.slice(16),
    ['...oPpppppppo...', '....oPppppo.....', '....oBBxBBxo....', '....oooooooo....'],
  ];
}
// turning round: the Wühler faces the camera for a moment (cap brim, both eyes, belt buckle in the
// middle, legs side by side); the same palette keys as the portrait art (portrait.js)
const FRONT = [
  '.....oooooo.....',
  '....ohhCCCCo....',
  '...ohCCCCCCCo...',
  '..oCCCCCCCCCCo..',
  '.occcccccccccco.',
  '..orssssssssro..',
  '..orswesswesro..',
  '..orskssssskro..',
  '..odsssnnsssdo..',
  '...odssmmssdo...',
  '....oddssddo....',
  '...otLLLLLLto...',
  '..ottTTTTTTtto..',
  '..ottTTTTTTtto..',
  '..otbbbggbbbto..',
  '..otTTTTTTTTto..',
  '...oPpppppppo...',
  '...oPpo..oPpo...',
  '..oBBxo..oBBxo..',
  '..ooooo..ooooo..',
];
// braking from a run: leaning back, the front foot planted far ahead
const BRAKE = ['...oPpppppppo...', '..oPpo...oppo...', '.oBBxo.....oBBxo', '.ooooo.....ooooo'];
// in the air: knees pulled up while rising, legs apart while falling
const JUMP = ['...oPpppppppo...', '..oBBxPppppBBxo.', '..ooooo..ooooo..', '................'];
const FALL = ['...oPpppppppo...', '..oPpo....oppo..', '.oBBxo....oBBxo.', '.ooooo....ooooo.'];
const CLIMB = [
  ['...oPpppppppo...', '...oPpo..oppo...', '...oBBxo.opo....', '...ooooo.ooo....'],
  ['...oPpppppppo...', '...opo...oPpo...', '...ooo...oBBxo..', '.........ooooo..'],
];
const GREY = { s: '#9a8f84', d: '#7a7068', n: '#aaa094', T: '#6a6a72', t: '#55555c', L: '#7a7a82', g: '#8a8a8a' };

// where in the swing of the pick a digging Wühler is (0…1, the strike at 0.6); the host
// knows the beat, other players and the lobby workers just follow the animation
// (digging down, the dig breaks off for a frame or two whenever the feet drop into the hole:
// the pose holds through such a gap, digger.js)
const digPose = (c, frame = G.frame) => !!c.digging || (!c.dead && c.digEnd != null && frame - c.digEnd < 6 && frame >= c.digEnd);
function digPhase(c, frame = G.frame) {
  if (c.digPh !== undefined && digPose(c, frame)) return c.digPh;
  // one swing of the pick at a monster (combat.js): raised, then the strike
  if (c.pickHit > 0) return 0.3 + (1 - c.pickHit / 14) * 0.5;
  return ((c.anim || frame * 0.3) * 0.11) % 1;
}
// the angle of the pick against the dig direction (negative: raised over the shoulder)
function pickAngle(c, ph) {
  if (ph < 0.45) {
    const k = Math.min(1, ph / 0.4);
    return 0.15 - 2.05 * (1 - (1 - k) * (1 - k));
  }
  if (ph < 0.6) return -1.9 + 1.9 * ((ph - 0.45) / 0.15) ** 2;
  // after the strike the pick bounces back off hard ground and sinks a little into soft ground
  const bounce = c.digM === ROCK || c.digM === GRANITE ? 0.5 : c.digM === ORE || c.digM === GEM ? 0.3 : c.digM === SAND ? -0.12 : 0.15;
  if (ph < 0.75) return -bounce * Math.sin(((ph - 0.6) / 0.15) * Math.PI);
  return 0.15 * ((ph - 0.75) / 0.25);
}
// pickaxe: handle from the hand, swung round the shoulder (see pickAngle), a curved steel
// head across the end of the handle; drawn on the half-pixel grid so it stays crisp
const q = v => Math.round(v * 2) / 2;
const HEAD = [-1.5, -1, -0.5, 0, 0.5, 1, 1.5];
const HEADC = ['#7a828a', '#8a929a', '#aab0b6', '#aab0b6', '#c0c6cc', '#d4d9de', '#eef1f4'];
function drawPick(c, ox, oy, f, g, dph, lean, skin) {
  const a = pickAngle(c, dph) * f,
    [dx0, dy0] = c.digDir,
    dx = dx0 * Math.cos(a) - dy0 * Math.sin(a),
    dy = dx0 * Math.sin(a) + dy0 * Math.cos(a);
  const hx = ox + 3 + lean * f * 0.5 + dx * 1.5,
    hy = oy + 6 + (lean > 0 ? 0.5 : 0) + dy * 1.5;
  g.fillStyle = '#24160c';
  for (let k = 1; k <= 9; k++) g.fillRect(q(hx + dx * k * 0.5) - 0.5, q(hy + dy * k * 0.5) - 0.5, 1.5, 1.5);
  g.fillStyle = '#8b5e34';
  for (let k = 1; k <= 9; k++) g.fillRect(q(hx + dx * k * 0.5), q(hy + dy * k * 0.5), 0.5, 0.5);
  // the head bends back towards the hand at both tips
  const ex = hx + dx * 4.8,
    ey = hy + dy * 4.8;
  const at = k => [q(ex - dy * k * f - dx * 0.25 * k * k), q(ey + dx * k * f - dy * 0.25 * k * k)];
  g.fillStyle = '#24160c';
  for (const k of HEAD) {
    const [tx, ty] = at(k);
    g.fillRect(tx - 0.5, ty - 0.5, 1.5, 1.5);
  }
  HEAD.forEach((k, n) => {
    const [tx, ty] = at(k);
    g.fillStyle = HEADC[n];
    g.fillRect(tx, ty, 0.5, 0.5);
  });
  // the fist round the handle
  if (skin) {
    g.fillStyle = '#24160c';
    g.fillRect(q(hx) - 0.5, q(hy) - 0.5, 1.5, 1.5);
    g.fillStyle = skin;
    g.fillRect(q(hx), q(hy), 0.5, 0.5);
  }
}
function drawShovel(c, ox, oy, f, g, ph, skin) {
  const t = ph < .5 ? ph * 2 : (1 - ph) * 2;
  const angle = Math.atan2(c.digDir?.[1] || 0, Math.abs(c.digDir?.[0] || 1)) + .75 - t * 1.1;
  const dx = Math.cos(angle) * f, dy = Math.sin(angle);
  const hx = ox + 3 + f * 1.5, hy = oy + 6 - t * 1.7;
  g.fillStyle = '#24160c';
  for (let k = -2; k <= 9; k++) g.fillRect(q(hx + dx * k * .5) - .5, q(hy + dy * k * .5) - .5, 1.5, 1.5);
  g.fillStyle = '#a77643';
  for (let k = -2; k <= 9; k++) g.fillRect(q(hx + dx * k * .5), q(hy + dy * k * .5), .5, .5);
  // broad square spade, clearly different from the narrow double-pointed pick
  const ex = q(hx + dx * 4.8), ey = q(hy + dy * 4.8);
  g.fillStyle = '#24160c'; g.fillRect(ex - 1.5, ey - 1, 3, 3);
  g.fillStyle = '#9aa6ae'; g.fillRect(ex - 1, ey - .5, 2, 2);
  g.fillStyle = '#e0e8eb'; g.fillRect(ex - 1, ey - .5, 1, .5);
  g.fillStyle = skin; g.fillRect(q(hx), q(hy), 1, 1);
}
function drawDiggerHi(c, ox, oy, f, g, frame = G.frame) {
  if (!BODY) init();
  const hurt = c.hurt > 0 && c.hurt & 2;
  const selectedAim = c.pid != null && c.pid === G.myId && G.aimDrag && ['toss', 'hook'].includes(G.aimKind);
  if (selectedAim && Math.abs(G.aimDrag.ax) > 0.2) f = Math.sign(G.aimDrag.ax);
  const cap = c.dead ? '#77777f' : c.cap;
  const appearance = parseSkin(c.skin);
  const pal = { ...FIXED, ...heroPal(appearance.hero), ...outfitPal(appearance.outfit), C: cap, c: shade(cap, 0.72), h: shade(cap, 1.35) };
  if (c.dead) Object.assign(pal, GREY);
  // digging: lean back while raising the pick, forward and down into the strike
  const dph = digPose(c, frame) || c.picking > 0 || c.pickHit > 0 ? digPhase(c, frame) : -1,
    lean = dph < 0 ? 0 : dph >= 0.3 && dph < 0.45 ? -1 : dph >= 0.58 && dph < 0.72 ? 1 : 0;
  // starting off leans forward and a little down, braking leans back (frames since, digger.js)
  const onFoot = !c.climb && !c.hangle && !(c.airT > 3) && dph < 0,
    starting = onFoot && c.startF != null && frame - c.startF < 4,
    braking = onFoot && c.stopF != null && frame - c.stopF < 5,
    facing = onFoot && c.turnF != null && frame - c.turnF < 5;
  const X = ox * 2 - 2 + (lean + (starting ? 1 : braking ? -1 : 0)) * f,
    Y = oy * 2 + (lean > 0 || starting ? 1 : 0);
  const blink = !c.dead && (frame + c.x * 7) % 240 < 6;
  // one texel = half a landscape pixel
  const px = (x, y, w, h, col) => {
    g.fillStyle = hurt && col !== FIXED.o ? '#ff6a5a' : col;
    g.fillRect((f > 0 ? X + x : X + 16 - x - w) / 2, (Y + y) / 2, w / 2, h / 2);
  };
  const rows = (list, y0) => {
    for (let y = 0; y < list.length; y++) {
      const row = list[y];
      for (let x = 0; x < row.length; x++) {
        let ch = row[x];
        if (ch === '.') continue;
        if (blink && (ch === 'e' || ch === 'w')) ch = y0 + y === 6 ? 's' : 'e';
        px(x, y0 + y, 1, 1, pal[ch]);
      }
    }
  };
  const walking = Math.abs(c.vx || 0) > 0.15;
  const ph = Math.floor(((c.anim % (Math.PI * 2)) + Math.PI * 2) / (Math.PI / 2)) % 4;
  // a pick raised over the shoulder is behind the head
  const tool = digTool(c.digM);
  const selected = c.pid != null && c.pid === G.myId;
  const special = minerAction(c, frame, selected ? G.aimKind : null, selected ? G.aimDrag : null, G.reduceMotion) || mobilityAction(c, frame, G.reduceMotion);
  const action = special?.action || (dph >= 0 ? tool : walking || c.climb || c.hangle || c.airT > 3 ? 'walk' : 'idle');
  const spriteFrame = special?.frame ?? (dph >= 0 ? Math.floor(dph * 6) : action === 'walk' ? Math.floor((c.anim || 0) * 6 / (Math.PI * 2)) : Math.floor(frame / 20));
  const artHero = minerIdentity(c, appearance.hero);
  const sheet = artHero && drawMinerFrame(g, ox + 3, oy + 10, f, action, spriteFrame, cap, appearance.outfit, .25, c.dead ? 'dead' : hurt ? 'hurt' : '', artHero);
  const pickBehind = !sheet && tool === 'pick' && dph >= 0 && pickAngle(c, dph) < -0.7;
  if (pickBehind) drawPick(c, ox, oy, f, g, dph, lean, null);
  // a full pack: a sack on the back, behind the body
  if (!sheet && c.inv && c.inv.length >= 3 && !c.dead && !c.climb && !c.hangle && !facing) {
    px(0, 8, 5, 7, FIXED.o);
    px(1, 9, 3, 5, '#a07a48');
    px(1, 9, 3, 1, '#c09a62');
  }
  // facing the camera: the whole figure from the front (and the hat), no arm or tool on the side
  const hat = () => {
    if (!c.hat || c.hat === 'none') return;
    const rs = hatRects(c.hat);
    if (sheet) {
      const head = minerCap(artHero, action, spriteFrame, f);
      g.save(); g.translate(ox + head.x, oy + head.y); g.scale(f, 1);
      for (const [x, y, w, h, color] of rs) { g.fillStyle = color; g.beginPath(); g.roundRect(x / 2 - 4, y / 2 - .5, w / 2, h / 2, .15); g.fill(); }
      g.restore(); return;
    }
    for (const [x, y, w, h] of rs) px(x - 1, y - 1, w + 2, h + 2, FIXED.o);
    for (const [x, y, w, h, col] of rs) px(x, y, w, h, col);
  };
  if (facing && !sheet) {
    rows(FRONT, 0);
    hat();
    return;
  }
  if (!sheet) rows(BODY, 0);
  const air = c.airT > 3 && !c.climb && !c.hangle;
  if (!sheet) {
    if (c.climb) rows(CLIMB[ph < 2 ? 0 : 1], 16);
    else if (c.hangle) rows(CLIMB[ph % 2], 16);
    else if (air) rows(c.vy < 0 ? JUMP : FALL, 16);
    else if (braking) rows(BRAKE, 16);
    else if (starting) rows(LEGS[1], 16);
    else rows(LEGS[walking ? ph : 0], 16);
  }
  hat();
  const skin = pal.s,
    sleeve = pal.t;
  if (sheet) {
    // Only the held wind-up item is overlaid; the released projectile is its own entity.
    const windup = special?.action === 'throw' && special.frame === 1;
    const held = (windup || !special && dph < 0 && !c.hammer && !c.chop && !c.bridge) && c.inv[c.isel];
    if (held) {
      g.save(); g.imageSmoothingEnabled = true;
      g.drawImage(itemIcon(held), ox + 3 + (windup ? -f * 2 : f * 2) - 1, oy + (windup ? 0.5 : 6), 2, 2); g.restore();
    }
  } else if (c.hangle) {
    // both arms up to the ceiling
    px(3, -4, 2, 6, FIXED.o);
    px(11, -4, 2, 6, FIXED.o);
    px(3, -4, 2, 2, skin);
    px(11, -4, 2, 2, skin);
  } else if (c.climb) {
    const up = ph < 2;
    px(13, up ? 2 : 6, 3, 5, FIXED.o);
    px(13, up ? 2 : 6, 2, 2, skin);
  } else if (digPose(c, frame) || c.picking > 0 || c.pickHit > 0) {
    if (!sheet) {
      if (tool === 'shovel') drawShovel(c, ox, oy, f, g, dph, skin);
      else if (!pickBehind) drawPick(c, ox, oy, f, g, dph, lean, skin);
    }
  } else if (c.hammer || c.chop || c.bridge) {
    const up = Math.sin(c.anim * 2) > 0;
    px(12, up ? 6 : 10, 3, 4, sleeve);
    px(14, up ? 4 : 11, 2, 2, skin);
    px(14, up ? 1 : 12, 4, 2, '#8b5e34');
    px(17, up ? -1 : 9, 2, 4, c.chop ? '#c0c6cc' : '#9a948c');
  } else {
    // arm swings with the step and holds the selected item
    // (in the air the arm goes up: half way while rising, high while falling)
    const sw = walking && !air ? [0, 2, 0, -2][ph] : 0,
      hy = air ? (c.vy < 0 ? 9 : 6) : 13;
    px(12 + Math.max(0, sw), hy, 2, 2, skin);
    const t = c.inv[c.isel];
    if (t && !c.dead) {
      px(12 + Math.max(0, sw), hy, 5, 5, FIXED.o);
      px(13 + Math.max(0, sw), hy + 1, 3, 3, ICOL[t]);
    }
  }
  if (c.burn > 0)
    for (let k = 0; k < 3; k++) {
      g.fillStyle = rnd() < 0.5 ? '#ffcf4a' : '#ff7a2f';
      g.fillRect(ox + Math.floor(rnd() * 12) / 2, oy - 1 + Math.floor(rnd() * 16) / 2, 0.5, 0.5);
    }
}

export { drawDiggerHi };
