// Copy MapLibre's web worker next to the web build (served from /).
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
const require = createRequire(import.meta.url);
const dist = join(dirname(require.resolve('maplibre-gl/package.json')), 'dist');
mkdirSync(join(import.meta.dirname, '..', 'public'), { recursive: true });
copyFileSync(join(dist, 'maplibre-gl-worker.mjs'), join(import.meta.dirname, '..', 'public', 'maplibre-gl-worker.mjs'));
console.log('Copied maplibre-gl-worker.mjs to public/');
