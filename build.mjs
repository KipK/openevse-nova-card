// `node build.mjs` writes the card to dist/. With --serve, serves the demo page with a fake Home Assistant.
import { context, build } from 'esbuild';
import { readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const common = { bundle: true, format: 'esm', target: 'es2022', define: { __VERSION__: JSON.stringify(version) } };

if (process.argv.includes('--serve')) {
  const demo = await context({ ...common, entryPoints: ['demo/main.ts'], outfile: 'demo/build/main.js', sourcemap: true });
  const { port } = await demo.serve({ servedir: 'demo', port: Number(process.env.PORT ?? 8124), host: '127.0.0.1' });
  console.log(`Demo: http://127.0.0.1:${port}/`);
} else {
  const outfile = 'dist/openevse-nova-card.js';
  await build({ ...common, entryPoints: ['src/card.ts'], outfile, minify: true, legalComments: 'inline' });
  console.log(`${outfile}: ${statSync(outfile).size} B, ${gzipSync(readFileSync(outfile)).length} B gzipped`);
}
