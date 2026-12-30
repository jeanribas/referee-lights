// Textos públicos (pt-BR, en-US, es-ES) não usam travessão (— ou –): nem
// literal nem escapado (\u2014, \u2013). Comentários de código ficam de fora.
// Vale para mensagens, SEO e páginas. O "—" de valor vazio (DecisionLights) não
// é texto para ninguém ler, então não entra na lista.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DASH = /—|–|\\u2014|\\u2013|\\u\{2014\}|\\u\{2013\}/;

function listSources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) listSources(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

function isCommentLine(line) {
  const t = line.trim();
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || t.startsWith('{/*');
}

// Exceções por conteúdo da linha (não por número, que muda quando o arquivo muda).
// Só o "—" de valor vazio em DecisionLights e o comentário JSX de admin.tsx.
const ALLOWED = [
  { file: 'src/components/DecisionLights.tsx', line: "return '—';" },
  { file: 'src/pages/admin.tsx', line: 'carregando a página inteira — pela navegação do Next' }
];

function isAllowed(file, line) {
  return ALLOWED.some((rule) => rule.file === file && line.includes(rule.line));
}

test('textos públicos não têm travessão', () => {
  const files = listSources(join(ROOT, 'src'));
  const bad = [];
  for (const file of files) {
    const rel = relative(ROOT, file);
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (DASH.test(line) && !isCommentLine(line) && !isAllowed(rel, line)) {
        bad.push(`${rel}:${i + 1}`);
      }
    });
  }
  assert.deepEqual(bad, [], `travessão em texto público: ${bad.join(', ')}`);
});
