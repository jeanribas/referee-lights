// Lista única de páginas indexáveis: sitemap, IndexNow e app saem dela.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { allIndexableUrls, buildSitemapXml, localizedUrl } from '../../scripts/seo/urls.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readJson = (rel) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
const config = readJson('src/lib/seo/pages.json');
const lastmod = readJson('src/lib/seo/lastmod.json');

test('locale padrão sai sem prefixo; os demais com prefixo', () => {
  assert.equal(localizedUrl(config, 'pt-BR', '/'), 'https://refereelights.app/');
  assert.equal(localizedUrl(config, 'en-US', '/'), 'https://refereelights.app/en-US');
  assert.equal(localizedUrl(config, 'es-ES', '/faq'), 'https://refereelights.app/es-ES/faq');
  assert.equal(localizedUrl(config, 'pt-BR', '/windows'), 'https://refereelights.app/windows');
});

test('x-default aponta para en-US', () => {
  assert.equal(config.xDefaultLocale, 'en-US');
});

test('lista de URLs: uma por página × idioma, sem duplicata', () => {
  const urls = allIndexableUrls(config);
  assert.equal(urls.length, config.pages.length * config.locales.length);
  assert.equal(new Set(urls).size, urls.length);
});

test('faq entra na lista (o IndexNow antigo esquecia)', () => {
  assert.ok(allIndexableUrls(config).includes('https://refereelights.app/faq'));
});

test('sitemap: cada URL tem alternates recíprocos e x-default em en-US', () => {
  const xml = buildSitemapXml(config, lastmod);
  for (const url of allIndexableUrls(config)) {
    assert.ok(xml.includes(`<loc>${url}</loc>`), `falta <loc> ${url}`);
  }
  for (const page of config.pages) {
    const block = xml.split('<url>').filter((b) => b.includes(`<loc>https://refereelights.app${page.path === '/' ? '/' : page.path}</loc>`));
    assert.ok(block.length >= 1);
  }
  const xDefault = `hreflang="x-default" href="${localizedUrl(config, 'en-US', '/')}"`;
  assert.ok(xml.includes(xDefault));
  const alternates = xml.match(/hreflang="/g) ?? [];
  assert.equal(alternates.length, allIndexableUrls(config).length * (config.locales.length + 1));
});

test('sitemap em disco é a geração a partir da lista', () => {
  const onDisk = readFileSync(path.join(root, 'public/sitemap.xml'), 'utf8');
  assert.equal(onDisk, buildSitemapXml(config, lastmod));
});

test('toda página tem lastmod em data ISO', () => {
  for (const page of config.pages) {
    assert.match(lastmod[page.path]?.date ?? '', /^\d{4}-\d{2}-\d{2}$/, page.path);
  }
});

test('lastmod bate com o que cada página mostra (sem depender de git)', () => {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/seo-lastmod.mjs'), '--check'], { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: '' } });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
});
