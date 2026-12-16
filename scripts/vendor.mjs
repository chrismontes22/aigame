// Copies the few three.js files the game needs into public/vendor so the site has no CDN dependency.
import { mkdirSync, copyFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const files = [
  ['node_modules/three/build/three.module.js', 'public/vendor/three.module.js'],
  ['node_modules/three/build/three.core.js', 'public/vendor/three.core.js'],
  ['node_modules/three/examples/jsm/effects/OutlineEffect.js', 'public/vendor/addons/effects/OutlineEffect.js'],
];
for (const [from, to] of files) {
  mkdirSync(dirname(root + to), { recursive: true });
  copyFileSync(root + from, root + to);
  console.log('vendored', to);
}
