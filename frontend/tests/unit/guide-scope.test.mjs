// O sistema atende qualquer competição: nenhum guia pode sugerir evento
// pequeno, equipe reduzida, pouco dinheiro ou versão mínima.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FORBIDDEN =
  /\bsmall|\bpequen|\bpequeñ|pouca gente|poucas pessoas|pouco (dinheiro|orçamento)|few(er)? people|poca gente|pocas personas|\bminim|\bmínim|\bbudget|orçamento|presupuesto/iu;

test('nenhum texto dos guias diminui o sistema', () => {
  const found = readFileSync(path.join(root, 'src/lib/content/guides.ts'), 'utf8')
    .split('\n')
    .flatMap((line, i) => (FORBIDDEN.test(line) ? [`${i + 1}: ${line.trim().slice(0, 100)}`] : []));
  assert.deepEqual(found, []);
});

test('o guia antigo de evento reduzido não existe mais', () => {
  assert.equal(existsSync(path.join(root, 'src/pages/small-meets.tsx')), false);
  assert.equal(existsSync(path.join(root, 'src/pages/any-competition.tsx')), true);
  for (const rel of ['src/lib/content/guides.ts', 'src/lib/seo/pages.json', 'src/lib/seo/lastmod.json', 'src/pages/windows.tsx', 'public/sitemap.xml']) {
    assert.doesNotMatch(readFileSync(path.join(root, rel), 'utf8'), /small-meets/, rel);
  }
});
