import fastifyCors from '@fastify/cors';
import Fastify, { LogController, type FastifyInstance, type FastifyReply } from 'fastify';
import { readFileSync } from 'node:fs';
import { Server as SocketIOServer, type Socket } from 'socket.io';

import { sanitizeRole, sanitizeRoomId, type AuthFailKind, type AuthFailVia } from './auth-audit.js';
import { resolveClientIp } from './client-ip.js';
import { lookupGeo, lookupNetwork } from './geo.js';
import { AnalyticsStore, hashIpAddress, parseTz } from './analytics.js';
import { config } from './config.js';
import { KeyRelay } from './key-relay.js';
import { generateMasterToken, validateCredentials, verifyMasterToken } from './master-auth.js';
import { failureBlocked, rateLimitOk, recordFailure } from './rate-limit.js';
import { cleanRecordedPath } from './room-visits.js';
import { buildRequestLine, isNoiseRequest, requestPath } from './request-log.js';
import { isDeviceTime, isTabId, localeCode, voteCode, type CommandName } from './room-log-codes.js';
import type { ListFilter } from './room-log-store.js';
import { RoomLog, type BatchAck } from './room-log.js';
import { isTrackOriginAllowed, originHostOf, TrackRejectCounter } from './track-origin.js';
import { RoomManager } from './rooms.js';
import { getSiteStatsReport, parseSitePeriod, SITE_STATS_ROUTES } from './site-stats.js';
import { Telemetry } from './telemetry.js';
import {
  type AppState,
  type CardValue,
  type Judge,
  type LegendConfig,
  type Locale,
  type RoomState,
  type VoteValue
} from './state.js';

declare module 'fastify' {
  interface FastifyInstance {
    /** Só existe com o histórico da sala ligado. */
    roomLog?: RoomLog;
  }
}

type Role = 'admin' | 'display' | Judge;

const ADMIN_ROLE: Role = 'admin';
const DISPLAY_ROLE: Role = 'display';
const JUDGE_ROLES: Judge[] = ['left', 'center', 'right'];

interface ClientData {
  /** Ausente até o client:register ser aceito. */
  role?: Role;
  roomId?: string;
  adminPin?: string;
  refereeToken?: string;
  judgeRole?: Judge;
  connectionId?: number;
  frontendHost?: string;
}

type RegistrationPayload = {
  role: Role;
  roomId: string;
  pin?: string;
  token?: string;
  host?: string;
};

type VotePayload = {
  vote: VoteValue;
};

type CardPayload = {
  card: CardValue;
};

type TimerPayload = {
  action: 'start' | 'stop' | 'reset' | 'set';
  seconds?: number;
};

type IntervalPayload = {
  action: 'start' | 'stop' | 'reset' | 'set' | 'show' | 'hide';
  seconds?: number;
};

type LocalePayload = {
  locale: Locale;
};

type LegendConfigPayload = {
  config: LegendConfig;
};

/** `log` só vem no `client:register`, e só com o histórico da sala ligado. */
type AckResponse = { ok: true; log?: true } | { error: string };

type ClientToServerEvents = {
  'client:register': (payload: RegistrationPayload, ack?: (response: AckResponse) => void) => void;
  'ref:vote': (payload: VotePayload, ack?: (response: AckResponse) => void) => void;
  'ref:card': (payload: CardPayload, ack?: (response: AckResponse) => void) => void;
  'admin:ready': (ack?: (response: AckResponse) => void) => void;
  'admin:release': (ack?: (response: AckResponse) => void) => void;
  'admin:clear': (ack?: (response: AckResponse) => void) => void;
  'timer:command': (payload: TimerPayload, ack?: (response: AckResponse) => void) => void;
  'interval:command': (payload: IntervalPayload, ack?: (response: AckResponse) => void) => void;
  'locale:change': (payload: LocalePayload, ack?: (response: AckResponse) => void) => void;
  'legend:config': (payload: LegendConfigPayload, ack?: (response: AckResponse) => void) => void;
  /** Só existe com o histórico da sala ligado. */
  'screen:log': (payload: unknown, ack?: (response: BatchAck) => void) => void;
};

type ServerToClientEvents = {
  /** `rev` só vai com o histórico da sala ligado. */
  'state:update': (snapshot: AppState & { rev?: number }) => void;
  'locale:change': (locale: Locale) => void;
  /** O código deste aparelho foi trocado; a conexão é encerrada em seguida. */
  'ref:revoked': () => void;
};

type InterServerEvents = Record<string, never>;

type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, ClientData>;

type AppSocketServer = SocketIOServer<ClientToServerEvents, ServerToClientEvents, InterServerEvents, ClientData>;

const ROOM_CHANNEL_PREFIX = 'room:';

/** Teto de eventos por socket por segundo (ver `on` no handler de conexão). */
const SOCKET_EVENTS_PER_SEC = 40;

const SUPPORTED_LOCALES: Locale[] = ['pt-BR', 'en-US', 'es-ES'];

function roomChannel(roomId: string) {
  return `${ROOM_CHANNEL_PREFIX}${roomId}`;
}

function isAdmin(role: Role | undefined): role is typeof ADMIN_ROLE {
  return role === ADMIN_ROLE;
}

function isDisplay(role: Role | undefined): role is typeof DISPLAY_ROLE {
  return role === DISPLAY_ROLE;
}

function isJudge(role: Role | undefined): role is Judge {
  return role !== undefined && (JUDGE_ROLES as string[]).includes(role);
}

/** Versão do pacote (server/package.json). */
function readAppVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : '';
  } catch {
    return '';
  }
}

