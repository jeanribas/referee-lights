#!/usr/bin/env node
// Gera public/sitemap.xml a partir de src/lib/seo/pages.json e lastmod.json.
// Roda no prebuild. Com --check, falha se o arquivo em disco não bater.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildSitemapXml } from './seo/urls.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(readFileSync(path.join(root, 'src/lib/seo/pages.json'), 'utf8'));
const lastmod = JSON.parse(readFileSync(path.join(root, 'src/lib/seo/lastmod.json'), 'utf8'));
const out = path.join(root, 'public/sitemap.xml');
const xml = buildSitemapXml(config, lastmod);

if (process.argv.includes('--check')) {
  let onDisk = '';
  try {
    onDisk = readFileSync(out, 'utf8');
  } catch {
    /* ausente = divergente */
  }
  if (onDisk !== xml) {
    console.error('public/sitemap.xml diverge da lista. Rode: node scripts/seo-sitemap.mjs');
    process.exit(1);
  }
  console.log('sitemap em dia');
} else {
  writeFileSync(out, xml);
  console.log(`sitemap gravado: ${config.pages.length * config.locales.length} URL(s)`);
}
