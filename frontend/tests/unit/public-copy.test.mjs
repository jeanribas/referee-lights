// A legenda tem fundo transparente: nenhum texto público fala em fundo de cor
// para recortar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = ['src/lib/i18n/messages.ts', 'src/lib/content/guides.ts', 'src/pages/index.tsx', 'src/pages/faq.tsx', 'src/components/GuidePage.tsx'];
const FORBIDDEN = /chroma|croma ?key|fundo verde|green ?screen|green background|fondo verde|escolha verde|pick green|choose green|elige verde/i;

test('nenhum texto público cita recorte por cor', () => {
  for (const rel of FILES) assert.doesNotMatch(readFileSync(path.join(root, rel), 'utf8'), FORBIDDEN, rel);
});