export async function createServer() {
  // compact (nuvem): o log padrão do Fastify tem o IP do proxy e sem user-agent;
  // o hook abaixo escreve uma linha própria por requisição.
  const compactRequestLog = config.REQUEST_LOG === 'compact';
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL
    },
    logController: new LogController({ disableRequestLogging: compactRequestLog })
  });

  await app.register(fastifyCors, {
    origin: config.CORS_ORIGIN === '*' ? true : config.CORS_ORIGIN.split(',').map((origin) => origin.trim())
  });

  if (compactRequestLog) {
    app.addHook('onResponse', (request, reply, done) => {
      const path = requestPath(request.url);
      const status = reply.statusCode;
      if (!isNoiseRequest(request.method, path, status)) {
        // IP cru só entra no hash e na consulta de datacenter; nunca no log.
        const ip = extractIp(request);
        app.log.info(buildRequestLine({
          method: request.method,
          url: request.url,
          status,
          elapsedMs: reply.elapsedTime,
          ipHash: hashIpAddress(ip),
          userAgent: request.headers['user-agent'],
          host: request.headers.host,
          origin: request.headers.origin,
          datacenter: lookupNetwork(ip).datacenter
        }));
      }
      done();
    });
  }

  // socket.io acoplado direto ao http.Server do Fastify (o plugin
  // fastify-socket.io não suporta Fastify 5)
  app.decorate('io', new SocketIOServer(app.server, {
    // Maior payload legítimo (legend:config) tem < 300 bytes; o padrão de 1MB
    // por mensagem só servia para inflar memória com lixo.
    maxHttpBufferSize: 16 * 1024,
    cors: {
      origin: config.CORS_ORIGIN === '*' ? '*' : config.CORS_ORIGIN.split(',').map((origin) => origin.trim())
    }
  }));
  app.addHook('onClose', async (instance) => {
    instance.io.close();
    try {
      await roomLog?.close();
    } catch (error) {
      logFailure(error);
    }
  });

  const io = app.io as AppSocketServer;

  const trackRejects = new TrackRejectCounter((line) => app.log.info(line));

  const keyRelay = new KeyRelay();
  const keyRelayAvailable = config.KEY_RELAY_AVAILABLE;

  // Histórico da sala. Toda chamada passa por `record`, que engole o erro, e só
  // enfileira em memória (microssegundos; o disco é de outro processo). A do estado
  // roda logo após o envio dele: no voto que fecha a decisão isso é antes da
  // revelação e da resposta a quem votou.
  let roomLog: RoomLog | null = null;
  let lastLogError = 0;
  const logFailure = (error: unknown) => {
    if (Date.now() - lastLogError < 60_000) return;
    lastLogError = Date.now();
    app.log.warn({ err: error }, 'room_log_error');
  };
  if (config.ROOM_LOG) {
    try {
      roomLog = new RoomLog({
        file: config.ROOM_LOG_DB_PATH,
        warn: (message) => app.log.warn(message),
        stateOf: (code) => {
          const state = roomManager.getRoomState(code);
          return state ? { rev: state.revision, snapshot: state.getSnapshot() } : null;
        }
      });
    } catch (error) {
      logFailure(error);
    }
  }
  function record(use: (log: RoomLog) => void): void {
    if (!roomLog) return;
    try {
      use(roomLog);
    } catch (error) {
      logFailure(error);
    }
  }
  /** Com o histórico ligado, o estado sai numerado; desligado, sai como sempre. */
  function outgoing(state: RoomState | null, snapshot: AppState): AppState & { rev?: number } {
    return roomLog && state ? { ...snapshot, rev: state.revision } : snapshot;
  }

  const lastPhaseByRoom = new Map<string, string>();
  // Conexões vivas por árbitro (sala:juiz). O árbitro só aparece como
  // desconectado quando a ÚLTIMA cai: com Wi-Fi instável o celular reconecta
  // antes de o servidor perceber a morte da conexão antiga (até ~45 s), e
  // essa queda atrasada apagava a luz de um árbitro que estava votando.
  const judgeConnections = new Map<string, number>();
  const judgeKey = (roomId: string, judge: Judge) => `${roomId}:${judge}`;
  const judgeUp = (roomId: string, judge: Judge) => {
    const k = judgeKey(roomId, judge);
    judgeConnections.set(k, (judgeConnections.get(k) ?? 0) + 1);
    roomManager.getRoomState(roomId)?.setConnected(judge, true);
  };
  const judgeDown = (roomId: string, judge: Judge) => {
    const k = judgeKey(roomId, judge);
    const left = Math.max(0, (judgeConnections.get(k) ?? 1) - 1);
    if (left === 0) judgeConnections.delete(k);
    else judgeConnections.set(k, left);
    if (left === 0) roomManager.getRoomState(roomId)?.setConnected(judge, false);
  };
  if (config.ROOM_IDLE_POLICY_INVALID !== null) {
    app.log.warn({ value: config.ROOM_IDLE_POLICY_INVALID }, 'ROOM_IDLE_POLICY inválida; usando activity');
  }
  const roomManager = new RoomManager((roomId, snapshot) => {
    const state = roomManager.getRoomState(roomId);
    io.to(roomChannel(roomId)).emit('state:update', outgoing(state, snapshot));
    const snap = snapshot as { phase: string; votes: Record<string, string | null> };
    keyRelay.onStateUpdate(roomId, snap);
    // Transição para 'revealed' = uma decisão concluída. Conta os cartões de
    // forma agregada — dado central de uso do produto.
    if (snap.phase === 'revealed' && lastPhaseByRoom.get(roomId) !== 'revealed') {
      const values = Object.values(snap.votes ?? {});
      telemetry.trackDecision(roomId, {
        white: values.filter((v) => v === 'white').length,
        red: values.filter((v) => v != null && v !== 'white').length
      });
    }
    lastPhaseByRoom.set(roomId, snap.phase);
    if (state) record((log) => log.state(roomId, state.revision, snapshot));
  }, {
    ttlMs: config.ROOM_TTL_HOURS * 3600_000,
    idlePolicy: config.ROOM_IDLE_POLICY,
    onExpire: (roomId) => {
      // Arquiva: fecha a sessão registrada e derruba os sockets restantes —
      // clientes órfãos recebem room_not_found na próxima ação e recomeçam.
      const sessionId = sessionMap.get(roomId);
      if (sessionId != null) {
        analyticsStore.closeSession(sessionId);
        sessionMap.delete(roomId);
      }
      lastPhaseByRoom.delete(roomId);
      telemetry.trackRoomArchived(roomId);
      io.in(roomChannel(roomId)).disconnectSockets(true);
      record((log) => log.roomClosed(roomId));
      app.log.info(`sala ${roomId} arquivada por inatividade`);
    },
    store: {
      save: (room) => analyticsStore.saveRoomState(room),
      touch: (roomId, ms) => analyticsStore.touchRoomState(roomId, ms),
      remove: (roomId) => analyticsStore.deleteRoomState(roomId)
    }
  });
  const analyticsStore = new AnalyticsStore(config.ANALYTICS_DB_PATH);
  const telemetry = new Telemetry(config.TELEMETRY_URL, config.TELEMETRY_ENABLED, readAppVersion());
  telemetry.setStatsProvider(() => ({
    ...analyticsStore.getStats(roomManager.roomCount()),
    rooms: roomManager.listRooms()
  }));
  const sessionMap = new Map<string, number>();

  // Recuperação pós-restart: salas com atividade nas últimas ROOM_TTL_HOURS
  // voltam com o mesmo código, PIN e QR codes — reiniciar a máquina no meio
  // (ou entre blocos) da competição não derruba a sala.
  {
    const restored = analyticsStore
      .loadRoomStates(config.ROOM_TTL_HOURS * 3600_000)
      .filter((rec) => roomManager.restoreRoom(rec));
    // Os registros abertos são lidos pelo gravador (com prazo) antes de continuá-los
    try {
      await roomLog?.ready();
    } catch (error) {
      logFailure(error);
    }
    for (const rec of restored) record((log) => log.roomRestored(rec.roomId));
    if (restored.length > 0) {
      app.log.info(`${restored.length} sala(s) recuperada(s) após restart: ${restored.map((r) => r.roomId).join(', ')}`);
    }
  }

  function extractIp(request: { socket?: { remoteAddress?: string }; ip: string; headers: Record<string, string | string[] | undefined> }): string {
    return resolveClientIp(request.socket?.remoteAddress ?? request.ip, request.headers['x-forwarded-for'], config.TRUST_PROXY_HOPS);
  }

  function socketIp(socket: AppSocket): string {
    return resolveClientIp(socket.handshake.address, socket.handshake.headers['x-forwarded-for'], config.TRUST_PROXY_HOPS);
  }

  // Força bruta de PIN (4 dígitos) / token: 30 credenciais erradas por IP a
  // cada 10 min, somando HTTP (/rooms/:id/access, refresh) e socket.
  const AUTH_FAIL_LIMIT = 30;
  const AUTH_FAIL_WINDOW_MS = 10 * 60_000;
  const authFailKey = (ip: string) => `authfail:${ip}`;

  function isLoopback(ip: string): boolean {
    return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  }

  /** Ponto único de auditoria de falha de auth: log sem PIN/token/IP cru, e analytics. */
  function auditAuthFailure(kind: AuthFailKind, via: AuthFailVia, ip: string, roomId: unknown, role: unknown): void {
    const safeRoom = sanitizeRoomId(roomId);
    const safeRole = sanitizeRole(role);
    const rec = analyticsStore.recordAuthFailure({ kind, via, roomId: safeRoom, role: safeRole, ip });
    if (!rec.logged) return;
    app.log.warn({
      event: 'auth_fail',
      kind,
      via,
      roomId: safeRoom,
      role: safeRole,
      ipHash: rec.ipHash,
      city: rec.city,
      country: rec.country,
      ...(rec.suppressed > 0 ? { suppressed: rec.suppressed } : {})
    }, 'falha de autenticação');
  }

  function socketHost(socket: AppSocket): string {
    const host = socket.handshake.headers.host;
    if (typeof host === 'string') return host.split(':')[0];
    return '';
  }

  function mapRoleToPage(role: string, _judgeRole?: string): string {
    if (role === 'admin') return '/admin';
    if (role === 'display') return '/display';
    if (role === 'left' || role === 'center' || role === 'right') return `/ref/${role}`;
    return '/';
  }

  app.get('/health', async () => ({ status: 'ok' }));

  app.post<{ Body: { locale?: string } }>('/rooms', async (request, reply) => {
    // Idioma opcional e validado: cliente antigo (ou body ausente) segue caindo
    // no padrão do servidor, então a rota continua compatível.
    // Criação em massa enche a memória e o pool de códigos de 4 letras.
    // Loopback (admin na própria máquina do bundle) não entra no limite.
    const ip = extractIp(request);
    if (!isLoopback(ip) && !rateLimitOk(`room:${ip}`, 30, 10 * 60_000)) {
      reply.code(429);
      return { error: 'rate_limited' };
    }
    const requested = request.body?.locale;
    const locale = SUPPORTED_LOCALES.find((code) => code === requested);
    const data = roomManager.createRoom(locale);
    const sessionId = analyticsStore.logSessionCreated(data.roomId, data.adminPin);
    if (sessionId !== null) sessionMap.set(data.roomId, sessionId);
    telemetry.trackSessionCreated(data.roomId);
    analyticsStore.logAccess('room_created', data.roomId, ip);
    record((log) => log.roomCreated(data.roomId, sessionId, ip));
    reply.code(201);
    return data;
  });

  app.post<{
    Params: { roomId: string };
    Body: { adminPin?: string };
  }>('/rooms/:roomId/access', async (request, reply) => {
    const { roomId } = request.params;
    const { adminPin } = request.body ?? {};

    const ip = extractIp(request);
    const failKey = authFailKey(ip);
    if (failureBlocked(failKey, AUTH_FAIL_LIMIT)) {
      auditAuthFailure('blocked', 'http', ip, roomId, 'admin');
      reply.code(429);
      return { error: 'too_many_attempts' };
    }

    const state = roomManager.getRoomState(roomId);
    if (!state) {
      reply.code(404);
      return { error: 'room_not_found' };
    }

    if (!roomManager.verifyAdminPin(roomId, adminPin)) {
      recordFailure(failKey, AUTH_FAIL_WINDOW_MS);
      auditAuthFailure('invalid_pin', 'http', ip, roomId, 'admin');
      reply.code(403);
      return { error: 'invalid_pin' };
    }

    const payload = roomManager.getRoomAccess(roomId, adminPin!);
    if (!payload) {
      reply.code(500);
      return { error: 'unknown_error' };
    }

    return payload;
  });

  app.post<{
    Params: { roomId: string };
    Body: { adminPin?: string };
  }>('/rooms/:roomId/refresh-ref-tokens', async (request, reply) => {
    const { roomId } = request.params;
    const { adminPin } = request.body ?? {};

    const ip = extractIp(request);
    const failKey = authFailKey(ip);
    if (failureBlocked(failKey, AUTH_FAIL_LIMIT)) {
      auditAuthFailure('blocked', 'http', ip, roomId, 'admin');
      reply.code(429);
      return { error: 'too_many_attempts' };
    }

    const state = roomManager.getRoomState(roomId);
    if (!state) {
      reply.code(404);
      return { error: 'room_not_found' };
    }

    if (!roomManager.verifyAdminPin(roomId, adminPin)) {
      recordFailure(failKey, AUTH_FAIL_WINDOW_MS);
      auditAuthFailure('invalid_pin', 'http', ip, roomId, 'admin');
      reply.code(403);
      return { error: 'invalid_pin' };
    }

    const payload = roomManager.rotateRefereeTokens(roomId);
    if (!payload) {
      reply.code(500);
      return { error: 'unknown_error' };
    }
    record((log) => log.linksRotated(roomId));
    revokeStaleReferees(roomId);

    return payload;
  });

  /** Árbitro da sala com código antigo: avisa e desconecta (senão segue "conectado" com todo voto recusado). */
  function revokeStaleReferees(roomId: string) {
    for (const socket of io.sockets.sockets.values()) {
      const { roomId: joined, judgeRole, refereeToken } = socket.data;
      if (joined !== roomId || !judgeRole || roomManager.isValidRefToken(roomId, judgeRole, refereeToken)) continue;
      socket.emit('ref:revoked');
      socket.disconnect(true);
    }
  }

  io.on('connection', (socket: AppSocket) => {
    socket.data = {};

    let lastSignalAt = Date.now();
    if (roomLog) socket.conn.on('packet', () => (lastSignalAt = Date.now()));

    // Comando aceito ou recusado de quem já está numa sala. `rev` só quando mudou.
    const recordCommand = (command: CommandName, value: number | null, result: string, before?: number) => {
      const { roomId } = socket.data;
      if (!roomId) return;
      record((log) => {
        const after = roomManager.getRoomState(roomId)?.revision;
        const rev = before !== undefined && after !== undefined && after !== before ? after : null;
        log.command(socket.id, roomId, command, value, result, rev, socketIp(socket));
      });
    };

    // Rede de segurança: payload e ack vêm de qualquer cliente anônimo. Uma
    // exceção síncrona num handler virava uncaughtException → process.exit(1),
    // derrubando todas as salas. Aqui ela vira erro registrado e o socket segue.
    // Flood: um cliente legítimo manda poucos eventos por segundo (voto,
    // cartão, botão do admin). Acima de SOCKET_EVENTS_PER_SEC o excedente é
    // recusado; quem insiste (5x o limite na mesma janela) é desconectado.
    let floodWindowStart = 0;
    let floodCount = 0;
    const on = (event: keyof ClientToServerEvents, handler: (...args: unknown[]) => void) => {
      socket.on(event, ((...args: unknown[]) => {
        const now = Date.now();
        if (now - floodWindowStart >= 1000) {
          floodWindowStart = now;
          floodCount = 0;
        }
        floodCount += 1;
        if (floodCount > SOCKET_EVENTS_PER_SEC) {
          if (floodCount > SOCKET_EVENTS_PER_SEC * 5) {
            app.log.warn({ event: 'socket_flood', ip: socketIp(socket) }, 'socket desconectado por flood');
            socket.disconnect(true);
            return;
          }
          toAck(args[args.length - 1])?.({ error: 'rate_limited' });
          return;
        }
        try {
          handler(...args);
        } catch (error) {
          telemetry.trackError(`socket ${event}`, String((error as Error)?.message ?? error), errorDetails(error));
          app.log.error({ err: error, event }, 'socket_handler_error');
        }
      }) as never);
    };

    on('client:register', (rawPayload, rawAck) => {
      const ack = toAck(rawAck);
      const payload = parseRegistration(rawPayload);
      if (!payload) {
        ack?.({ error: 'invalid_payload' });
        return;
      }

      const failKey = authFailKey(socketIp(socket));
      if (failureBlocked(failKey, AUTH_FAIL_LIMIT)) {
        auditAuthFailure('blocked', 'socket', socketIp(socket), payload.roomId, payload.role);
        ack?.({ error: 'too_many_attempts' });
        if (roomManager.getRoomState(payload.roomId)) {
          record((log) => log.refused(payload.roomId, payload.role, 'blocked', socketIp(socket)));
        }
        return;
      }

      const state = roomManager.getRoomState(payload.roomId);
      if (!state) {
        ack?.({ error: 'room_not_found' });
        return;
      }

      if (isAdmin(payload.role) || isDisplay(payload.role)) {
        if (!roomManager.verifyAdminPin(payload.roomId, payload.pin)) {
          recordFailure(failKey, AUTH_FAIL_WINDOW_MS);
          auditAuthFailure('invalid_pin', 'socket', socketIp(socket), payload.roomId, payload.role);
          ack?.({ error: 'invalid_pin' });
          record((log) => log.refused(payload.roomId, payload.role, 'pin', socketIp(socket)));
          return;
        }
      }

      if (isJudge(payload.role)) {
        if (!roomManager.isValidRefToken(payload.roomId, payload.role, payload.token)) {
          recordFailure(failKey, AUTH_FAIL_WINDOW_MS);
          auditAuthFailure('invalid_token', 'socket', socketIp(socket), payload.roomId, payload.role);
          ack?.({ error: 'invalid_token' });
          record((log) => log.refused(payload.roomId, payload.role, 'link', socketIp(socket)));
          return;
        }
      }

      if (isJudge(socket.data.role) && socket.data.roomId && socket.data.judgeRole) {
        judgeDown(socket.data.roomId, socket.data.judgeRole);
      }

      if (socket.data.roomId) {
        socket.leave(roomChannel(socket.data.roomId));
      }

      socket.join(roomChannel(payload.roomId));
      socket.data.role = payload.role;
      socket.data.roomId = payload.roomId;
      socket.data.adminPin = payload.pin;
      socket.data.refereeToken = payload.token;
      socket.data.judgeRole = isJudge(payload.role) ? payload.role : undefined;
      socket.data.frontendHost = payload.host ?? '';

      if (socket.data.judgeRole) {
        judgeUp(payload.roomId, socket.data.judgeRole);
      }

      const clientHost = payload.host ?? socketHost(socket);
      const sessionId = sessionMap.get(payload.roomId) ?? analyticsStore.findSessionByRoomId(payload.roomId);
      const connId = analyticsStore.logConnection(
        sessionId,
        payload.role,
        isJudge(payload.role) ? payload.role : null,
        socketIp(socket),
        clientHost
      );
      if (connId !== null) socket.data.connectionId = connId;
      telemetry.trackConnection(payload.roomId, payload.role, socketIp(socket));

      ack?.(roomLog?.accepting ? { ok: true, log: true } : { ok: true });
      socket.emit('state:update', outgoing(state, state.getSnapshot()));
      // `tab` (opcional) reconhece o aparelho que volta; sala e papel são os já conferidos
      const tab = isRecord(rawPayload) && isTabId(rawPayload.tab) ? rawPayload.tab : null;
      // `s` (opcional): hora do aparelho, primeira referência do relógio dele
      const sentAt = isRecord(rawPayload) && isDeviceTime(rawPayload.s) ? rawPayload.s : null;
      record((log) =>
        log.join(socket.id, payload.roomId, payload.role, tab, socket.conn.transport.name === 'websocket', socketIp(socket), sentAt)
      );
    });

    on('ref:vote', (payload, rawAck) => {
      const ack = toAck(rawAck);
      const judgeContext = ensureJudgeContext(socket, roomManager);
      if (!judgeContext.ok) {
        ack?.({ error: judgeContext.error });
        recordCommand('ref:vote', null, judgeContext.error);
        return;
      }
      const parsed = parseVote(payload);
      if (!parsed.ok) {
        ack?.({ error: 'invalid_payload' });
        recordCommand('ref:vote', null, 'invalid_payload');
        return;
      }
      const before = judgeContext.state.revision;
      judgeContext.state.setVote(judgeContext.judge, parsed.vote);
      ack?.({ ok: true });
      recordCommand('ref:vote', voteCode(parsed.vote), 'ok', before);
    });

    on('ref:card', (payload, rawAck) => {
      const ack = toAck(rawAck);
      const judgeContext = ensureJudgeContext(socket, roomManager);
      if (!judgeContext.ok) {
        ack?.({ error: judgeContext.error });
        recordCommand('ref:card', null, judgeContext.error);
        return;
      }
      const parsed = parseCard(payload);
      if (!parsed.ok) {
        ack?.({ error: 'invalid_payload' });
        recordCommand('ref:card', null, 'invalid_payload');
        return;
      }
      const before = judgeContext.state.revision;
      judgeContext.state.setCard(judgeContext.judge, parsed.card);
      ack?.({ ok: true });
      recordCommand('ref:card', parsed.card ?? 0, 'ok', before);
    });

    on('admin:ready', (rawAck) => {
      const ack = toAck(rawAck);
      const adminContext = ensureAdminContext(socket, roomManager);
      if (!adminContext.ok) {
        ack?.({ error: adminContext.error });
        recordCommand('admin:ready', null, adminContext.error);
        return;
      }
      const before = adminContext.state.revision;
      adminContext.state.setPhaseReady();
      ack?.({ ok: true });
      recordCommand('admin:ready', null, 'ok', before);
    });

    on('admin:release', (rawAck) => {
      const ack = toAck(rawAck);
      const adminContext = ensureAdminContext(socket, roomManager);
      if (!adminContext.ok) {
        ack?.({ error: adminContext.error });
        recordCommand('admin:release', null, adminContext.error);
        return;
      }
      const before = adminContext.state.revision;
      adminContext.state.releaseDecision();
      ack?.({ ok: true });
      recordCommand('admin:release', null, 'ok', before);
    });

    on('admin:clear', (rawAck) => {
      const ack = toAck(rawAck);
      const adminContext = ensureAdminContext(socket, roomManager);
      if (!adminContext.ok) {
        ack?.({ error: adminContext.error });
        recordCommand('admin:clear', null, adminContext.error);
        return;
      }
      const before = adminContext.state.revision;
      adminContext.state.clearDecision();
      ack?.({ ok: true });
      recordCommand('admin:clear', null, 'ok', before);
    });

    on('timer:command', (payload, rawAck) => {
      const ack = toAck(rawAck);
      const timerContext = ensureTimerControllerContext(socket, roomManager);
      if (!timerContext.ok) {
        ack?.({ error: timerContext.error });
        recordCommand('timer:unknown', null, timerContext.error);
        return;
      }

      const command = parseTimedCommand(payload, ['start', 'stop', 'reset', 'set'] as const);
      if (!command.ok) {
        ack?.({ error: command.error });
        recordCommand('timer:unknown', null, command.error);
        return;
      }
      const before = timerContext.state.revision;

      switch (command.action) {
        case 'start':
          timerContext.state.startTimer();
          break;
        case 'stop':
          timerContext.state.stopTimer();
          break;
        case 'reset':
          timerContext.state.resetTimer();
          break;
        case 'set':
          timerContext.state.startTimerWithSeconds(command.seconds ?? 60);
          break;
        default:
          ack?.({ error: 'unknown_action' });
          return;
      }

      ack?.({ ok: true });
      recordCommand(`timer:${command.action}`, secondsToMs(command.seconds), 'ok', before);
    });

    on('interval:command', (payload, rawAck) => {
      const ack = toAck(rawAck);
      const adminContext = ensureAdminContext(socket, roomManager);
      if (!adminContext.ok) {
        ack?.({ error: adminContext.error });
        recordCommand('interval:unknown', null, adminContext.error);
        return;
      }

      const command = parseTimedCommand(payload, ['start', 'stop', 'reset', 'set', 'show', 'hide'] as const);
      if (!command.ok) {
        ack?.({ error: command.error });
        recordCommand('interval:unknown', null, command.error);
        return;
      }
      const before = adminContext.state.revision;

      switch (command.action) {
        case 'start':
          adminContext.state.startInterval();
          break;
        case 'stop':
          adminContext.state.stopInterval();
          break;
        case 'reset':
          adminContext.state.resetInterval();
          break;
        case 'set':
          adminContext.state.configureInterval(command.seconds ?? 0);
          break;
        case 'show':
          adminContext.state.setIntervalVisible(true);
          break;
        case 'hide':
          adminContext.state.setIntervalVisible(false);
          break;
        default:
          ack?.({ error: 'unknown_action' });
          return;
      }

      ack?.({ ok: true });
      recordCommand(`interval:${command.action}`, secondsToMs(command.seconds), 'ok', before);
    });

    on('locale:change', (payload, rawAck) => {
      const ack = toAck(rawAck);
      const adminContext = ensureAdminContext(socket, roomManager);
      if (!adminContext.ok) {
        ack?.({ error: adminContext.error });
        recordCommand('locale:change', null, adminContext.error);
        return;
      }

      const locale = isRecord(payload) ? SUPPORTED_LOCALES.find((code) => code === payload.locale) : undefined;
      if (!locale) {
        ack?.({ error: 'invalid_payload' });
        recordCommand('locale:change', null, 'invalid_payload');
        return;
      }

      const before = adminContext.state.revision;
      adminContext.state.setLocale(locale);
      io.to(roomChannel(adminContext.roomId)).emit('locale:change', locale);
      ack?.({ ok: true });
      recordCommand('locale:change', localeCode(locale), 'ok', before);
    });

    on('legend:config', (payload, rawAck) => {
      const ack = toAck(rawAck);
      const adminContext = ensureAdminContext(socket, roomManager);
      if (!adminContext.ok) {
        ack?.({ error: adminContext.error });
        recordCommand('legend:config', null, adminContext.error);
        return;
      }

      const nextConfig = parseLegendConfig(isRecord(payload) ? payload.config : undefined);
      if (!nextConfig) {
        ack?.({ error: 'invalid_payload' });
        recordCommand('legend:config', null, 'invalid_payload');
        return;
      }

      const before = adminContext.state.revision;
      adminContext.state.setLegendConfig(nextConfig);
      ack?.({ ok: true });
      recordCommand('legend:config', null, 'ok', before);
    });

    if (roomLog) {
      on('screen:log', (payload, rawAck) => {
        const ack = typeof rawAck === 'function' ? (rawAck as (response: BatchAck) => void) : undefined;
        let response: BatchAck = { error: 'unavailable' };
        record((log) => {
          response = log.batch(socket.id, payload, socketIp(socket));
        });
        ack?.(response);
      });
    }

    socket.on('disconnect', (reason: string) => {
      app.log.info({ event: 'disconnect', role: socket.data.role, reason });
      const { roomId, judgeRole, connectionId } = socket.data;
      if (roomId && judgeRole) {
        judgeDown(roomId, judgeRole);
      }
      if (connectionId) analyticsStore.logDisconnection(connectionId);
      telemetry.trackDisconnection(roomId ?? '', socket.data.role ?? '');
      record((log) => log.leave(socket.id, reason, Date.now() - lastSignalAt));
    });
  });

  // --- Endpoints administrativos ---

  app.post<{ Body: { user?: string; password?: string } }>('/master/auth', async (request, reply) => {
    // 10 tentativas por IP a cada 15min — barra brute force de credenciais
    if (!rateLimitOk(`auth:${extractIp(request)}`, 10, 15 * 60_000)) {
      reply.code(429);
      return { error: 'too_many_attempts' };
    }
    const user = request.body?.user?.trim() ?? '';
    const password = request.body?.password?.trim() ?? '';
    if (!config.MASTER_USER || !config.MASTER_PASSWORD) {
      reply.code(503);
      return { error: 'master_not_configured' };
    }
    if (!validateCredentials(user, password)) {
      reply.code(403);
      return { error: 'invalid_credentials' };
    }
    return { ok: true, token: generateMasterToken(user) };
  });

  function requireMaster(request: { headers: Record<string, string | string[] | undefined> }): boolean {
    const auth = request.headers.authorization;
    if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return false;
    return verifyMasterToken(auth.slice(7));
  }

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/stats', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    const tz = parseTz(request.query.tz);
    const active = analyticsStore.getActiveSessions(request.query.period, tz, telemetry.instanceId);
    return {
      ...analyticsStore.getStats(roomManager.roomCount(), request.query.period, tz),
      activeSessions: active.online.current,
      activeSessionsPrevious: active.online.previous,
      bundle: {
        ...analyticsStore.getBundleSummary(telemetry.instanceId, request.query.period, tz),
        activeSessions: active.bundle.current,
        activeSessionsPrevious: active.bundle.previous
      }
    };
  });

  app.get<{ Querystring: { limit?: string; offset?: string; period?: string; tz?: string } }>('/master/sessions', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    const limit = Math.min(100, Math.max(1, Number(request.query.limit) || 20));
    const offset = Math.max(0, Number(request.query.offset) || 0);
    // Estado AO VIVO por cima do histórico: sessão online ativa = sala ainda
    // na memória; sessão de bundle ativa = sala no rooms_json do último
    // status da instalação.
    const sessions = analyticsStore.getRecentSessions(
      limit,
      offset,
      request.query.period,
      parseTz(request.query.tz),
      roomManager.listRooms().map((room) => room.id)
    ).map((row) => {
      const state = roomManager.getRoomState(row.room_id);
      if (!state) return { ...row, live: null };
      const snap = state.getSnapshot();
      const connectedJudges = [snap.connected.left, snap.connected.center, snap.connected.right].filter(Boolean).length;
      return { ...row, live: { connectedJudges } };
    });
    const liveRooms = new Map<string, number>();
    for (const inst of analyticsStore.getOnlineBundleInstances(telemetry.instanceId)) {
      for (const room of inst.rooms) liveRooms.set(`${inst.instance_id}:${room.id}`, room.connectedJudges);
    }
    const bundleSessions = analyticsStore.getBundleSessions(limit, telemetry.instanceId, request.query.period, parseTz(request.query.tz)).map((row) => {
      const judges = row.room_id != null ? liveRooms.get(`${row.instance_id}:${row.room_id}`) : undefined;
      return { ...row, live: judges === undefined ? null : { connectedJudges: judges } };
    });
    return { sessions, bundleSessions };
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/geo', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return analyticsStore.getGeoDistribution(request.query.period, parseTz(request.query.tz));
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/geo-markers', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    const period = request.query.period;
    const tz = parseTz(request.query.tz);
    return {
      markers: analyticsStore.getGeoMarkers(period, tz),
      bundleMarkers: analyticsStore.getInstanceMarkers(telemetry.instanceId, period, tz),
      // Campos novos: cada fonte separada (site sem datacenter, salas, bots = datacenter/VPN)
      markersSite: analyticsStore.getGeoMarkersBySource('site', period, tz),
      markersSalas: analyticsStore.getGeoMarkersBySource('salas', period, tz),
      markersBots: analyticsStore.getGeoMarkersBySource('bots', period, tz)
    };
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/timeline', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return {
      timeline: analyticsStore.getTimeline(request.query.period, parseTz(request.query.tz)),
      bundleTimeline: analyticsStore.getBundleTimeline(request.query.period, telemetry.instanceId, parseTz(request.query.tz))
    };
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/hourly', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return {
      hourly: analyticsStore.getHourlyDistribution(request.query.period, parseTz(request.query.tz)),
      bundleHourly: analyticsStore.getBundleHourly(telemetry.instanceId, request.query.period, parseTz(request.query.tz))
    };
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/roles', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return {
      roles: analyticsStore.getRoleBreakdown(request.query.period, parseTz(request.query.tz)),
      bundleRoles: analyticsStore.getBundleRoles(telemetry.instanceId, request.query.period, parseTz(request.query.tz))
    };
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/errors', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return analyticsStore.getErrorReport(request.query.period, parseTz(request.query.tz), telemetry.instanceId);
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/duration', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return analyticsStore.getDurationStats(request.query.period, parseTz(request.query.tz));
  });

  app.get('/master/activity', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return { activity: analyticsStore.getRecentActivity() };
  });

  // --- Endpoints de instâncias ---

  app.post('/telemetry/events', async (request, reply) => {
    // Eventos por sala (session_created, connection, disconnection — com
    // roomId, papel e hash de IP, nunca IP cru nem nomes) são gravados em
    // instance_events.
    if (!rateLimitOk(`tel:${extractIp(request)}`, 60, 60_000)) {
      reply.code(429);
      return { error: 'rate_limited' };
    }
    const body = request.body as { events?: unknown } | null;
    const events = Array.isArray(body?.events) ? body.events.slice(0, 100) : [];
    const valid = events.filter(
      (e): e is { instanceId: string; event: string; data?: Record<string, unknown>; timestamp?: string } =>
        typeof e === 'object' &&
        e !== null &&
        typeof (e as Record<string, unknown>).instanceId === 'string' &&
        typeof (e as Record<string, unknown>).event === 'string'
    );
    if (valid.length === 0) return { ok: true, stored: 0 };
    const stored = analyticsStore.recordInstanceEvents(
      valid.map((e) => ({
        instanceId: e.instanceId.slice(0, 64),
        event: e.event.slice(0, 64),
        roomId: typeof e.data?.roomId === 'string' ? e.data.roomId.slice(0, 16) : undefined,
        data: e.data,
        timestamp: typeof e.timestamp === 'string' ? e.timestamp.slice(0, 32) : undefined
      }))
    );
    return { ok: true, stored };
  });

  app.post('/telemetry/heartbeat', async (request, reply) => {
    if (!rateLimitOk(`hb:${extractIp(request)}`, 30, 60_000)) {
      reply.code(429);
      return { error: 'rate_limited' };
    }
    const body = request.body as { samples?: unknown } | Record<string, unknown> | null;
    // Bundles < 1.3.1 mandam UMA amostra no corpo; a partir da 1.3.1 vem
    // `{samples: [...]}`, porque a fila offline agora carrega várias amostras.
    const raw = Array.isArray((body as { samples?: unknown })?.samples)
      ? ((body as { samples: unknown[] }).samples).slice(0, 100)
      : [body];

    let stored = 0;
    for (const item of raw) {
      const s = item as Record<string, any> | null;
      if (!s?.instanceId || typeof s.instanceId !== 'string') continue;
      analyticsStore.upsertHeartbeat({
        ip: extractIp(request),
        instanceId: s.instanceId.slice(0, 64),
        appVersion: String(s.appVersion ?? '').slice(0, 32),
        hostname: String(s.hostname ?? '').slice(0, 60),
        platform: String(s.platform ?? '').slice(0, 32),
        arch: String(s.arch ?? '').slice(0, 16),
        nodeVersion: String(s.nodeVersion ?? '').slice(0, 32),
        uptimeSeconds: Number(s.uptimeSeconds) || 0,
        stats: s.stats ?? null,
        sampledAt: typeof s.timestamp === 'string' ? s.timestamp.slice(0, 32) : undefined
      });
      stored++;
    }
    if (stored === 0) { reply.code(400); return { error: 'missing_instance_id' }; }
    return { ok: true, stored };
  });

  app.get('/master/instances', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    // is_self marca o PRÓPRIO servidor central (também se reporta): o painel
    // o rotula como "Servidor central" para não passar por bundle.
    return {
      instances: analyticsStore.getInstances().map((inst) => ({
        ...inst,
        is_self: inst.instance_id === telemetry.instanceId
      }))
    };
  });

  app.post<{ Params: { id: string }; Body: { label?: string } }>('/master/instances/:id/label', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    const id = String(request.params.id ?? '').slice(0, 64);
    const label = String(request.body?.label ?? '').trim().slice(0, 60);
    if (!id) { reply.code(400); return { error: 'missing_instance_id' }; }
    const ok = analyticsStore.setInstanceLabel(id, label);
    if (!ok) { reply.code(404); return { error: 'instance_not_found' }; }
    return { ok: true, label };
  });

  app.get<{ Params: { id: string } }>('/master/instances/:id/activity', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    const id = String(request.params.id ?? '').slice(0, 64);
    if (!id) { reply.code(400); return { error: 'missing_instance_id' }; }
    return analyticsStore.getInstanceActivity(id);
  });

  // Erros das telas (window.onerror, promessas rejeitadas, Error Boundary,
  // socket que não reconecta). Entram pelo mesmo canal dos erros do servidor.
  // Sem dados pessoais: mensagem, stack resumido, tela, código da sala e
  // navegador.
  app.post('/client-errors', { bodyLimit: 8 * 1024 }, async (request, reply) => {
    if (!rateLimitOk(`clienterr:${extractIp(request)}`, 20, 60_000)) {
      reply.code(429);
      return { error: 'rate_limited' };
    }
    const body = request.body;
    if (!isRecord(body) || typeof body.message !== 'string' || !body.message) {
      reply.code(400);
      return { error: 'invalid_payload' };
    }
    const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
    const screen = (str(body.screen, 32) ?? 'desconhecida').replace(/[^\w/-]/g, '');
    telemetry.trackError(`ui ${screen}`, body.message, {
      origin: 'ui',
      kind: str(body.kind, 64) ?? 'Error',
      stack: str(body.stack, 1000),
      screen,
      roomId: str(body.roomId, 16),
      userAgent: str(request.headers['user-agent'], 200)
    });
    reply.code(204);
    return null;
  });

  app.post<{ Body: { url?: string } }>('/track/click', async (request, reply) => {
    if (!isTrackOriginAllowed(request.headers.origin, config.TRACK_ALLOWED_ORIGINS)) {
      trackRejects.record(request.headers.origin);
      reply.code(204);
      return null;
    }
    if (!rateLimitOk(`click:${extractIp(request)}`, 30, 60_000)) {
      reply.code(429);
      return { error: 'rate_limited' };
    }
    const url = request.body?.url?.trim().slice(0, 300) ?? '';
    if (!url) { reply.code(400); return { error: 'missing_url' }; }
    analyticsStore.logAccess('link_click', url, extractIp(request), {
      userAgent: request.headers['user-agent'] ?? '',
      originHost: originHostOf(request.headers.origin)
    });
    return { ok: true };
  });

  app.post<{ Body: { path?: string; device?: string; locale?: string; referrer?: string } }>(
    '/track/page',
    async (request, reply) => {
      // Page views do site: só o pathname (nunca query string — PINs e tokens
      // de sala viajam em query e não podem chegar aos logs). IP é hasheado
      // dentro do logAccess, como nos demais eventos.
      // Origem fora da lista (ou ausente, com lista definida) = 204 opaco, sem gravar.
      if (!isTrackOriginAllowed(request.headers.origin, config.TRACK_ALLOWED_ORIGINS)) {
        trackRejects.record(request.headers.origin);
        reply.code(204);
        return null;
      }
      if (!rateLimitOk(`page:${extractIp(request)}`, 60, 60_000)) {
        reply.code(429);
        return { error: 'rate_limited' };
      }
      const rawPath = request.body?.path;
      const rawReferrer = request.body?.referrer;
      const rawLocale = request.body?.locale;
      if (rawPath !== undefined && typeof rawPath !== 'string') { reply.code(400); return { error: 'invalid_path' }; }
      if (rawReferrer !== undefined && typeof rawReferrer !== 'string') { reply.code(400); return { error: 'invalid_referrer' }; }
      if (rawLocale !== undefined && typeof rawLocale !== 'string') { reply.code(400); return { error: 'invalid_locale' }; }
      const path = cleanRecordedPath((rawPath ?? '').trim());
      if (!path.startsWith('/')) { reply.code(400); return { error: 'invalid_path' }; }
      const device = ['mobile', 'tablet', 'desktop'].includes(request.body?.device ?? '')
        ? (request.body!.device as string)
        : '';
      const locale = (request.body?.locale ?? '').slice(0, 10).replace(/[^a-zA-Z-]/g, '');
      // Referrer: só o hostname, nunca a URL completa
      const referrer = (request.body?.referrer ?? '').slice(0, 100).replace(/[^a-zA-Z0-9.-]/g, '');
      analyticsStore.logAccess('page_view', path, extractIp(request), {
        device,
        locale,
        referrer,
        userAgent: request.headers['user-agent'] ?? '',
        originHost: originHostOf(request.headers.origin)
      });
      return { ok: true };
    }
  );

  // Visitas do site com caminho, salas e rede (hash) de quem pede. O hash do IP não sai na resposta.
  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/visits', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    try {
      return analyticsStore.siteVisits(request.query.period, parseTz(request.query.tz), hashIpAddress(extractIp(request)));
    } catch (error) {
      request.log.error({ err: error }, 'site visits unavailable');
      reply.code(503);
      return { error: 'visits_unavailable' };
    }
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/devices', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return { devices: analyticsStore.getDevices(request.query.period, parseTz(request.query.tz)) };
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/locales', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return { locales: analyticsStore.getLocales(request.query.period, parseTz(request.query.tz)) };
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/referrers', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return { referrers: analyticsStore.getReferrers(request.query.period, parseTz(request.query.tz)) };
  });

  app.get('/master/active', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return { rooms: roomManager.listRooms() };
  });

  if (roomLog) app.decorate('roomLog', roomLog);
  if (roomLog) registerRoomLogRoutes(app, roomLog, analyticsStore, requireMaster, logFailure);

  app.get('/master/online', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    const visitors: Array<{
      role: string;
      roomId: string;
      page: string;
      host: string;
      country: string;
      city: string;
      connectedAt: string;
    }> = [];
    for (const [, socket] of io.sockets.sockets) {
      const data = socket.data as ClientData;
      if (!data.roomId) continue;
      const host = data.frontendHost || socketHost(socket as unknown as AppSocket);
      const ip = socketIp(socket as unknown as AppSocket);
      const geo = lookupGeo(ip);
      visitors.push({
        role: data.role ?? '',
        roomId: data.roomId,
        page: mapRoleToPage(data.role ?? '', data.judgeRole),
        host,
        country: geo?.country ?? '',
        city: geo?.city ?? '',
        connectedAt: (socket as any).handshake?.time ?? new Date().toISOString()
      });
    }
    // Além dos sockets de sala, inclui quem navega no site (page_view nos
    // últimos 5min, um por IP hasheado) — visão "ao vivo" completa.
    const siteVisitors = analyticsStore.getRecentSiteVisitors(5);
    // Bundles "no ar" (status < 10 min) entram no ao-vivo com rótulo próprio
    const bundleInstances = analyticsStore.getOnlineBundleInstances(telemetry.instanceId);
    return {
      visitors,
      count: visitors.length,
      siteVisitors,
      siteCount: siteVisitors.length,
      bundleInstances,
      bundleCount: bundleInstances.length
    };
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/pages', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return { pages: analyticsStore.getPages(request.query.period, parseTz(request.query.tz)) };
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/hosts', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return { hosts: analyticsStore.getHosts(request.query.period, parseTz(request.query.tz)) };
  });

  // Relatórios do site refereelights.app vindos do Assist Stats (servidor a servidor).
  // period: today|7d|30d|all (padrão 30d). tz não é aceito: o stats fixa o dia em BRT.
  for (const route of SITE_STATS_ROUTES) {
    app.get<{ Querystring: { period?: string } }>(`/master/site/${route}`, async (request, reply) => {
      if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
      const period = parseSitePeriod(request.query.period);
      if (!period) { reply.code(400); return { error: 'invalid_period' }; }
      return getSiteStatsReport(route, period);
    });
  }

  // --- Key Relay Endpoints ---

  // Na nuvem o relay nunca existe e o admin consulta isto a cada 5 s: quando
  // indisponível, o status pode ser cacheado (fetch padrão respeita o cache HTTP).
  app.get('/key-relay/status', async (request, reply) => {
    reply.header('Cache-Control', keyRelayAvailable ? 'no-store' : 'public, max-age=600');
    return {
      available: keyRelayAvailable,
      active: keyRelay.isActive,
      // Código da sala monitorada não sai mais em rota anônima (status é
      // público para o admin saber se o relay existe/está ativo).
      roomId: null,
      keys: keyRelay.keys
    };
  });

  app.get<{ Querystring: { period?: string; tz?: string } }>('/master/auth-failures', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    return analyticsStore.getAuthFailures(request.query.period, parseTz(request.query.tz));
  });

  // Key Relay aperta teclas NA MÁQUINA do servidor: só existe onde foi
  // habilitado (bundle) e exige o PIN da sala — antes qualquer um na rede
  // ligava, desligava ou reconfigurava as teclas sem credencial.
  function keyRelayAuth(
    request: { socket?: { remoteAddress?: string }; ip: string; headers: Record<string, string | string[] | undefined> },
    roomId: string | undefined,
    adminPin: unknown
  ): { ok: true } | { ok: false; code: number; error: string } {
    if (!keyRelayAvailable) return { ok: false, code: 403, error: 'key_relay_unavailable' };
    const ip = extractIp(request);
    const failKey = authFailKey(ip);
    if (failureBlocked(failKey, AUTH_FAIL_LIMIT)) {
      auditAuthFailure('blocked', 'key_relay', ip, roomId, 'admin');
      return { ok: false, code: 429, error: 'too_many_attempts' };
    }
    if (!roomId || !roomManager.getRoomState(roomId)) return { ok: false, code: 404, error: 'room_not_found' };
    if (!roomManager.verifyAdminPin(roomId, typeof adminPin === 'string' ? adminPin : undefined)) {
      recordFailure(failKey, AUTH_FAIL_WINDOW_MS);
      auditAuthFailure('invalid_pin', 'key_relay', ip, roomId, 'admin');
      return { ok: false, code: 403, error: 'invalid_pin' };
    }
    return { ok: true };
  }

  app.post<{ Body: { roomId?: string; adminPin?: string; validKey?: string; invalidKey?: string } }>('/key-relay/start', async (request, reply) => {
    const roomId = typeof request.body?.roomId === 'string' ? request.body.roomId.trim() : '';
    if (!roomId) { reply.code(400); return { error: 'missing_room_id' }; }
    const auth = keyRelayAuth(request, roomId, request.body?.adminPin);
    if (!auth.ok) { reply.code(auth.code); return { error: auth.error }; }
    try {
      keyRelay.start(roomId, request.body?.validKey, request.body?.invalidKey);
      return { ok: true, roomId, keys: keyRelay.keys };
    } catch (err: any) {
      reply.code(400);
      return { error: err?.message ?? 'invalid_config' };
    }
  });

  app.post<{ Body: { roomId?: string; adminPin?: string } }>('/key-relay/stop', async (request, reply) => {
    // Desligar exige o PIN da sala monitorada; se ela já foi arquivada, vale
    // o PIN de qualquer sala ativa (senão o relay ficaria preso ligado).
    const monitored = keyRelay.monitoredRoom;
    const target = monitored && roomManager.getRoomState(monitored) ? monitored : request.body?.roomId;
    const auth = keyRelayAuth(request, typeof target === 'string' ? target : undefined, request.body?.adminPin);
    if (!auth.ok) { reply.code(auth.code); return { error: auth.error }; }
    keyRelay.stop();
    return { ok: true };
  });

  // Erros são registrados: saber ONDE o app quebra orienta correções.
  // Mantém a resposta padrão do Fastify.
  app.setErrorHandler((error, request, reply) => {
    telemetry.trackError(`http ${request.method} ${request.url.split('?')[0]}`, String((error as Error)?.message ?? error), errorDetails(error));
    request.log.error(error);
    reply.send(error);
  });

  const g = globalThis as { __rlProcessErrorHooks?: boolean };
  if (!g.__rlProcessErrorHooks) {
    g.__rlProcessErrorHooks = true;
    process.on('uncaughtException', (err) => {
      telemetry.trackError('uncaughtException', String((err as Error)?.message ?? err), errorDetails(err));
      telemetry.persistNow();
      console.error('[fatal]', err);
      process.exit(1);
    });
    process.on('unhandledRejection', (reason) => {
      telemetry.trackError('unhandledRejection', String(reason), errorDetails(reason));
      telemetry.persistNow();
    });
  }

  return app;
}

