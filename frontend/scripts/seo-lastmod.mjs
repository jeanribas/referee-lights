#!/usr/bin/env node
// Datas de última alteração das páginas indexáveis (src/lib/seo/lastmod.json).
// Cada data é o último commit que mexeu na página ou nos arquivos compartilhados
// (pages.json > sharedSources). Vercel pode não ter histórico git no build, por
// isso o build NÃO depende deste script: ele só lê o JSON versionado.
//
//   node scripts/seo-lastmod.mjs           grava o JSON (rode depois de mudar uma página)
//   node scripts/seo-lastmod.mjs --check  falha se o JSON estiver velho (usado pelos testes)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pagesFile = path.join(root, 'src/lib/seo/pages.json');
const lastmodFile = path.join(root, 'src/lib/seo/lastmod.json');
const check = process.argv.includes('--check');

const config = JSON.parse(readFileSync(pagesFile, 'utf8'));
const current = existsSync(lastmodFile) ? JSON.parse(readFileSync(lastmodFile, 'utf8')) : {};

function gitDate(files) {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cs', '--', ...files], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

const next = {};
let missingHistory = false;
for (const page of config.pages) {
  const date = gitDate([page.source, ...config.sharedSources, ...(page.extraSources ?? [])]);
  if (date) next[page.path] = date;
  else {
    missingHistory = true;
    if (current[page.path]) next[page.path] = current[page.path];
  }
}

if (check) {
  if (missingHistory) {
    console.log('lastmod: sem histórico git neste ambiente; conferência pulada');
    process.exit(0);
  }
  const stale = config.pages.filter((p) => next[p.path] !== current[p.path]).map((p) => `${p.path} (${current[p.path] ?? 'sem data'} → ${next[p.path]})`);
  if (stale.length) {
    console.error(`lastmod velho: ${stale.join(', ')}. Rode: node scripts/seo-lastmod.mjs`);
    process.exit(1);
  }
  console.log(`lastmod em dia: ${config.pages.length} página(s)`);
  process.exit(0);
}

const missing = config.pages.filter((p) => !next[p.path]).map((p) => p.path);
if (missing.length) {
  console.error(`sem data para ${missing.join(', ')}: sem histórico git e sem valor anterior`);
  process.exit(1);
}
writeFileSync(lastmodFile, `${JSON.stringify(next, null, 2)}\n`);
console.log(`lastmod gravado: ${JSON.stringify(next)}`);
