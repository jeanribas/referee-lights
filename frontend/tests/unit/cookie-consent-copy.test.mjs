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

test('há um bloco de aviso de cookies por idioma, com texto e os dois botões', () => {
  assert.equal(blocks.length, 3);
  for (const block of blocks) {
    for (const key of ['ariaLabel', 'text', 'accept', 'reject']) {
      assert.match(block, new RegExp(`^ {6}${key}: '`, 'm'), `falta ${key}`);
    }
    assert.doesNotMatch(block, /^ {6}title: /m, 'o aviso voltou a ter título');
  }
});

test('os textos do aviso são os de produção, com a frase nova só no texto', () => {
  const expected = [
    { text: 'Usamos cookies para melhorar a sua experiência.', accept: 'Aceitar', reject: 'Somente essenciais' },
    { text: 'We use cookies to improve your experience.', accept: 'Accept', reject: 'Essential only' },
    { text: 'Usamos cookies para mejorar tu experiencia.', accept: 'Aceptar', reject: 'Solo esenciales' },
  ];
  blocks.forEach((block, i) => {
    for (const key of ['text', 'accept', 'reject']) {
      const value = block.match(new RegExp(`^ {6}${key}: '([^']*)'`, 'm'))?.[1];
      assert.equal(value, expected[i][key], `bloco ${i}, ${key}`);
    }
  });
});

test('não existe botão de recusar com outro nome', () => {
  assert.doesNotMatch(source, /Recusar|Rechazar|Reject'|Decline/);
});

test('o aviso não cita ferramenta, medição, IP nem gravação em nenhum idioma', () => {
  blocks.forEach((block, i) => {
    assert.doesNotMatch(block, FORBIDDEN, `bloco ${i} do aviso de cookies cita ferramenta ou medição`);
  });
});