const ROOM_LOG_PAGE = { list: 100, listDefault: 50, events: 2000 } as const;

/** Inteiro positivo vindo da URL: `undefined` se ausente, `null` se inválido. */
function queryInt(value: unknown, min: number): number | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^\d{1,15}$/.test(value)) return null;
  const parsed = Number(value);
  return parsed >= min ? parsed : null;
}

function queryFlag(value: unknown): boolean | null {
  if (value === undefined || value === '0') return false;
  return value === '1' ? true : null;
}

function parseRoomLogFilter(query: Record<string, unknown>): ListFilter | null {
  const from = queryInt(query.from, 0);
  const to = queryInt(query.to, 0);
  const before = queryInt(query.before, 1);
  const limit = queryInt(query.limit, 1);
  const first = queryFlag(query.first);
  const drops = queryFlag(query.drops);
  const { code } = query;
  if (from === null || to === null || before === null || limit === null || first === null || drops === null) return null;
  if (code !== undefined && code !== '' && !(typeof code === 'string' && /^[A-Za-z0-9]{1,8}$/.test(code))) return null;
  return {
    from,
    to,
    before,
    first,
    drops,
    code: typeof code === 'string' && code ? code.toUpperCase() : undefined,
    limit: Math.min(ROOM_LOG_PAGE.list, limit ?? ROOM_LOG_PAGE.listDefault)
  };
}

