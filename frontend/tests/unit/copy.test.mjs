// Texto dos cartões: a regra da IPF é 1 vermelho, 2 azul e 3 amarelo. As
// formas antigas ("vermelho+amarelo") não podem voltar em nenhum idioma.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = ['src/lib/i18n/messages.ts', 'src/pages/index.tsx', 'src/lib/content/guides.ts', 'src/pages/faq.tsx', 'src/components/GuidePage.tsx'];
const FORBIDDEN = [/vermelho\s*\+\s*amarelo/i, /red\s*\+\s*yellow/i, /roja\s*\+\s*amarilla/i, /red\+yellow/i];

test('nenhum texto publicado tem a sequência antiga de cartões', () => {
  for (const rel of FILES) {
    const text = readFileSync(path.join(root, rel), 'utf8');
    for (const re of FORBIDDEN) assert.doesNotMatch(text, re, `${rel} tem ${re}`);
  }
});

test('os textos da lista de cartões usam 1 vermelho, 2 azul e 3 amarelo', () => {
  const text = readFileSync(path.join(root, 'src/lib/i18n/messages.ts'), 'utf8');
  assert.ok(text.includes('Vermelho (1), azul (2) e amarelo (3)'));
  assert.ok(text.includes('Red (1), blue (2) and yellow (3)'));
  assert.ok(text.includes('Roja (1), azul (2) y amarilla (3)'));
});
