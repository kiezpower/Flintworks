// Whether the 2.5D look is on, and the solid / liquid checks the ground's depth pass needs for any
// cell map (the world, the lobby's work yard, the crystal tunnel, level previews, the blasting
// range). Small on purpose: those screens import it without the game's drawing code.
import { G } from './state.js';
import { LIQ, SOLID } from './world.js';

// (G.depth follows the option from the start of the game on: settings.js applyDepth, main.js)
const depthOn = () => G.depth !== false;
const solidOf = cells => i => SOLID[cells[i]] === 1;
const liquidOf = cells => i => LIQ[cells[i]] === 1;
// the extra fields for drawTerrainArt / paintTerrainOnce
const depthOf = cells => ({ depth: depthOn(), solid: solidOf(cells), liquid: liquidOf(cells) });

// WebGL 2 with a real graphics chip on this device (the 3D lobby, lobby3d.js): asked once, the
// test context is let go again. A software renderer (SwiftShader, llvmpipe: no graphics chip, also
// the browser tests) draws the flat lobby; ?lobby3d in the address skips that check (screenshots)
let gl2 = null;
function hasWebGL2() {
  if (gl2 === null) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info'),
        renderer = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
      const soft = /swiftshader|llvmpipe|software/i.test(renderer) && !new URLSearchParams(location.search).has('lobby3d');
      gl2 = !!gl && !soft;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      gl2 = false;
    }
  }
  return gl2;
}

export { depthOf, depthOn, hasWebGL2, liquidOf, solidOf };