/** Leitura do histórico da sala. Só existem com o histórico ligado. */
function registerRoomLogRoutes(
  app: FastifyInstance,
  roomLog: RoomLog,
  analytics: AnalyticsStore,
  requireMaster: (request: { headers: Record<string, string | string[] | undefined> }) => boolean,
  logFailure: (error: unknown) => void
): void {
  // Falha do banco, ou gravador sem responder, vira 503 sem detalhe para fora
  const answer = async <T>(reply: FastifyReply, read: () => T | null | Promise<T | null>) => {
    try {
      const result = await read();
      if (result !== null) return result;
      reply.code(404);
      return { error: 'room_not_found' };
    } catch (error) {
      logFailure(error);
      reply.code(503);
      return { error: 'log_unavailable' };
    }
  };

  app.get<{ Querystring: Record<string, unknown> }>('/master/rooms', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    const filter = parseRoomLogFilter(request.query);
    if (!filter) { reply.code(400); return { error: 'invalid_query' }; }
    return answer(reply, () => roomLog.list(filter));
  });

  app.get<{ Params: { id: string } }>('/master/rooms/:id', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    const id = queryInt(request.params.id, 1);
    if (!id) { reply.code(400); return { error: 'invalid_id' }; }
    return answer(reply, () => roomLog.detail(id));
  });

  app.get<{ Params: { id: string } }>('/master/rooms/:id/before', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    const id = queryInt(request.params.id, 1);
    if (!id) { reply.code(400); return { error: 'invalid_id' }; }
    return answer(reply, async () => {
      const found = await roomLog.detail(id);
      if (!found) return null;
      return analytics.roomVisitsBefore(found.room.code, found.room.startedMs);
    });
  });

  app.get<{ Params: { id: string }; Querystring: { after?: unknown } }>('/master/rooms/:id/events', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    const id = queryInt(request.params.id, 1);
    if (!id) { reply.code(400); return { error: 'invalid_id' }; }
    const after = queryInt(request.query.after, 0);
    if (after === null) { reply.code(400); return { error: 'invalid_query' }; }
    return answer(reply, () => roomLog.page(id, after ?? 0, ROOM_LOG_PAGE.events));
  });

  app.post<{ Body: { on?: unknown } | null }>('/master/rooms/recording', async (request, reply) => {
    if (!requireMaster(request)) { reply.code(401); return { error: 'unauthorized' }; }
    const on = request.body?.on;
    if (typeof on !== 'boolean') { reply.code(400); return { error: 'invalid_payload' }; }
    // a pausa espera o "parou" ser gravado, com o prazo normal; o voto não passa por aqui
    await roomLog.setRecording(on);
    return answer(reply, () => {
      return { recording: roomLog.recording, reason: roomLog.reason };
    });
  });
}

