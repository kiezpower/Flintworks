// The work yard as a 3D diorama (WebGL, Three.js): a block of ground cut open at the front, its
// grassy top running back into the distance, the painted scenery far behind in a light haze, a
// real stone podium with the hero on it, and the sun casting soft shadows. The pictures are the
// lobby's own (lobbyscene.js paints them): the cut, the hero, the friends, the scenery.
//
// The camera looks through the screen like through a window: the front of the block (z = 0) maps
// to exactly the same screen pixels as the flat lobby, whatever the camera's sway. So the invite
// slots, the name tag and every control stay where they are (heroScreen, lobbyscene.js).
//
// It renders into a canvas of its own and the lobby copies the picture onto #lbCv, so the page,
// its taps and the flat fallback stay untouched. Three.js is loaded only with the lobby
// (three-lite.js); without WebGL 2, with fast graphics, with the option off, on a device that is
// too slow or after any error, the flat lobby is drawn as before.
import { hasWebGL2 } from './depthflags.js';
import { P } from './profile.js';
import { G } from './state.js';

let T = null, // the Three.js parts, once loaded
  loading = null,
  failed = false,
  R = null; // the scene while the lobby is open
const want3d = () => !failed && !G.lobby3dSlow && P.lobby3d !== false && P.gfx !== 'low' && G.depth !== false && hasWebGL2();
function ensure() {
  if (T || loading || failed) return;
  loading = import('./three-lite.js')
    .then(m => (T = m))
    .catch(() => (failed = true));
}

// ---- building the scene ----
function tex(canvas) {
  const t = new T.CanvasTexture(canvas);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}
