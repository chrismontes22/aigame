import * as THREE from 'three';

// Three-step gradient = the classic cel-shaded look.
let gradient = null;
export function gradientMap() {
  if (gradient) return gradient;
  gradient = new THREE.DataTexture(new Uint8Array([110, 185, 255]), 3, 1, THREE.RedFormat);
  gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
  gradient.generateMipmaps = false;
  gradient.needsUpdate = true;
  return gradient;
}

const cache = new Map();
// A thin, hard-edged rim of warm light on silhouettes makes cel-shaded shapes pop off the background.
const RIM_COLOR = { value: new THREE.Color('#fff4dc') };
function addRim(m, strength) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRimColor = RIM_COLOR;
    sh.uniforms.uRimStrength = { value: strength };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;\nuniform float uRimStrength;')
      .replace(
        '#include <opaque_fragment>',
        [
          '{',
          '  float rimF = 1.0 - max(dot(normalize(vViewPosition), normal), 0.0);',
          '  outgoingLight += uRimColor * smoothstep(0.6, 0.66, rimF) * uRimStrength;',
          '}',
          '#include <opaque_fragment>',
        ].join('\n'),
      );
  };
  m.customProgramCacheKey = () => 'toon-rim';
}

// opts: any MeshToonMaterial option, plus rim (0 = off, default 0.22) and unique (skip the cache).
export function toon(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!opts.unique && cache.has(key)) return cache.get(key);
  const { unique, rim = 0.22, ...rest } = opts;
  const m = new THREE.MeshToonMaterial({ color, gradientMap: gradientMap(), ...rest });
  if (rim > 0) addRim(m, rim);
  if (!unique) cache.set(key, m);
  return m;
}

export function noOutline(mat) {
  mat.userData.outlineParameters = { visible: false };
  return mat;
}

export function mesh(geo, mat, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

// A text sign or label drawn on a canvas.
export function textTexture(lines, { w = 512, h = 256, bg = '#fff6e0', fg = '#3b2a1a', font = 'bold 64px "Trebuchet MS", sans-serif', border = '#3b2a1a' } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.lineWidth = 14;
  g.strokeStyle = border;
  g.strokeRect(7, 7, w - 14, h - 14);
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const arr = Array.isArray(lines) ? lines : [lines];
  arr.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (arr.length - 1) / 2) * (h / (arr.length + 0.6))));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function emojiTexture(emoji, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.font = Math.floor(size * 0.78) + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(emoji, size / 2, size / 2 + size * 0.05);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
