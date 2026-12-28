import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));

it('matar o gravador no meio de gravação ou de trava não derruba o servidor nem perde voto', async () => {
  const child = spawn(process.execPath, ['--import', 'tsx', path.join(here, 'crash-harness.ts')], {
    cwd: path.join(here, '..'),
    stdio: ['ignore', 'pipe', 'ignore']
  });
  let out = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  const exit = await new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  expect(exit).toEqual({ code: 0, signal: null });
  const result = JSON.parse(/RESULT (.*)/.exec(out)![1]!);
  process.stderr.write(`\nmortes do gravador: ${JSON.stringify(result)}\n`);
  expect(result.failed).toBe(0);
  expect(result.votes).toBeGreaterThan(50);
  expect(result.crashes).toBe(3);
  expect(result.after).toBeGreaterThan(result.before);
}, 120_000);
