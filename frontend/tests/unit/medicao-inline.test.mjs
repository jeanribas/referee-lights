// A regra de medição vai embutida no <head> a partir de um módulo gerado no
// build: nada é lido do disco quando a página é renderizada (a tela do árbitro
// pode rodar em função, onde o arquivo não estaria).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

test('a constante gerada é igual ao arquivo-fonte', () => {
  const generated = read('src/lib/generated/medicao-inline.ts');
  const literal = generated.match(/export const MEDICAO_INLINE = (".*");/)?.[1];
  assert.ok(literal, 'constante MEDICAO_INLINE não encontrada');
  assert.equal(JSON.parse(literal), read('public/compat/clarity.js'));
});

/** Caminho (relativo a frontend/) de um import local; null para pacote. */
function resolveLocal(from, specifier) {
  if (!specifier.startsWith('.') && !specifier.startsWith('@/')) return null;
  const base = specifier.startsWith('@/') ? path.join('src', specifier.slice(2)) : path.join(path.dirname(from), specifier);
  const found = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map((ext) => base + ext).find((file) => /\.\w+$/.test(file) && existsSync(path.join(root, file)));
  assert.ok(found, `import ${specifier} de ${from} não resolvido`);
  return found;
}

test('nem o _document nem o que ele importa usa fs', () => {
  const queue = ['src/pages/_document.tsx'];
  const seen = new Set();
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    // o conteúdo embutido é texto, não código deste módulo
    const code = read(file).replace(/export const MEDICAO_INLINE = ".*";/, '');
    for (const [, specifier] of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g)) {
      assert.doesNotMatch(specifier, /^(node:)?fs(\/|$)/, `${file} usa fs`);
      const local = resolveLocal(file, specifier);
      if (local && !local.endsWith('.json')) queue.push(local);
    }
  }
  assert.ok(seen.has('src/lib/generated/medicao-inline.ts'));
});
