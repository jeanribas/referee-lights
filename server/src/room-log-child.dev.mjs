// Só rodando do fonte (dev e testes): o processo filho não herda o carregador de
// TypeScript, então registra o tsx antes. No `dist` não é usado.
import { register } from 'tsx/esm/api';

register();
await import('./room-log-child.ts');