/** Tipo (código ou classe) e stack resumido de um erro, para agrupar os iguais. */
function errorDetails(error: unknown): { kind: string; stack?: string } {
  const e = error as { code?: unknown; name?: unknown; stack?: unknown } | null;
  const kind = typeof e?.code === 'string' ? e.code : typeof e?.name === 'string' ? e.name : typeof error;
  const stack = typeof e?.stack === 'string' ? e.stack.split('\n').slice(0, 6).join('\n') : undefined;
  return { kind, stack };
}

function ensureJudgeContext(socket: AppSocket, roomManager: RoomManager) {
  const { role, roomId, refereeToken, judgeRole } = socket.data;
  if (!roomId || !judgeRole || !isJudge(role)) {
    return { ok: false as const, error: 'not_authorised' };
  }
  if (!roomManager.isValidRefToken(roomId, judgeRole, refereeToken)) {
    return { ok: false as const, error: 'invalid_token' };
  }
  const state = roomManager.getRoomState(roomId);
  if (!state) {
    return { ok: false as const, error: 'room_not_found' };
  }
  return { ok: true as const, state, judge: judgeRole };
}

function ensureAdminContext(socket: AppSocket, roomManager: RoomManager) {
  const { role, roomId, adminPin } = socket.data;
  if (!roomId || !(isAdmin(role) || isDisplay(role))) {
    return { ok: false as const, error: 'not_authorised' };
  }
  if (!roomManager.verifyAdminPin(roomId, adminPin)) {
    return { ok: false as const, error: 'invalid_pin' };
  }
  const state = roomManager.getRoomState(roomId);
  if (!state) {
    return { ok: false as const, error: 'room_not_found' };
  }
  return { ok: true as const, state, roomId };
}