// a stand-up picture (hero, friend): its foot at the origin, it casts the shadow of its shape
function standee() {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 320;
  const map = tex(cv);
  const geo = new T.PlaneGeometry(1, 1);
  geo.translate(0, 0.5, 0);
  const m = new T.Mesh(geo, new T.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.04 }));
  m.customDepthMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, map, alphaTest: 0.5 });
  m.castShadow = true;
  m.userData = { cv, map };
  return m;
}
function build() {
  const canvas = document.createElement('canvas');
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'low-power' });
  renderer.setPixelRatio(1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    failed = true;
  });
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera();
  camera.matrixAutoUpdate = true;
  // the painted scenery, far behind
  const backCv = document.createElement('canvas');
  const back = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: tex(backCv), fog: true }));
  // the front of the block: the lobby's ground cut (tunnels, workers, castle and trees)
  const frontCv = document.createElement('canvas');
  const front = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: tex(frontCv), transparent: true, alphaTest: 0.02, fog: false }));
  // the grassy top, running back from the front edge
  const top = new T.Mesh(new T.BufferGeometry(), new T.MeshLambertMaterial({ vertexColors: true, fog: true }));
  top.receiveShadow = true;
  // the stone podium and its grass rim
  const stone = new T.Mesh(new T.CylinderGeometry(1, 1.08, 1, 48), new T.MeshLambertMaterial({ color: '#9d9880' }));
  const rim = new T.Mesh(new T.CylinderGeometry(1, 1, 1, 48), new T.MeshLambertMaterial({ color: '#7cbf52' }));
  stone.castShadow = stone.receiveShadow = rim.receiveShadow = true;
  // a warm glow behind the hero
  const haloCv = document.createElement('canvas');
  haloCv.width = haloCv.height = 64;
  const hg = haloCv.getContext('2d'),
    grd = hg.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,239,163,0.32)');
  grd.addColorStop(1, 'rgba(255,239,163,0)');
  hg.fillStyle = grd;
  hg.fillRect(0, 0, 64, 64);
  const halo = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: tex(haloCv), transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
  // a soft dark spot where the hero stands on the podium
  const spotCv = document.createElement('canvas');
  spotCv.width = spotCv.height = 64;
  const sg = spotCv.getContext('2d'),
    sgr = sg.createRadialGradient(32, 32, 0, 32, 32, 32);
  sgr.addColorStop(0, 'rgba(20,12,6,0.55)');
  sgr.addColorStop(1, 'rgba(20,12,6,0)');
  sg.fillStyle = sgr;
  sg.fillRect(0, 0, 64, 64);
  const spot = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ map: tex(spotCv), transparent: true, depthWrite: false }));
  spot.rotation.x = -Math.PI / 2;
  const hero = standee(),
    friends = [standee(), standee()];
  const sun = new T.DirectionalLight('#fff3dc', 1.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0008;
  sun.shadow.radius = 4;
  const sky = new T.HemisphereLight('#dfeeff', '#6b5238', 0.9),
    amb = new T.AmbientLight('#ffffff', 0.35);
  scene.add(back, top, front, stone, rim, spot, halo, hero, ...friends, sun, sun.target, sky, amb);
  scene.fog = new T.Fog('#c9d9e6', 1, 2);
  return { renderer, canvas, scene, camera, back, backCv, backKey: '', front, frontCv, frontAt: 0, top, topKey: '', stone, rim, spot, halo, hero, friends, sun, sky, last: 0, slow: 0, n: 0, sway: { x: 0, y: 0, tx: 0, ty: 0 } };
}
function dispose() {
  if (!R) return;
  R.scene.traverse(o => {
    o.geometry?.dispose();
    for (const m of [].concat(o.material || [], o.customDepthMaterial || [])) {
      m.map?.dispose();
      m.dispose();
    }
  });
  R.renderer.dispose();
  R.renderer.forceContextLoss();
  R = null;
}
// the lobby closed (a round started): the GPU memory goes back to the game after a moment
let closeT = 0;
function watchLobby() {
  const el = document.getElementById('lobby');
  if (!el || watchLobby.on) return;
  watchLobby.on = true;
  new MutationObserver(() => {
    clearTimeout(closeT);
    if (el.hidden) closeT = setTimeout(() => el.hidden && dispose(), 1500);
  }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
}
// the camera sways a little with the mouse (or stays still with reduced motion)
addEventListener('pointermove', e => {
  if (!R) return;
  R.sway.tx = (e.clientX / innerWidth - 0.5) * 2;
  R.sway.ty = (e.clientY / innerHeight - 0.5) * 2;
});

// ---- every picture ----
// the grassy top: a strip along the front edge (ground line gy(x), in lobby pixels) running back
function makeTop(s) {
  const { LW, LH, groundY, topCols, ZD } = s,
    pos = [],
    col = [],
    idx = [];
  const n = Math.ceil(LW / 2) + 1;
  for (let k = 0; k < n; k++) {
    const x = Math.min(LW, k * 2),
      y = LH - groundY(Math.min(LW - 1, x));
    for (let j = 0; j <= 4; j++) {
      const z = (-ZD * j) / 4,
        rise = Math.sin((j / 4) * Math.PI * 0.5) * LH * 0.025 + Math.sin(x * 0.05 + j) * LH * 0.008 * (j / 4);
      pos.push(x, y + rise, z);
      // (a little patchy, darker towards the back, where the haze takes over)
      const c = topCols[(k * 7 + j * 3 + ((k * 13) >> 2)) % topCols.length],
        f = (0.78 - j * 0.07) * (0.92 + 0.16 * ((Math.sin(k * 1.7 + j * 2.3) + 1) / 2));
      col.push(c[0] * f, c[1] * f, c[2] * f);
    }
  }
  for (let k = 0; k < n - 1; k++)
    for (let j = 0; j < 4; j++) {
      const a = k * 5 + j,
        b = a + 5;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
function place(m, cv, paint, x, footY, z, w, h, flip, alpha) {
  paint(cv.getContext('2d'), cv);
  m.userData.map.needsUpdate = true;
  m.position.set(x, footY, z);
  m.scale.set(w * flip, h, 1);
  m.material.opacity = alpha;
  m.material.transparent = true;
  m.visible = true;
}
// s: what the lobby knows this picture (lobbyscene.js draw3d). Returns false while the 3D lobby
// is not (yet) available: then the flat one is drawn.
function render3d(g, s) {
  if (!want3d()) {
    if (R) dispose();
    return false;
  }
  watchLobby();
  ensure();
  if (!T) return false;
  try {
    if (!R) R = build();
    const now = performance.now();
    // (about 30 pictures a second are plenty for a menu; the last one stays on #lbCv meanwhile)
    if (now - R.last < 32 && !s.force) return true;
    const t0 = now;
    R.last = now;
    const { LW, LH } = s,
      w = g.canvas.width,
      h = g.canvas.height;
    if (R.canvas.width !== w || R.canvas.height !== h) R.renderer.setSize(w, h, false);
    // camera: in front of the block, a little above the ground, looking straight in; the front
    // (z = 0) always fills the picture exactly as the flat lobby does
    const D = LH * 1.4,
      ZD = LH * 0.45,
      ZB = LH * 3;
    const sw = R.sway;
    if (s.reducedMotion) sw.x = sw.y = 0;
    else {
      sw.x += (sw.tx - sw.x) * 0.06;
      sw.y += (sw.ty - sw.y) * 0.06;
    }
    const breathe = s.reducedMotion ? 0 : Math.sin(s.t / 160) * 0.25;
    const cy0 = LH * 0.72,
      cx = LW / 2 + (sw.x + breathe) * LW * 0.035,
      cy = cy0 - sw.y * LH * 0.04;
    const cam = R.camera,
      near = 1,
      far = D + ZB * 1.5;
    cam.position.set(cx, cy, D);
    cam.rotation.set(0, 0, 0);
    cam.updateMatrixWorld();
    cam.projectionMatrix.makePerspective(((0 - cx) * near) / D, ((LW - cx) * near) / D, ((LH - cy) * near) / D, ((0 - cy) * near) / D, near, far);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    // the painted scenery behind, framed as in the flat lobby when the camera is centred
    const k = (D + ZB) / D;
    if (R.backKey !== s.backKey) {
      R.backKey = s.backKey;
      s.paintBack(R.backCv);
      R.back.material.map.needsUpdate = true;
    }
    R.back.position.set(LW / 2, cy0 + (LH / 2 - cy0) * k + LH * 0.12, -ZB);
    R.back.scale.set(LW * k * 1.08, LH * k * 1.08, 1);
    R.scene.fog.color.set(s.haze);
    R.scene.fog.near = D + ZD * 0.2;
    R.scene.fog.far = D + ZB * 2;
    // the grassy top (rebuilt when the ground line or the world type changes)
    const topKey = `${LW}|${LH}|${s.groundKey}`;
    if (R.topKey !== topKey) {
      R.topKey = topKey;
      R.top.geometry.dispose();
      R.top.geometry = makeTop({ LW, LH, groundY: s.groundY, topCols: s.topCols, ZD });
    }
    // the front: the ground cut, at most ten times a second (the workers dig)
    if (now - R.frontAt > 100 || s.force || R.frontCv.width !== s.frontW) {
      R.frontAt = now;
      s.paintFront(R.frontCv);
      R.front.material.map.needsUpdate = true;
    }
    R.front.position.set(LW / 2, LH / 2, 0);
    R.front.scale.set(LW, LH, 1);
    // the podium: a stone drum standing in the hill, its top where the flat one's is
    const pr = 10 * s.heroScale + 2,
      ptop = LH - s.podiumTop;
    R.stone.position.set(s.heroX, ptop - 3, 0);
    R.stone.scale.set(pr, 6, pr * 0.7);
    R.rim.position.set(s.heroX, ptop - 0.2, 0);
    R.rim.scale.set(pr + 0.6, 0.9, (pr + 0.6) * 0.7);
    R.rim.material.color.set(s.grass);
    R.spot.position.set(s.heroX + 2, ptop + 0.35, 0.4);
    R.spot.scale.set(13 * s.heroScale * (s.heroFeet < s.podiumTop - 1 ? 0.6 : 1), 7 * s.heroScale, 1);
    // the hero and the friends, standing up (a hair in front of the cut, so they never flicker)
    const hs = s.heroScale;
    place(R.hero, R.hero.userData.cv, s.paintHero, s.heroX, LH - s.heroFeet, 0.6, 16 * hs, 20 * hs, s.heroFlip, 1);
    R.halo.position.set(s.heroX, LH - s.podiumTop + 12 * hs, 0.2);
    R.halo.scale.set(34 * hs, 30 * hs, 1);
    R.friends.forEach((m, n) => {
      const f = s.friends[n];
      if (!f) return void (m.visible = false);
      place(m, m.userData.cv, f.paint, f.x, LH - f.feet, 0.6, 16, 20, f.flip, f.alpha);
    });
    // the sun: from the top left in front, shadows fall back and to the right
    R.sun.color.set(s.sun);
    R.sun.position.set(s.heroX - LW * 0.55, LH * 1.3, LH * 0.35);
    R.sun.target.position.set(s.heroX, LH * 0.4, -ZD * 0.3);
    const sc = R.sun.shadow.camera;
    sc.left = -LW * 0.6;
    sc.right = LW * 0.6;
    sc.top = LH * 0.8;
    sc.bottom = -LH * 0.8;
    sc.near = 1;
    sc.far = LH * 4;
    sc.updateProjectionMatrix();
    R.renderer.render(R.scene, cam);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(R.canvas, 0, 0);
    // too slow for this device: the flat lobby for the rest of the session
    const ms = performance.now() - t0;
    R.slow = R.slow * 0.9 + ms * 0.1;
    G.lobby3dMs = Math.round(R.slow * 10) / 10; // (for ?fps and the browser tests)
    // (G.lobby3dKeep: screenshots in a browser without a graphics card)
    if (++R.n > 40 && R.slow > 24 && !G.lobby3dKeep) {
      G.lobby3dSlow = true;
      dispose();
      return false;
    }
    return true;
  } catch (e) {
    console.warn('3D lobby off:', e);
    failed = true;
    dispose();
    return false;
  }
}

export { render3d, want3d };
