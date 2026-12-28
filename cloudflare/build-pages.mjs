import { cp, mkdir, rm, writeFile } from 'node:fs/promises';

const out = new URL('../target/kurono-pages/', import.meta.url);
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(new URL('../src/main/resources/static/', import.meta.url), out, { recursive: true });
// Pages bundles this entry point. Keep the API implementation shared with Workers.
await writeFile(new URL('_worker.js', out), `export { default } from '../../cloudflare/worker.mjs';\n`);
await writeFile(new URL('_routes.json', out), JSON.stringify({
  version: 1, include: ['/api/*'], exclude: [],
}));
