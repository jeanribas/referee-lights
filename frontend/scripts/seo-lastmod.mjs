#!/usr/bin/env node
// Datas de última alteração das páginas indexáveis (src/lib/seo/lastmod.json):
// por página, a impressão digital do que ela mostra (scripts/seo/lastmod.mjs) e
// a data em que essa impressão mudou. O build não roda este script: ele só lê o
// JSON versionado.
//
//   npm run seo:lastmod                   grava o JSON (rode depois de mudar uma página)
//   node scripts/seo-lastmod.mjs --check  falha se o JSON estiver velho (usado pelos testes)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { fingerprint, updateLastmod } from './seo/lastmod.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lastmodFile = path.join(root, 'src/lib/seo/lastmod.json');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const config = JSON.parse(read('src/lib/seo/pages.json'));
const current = existsSync(lastmodFile) ? JSON.parse(readFileSync(lastmodFile, 'utf8')) : {};
const prints = Object.fromEntries(config.pages.map((page) => [page.path, fingerprint(page, read)]));

if (process.argv.includes('--check')) {
  const stale = Object.keys(prints).filter((p) => current[p]?.hash !== prints[p]);
  if (stale.length) {
    console.error(`lastmod velho: ${stale.join(', ')}. Rode: npm run seo:lastmod`);
    process.exit(1);
  }
  console.log(`lastmod em dia: ${config.pages.length} página(s)`);
} else {
  // data local (AAAA-MM-DD)
  const today = new Date().toLocaleDateString('sv-SE');
  const next = updateLastmod(current, prints, today);
  writeFileSync(lastmodFile, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`lastmod gravado: ${config.pages.length} página(s)`);
}
