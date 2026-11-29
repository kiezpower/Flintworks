// The settings, shared by the lobby options and the in-game menu: one list in the same groups
// everywhere. The profile (P) is the truth; the live game (G) follows at once and again at the
// start of every round (main.js).
import { P, saveProfile } from './profile.js';
import { tr } from './i18n.js';
import { resize } from './render.js';
import { soloBoosts } from './camp.js';
import { hasWebGL2 } from './depthflags.js';
import { isPlayer } from './players.js';
import { addStock } from './store.js';
import { G, crew } from './state.js';
import { $, opt, sec } from './ui.js';
import { ACTIONS, keyName, keyOf, listenFor, resetKeys } from './keys.js';
import { applyVolumes, volOf } from './sound.js';
import { paintAll, setPatterns } from './world.js';

// the three volumes (sound.js buses): key in P.vol, name, explanation
const VOLS = [
  ['sfx', 'Effekte', 'Lautstärke von Graben, Treffern, Verkauf und Sprengungen'],
  ['mus', 'Musik', 'Lautstärke der Musik'],
  ['amb', 'Umgebung', 'Lautstärke von Regen, Wind, Vögeln und Grillen'],
];

// the action waiting for its new key (keys.js), while the panel shows it
let listening = null;

// one difficulty for dangers and pace together, chosen in the lobby: relaxed worlds have no
// monsters, gas, lightning or meteors (gen.js); speed is the share of the original pace
const DIFF = {
  relaxed: { name: 'Gemütlich', speed: 0.6, info: 'Keine Monster, kein Gas, keine Blitze und Meteore, ruhiges Tempo' },
  adventure: { name: 'Abenteuer', speed: 0.65, info: 'Alle Gefahren' },
  hard: { name: 'Hart', speed: 1, info: 'Alle Gefahren, volles Tempo' },
};
const diffOf = d => (DIFF[d] ? d : 'adventure');

