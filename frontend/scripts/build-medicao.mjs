#!/usr/bin/env node
// Gera src/lib/generated/medicao-inline.ts com o conteúdo de
// public/compat/clarity.js (fonte única), para o _document embutir no <head>
// sem ler o disco em tempo de execução. Roda antes de dev, build e test:unit;
// como o display.js, o gerado não é versionado.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'public/compat/clarity.js'), 'utf8');
const out = path.join(root, 'src/lib/generated/medicao-inline.ts');

mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `// GERADO por scripts/build-medicao.mjs. Não edite.\nexport const MEDICAO_INLINE = ${JSON.stringify(source)};\n`);
