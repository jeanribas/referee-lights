// O sistema atende qualquer competição: nenhum guia pode sugerir evento
// pequeno, equipe reduzida, pouco dinheiro ou versão mínima.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = [
  'src/lib/content/guides.ts',
  'src/lib/i18n/messages.ts',
  'src/lib/seo/config.ts',
  'src/pages/index.tsx',
  'src/pages/faq.tsx',
  'src/pages/windows.tsx',
  'src/pages/legend.tsx',
  'src/components/GuidePage.tsx',
  '../README.md',
  '../README.en.md',
  '../README.es.md',
];
const FORBIDDEN =
  /\bsmall|\bpequen|\bpequeñ|pouca gente|poucas pessoas|pouco (dinheiro|orçamento)|few(er)? people|poca gente|pocas personas|\bminim|\bmínim|\bbudget|orçamento|presupuesto|equipe reduzida|evento reduzido|campeonato menor|baixo custo|bajo costo|low[- ]cost|\bcheap|tiny meet|few volunteers|poucos voluntários|equipo reducido|evento modesto/iu;

const BLOCKED = [
  'Para equipe reduzida', 'um evento reduzido', 'no campeonato menor', 'solução de baixo custo', 'de bajo costo',
  'a low-cost system', 'a low cost system', 'a cheap setup', 'for a tiny meet', 'with few volunteers',
  'com poucos voluntários', 'un equipo reducido', 'un evento modesto', 'small meets', 'orçamento curto',
];
const ALLOWED = [
  'qualquer competição', 'a equipe de arbitragem', 'o evento começa', 'sem custo de licença', 'free and open source',
  'three referees', 'el equipo no vuelve', 'volunteers at the table',
];

test('o filtro barra o que tem de barrar e deixa passar o resto', () => {
  for (const phrase of BLOCKED) assert.match(phrase, FORBIDDEN);
  for (const phrase of ALLOWED) assert.doesNotMatch(phrase, FORBIDDEN);
});

test('nenhum texto público diminui o sistema', () => {
  const found = FILES.flatMap((rel) =>
    readFileSync(path.join(root, rel), 'utf8')
      .split('\n')
      .flatMap((line, i) => (FORBIDDEN.test(line) ? [`${rel}:${i + 1}: ${line.trim().slice(0, 100)}`] : []))
  );
  assert.deepEqual(found, []);
});

test('o guia antigo de evento reduzido não existe mais', () => {
  assert.equal(existsSync(path.join(root, 'src/pages/small-meets.tsx')), false);
  assert.equal(existsSync(path.join(root, 'src/pages/any-competition.tsx')), true);
  for (const rel of ['src/lib/content/guides.ts', 'src/lib/seo/pages.json', 'src/lib/seo/lastmod.json', 'src/pages/windows.tsx', 'public/sitemap.xml']) {
    assert.doesNotMatch(readFileSync(path.join(root, rel), 'utf8'), /small-meets/, rel);
  }
});