// fills the panel p with the setting groups; reopen redraws the panel after a change
// (lobby: also the difficulty, which is set when a world is made; game: a section to add to)
function settingsSections(p, reopen, { lobby = false, game: gameSec = null } = {}) {
  const item = (l, title, sub, fn) =>
    opt(l, {
      title: tr(title),
      sub: tr(sub),
      onClick: () => {
        fn();
        saveProfile();
        reopen();
      },
    });

  // (the game menu passes its own first section, the lobby gets one here)
  const game = gameSec || sec(p, 'Spiel');
  // the difficulty of free play (campaign levels and the Tagesschicht keep their own)
  if (lobby) {
    const k = diffOf(P.diff);
    item(game, tr('Schwierigkeit: {name}', { name: tr(DIFF[k].name) }), DIFF[k].info, () => {
      const ks = Object.keys(DIFF);
      P.diff = ks[(ks.indexOf(k) + 1) % ks.length];
    });
  }
  // computer opponents in quick play (net/session.js, bots.js): off, the castles nobody plays
  // stay empty and a Versus room waits for a real player; counts from the next round, and in a
  // room the setting of the host decides
  item(
    game,
    P.bots === false ? 'Bots: aus' : 'Bots: an',
    P.bots === false
      ? 'Schnelles Spiel wartet auf echte Mitspieler – keine Computergegner'
      : 'Im schnellen Spiel besetzen Computergegner leere Burgen',
    () => (P.bots = P.bots === false),
  );
  // the helper Wühler of free play alone (applyHelpers): off, you dig alone, from now on
  // (in multiplayer there are no helpers at all: greyed out with the reason)
  // (G.inRoom: net/room.js, read through G so settings does not import the room module)
  if (multi() || G.inRoom?.())
    opt(game, { title: tr('Helfer: aus'), sub: tr('Im Multiplayer nicht verfügbar'), disabled: true });
  else
    item(
      game,
      P.helpers === false ? 'Helfer: aus' : 'Helfer: an',
      P.helpers === false
        ? 'Du gräbst allein: keine Helfer-Wühler, kein Anheuern (freies Spiel allein)'
        : 'Helfer-Wühler arbeiten von selbst für dich (freies Spiel allein)',
      () => {
        P.helpers = P.helpers === false;
        if (G.inRun) applyHelpers();
      },
    );

  const snd = sec(p, 'Ton');
  item(snd, G.muted ? 'Ton aus' : 'Ton an', 'Ton', () => $('sndBtn').click());
  item(snd, P.music === false ? 'Musik aus' : 'Musik an', 'Musik', () => (P.music = P.music === false));
  // own volumes for effects, music and background sounds (sound.js): a tap turns each one down a
  // step, from 25 % back up to full
  for (const [k, name, sub] of VOLS)
    item(snd, tr('{name}: {pct} %', { name: tr(name), pct: Math.round(volOf(k) * 100) }), sub, () => {
      const steps = [1, 0.75, 0.5, 0.25, 0];
      const i = steps.findIndex(v => Math.abs(v - volOf(k)) < 0.01);
      P.vol = { ...(P.vol || {}), [k]: steps[(i + 1) % steps.length] };
      applyVolumes();
    });
  item(snd, P.vibe === false ? 'Vibration: aus' : 'Vibration: an', 'Kurzes Rütteln beim Graben, bei Treffern und Sprengungen', () => {
    P.vibe = P.vibe === false;
    G.vibe = P.vibe;
  });

  // modern: walking into earth digs, with a jump button; classic as in the originals: a dig
  // button, and climbing up walls and along ceilings
  const ctl = sec(p, 'Steuerung');
  const classic = P.autodig === false;
  item(
    ctl,
    classic ? 'Steuerung: Klassisch' : 'Steuerung: Modern',
    classic
      ? 'Graben-Knopf, an Wänden klettern und an Decken hängen – wie im Original'
      : 'Gegen Erde laufen gräbt, eigener Sprung-Knopf',
    () => {
      P.autodig = classic;
      applyControls();
    },
  );

  // own keys (keys.js), on a device with a keyboard: tap an action, then press its new key
  if (G.inputKind === 'keys') {
    const kl = sec(p, 'Tasten');
    for (const [id, , name] of ACTIONS)
      opt(kl, {
        title: tr(name),
        sub: listening === id ? tr('Drück eine Taste … (Esc: abbrechen)') : tr(keyName(keyOf(id))),
        short: true,
        onClick: () => {
          if (listening) return;
          listening = id;
          reopen();
          listenFor(id, () => {
            listening = null;
            reopen();
          });
        },
      });
    if (P.keys && Object.keys(P.keys).length)
      item(kl, 'Tasten zurücksetzen', 'Alle Aktionen wieder auf ihren Standardtasten', resetKeys);
  }

  // larger tips, task line and cards (onboarding.css)
  const view = sec(p, 'Anzeige');
  item(view, P.bigtext ? 'Große Texte: an' : 'Große Texte: aus', 'Größere Schrift für Tipps und Aufgaben', () => {
    P.bigtext = !P.bigtext;
    applyText();
  });
  // patterns on gold, ore, coal and gems (world.js), for players who tell colours apart badly
  item(
    view,
    P.cbpat ? 'Fundmuster: an' : 'Fundmuster: aus',
    'Gold, Erz, Kohle und Edelsteine tragen eigene Muster, nicht nur Farben (bei Farbenblindheit)',
    () => {
      P.cbpat = !P.cbpat;
      applyPatterns();
    },
  );

  const gfx = sec(p, 'Grafik');
  // (a slow device may have switched to fast graphics on its own during the round, main.js)
  const low = G.state === 'play' ? G.res === 1 : P.gfx === 'low';
  item(gfx, low ? 'Grafik: schnell' : 'Grafik: fein', 'Schnell läuft flüssiger auf älteren Handys', () => {
    P.gfx = low ? 'high' : 'low';
    applyDepth();
    if (G.state === 'play') {
      G.res = P.gfx === 'low' ? 1 : 2;
      resize();
    }
  });
  item(gfx, P.lightfx === false ? 'Licht: aus' : 'Licht: an', 'Dämmerung unter Tage, Leuchten und Rahmen ums Bild', () => {
    P.lightfx = P.lightfx === false;
    G.lightFx = P.lightfx;
  });
  // the 2.5D look (depth.js): only with fine graphics
  if (P.gfx === 'low') opt(gfx, { title: tr('Tiefe (2,5D): aus'), sub: tr('Nur mit feiner Grafik'), disabled: true });
  else
    item(gfx, P.depth === false ? 'Tiefe (2,5D): aus' : 'Tiefe (2,5D): an', 'Plastische Kanten, Schatten und Gras im Vordergrund', () => {
      P.depth = P.depth === false;
      applyDepth();
    });
  // the work yard as a 3D diorama (lobby3d.js): WebGL 2 and fine graphics
  if (P.gfx === 'low' || !hasWebGL2())
    opt(gfx, { title: tr('Lobby in 3D: aus'), sub: tr(P.gfx === 'low' ? 'Nur mit feiner Grafik' : 'Auf diesem Gerät nicht verfügbar'), disabled: true });
  else
    item(gfx, P.lobby3d === false ? 'Lobby in 3D: aus' : 'Lobby in 3D: an', 'Der Werkhof als räumliches Diorama mit Licht und Schatten', () => {
      P.lobby3d = P.lobby3d === false;
      G.lobby3dSlow = false;
    });
}
// the 2.5D look follows the profile: on with fine graphics unless switched off (depth.js)
function applyDepth() {
  G.depth = P.depth !== false && P.gfx !== 'low';
  G.depthLite = false;
}

