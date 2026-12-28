#!/usr/bin/env node
// Gera src/lib/generated/medicao-inline.ts com o conteúdo de
// public/compat/clarity.js (fonte única), para o _document embutir no <head>
// sem ler o disco em tempo de execução. Roda antes de dev, build e test:unit;
// como o display.js, o gerado não é versionado.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(path.join(root, 'public/compat/clarity.js'), 'utf8');
const out = path.join(root, 'src/lib/generated/medicao-inline.ts');

mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `// GERADO por scripts/build-medicao.mjs. Não edite.\nexport const MEDICAO_INLINE = ${JSON.stringify(source)};\n`);

// Coletor do histórico da sala: fonte legível em compat-src/log.js, servido
// minificado (até 3 KB comprimido) em /compat/log.js. ES5 na entrada e na saída.
const log = readFileSync(path.join(root, 'compat-src/log.js'), 'utf8');
writeFileSync(path.join(root, 'public/compat/log.js'), transformSync(log, { minify: true, target: 'es5' }).code);
