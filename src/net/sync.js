// What the host tells the others about the game: compact copies of every entity and of the
// shared game values. pack*() runs on the host, apply*() on the clients. Entities are matched
// by their id; a client only shows them (it does not simulate anything but its own Wühler).
import { fireCells, setFireCells } from '../fire.js';
import { mkLorry } from '../buildings.js';
import { mkAnimal } from '../entities.js';
import { ITEM, treeSprite } from '../sprites.js';
import { mode } from '../modes.js';
import { CAPS, G, NAMES, safeCap, animals, builds, crew, items, lorries, trees, vehicles } from '../state.js';
import { applyPicked } from '../potions.js';
import { VK } from '../vehicles/core.js';
import { syncTeams, useMine, useTeam } from '../teams.js';

const r4 = v => Math.round(v * 4) / 4;
const r2 = v => Math.round(v * 100) / 100;

// ---- one entry per entity kind: list, pack (host), create + apply (client) ----
const KINDS = {
  crew: {
    list: crew,
    pack: c => ({
      id: c.id,
      pid: c.pid,
      owner: c.owner || null,
      nm: c.name,
      cap: c.cap,
      hat: c.hat,
      sk: c.skin,
      hca: c.heroCasts && { ...c.heroCasts }, hua: c.heroUses && { ...c.heroUses },
      hu: !!c.heroUseful, hx: c.heroUnlocks || 0, mr: c.matchRole, hmi: c.heroMission && structuredClone(c.heroMission), hd: c.heroDepth || 0, ht: c.heroTripDepth || 0, hg: c.heroGuardRun || 0, hh: c.heroHookStart,
      ha: c.heroActive || 0, hq: !!c.heroQuick, hc: c.heroCooldown || 0, hp: c.heroCounters && structuredClone(c.heroCounters), hj: c.heroCareer && { ...c.heroCareer }, hs: c.heroScan,
      x: r4(c.x),
      y: r4(c.y),
      f: c.face,
      vx: r2(c.vx),
      vy: r2(c.vy),
      dg: c.digging || c.picking > 0 || c.pickHit > 0 ? 1 : 0,
      dm: c.digM || 0,
      dd: c.digging ? [r2(c.digDir[0]), r2(c.digDir[1])] : 0,
      inv: c.inv,
      is: c.isel,
      dead: c.dead ? 1 : 0,
      tm: c.tumble ? 1 : 0,
      rot: c.tumble ? r2(c.rot) : 0,
      ar: c.airT > 3 ? Math.min(255, c.airT) : 0,
      cl: c.climb ? 1 : c.hangle ? 2 : 0,
      e: Math.round(c.energy),
      ch: c.chop ? 1 : 0,
      br: c.bridge ? 1 : 0,
      hk: c.hook && c.hook.hx != null ? [r2(c.hook.hx), r2(c.hook.hy), c.hook.ph, Math.min(24, Math.max(0, G.frame - (c.hook.started ?? G.frame - 24)))] : 0,
      ta: c.throwF != null && G.frame - c.throwF >= 0 && G.frame - c.throwF < 24 ? G.frame - c.throwF : undefined,
      hm: c.hammer ? 1 : 0,
      fo: c.focus,
      bu: c.burn > 0 ? 1 : 0,
      po: c.poison > 0 ? 1 : 0,
      sq: c.netSeq,
      te: c.team || 0,
      rd: c.ride ?? null,
      ly: c.laying ? 1 : 0,
      sw: c.swing > 0 ? c.swing : 0,
      wd: c.wield || 0,
      bot: c.bot ? 1 : 0,
      // a float on the water (fishing.js): where, and whether something bites
      fs: c.fish ? [c.fish.x, c.fish.y, c.fish.bite > 0 ? 1 : 0] : 0,
      // the gifts of the shrines (shrines.js)
      ...(c.gifts && c.gifts.length ? { gf: c.gifts } : {}),
      ...(c.glowT > 0 ? { gl: 1 } : {}), // (a light potion, potions.js)
      ...(c.lastDeep ? { ld: c.lastDeep } : {}), // (the last digging spot, descend.js)
    }),
    create: d => ({
      id: d.id,
      kind: 'digger',
      name: d.nm || NAMES[0],
      cap: safeCap(d.cap),
      w: 6,
      h: 10,
      x: d.x,
      y: d.y,
      vx: 0,
      vy: 0,
      face: 1,
      energy: 100,
      breath: 100,
      inv: [],
      isel: 0,
      anim: 0,
      hurt: 0,
      rot: 0,
      digDir: [1, 0],
      deadT: 0,
      burn: 0,
    }),
    apply: (c, d) => {
      c.fish = d.fs ? { x: d.fs[0], y: d.fs[1], bite: d.fs[2] } : null;
      c.gifts = d.gf || [];
      c.glowT = d.gl ? 1 : 0;
      c.lastDeep = d.ld || null;
      Object.assign(c, {
        pid: d.pid,
        owner: d.owner || null,
        bot: !!d.bot,
        name: d.nm,
        cap: safeCap(d.cap),
        hat: d.hat,
        skin: d.sk,
        heroCasts: d.hca || {}, heroUses: d.hua || {},
        heroUseful: !!d.hu, heroUnlocks: d.hx || 0, matchRole: d.mr, heroMission: d.hmi || {}, heroDepth: d.hd || 0, heroTripDepth: d.ht || 0, heroGuardRun: d.hg || 0, heroHookStart: d.hh,
        heroActive: d.ha || 0, heroQuick: !!d.hq, heroCooldown: d.hc || 0, heroCounters: d.hp || {}, heroCareer: d.hj || {}, heroScan: d.hs || [],
        face: d.f,
        vx: d.vx,
        vy: d.vy,
        digging: !!d.dg,
        digM: d.dm || 0,
        digDir: d.dd || c.digDir,
        inv: d.inv,
        isel: d.is,
        dead: !!d.dead,
        tumble: !!d.tm,
        rot: d.rot,
        climb: d.cl === 1,
        hangle: d.cl === 2,
        airT: d.ar ?? (Math.abs(d.vy || 0) > .25 ? 4 : 0),
        netChop: !!d.ch, netBridge: !!d.br,
        energy: d.e,
        hammer: !!d.hm,
        focus: d.fo,
        team: d.te,
        ride: d.rd,
        laying: !!d.ly,
        // (the hook only to draw it: it moves the Wühler on the host)
        hookV: d.hk ? { hx: d.hk[0], hy: d.hk[1], ph: d.hk[2] || 'fly', started: G.frame - (d.hk[3] ?? 24) } : null,
        throwF: d.ta != null ? G.frame - d.ta : undefined,
        swing: d.sw || c.swing || 0,
        wield: d.wd || null,
        burn: d.bu ? 30 : 0,
        poison: d.po ? 30 : 0,
        netBusy: !!(d.ch || d.br || d.tm || d.dead || d.rd != null),
      });
    },
  },
  items: {
    list: items,
    pack: it => ({ id: it.id, t: it.t, x: r4(it.x), y: r4(it.y), fu: it.fuse, ar: it.armed ? 1 : 0 }),
    create: d => {
      const [w, h] = (ITEM[d.t] && ITEM[d.t].s) || [3, 3];
      return { id: d.id, t: d.t, x: d.x, y: d.y, vx: 0, vy: 0, w, h, pd: 0, fuse: -1, armed: false, thrower: null };
    },
    apply: (it, d) => {
      it.fuse = d.fu;
      it.armed = !!d.ar;
    },
  },
  animals: {
    list: animals,
    pack: a => ({
      id: a.id,
      k: a.kind,
      x: r4(a.x),
      y: r4(a.y),
      f: a.face,
      vx: r2(a.vx),
      hp: a.hp,
      hu: a.hurt > 0 ? 1 : 0,
      // the giant worm's body (boss.js), whole numbers are enough for the picture
      ...(a.seg ? { sg: a.seg.flatMap(q => [Math.round(q.x), Math.round(q.y)]) } : {}),
      ...(a.warn > 0 ? { w: 1 } : {}), // a monster about to strike (the "!" over it, render.js)
      ...(a.crouch > 0 ? { cr: 1 } : {}), // a spider crouching for its leap (trembles, render.js)
      // a Fluffel companion: whose it is and where it smells treasure (pets.js)
      ...(a.pet != null ? { pt: a.pet, ...(a.sn ? { sn: a.sn } : {}) } : {}),
    }),
    // (a host older than v1.69.0 still sends the Fluffel as 'wipf')
    create: d => ({ ...mkAnimal(d.k === 'wipf' ? 'fluffel' : d.k, d.x, d.y), id: d.id }),
    apply: (a, d) => {
      a.face = d.f;
      a.vx = d.vx;
      a.hp = d.hp;
      a.hurt = d.hu ? 4 : 0;
      a.warn = d.w ? 1 : 0;
      a.crouch = d.cr ? 1 : 0;
      a.pet = d.pt ?? null;
      a.sn = d.sn || null;
      if (d.sg) {
        a.seg = [];
        for (let k = 0; k < d.sg.length; k += 2) a.seg.push({ x: d.sg[k], y: d.sg[k + 1] });
      }
    },
  },
  lorries: {
    list: lorries,
    pack: L => ({ id: L.id, x: r4(L.x), y: r4(L.y), vx: r2(L.vx), it: L.items }),
    create: d => ({ ...mkLorry(d.x, d.y), id: d.id }),
    apply: (L, d) => {
      L.vx = d.vx;
      L.items = d.it;
    },
  },
  builds: {
    list: builds,
    pack: b => ({
      id: b.id,
      ty: b.type,
      x: b.x,
      gy: b.gy,
      w: b.w,
      h: b.h,
      pr: r2(b.prog),
      dn: b.done ? 1 : 0,
      bs: b.busy || 0, bn: b.n || 0, hb: b.heroBoost || 0, hw: b.heroWorker ?? null,
      out: b.out,
      lv: b.lvl,
      op: r2(b.open || 0),
      cs: b.cs ? r4(b.cs.y) : null,
      dp: b.deep != null ? r4(b.deep) : undefined, // (how deep the lift's shaft goes: calling it)
      mv: b.moving,
      on: b.on ? 1 : 0,
      pp: b.pipe,
      te: b.team || 0,
      hp: b.hp,
      sk: b.skin,
      // fortress (fort.js): hit points, the cannon's aim and its last shot
      fh: b.fhp,
      gr: b.grow != null ? r2(b.grow) : undefined, // (a field's crop, farm.js)
      am: b.aim,
      ft: b.fireT != null ? G.frame - b.fireT : undefined,
      bi: b.items && b.items.length ? b.items : undefined, // (a storage chest's things, crate.js)
    }),
    create: d => {
      const b = { id: d.id, type: d.ty, x: d.x, gy: d.gy, w: d.w, h: d.h, prog: 0, done: false, busy: 0, team: d.te };
      if (d.cs != null) b.cs = { x: d.x + 2, y: d.cs, home: d.cs };
      return b;
    },
    apply: (b, d) => {
      Object.assign(b, { prog: d.pr, done: !!d.dn, busy: d.bs, n: d.bn || 0, heroBoost: d.hb || 0, heroWorker: d.hw, out: d.out, lvl: d.lv, open: d.op, moving: d.mv });
      Object.assign(b, { on: !!d.on, pipe: d.pp, skin: d.sk });
      b.fhp = d.fh;
      if (b.type === 'crate') b.items = d.bi || [];
      b.grow = d.gr;
      b.aim = d.am;
      if (d.ft != null) b.fireT = G.frame - d.ft;
      if (d.hp != null && d.hp < (b.hp ?? 1e9)) b.hitT = G.frame; // (the bar flashes on a hit)
      b.hp = d.hp;
      if (b.cs && d.cs != null) b.cs.y = d.cs;
      if (d.dp != null) b.deep = d.dp;
      if (b.type === 'base' && (b.team || 0) === G.myTeam) G.base = b;
    },
  },
  trees: {
    list: trees,
    pack: t => ({
      id: t.id,
      x: t.x,
      gy: t.gy,
      ty: t.type,
      st: t.stage,
      fa: t.fall,
      an: r2(t.ang),
      bu: t.burn > 0 ? 1 : 0,
    }),
    create: d => ({ id: d.id, x: d.x, gy: d.gy, type: d.ty, stage: d.st, hp: 1, fall: 0, ang: 0, grow: 0, burn: 0 }),
    apply: (t, d) => {
      if (!t.spr || t.stage !== d.st) t.spr = treeSprite(d.ty, d.st);
      Object.assign(t, { stage: d.st, fall: d.fa, ang: d.an, burn: d.bu ? 30 : 0 });
    },
  },
};
KINDS.vehicles = {
  list: vehicles,
  pack: v => ({
    id: v.id,
    k: v.kind,
    x: r4(v.x),
    y: r4(v.y),
    f: v.face,
    vx: r2(v.vx),
    a: r2(v.ang || 0),
    t: r2(v.t || 0),
    fu: Math.round(v.fuel),
    rd: v.rider,
    te: v.team || 0,
    cg: v.cargo ? v.cargo.length : 0,
    l: v.link,
    ab: v.kind === 'gondola' ? [v.a, v.b] : 0,
    dr: v.drilling ? 1 : 0,
    cd: v.cd || 0,
  }),
  create: d => {
    const K = VK[d.k] || { w: 10, h: 8 };
    return { id: d.id, kind: d.k, x: d.x, y: d.y, w: K.w, h: K.h, vx: 0, vy: 0, face: 1, team: d.te, fuel: 100 };
  },
  apply: (v, d) => {
    Object.assign(v, { face: d.f, vx: d.vx, ang: d.a, t: d.t, fuel: d.fu, rider: d.rd, team: d.te, link: d.l });
    Object.assign(v, { drilling: !!d.dr, cd: d.cd, cargo: new Array(d.cg).fill('rock') });
    if (d.ab) [v.a, v.b] = d.ab;
  },
};
// entities that move are eased towards the reported position on the client
const MOVING = new Set(['crew', 'items', 'animals', 'lorries', 'vehicles']);