// the text size from the profile (also right at the start)
// the find patterns follow the profile; the world is repainted when they change
function applyPatterns() {
  if (setPatterns(!!P.cbpat)) paintAll();
}
function applyText() {
  document.documentElement.classList.toggle('bigtext', !!P.bigtext);
}
applyText();

// the controls from the profile into the running game (also at the start of every round)
function applyControls() {
  G.autoDig = P.autodig !== false;
  G.jumpBtn = true;
  G.climbOn = !G.autoDig;
  if (!G.climbOn) for (const c of crew) c.climb = c.hangle = false;
}

// helpers switched off: in free play alone when chosen (levels, the Tagesschicht and the tutorial
// keep their crew), and always in multiplayer (Koop and Versus over the network or two at one
// device), so the other players are clearly seen: no helper Wühler stand in front of them, their
// names or the markers. The helpers leave (alone: what they carry goes into the store), and none
// can be hired (ui.js). Run at every start and resume, and when switched. Bots that play a
// castle in a quick play room are opponents, not helpers: they stay.
const multi = () => !!G.net || !!G.local;
function applyHelpers() {
  const mp = multi();
  G.noHelpers = mp || (P.helpers === false && soloBoosts());
  if (!G.noHelpers) return;
  for (let k = crew.length - 1; k >= 0; k--) {
    const c = crew[k];
    // (a Wühler with an owner is a player's who is away for now: a saved shared world keeps it
    // with its pack until that player comes back, net/session.js)
    if (isPlayer(c) || c.owner || c.bot || c.trapped || c.lost) continue;
    // (alone only the own castle's helpers; in multiplayer every castle's, and nobody keeps what
    // they carried, so all castles start alike)
    if (!mp && (c.team || 0) !== (G.myTeam || 0)) continue;
    if (!mp) for (const t of c.inv || []) addStock(t);
    crew.splice(k, 1);
  }
  G.crewKey = '';
}

export { DIFF, applyControls, applyDepth, applyHelpers, applyPatterns, applyText, diffOf, settingsSections };
