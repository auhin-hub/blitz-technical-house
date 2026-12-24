// @ts-nocheck -- runs in Node at build time; the project has no Node typings.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative, sep } from 'node:path';

/**
 * Tell the service worker what this build contains, so it can keep the whole site
 * for offline use and knows when a new build is out. The version is a hash of the
 * built files: same content, same version.
 */
export const offlineList = {
  name: 'blitz-offline-list',
  hooks: {
    'astro:build:done': ({ dir }) => {
      const root = fileURLToPath(dir);
      const files = readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => relative(root, join(e.parentPath ?? e.path, e.name)).split(sep).join('/'))
        .filter((f) => /\.html$|^_astro\//.test(f) && f !== 'offline.html')
        .sort();
      const hash = createHash('sha256');
      for (const f of files) hash.update(f).update(readFileSync(join(root, f)));
      const swPath = join(root, 'sw.js');
      const sw = readFileSync(swPath, 'utf8');
      const urls = files.map((f) => f.replace(/(^|\/)index\.html$/, '$1'));
      const out = sw
        .replace(/'blitz-dev'; \/\* @build:version \*\//, `'blitz-${hash.digest('hex').slice(0, 12)}';`)
        .replace(/\[\]; \/\* @build:pages \*\//, `${JSON.stringify(urls)};`);
      if (out.includes('@build:')) throw new Error('sw.js: could not fill in the offline list');
      writeFileSync(swPath, out);
    },
  },
};
