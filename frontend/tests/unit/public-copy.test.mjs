// A legenda tem fundo transparente: nenhum texto público fala em fundo de cor
// para recortar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  /chroma|croma ?key|fundo verde|green[- ]?screen|green background|fondo verde|escolha verde|pick green|choose green|elige verde|tela verde|pantalla verde|fundo de cor verde|fondo croma|recorte por cor|\bkey(ed|ing)? out\b/i;

const BLOCKED = [
  'modo chroma', 'chroma key', 'croma key', 'fundo verde', 'green screen', 'a green-screen source', 'tela verde',
  'pantalla verde', 'fundo de cor verde', 'fondo croma', 'fondo verde', 'recorte por cor', 'key out the colour', 'keyed out',
];
const ALLOWED = [
  'cartão vermelho, azul e amarelo', 'cor de fundo', 'fundo transparente', 'the green light', 'a luz verde',
  'room key outside', 'recorte a barra de cima',
];

test('o filtro barra o que tem de barrar e deixa passar o resto', () => {
  for (const phrase of BLOCKED) assert.match(phrase, FORBIDDEN);
  for (const phrase of ALLOWED) assert.doesNotMatch(phrase, FORBIDDEN);
});

// O nome do arquivo da captura (cromakey.jpg) é permitido: é o nome original do arquivo.
const withoutFileNames = (text) => text.replace(/cromakey\.jpg/g, '');

test('nenhum texto público cita recorte por cor', () => {
  for (const rel of FILES) assert.doesNotMatch(withoutFileNames(readFileSync(path.join(root, rel), 'utf8')), FORBIDDEN, rel);
});
