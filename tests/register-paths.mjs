import fs from 'fs';
import path from 'path';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'url';

const rootDir = process.cwd();

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'next/server' || specifier === 'next/headers') {
      return nextResolve(`${specifier}.js`, context);
    }
    if (specifier.startsWith('@/')) {
      const rel = specifier.slice(2);
      const candidates = [
        path.join(rootDir, 'src', `${rel}.ts`),
        path.join(rootDir, 'src', `${rel}.tsx`),
        path.join(rootDir, 'src', rel, 'index.ts'),
        path.join(rootDir, 'src', rel),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
      const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
      const base = path.resolve(parentDir, specifier);
      const candidates = [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return nextResolve(pathToFileURL(candidate).href, context);
        }
      }
    }
    return nextResolve(specifier, context);
  },
});
