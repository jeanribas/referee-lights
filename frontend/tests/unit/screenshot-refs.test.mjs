// Imagens citadas em src/ precisam existir: só as capturas originais do projeto
// (as que já estavam em produção). Capturas novas ou sem arquivo quebram o teste.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ORIGINAL = ['admin.jpg', 'cromakey.jpg', 'display.jpg', 'display-2.jpg', 'intervalo-1.jpg', 'intervalo-2.jpg'];

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(tsx?|jsx?|mjs|json)$/.test(name) ? [full] : [];
  });
}

test('src/ cita só capturas originais do projeto', () => {
  const refs = [];
  for (const file of sourceFiles(path.join(root, 'src'))) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\/screenshots\/([A-Za-z0-9._/-]+\.(?:jpg|jpeg|png|webp))/g)) {
      refs.push({ file: path.relative(root, file), name: m[1] });
    }
  }
  assert.ok(refs.length > 0, 'nenhuma referência encontrada: o teste não está lendo src/');
  const unknown = refs.filter((r) => !ORIGINAL.includes(r.name));
  assert.deepEqual(unknown, [], 'imagem fora da lista original');
});

test('cada captura original existe em public/screenshots', () => {
  for (const name of ORIGINAL) {
    assert.ok(existsSync(path.join(root, 'public/screenshots', name)), `falta public/screenshots/${name}`);
  }
});