// ---- shared game values ----
function packGame() {
  syncTeams();
  let vs = null;
  if (G.teams) {
    vs = G.teams.map((t, k) => (useTeam(k), mode().prog()));
    useMine();
  }
  return {
    // Versus: every team's own values, and how far each team is
    teams:
      G.teams &&
      G.teams.map(t => ({
        money: t.money,
        earned: t.earned,
        store: t.store,
        tools: t.tools,
        mark: t.mineMark,
        gold: t.goldSold,
        chf: t.chestsFound,
        base: t.base && t.base.id,
      })),
    vs,
    money: G.money,
    earned: G.earned,
    store: G.store,
    tools: G.tools,
    mark: G.mineMark,
    beams: G.beams,
    mis: G.mis,
    settlement: G.settlement && structuredClone(G.settlement),
    heroProject: G.heroProject && structuredClone(G.heroProject),
    worldId: G.worldId || null,
    worldName: G.worldName || null,
    gold: G.goldSold,
    chests: G.chests && G.chests.map(c => (c.open ? 1 : 0)),
    shrines: G.shrines && G.shrines.map(s => (s.used ? 1 : 0)), // (shrines.js)
    picked: G.picked || [], // (mushrooms picked for potions, potions.js)
    tombs: G.tombs || [], // (gravestones, tombs.js)
    torches: G.torches || [], // (torches.js)
    storm: G.storm || null, // (storms.js)
    blood: !!G.bloodMoon, // (a blood moon, nights.js)
    zones: (G.zones || []).map(z => (z.seen ? 1 : 0)), // (cave biomes seen, zones.js)
    hoards: G.hoards && G.hoards.map(h => (h.open ? 2 : h.known ? 1 : 0)), // (hoards.js)
    rainT: G.rainT,
    dayN: G.dayN || 0, // (the days so far: the season, seasons.js)
    ticks: G.playTicks,
    rails: G.rails,
    // the round: clock, hill, team task, what every player did (versus.js, coop.js, stats.js);
    // a new host carries on with it (a copy: the delta compares it with the last one sent)
    mp: G.mp && structuredClone(G.mp),
    // a level's progress (areas, depth, waves, triggers) and the counts its goals read, and the
    // nights of "Festung" (siege.js): the goal line shows the same for everybody
    lvl: G.lvl && structuredClone(G.lvl),
    kills: G.kills || 0,
    rescued: G.rescued || 0,
    fort: G.fort && structuredClone(G.fort),
    fire: fireCells(),
    // the wandering trader (merchant.js)
    merchant: G.merchant && structuredClone(G.merchant),
    // the settlers (villagers.js): where they walk, in their clothes
    village: (G.villagers || []).map(v => ({ x: Math.round(v.x), vx: v.vx || 0, col: v.col, home: v.home, name: v.name })),
  };
}
function applyGame(d) {
  Object.assign(G, {
    money: d.money,
    earned: d.earned,
    store: d.store,
    tools: d.tools,
    mineMark: d.mark,
    beams: d.beams,
    mis: d.mis,
    settlement: d.settlement || null,
    heroProject: d.heroProject || null,
    worldId: d.worldId || null,
    worldName: d.worldName || null,
    goldSold: d.gold,
    rainT: d.rainT,
    dayN: d.dayN || 0,
    playTicks: d.ticks,
    rails: d.rails || [],
  });
  G.vs = d.vs || null;
  if (d.mp) G.mp = d.mp;
  G.lvl = d.lvl || null;
  G.kills = d.kills || 0;
  G.rescued = d.rescued || 0;
  G.fort = d.fort || null;
  setFireCells(d.fire);
  G.merchant = d.merchant || null;
  G.villagers = d.village || [];
  const own = d.teams && d.teams[G.myTeam];
  if (own) {
    Object.assign(G, { money: own.money, earned: own.earned, store: own.store, tools: own.tools });
    Object.assign(G, { mineMark: own.mark, goldSold: own.gold, chestsFound: own.chf });
    G.base = builds.find(b => b.id === own.base) || G.base;
  }
  if (G.chests && d.chests) G.chests.forEach((c, k) => (c.open = !!d.chests[k]));
  if (G.shrines && d.shrines) G.shrines.forEach((s, k) => (s.used = !!d.shrines[k]));
  G.tombs = d.tombs || [];
  G.torches = d.torches || [];
  G.storm = d.storm || null;
  G.bloodMoon = !!d.blood;
  if (G.zones && d.zones) G.zones.forEach((z, k) => (z.seen = !!d.zones[k]));
  if ((d.picked || []).length !== (G.picked || []).length) applyPicked(d.picked);
  if (G.hoards && d.hoards)
    G.hoards.forEach((h, k) => {
      h.open = d.hoards[k] === 2;
      h.known = d.hoards[k] > 0;
    });
}

export { KINDS, MOVING, applyGame, packGame };
