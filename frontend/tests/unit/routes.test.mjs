// Lista de páginas x arquivos de página: nenhuma rota sem arquivo e nenhuma
// página pública fora da lista (sitemap, IndexNow e app dependem dela).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const config = JSON.parse(readFileSync(path.join(root, 'src/lib/seo/pages.json'), 'utf8'));
const pagesDir = path.join(root, 'src/pages');

// Páginas que não são públicas indexáveis: telas de operação, shell, erro e o aviso
// de privacidade (noindex, fora do sitemap de propósito).
const NOT_PUBLIC = new Set(['_app', '_document', '404', 'admin', 'display', 'legend', 'timer', 'privacy']);
const NOT_PUBLIC_DIRS = new Set(['ref']);

function pageFiles(dir, rel = '') {
  const out = [];
  for (const name of readdirSync(path.join(dir, rel))) {
    const relPath = path.join(rel, name);
    if (statSync(path.join(dir, relPath)).isDirectory()) out.push(...pageFiles(dir, relPath));
    else if (/\.(tsx|ts|mdx)$/.test(name)) out.push(relPath.replace(/\\/g, '/'));
  }
  return out;
}

/** Caminho da rota a partir do arquivo: index.tsx vira a raiz da pasta. */
function routeOf(file) {
  const noExt = file.replace(/\.(tsx|ts|mdx)$/, '');
  if (noExt === 'index') return '/';
  return `/${noExt.replace(/\/index$/, '')}`;
}

test('toda rota da lista tem arquivo de página e a fonte declarada existe', () => {
  const files = new Set(pageFiles(pagesDir));
  for (const page of config.pages) {
    const expected = page.path === '/' ? 'index.tsx' : `${page.path.slice(1)}.tsx`;
    assert.ok(files.has(expected), `rota ${page.path} sem src/pages/${expected}`);
    assert.ok(existsSync(path.join(root, page.source)), `fonte ${page.source} não existe`);
  }
});

test('toda página pública de src/pages está na lista', () => {
  const listed = new Set(config.pages.map((p) => p.path));
  for (const file of pageFiles(pagesDir)) {
    const top = file.split('/')[0].replace(/\.(tsx|ts|mdx)$/, '');
    if (NOT_PUBLIC.has(top) || NOT_PUBLIC_DIRS.has(file.split('/')[0])) continue;
    const route = routeOf(file);
    assert.ok(listed.has(route), `página ${file} (rota ${route}) não está em pages.json`);
  }
});
