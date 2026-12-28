// Ligação das telas React com o coletor do histórico (public/compat/log.js).
// Ele só é baixado depois de um registro aceito com `log: true`.

export interface ScreenLogHost {
  room: string;
  up: boolean;
  rev: number | null;
  phase: string | null;
  tab: number;
  /** -1 em HTTP; no WebSocket, bytes ainda na fila. */
  link: () => number;
  send: (batch: unknown, done: (response: unknown) => void) => boolean;
}

export interface ScreenLog {
  attach: (host: ScreenLogHost) => void;
  state: (rev: number | undefined, phase: string) => void;
  status: (up: boolean) => void;
  lit: () => void;
  awake: (value: boolean) => void;
}

declare global {
  interface Window {
    RLLog?: ScreenLog;
    /** Identificador da aba em cada sala (o rl.js usa o mesmo). */
    __rlTabs?: Record<string, number>;
    /** Último estado da tela sempre acesa, para quando o coletor chegar. */
    __rlAwake?: number;
    /** Como o admin entrou na sala: 1 criou, 2 entrou; ms e erros vistos. */
    __rlEntry?: { a: number; b: number; c: number };
  }
}

const SCRIPT_ID = 'rl-log';
const random = () => Math.floor(Math.random() * 4294967295) + 1;

/**
 * Um por sala. Aba duplicada copia o sessionStorage: a marca "em uso" denuncia a cópia.
 */
export function tabId(room: string): number {
  const tabs = (window.__rlTabs ??= {});
  if (tabs[room]) return tabs[room];
  const key = `rl_tab:${room}`;
  let id = 0;
  try {
    const store = window.sessionStorage;
    const reload = window.performance?.navigation?.type === 1;
    id = Number(store.getItem(key)) || 0;
    if (id && store.getItem(`${key}:held`) && !reload) {
      id = 0;
      store.removeItem(`rl_log_n:${room}`);
    }
    if (!id) {
      id = random();
      store.setItem(key, String(id));
    }
    store.setItem(`${key}:held`, '1');
    window.addEventListener('pagehide', () => store.removeItem(`${key}:held`));
    window.addEventListener('pageshow', () => store.setItem(`${key}:held`, '1'));
  } catch {
    id = id || random();
  }
  tabs[room] = id;
  return id;
}

export function loadScreenLog(host: ScreenLogHost) {
  if (process.env.NEXT_PUBLIC_OFFLINE_BUNDLE === '1') return;
  const attach = () => window.RLLog?.attach(host);
  if (window.RLLog) return attach();
  const loading = document.getElementById(SCRIPT_ID);
  if (loading) {
    loading.addEventListener('load', attach);
    return;
  }
  const script = document.createElement('script');
  script.id = SCRIPT_ID;
  script.async = true;
  script.addEventListener('load', attach);
  script.src = `/compat/log.js?v=${process.env.NEXT_PUBLIC_APP_VERSION ?? ''}`;
  document.body.appendChild(script);
}