function ensureTimerControllerContext(socket: AppSocket, roomManager: RoomManager) {
  const { role, roomId, adminPin, refereeToken, judgeRole } = socket.data;
  if (!roomId) {
    return { ok: false as const, error: 'not_authorised' };
  }

  if (isAdmin(role) || isDisplay(role)) {
    if (!roomManager.verifyAdminPin(roomId, adminPin)) {
      return { ok: false as const, error: 'invalid_pin' };
    }
    const state = roomManager.getRoomState(roomId);
    if (!state) {
      return { ok: false as const, error: 'room_not_found' };
    }
    return { ok: true as const, state };
  }

  if (isJudge(role) && judgeRole === 'center') {
    if (!roomManager.isValidRefToken(roomId, judgeRole, refereeToken)) {
      return { ok: false as const, error: 'invalid_token' };
    }
    const state = roomManager.getRoomState(roomId);
    if (!state) {
      return { ok: false as const, error: 'room_not_found' };
    }
    return { ok: true as const, state };
  }

  return { ok: false as const, error: 'not_authorised' };
}

function parseLegendConfig(input: unknown): LegendConfig | null {
  const payload = (input ?? {}) as Partial<LegendConfig>;
  if (!isLegendBg(payload.bgColor)) return null;
  if (!isHexColor(payload.timerColor)) return null;
  if (payload.digitMode !== 'hhmmss' && payload.digitMode !== 'mmss') return null;
  if (typeof payload.showPlaceholders !== 'boolean') return null;
  if (payload.showDashedFrame !== undefined && typeof payload.showDashedFrame !== 'boolean') return null;
  if (typeof payload.keepAwake !== 'boolean') return null;

  return {
    bgColor: payload.bgColor,
    timerColor: payload.timerColor,
    digitMode: payload.digitMode,
    showPlaceholders: payload.showPlaceholders,
    showDashedFrame: payload.showDashedFrame ?? true,
    keepAwake: payload.keepAwake
  };
}

