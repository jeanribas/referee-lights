// Aviso de cookies: texto simples e genérico nos três idiomas. Nada de citar
// ferramenta (Clarity, Microsoft), medição, IP ou gravação de tela.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = readFileSync(path.join(root, 'src/lib/i18n/messages.ts'), 'utf8');
const FORBIDDEN = /clarity|microsoft|google|hotjar|gtm|\bIP\b|grava|grab|record|medi[çc]|medimos|medir|measur|rastre|tracking|an[oôó]nim|anonym|audi[eê]nc/i;

// Um bloco `consent: { ... }` por idioma, na ordem pt-BR, en-US, es-ES.
const blocks = [...source.matchAll(/^ {4}consent: \{\n([\s\S]*?)^ {4}\},?$/gm)].map((m) => m[1]);

test('há um bloco de aviso de cookies por idioma, com título, texto e botões', () => {
  assert.equal(blocks.length, 3);
  for (const block of blocks) {
    for (const key of ['ariaLabel', 'title', 'text', 'accept', 'reject']) {
      assert.match(block, new RegExp(`^ {6}${key}: '`, 'm'), `falta ${key}`);
    }
  }
});

test('o aviso não cita ferramenta, medição, IP nem gravação em nenhum idioma', () => {
  blocks.forEach((block, i) => {
    assert.doesNotMatch(block, FORBIDDEN, `bloco ${i} do aviso de cookies cita ferramenta ou medição`);
  });
});