function isLegendBg(value: unknown): value is string {
  return value === 'transparent' || isHexColor(value);
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value);
}


type AckFn = (response: AckResponse) => void;

/**
 * O "ack" vem do cliente: qualquer um pode mandar um não-função no lugar do
 * callback. `ack?.()` só protege contra null/undefined — com uma string a
 * chamada lançava TypeError e derrubava o processo inteiro.
 */
function toAck(ack: unknown): AckFn | undefined {
  return typeof ack === 'function' ? (ack as AckFn) : undefined;
}

const VOTE_VALUES: ReadonlyArray<VoteValue> = ['white', 'red', null];
const CARD_VALUES: ReadonlyArray<CardValue> = [1, 2, 3, null];
/** Teto de 24h para timer/intervalo: acima disso é payload inválido. */
const KNOWN_ROLES: ReadonlyArray<Role> = [ADMIN_ROLE, DISPLAY_ROLE, ...JUDGE_ROLES];

/** Papel desconhecido não entra: antes qualquer string caía no canal da sala. */
function parseRegistration(input: unknown): RegistrationPayload | null {
  if (!isRecord(input)) return null;
  const { role, roomId, pin, token, host } = input;
  if (typeof roomId !== 'string' || !roomId) return null;
  if (typeof role !== 'string' || !KNOWN_ROLES.includes(role as Role)) return null;
  return {
    role: role as Role,
    roomId,
    pin: typeof pin === 'string' ? pin : undefined,
    token: typeof token === 'string' ? token : undefined,
    host: typeof host === 'string' ? host.slice(0, 255) : undefined
  };
}

const MAX_TIMER_SECONDS = 24 * 3600;

function secondsToMs(seconds: number | undefined): number | null {
  return seconds === undefined ? null : Math.round(seconds * 1000);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseVote(payload: unknown): { ok: true; vote: VoteValue } | { ok: false } {
  if (!isRecord(payload) || !VOTE_VALUES.includes(payload.vote as VoteValue)) return { ok: false };
  return { ok: true, vote: payload.vote as VoteValue };
}

function parseCard(payload: unknown): { ok: true; card: CardValue } | { ok: false } {
  if (!isRecord(payload) || !CARD_VALUES.includes(payload.card as CardValue)) return { ok: false };
  return { ok: true, card: payload.card as CardValue };
}

/**
 * Comando de timer/intervalo: `seconds` é opcional, mas se vier precisa ser
 * número finito entre 0 e 24h — string ou NaN deixavam o timer em NaN em
 * todas as telas da sala.
 */
function parseTimedCommand<A extends string>(
  payload: unknown,
  actions: ReadonlyArray<A>
): { ok: true; action: A; seconds?: number } | { ok: false; error: string } {
  if (!isRecord(payload) || typeof payload.action !== 'string') return { ok: false, error: 'invalid_payload' };
  if (!actions.includes(payload.action as A)) return { ok: false, error: 'unknown_action' };
  const { seconds } = payload;
  if (seconds !== undefined && seconds !== null) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0 || seconds > MAX_TIMER_SECONDS) {
      return { ok: false, error: 'invalid_payload' };
    }
    return { ok: true, action: payload.action as A, seconds };
  }
  return { ok: true, action: payload.action as A };
}
