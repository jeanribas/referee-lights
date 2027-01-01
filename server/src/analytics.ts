import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import Database from 'better-sqlite3';
import { AuthFailThrottle, type AuthFailKind, type AuthFailVia } from './auth-audit.js';
import { lookupGeo, lookupNetwork } from './geo.js';
import { isBotUserAgent } from './bot-ua.js';
import {
  buildRoomVisits,
  CREATION_TOLERANCE_MS,
  sqlTime,
  VISIT_LIMIT,
  VISIT_WINDOW_MINUTES,
  type CreationRow,
  type PageViewRow,
  type RoomVisits
} from './room-visits.js';
import {
  buildSiteVisits,
  SITE_CONNECTION_LIMIT,
  SITE_CREATION_LIMIT,
  SITE_PAGE_LIMIT,
  SITE_VISIT_LOOKBACK_MINUTES,
  type SiteCreationRow,
  type SiteJoinRow,
  type SitePageRow,
  type SiteVisitsResponse
} from './site-visits.js';

interface GeoInfo {
  country: string;
  region: string;
  city: string;
  lat: number;
  lng: number;
}

export interface SessionRow {
  id: number;
  room_id: string;
  created_at: string;
  closed_at: string | null;
  connection_count: number;
  /** Aparelhos distintos na sala (reconexão não conta de novo). */
  device_count: number;
  top_country: string | null;
}

export interface StatsResult {
  totalSessions: number;
  totalConnections: number;
  uniqueIps: number;
  activeRooms: number;
  /** Visitantes do site distintos (IP hash) no recorte, sem datacenter/VPN nem robô de UA. Campo novo. */
  siteVisitorsDistinct: number;
  /** Visitas (page_view) de datacenter/VPN ou robô de UA no recorte. Campo novo. */
  siteBotViews: number;
}

/** Fonte de geo: site (page_view sem datacenter/VPN nem robô), salas (conexões) ou bots (page_view de datacenter/VPN ou robô). */
export type GeoSource = 'site' | 'salas' | 'bots';

export interface GeoBySource {
  countries: Array<{ country: string; count: number }>;
  cities: Array<{ city: string; country: string; count: number }>;
}

/** Geo da união (site + salas, como antes) e, em campos novos, cada fonte à parte. */
export interface GeoDistribution extends GeoBySource {
  site: GeoBySource;
  salas: GeoBySource;
  bots: GeoBySource;
}

/**
 * Recorte de período no fuso de quem consulta. `tz` = minutos somados ao UTC
 * (Brasília = -180). Hoje / 7 dias / 30 dias são dias de CALENDÁRIO locais
 * (hoje + os N-1 anteriores) — a mesma régua da série diária no painel.
 */
export interface AuthFailuresResult {
  total: number;
  byKind: Record<string, number>;
  byVia: Record<string, number>;
  topIps: Array<{ ipHash: string; city: string; country: string; n: number; rooms: number; first: string; last: string }>;
  byDay: Array<{ day: string; count: number }>;
  recent: Array<{ ts: string; kind: string; via: string; roomId: string; role: string; ipHash: string; country: string; city: string }>;
}

export interface PeriodWindow {
  /** Início do recorte em UTC, formato do SQLite; null = todo o histórico. */
  since: string | null;
  tz: number;
}

const HOST_RE = /^[a-z0-9.-]{1,253}$/;
const PERIOD_DAYS: Record<string, number> = { today: 1, '7d': 7, '30d': 30 };
const AUTH_PRUNE_INTERVAL_MS = 24 * 3600_000;

/**
 * Hash de IP usado em todo o analytics e no log compacto: mesmo IP, mesmo hash.
 * Unidirecional; o IP cru não é guardado.
 */
export function hashIpAddress(ip: string): string {
  return crypto.createHash('sha256').update(ip + 'referee-lights-salt').digest('hex').slice(0, 16);
}

/** Fuso da consulta em minutos; inválido ou fora de ±14h vira UTC. */
export function parseTz(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && Math.abs(n) <= 840 ? n : 0;
}

/** Dias do período; desconhecido (inclusive nomes herdados de Object, como constructor) = 30. */
function periodDays(period: string | undefined): number {
  return period !== undefined && Object.hasOwn(PERIOD_DAYS, period) ? PERIOD_DAYS[period] : 30;
}

/** Período desconhecido = 30 dias (padrão histórico das rotas). */
export function periodWindow(period?: string, tz = 0, now = Date.now()): PeriodWindow {
  const offset = parseTz(tz);
  if (period === 'all') return { since: null, tz: offset };
  const days = periodDays(period);
  const local = new Date(now + offset * 60_000);
  const startLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - (days - 1));
  const since = new Date(startLocal - offset * 60_000).toISOString().slice(0, 19).replace('T', ' ');
  return { since, tz: offset };
}

/**
 * Janela anterior de mesmo tamanho, como [from, to) em UTC do SQLite.
 * null quando o período é todo o histórico (não há janela anterior).
 */
export function previousWindowBounds(period: string | undefined, tz: number, now: number): { from: string; to: string } | null {
  const cur = periodWindow(period, tz, now);
  if (cur.since === null) return null;
  const days = periodDays(period);
  const prev = periodWindow(period, tz, now - days * 86400_000);
  return prev.since === null ? null : { from: prev.since, to: cur.since };
}

/** Condição com parâmetros para um intervalo [from, to); null = sem limite naquele lado. */
function rangeSql(column: string, from: string | null, to: string | null): { sql: string; params: string[] } {
  const parts: string[] = [];
  const params: string[] = [];
  if (from !== null) { parts.push(`${column} >= ?`); params.push(from); }
  if (to !== null) { parts.push(`${column} < ?`); params.push(to); }
  return { sql: parts.join(' AND ') || '1=1', params };
}

/** Payload truncado na ingestão não é JSON válido — json_extract lançaria. */
const VALID_PAYLOAD = 'CASE WHEN json_valid(payload) THEN payload END';

/** Aparelho distinto online: sessão+papel+hash de IP (reconexão não conta de novo). */
const ONLINE_DEVICE = "COALESCE(session_id, '') || '|' || role || '|' || COALESCE(ip, '')";

/** Aparelho distinto num bundle: instalação+sala+papel+hash de IP (`t` = alias da tabela). */
function bundleDevice(t = ''): string {
  const payload = `CASE WHEN json_valid(${t}payload) THEN ${t}payload END`;
  return (
    `${t}instance_id || '|' || COALESCE(${t}room_id, json_extract(${payload}, '$.roomId'), '') || '|' || ` +
    `COALESCE(json_extract(${payload}, '$.role'), '') || '|' || ` +
    `COALESCE(json_extract(${payload}, '$.ipHash'), '')`
  );
}
const BUNDLE_DEVICE = bundleDevice();

/** Sala de um evento de bundle (coluna ou payload); vazia vira NULL. `t` = alias da tabela. */
function bundleRoom(t = ''): string {
  const payload = `CASE WHEN json_valid(${t}payload) THEN ${t}payload END`;
  return `NULLIF(COALESCE(${t}room_id, json_extract(${payload}, '$.roomId')), '')`;
}
/** Par instalação|sala distinto; NULL quando não há sala (COUNT DISTINCT ignora). */
const BUNDLE_ROOM_PAIR = `instance_id || '|' || ${bundleRoom()}`;

export class AnalyticsStore {
  private db: Database.Database | null = null;
  private readonly authThrottle = new AuthFailThrottle();

  constructor(dbPath: string) {
    try {
      const dir = path.dirname(dbPath);
      fs.mkdirSync(dir, { recursive: true });
      this.db = new Database(dbPath);
      this.db.pragma('journal_mode = WAL');
      this.createTables();
      // Limpeza diária além da do boot: processo que fica dias no ar também apaga.
      // unref: o timer não segura o processo vivo.
      const pruneTimer = setInterval(() => this.pruneAuthFailures(), AUTH_PRUNE_INTERVAL_MS);
      pruneTimer.unref();
    } catch (err) {
      console.error('[analytics] Failed to open database:', err);
      this.db = null;
    }
  }

  private createTables() {
    this.db!.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id TEXT NOT NULL,
        admin_pin_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        closed_at TEXT
      );

      CREATE TABLE IF NOT EXISTS connections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id INTEGER REFERENCES sessions(id),
        role TEXT NOT NULL,
        judge_position TEXT,
        ip TEXT,
        country TEXT,
        region TEXT,
        city TEXT,
        connected_at TEXT NOT NULL DEFAULT (datetime('now')),
        disconnected_at TEXT
      );

      CREATE TABLE IF NOT EXISTS access_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        event_type TEXT NOT NULL,
        room_id TEXT,
        ip TEXT,
        country TEXT,
        region TEXT,
        city TEXT,
        user_agent TEXT,
        timestamp TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS instances (
        instance_id TEXT PRIMARY KEY,
        platform TEXT,
        arch TEXT,
        node_version TEXT,
        uptime_seconds INTEGER DEFAULT 0,
        active_rooms INTEGER DEFAULT 0,
        total_sessions INTEGER DEFAULT 0,
        total_connections INTEGER DEFAULT 0,
        unique_ips INTEGER DEFAULT 0,
        first_seen TEXT NOT NULL DEFAULT (datetime('now')),
        last_seen TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS instance_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        instance_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        room_id TEXT,
        payload TEXT,
        event_ts TEXT,
        received_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_room_id ON sessions(room_id);
      CREATE INDEX IF NOT EXISTS idx_connections_session_id ON connections(session_id);
      CREATE INDEX IF NOT EXISTS idx_access_logs_timestamp ON access_logs(timestamp);
      CREATE INDEX IF NOT EXISTS idx_access_logs_room_created ON access_logs(room_id, timestamp) WHERE event_type = 'room_created';
      CREATE INDEX IF NOT EXISTS idx_access_logs_room_created_time ON access_logs(timestamp) WHERE event_type = 'room_created';
      CREATE INDEX IF NOT EXISTS idx_connections_connected_at ON connections(connected_at);
      CREATE INDEX IF NOT EXISTS idx_instances_last_seen ON instances(last_seen);
      CREATE TABLE IF NOT EXISTS instance_samples (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        instance_id TEXT NOT NULL,
        active_rooms INTEGER DEFAULT 0,
        total_sessions INTEGER DEFAULT 0,
        total_connections INTEGER DEFAULT 0,
        unique_ips INTEGER DEFAULT 0,
        uptime_seconds INTEGER DEFAULT 0,
        sampled_at TEXT NOT NULL
      );

      -- Estado vivo das salas para recuperação pós-restart (PIN e tokens em
      -- claro DE PROPÓSITO: são credenciais efêmeras de sala, o banco é local
      -- ao servidor, e sem elas a sala não volta com os mesmos QR codes).
      CREATE TABLE IF NOT EXISTS rooms_state (
        room_id TEXT PRIMARY KEY,
        admin_pin TEXT NOT NULL,
        referee_tokens_json TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL,
        last_activity_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_instance_events_instance ON instance_events(instance_id, received_at);
      CREATE INDEX IF NOT EXISTS idx_instance_samples ON instance_samples(instance_id, sampled_at);

      CREATE TABLE IF NOT EXISTS auth_failures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts TEXT NOT NULL DEFAULT (datetime('now')),
        kind TEXT NOT NULL,
        via TEXT NOT NULL,
        room_id TEXT,
        role TEXT,
        ip_hash TEXT,
        country TEXT,
        city TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_auth_failures_ts ON auth_failures(ts);
    `);

    // Migrate: add host column
    try {
      this.db!.exec("ALTER TABLE connections ADD COLUMN host TEXT DEFAULT ''");
    } catch {
      // column already exists
    }
    // Migrate: geo + contexto do visitante nos access_logs (page_view no mapa,
    // dispositivos/idiomas/origens no dashboard)
    for (const ddl of [
      'ALTER TABLE access_logs ADD COLUMN lat REAL DEFAULT 0',
      'ALTER TABLE access_logs ADD COLUMN lng REAL DEFAULT 0',
      "ALTER TABLE access_logs ADD COLUMN device TEXT DEFAULT ''",
      "ALTER TABLE access_logs ADD COLUMN locale TEXT DEFAULT ''",
      "ALTER TABLE access_logs ADD COLUMN referrer TEXT DEFAULT ''"
    ]) {
      try {
        this.db!.exec(ddl);
      } catch {
        /* coluna já existe */
      }
    }
    // Migrate: add lat/lng columns
    try {
      this.db!.exec("ALTER TABLE connections ADD COLUMN lat REAL DEFAULT 0");
    } catch { /* exists */ }
    try {
      this.db!.exec("ALTER TABLE connections ADD COLUMN lng REAL DEFAULT 0");
    } catch { /* exists */ }
    // Migrate: host da origem aceita em /track/* e robô pelo User-Agent (is_bot).
    for (const ddl of [
      "ALTER TABLE access_logs ADD COLUMN origin_host TEXT DEFAULT ''",
      'ALTER TABLE access_logs ADD COLUMN is_bot INTEGER DEFAULT 0'
    ]) {
      try {
        this.db!.exec(ddl);
      } catch {
        /* coluna já existe */
      }
    }
    // Migrate: datacenter/VPN (is_dc) e ASN de quem conectou. Linhas antigas ficam 0:
    // o IP cru não é guardado, então o histórico não é reclassificado.
    for (const ddl of [
      'ALTER TABLE access_logs ADD COLUMN is_dc INTEGER DEFAULT 0',
      'ALTER TABLE access_logs ADD COLUMN asn INTEGER DEFAULT 0',
      'ALTER TABLE connections ADD COLUMN is_dc INTEGER DEFAULT 0',
      'ALTER TABLE connections ADD COLUMN asn INTEGER DEFAULT 0'
    ]) {
      try {
        this.db!.exec(ddl);
      } catch {
        /* coluna já existe */
      }
    }

    // Limpeza única (user_version 1): o geoip-lite antigo gravava país errado
    // sem coordenadas (ex.: faixa BR marcada como RW). País sem lat/lng não é
    // verificável nem mapeável — zera.
    try {
      const version = (this.db!.pragma('user_version', { simple: true }) as number) ?? 0;
      if (version < 1) {
        this.db!.exec(`
          UPDATE access_logs SET country = '', region = '', city = '' WHERE lat = 0 AND lng = 0;
          UPDATE connections SET country = '', region = '', city = '' WHERE lat = 0 AND lng = 0;
          PRAGMA user_version = 1;
        `);
        console.log('[analytics] migração 1: geo sem coordenadas zerado');
      }
      // Migração 2 (histórica, 02/ago/2026): apagou os eventos por sala já
      // gravados. A decisão foi revertida no mesmo dia. A migração fica
      // registrada porque já rodou em produção; num banco novo ela roda vazia.
      if (version < 2) {
        this.db!.exec(`
          DELETE FROM instance_events;
          PRAGMA user_version = 2;
        `);
        console.log('[analytics] migração 2: eventos por sala descartados');
      }
      // Migração 3: bundles >= 1.2.3 informam a versão do app no status.
      if (version < 3) {
        this.db!.exec(`
          ALTER TABLE instances ADD COLUMN app_version TEXT NOT NULL DEFAULT '';
          PRAGMA user_version = 3;
        `);
        console.log('[analytics] migração 3: coluna app_version em instances');
      }
      // Migração 4: localização aproximada da instalação (resolvida do IP
      // público do status).
      if (version < 4) {
        this.db!.exec(`
          ALTER TABLE instances ADD COLUMN country TEXT NOT NULL DEFAULT '';
          ALTER TABLE instances ADD COLUMN region TEXT NOT NULL DEFAULT '';
          ALTER TABLE instances ADD COLUMN city TEXT NOT NULL DEFAULT '';
          ALTER TABLE instances ADD COLUMN lat REAL NOT NULL DEFAULT 0;
          ALTER TABLE instances ADD COLUMN lng REAL NOT NULL DEFAULT 0;
          PRAGMA user_version = 4;
        `);
        console.log('[analytics] migração 4: geo da instalação em instances');
      }
      // Migração 5: salas abertas agora em cada instalação (JSON do último
      // status).
      if (version < 5) {
        this.db!.exec(`
          ALTER TABLE instances ADD COLUMN rooms_json TEXT NOT NULL DEFAULT '[]';
          PRAGMA user_version = 5;
        `);
        console.log('[analytics] migração 5: rooms_json em instances');
      }
      // Migração 6: sessões antigas nunca eram fechadas ("em aberto" eterno).
      // Fecha o backlog usando a última desconexão como fim (ou a própria
      // criação, quando não houve conexão). Daqui em diante o arquivamento
      // por TTL fecha as sessões em tempo real.
      if (version < 6) {
        this.db!.exec(`
          UPDATE sessions SET closed_at = COALESCE(
            (SELECT MAX(c.disconnected_at) FROM connections c WHERE c.session_id = sessions.id),
            created_at
          )
          WHERE closed_at IS NULL AND created_at < datetime('now', '-24 hours');
          PRAGMA user_version = 6;
        `);
        console.log('[analytics] migração 6: backlog de sessões em aberto fechado');
      }
      // Migração 7: expurga instâncias sintéticas de diagnóstico (testes de
      // pipeline feitos em 02-03/ago/2026) e as de macOS (máquina de build).
      // Dado de teste não é dado de uso.
      if (version < 7) {
        this.db!.exec(`
          CREATE TEMP TABLE junk AS
            SELECT instance_id FROM instances
            WHERE platform IN ('diag', 'test', 'darwin')
               OR instance_id LIKE 'claude-%' OR instance_id LIKE 'marcador%'
               OR instance_id LIKE '%probe%'
               OR instance_id LIKE 'diag%' OR instance_id LIKE 'itest-%';
          DELETE FROM instance_events WHERE instance_id IN (SELECT instance_id FROM junk);
          DELETE FROM instance_samples WHERE instance_id IN (SELECT instance_id FROM junk);
          DELETE FROM instances WHERE instance_id IN (SELECT instance_id FROM junk);
          DROP TABLE junk;
          PRAGMA user_version = 7;
        `);
        console.log('[analytics] migração 7: instâncias de diagnóstico expurgadas');
      }

      // Migração 8: identificação legível da instalação. hostname vem
      // automático no status (nome da máquina); label é override manual
      // opcional. Sem isso os ids são UUIDs — impossível reconhecer/filtrar.
      if (version < 8) {
        this.db!.exec(`
          ALTER TABLE instances ADD COLUMN label TEXT NOT NULL DEFAULT '';
          ALTER TABLE instances ADD COLUMN hostname TEXT NOT NULL DEFAULT '';
          PRAGMA user_version = 8;
        `);
        console.log('[analytics] migração 8: colunas label e hostname em instances');
      }

      // Retenção contínua (roda a cada boot): guarda o que é relevante,
      // descarta o que é ruído — o histórico não cresce sem limite.
      //  - eventos e amostras: 180 dias
      //  - instância sumida há 180+ dias: sai por completo
      //  - instância que nunca teve uso e sumiu há 7+ dias: ruído, sai
      this.pruneAuthFailures();
      this.db!.exec(`DELETE FROM instance_events WHERE received_at < datetime('now', '-180 days')`);
      this.db!.exec(`DELETE FROM instance_samples WHERE sampled_at < datetime('now', '-180 days')`);
      this.db!.exec(`DELETE FROM instances WHERE last_seen < datetime('now', '-180 days')`);
      this.db!.exec(`
        DELETE FROM instances
        WHERE last_seen < datetime('now', '-7 days') AND total_sessions = 0
          AND instance_id NOT IN (SELECT DISTINCT instance_id FROM instance_events)
      `);
    } catch (err) {
      console.error('[analytics] migração user_version falhou:', err);
    }
  }

  /** Apaga falhas de auth com mais de 90 dias. */
  private pruneAuthFailures(): void {
    if (!this.db) return;
    try {
      this.db.exec(`DELETE FROM auth_failures WHERE ts < datetime('now', '-90 days')`);
    } catch (err) {
      console.error('[analytics] pruneAuthFailures error:', err);
    }
  }

  private resolveGeo(ip: string): GeoInfo {
    return lookupGeo(ip);
  }

  private hashPin(pin: string): string {
    return crypto.createHash('sha256').update(pin).digest('hex');
  }

  /** One-way hash of IP — keeps uniqueness counting without storing PII */
  private hashIp(ip: string): string {
    return hashIpAddress(ip);
  }

  /** Salas online com atividade no intervalo: criadas ou com conexão no intervalo. */
  private countActiveOnline(from: string | null, to: string | null): number {
    if (!this.db) return 0;
    const sess = rangeSql('created_at', from, to);
    const conn = rangeSql('connected_at', from, to);
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS c FROM (
           SELECT id AS sid FROM sessions WHERE ${sess.sql}
           UNION
           SELECT session_id AS sid FROM connections WHERE session_id IS NOT NULL AND ${conn.sql}
         )`
      )
      .get(...sess.params, ...conn.params) as { c: number };
    return row.c;
  }

  /** Pares instalação|sala distintos com evento no intervalo, sem a instância própria. */
  private countActiveBundleRooms(excludeInstanceId: string, from: string | null, to: string | null): number {
    if (!this.db) return 0;
    const ev = rangeSql('received_at', from, to);
    const row = this.db
      .prepare(
        `SELECT COUNT(DISTINCT ${BUNDLE_ROOM_PAIR}) AS c FROM instance_events
         WHERE instance_id != ? AND event_type IN ('session_created', 'connection') AND ${ev.sql}`
      )
      .get(excludeInstanceId, ...ev.params) as { c: number };
    return row.c;
  }

  /** Condição de período para uma coluna de data no formato do SQLite (UTC). */
  private inWindow(column: string, win: PeriodWindow): string {
    return win.since ? `${column} >= '${win.since}'` : '1=1';
  }

  /** Dia local ('YYYY-MM-DD') de uma coluna UTC. */
  private localDay(column: string, win: PeriodWindow): string {
    return `date(${column}, '${win.tz >= 0 ? '+' : ''}${win.tz} minutes')`;
  }

  /** Hora local (0–23) de uma coluna UTC. */
  private localHour(column: string, win: PeriodWindow): string {
    return `CAST(strftime('%H', ${column}, '${win.tz >= 0 ? '+' : ''}${win.tz} minutes') AS INTEGER)`;
  }

  logSessionCreated(roomId: string, adminPin: string): number | null {
    if (!this.db) return null;
    try {
      const stmt = this.db.prepare(
        'INSERT INTO sessions (room_id, admin_pin_hash) VALUES (?, ?)'
      );
      const result = stmt.run(roomId, this.hashPin(adminPin));
      return result.lastInsertRowid as number;
    } catch (err) {
      console.error('[analytics] logSessionCreated error:', err);
      return null;
    }
  }

  logConnection(
    sessionId: number | null,
    role: string,
    judgePosition: string | null,
    ip: string,
    host = ''
  ): number | null {
    if (!this.db) return null;
    try {
      const geo = this.resolveGeo(ip);
      const net = lookupNetwork(ip);
      const ipHash = this.hashIp(ip);
      const stmt = this.db.prepare(
        'INSERT INTO connections (session_id, role, judge_position, ip, country, region, city, host, lat, lng, is_dc, asn) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      const result = stmt.run(sessionId, role, judgePosition, ipHash, geo.country, geo.region, geo.city, host, geo.lat, geo.lng, net.datacenter ? 1 : 0, net.asn);
      return result.lastInsertRowid as number;
    } catch (err) {
      console.error('[analytics] logConnection error:', err);
      return null;
    }
  }

  logDisconnection(connectionId: number): void {
    if (!this.db) return;
    try {
      this.db
        .prepare("UPDATE connections SET disconnected_at = datetime('now') WHERE id = ?")
        .run(connectionId);
    } catch (err) {
      console.error('[analytics] logDisconnection error:', err);
    }
  }

  recordInstanceEvents(
    events: Array<{ instanceId: string; event: string; roomId?: string; data?: unknown; timestamp?: string }>
  ): number {
    if (!this.db) return 0;
    try {
      const stmt = this.db.prepare(
        'INSERT INTO instance_events (instance_id, event_type, room_id, payload, event_ts) VALUES (?, ?, ?, ?, ?)'
      );
      const insertAll = this.db.transaction(
        (batch: Array<{ instanceId: string; event: string; roomId?: string; data?: unknown; timestamp?: string }>) => {
          for (const ev of batch) {
            stmt.run(
              ev.instanceId,
              ev.event,
              ev.roomId ?? null,
              ev.data != null ? JSON.stringify(ev.data).slice(0, 2000) : null,
              ev.timestamp ?? null
            );
          }
        }
      );
      insertAll(events);
      return events.length;
    } catch (err) {
      console.error('[analytics] recordInstanceEvents error:', err);
      return 0;
    }
  }

  /** O UA cru não é gravado; só o robô é marcado. */
  logAccess(
    eventType: string,
    roomId: string | null,
    ip: string,
    meta?: { device?: string; locale?: string; referrer?: string; userAgent?: string; originHost?: string }
  ): void {
    if (!this.db) return;
    try {
      const geo = this.resolveGeo(ip);
      const net = lookupNetwork(ip);
      const ipHash = this.hashIp(ip);
      const originHost = HOST_RE.test(meta?.originHost ?? '') ? (meta?.originHost ?? '') : '';
      // NULL = desconhecido (sem UA informado); só UA informado gera 0 ou 1.
      const isBot = meta?.userAgent === undefined ? null : isBotUserAgent(meta.userAgent) ? 1 : 0;
      this.db
        .prepare(
          'INSERT INTO access_logs (event_type, room_id, ip, country, region, city, user_agent, lat, lng, device, locale, referrer, is_dc, asn, origin_host, is_bot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(
          eventType,
          roomId,
          ipHash,
          geo.country,
          geo.region,
          geo.city,
          '',
          geo.lat,
          geo.lng,
          meta?.device ?? '',
          meta?.locale ?? '',
          meta?.referrer ?? '',
          net.datacenter ? 1 : 0,
          net.asn,
          originHost,
          isBot
        );
    } catch (err) {
      console.error('[analytics] logAccess error:', err);
    }
  }

  /**
   * Registra uma falha de autenticação. Devolve o hash e o geo para o log (o IP
   * cru nunca sai daqui) e se esta falha deve ser registrada agora: no máximo 1
   * por (IP, tipo) a cada 10 s; as demais entram só no contador `suppressed`.
   */
  recordAuthFailure(
    input: { kind: AuthFailKind; via: AuthFailVia; roomId: string; role: string; ip: string },
    now = Date.now()
  ): { logged: boolean; ipHash: string; country: string; city: string; suppressed: number } {
    const geo = this.resolveGeo(input.ip);
    const ipHash = this.hashIp(input.ip);
    const { allowed, suppressed } = this.authThrottle.take(`${input.kind}|${ipHash}`, now);
    if (allowed && this.db) {
      try {
        this.db
          .prepare('INSERT INTO auth_failures (kind, via, room_id, role, ip_hash, country, city) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(input.kind, input.via, input.roomId, input.role, ipHash, geo.country, geo.city);
      } catch (err) {
        console.error('[analytics] recordAuthFailure error:', err);
      }
    }
    return { logged: allowed, ipHash, country: geo.country, city: geo.city, suppressed };
  }

  getAuthFailures(period?: string, tz = 0): AuthFailuresResult {
    const empty: AuthFailuresResult = { total: 0, byKind: {}, byVia: {}, topIps: [], byDay: [], recent: [] };
    if (!this.db) return empty;
    try {
      const win = periodWindow(period, tz);
      const where = this.inWindow('ts', win);
      const total = (this.db.prepare(`SELECT COUNT(*) AS n FROM auth_failures WHERE ${where}`).get() as { n: number }).n;
      const kinds = this.db.prepare(
        `SELECT kind, COUNT(*) AS count FROM auth_failures WHERE ${where} GROUP BY kind`
      ).all() as Array<{ kind: string; count: number }>;
      const vias = this.db.prepare(
        `SELECT via, COUNT(*) AS count FROM auth_failures WHERE ${where} GROUP BY via`
      ).all() as Array<{ via: string; count: number }>;
      const topIps = this.db.prepare(
        `SELECT ip_hash AS ipHash, MAX(city) AS city, MAX(country) AS country, COUNT(*) AS n,
                COUNT(DISTINCT room_id) AS rooms, MIN(ts) AS first, MAX(ts) AS last
         FROM auth_failures WHERE ${where} GROUP BY ip_hash ORDER BY n DESC LIMIT 20`
      ).all() as AuthFailuresResult['topIps'];
      const byDay = this.db.prepare(
        `SELECT ${this.localDay('ts', win)} AS day, COUNT(*) AS count
         FROM auth_failures WHERE ${where} GROUP BY day ORDER BY day`
      ).all() as Array<{ day: string; count: number }>;
      const recent = this.db.prepare(
        `SELECT ts, kind, via, room_id AS roomId, role, ip_hash AS ipHash, country, city
         FROM auth_failures WHERE ${where} ORDER BY id DESC LIMIT 50`
      ).all() as AuthFailuresResult['recent'];
      return {
        total,
        byKind: Object.fromEntries(kinds.map((row) => [row.kind, row.count])),
        byVia: Object.fromEntries(vias.map((row) => [row.via, row.count])),
        topIps,
        byDay,
        recent
      };
    } catch (err) {
      console.error('[analytics] getAuthFailures error:', err);
      return empty;
    }
  }

  findSessionByRoomId(roomId: string): number | null {
    if (!this.db) return null;
    try {
      const row = this.db
        .prepare('SELECT id FROM sessions WHERE room_id = ? ORDER BY id DESC LIMIT 1')
        .get(roomId) as { id: number } | undefined;
      return row?.id ?? null;
    } catch {
      return null;
    }
  }

  getStats(activeRoomCount: number, period?: string, tz = 0): StatsResult {
    const empty: StatsResult = {
      totalSessions: 0, totalConnections: 0, uniqueIps: 0, activeRooms: activeRoomCount,
      siteVisitorsDistinct: 0, siteBotViews: 0
    };
    if (!this.db) return empty;
    try {
      const win = periodWindow(period, tz);
      const whereSess = this.inWindow('created_at', win);
      const whereConn = this.inWindow('connected_at', win);
      const whereLog = this.inWindow('timestamp', win);
      const sessions = this.db.prepare(`SELECT COUNT(*) as c FROM sessions WHERE ${whereSess}`).get() as { c: number };
      const connections = this.db.prepare(`SELECT COUNT(*) as c FROM connections WHERE ${whereConn}`).get() as { c: number };
      const ips = this.db
        .prepare(`SELECT COUNT(DISTINCT ip) as c FROM connections WHERE ip IS NOT NULL AND ip != '' AND ${whereConn}`)
        .get() as { c: number };
      // Distintos no PERÍODO (não soma de dias): quem volta em outro dia conta uma vez.
      const site = this.db
        .prepare(
          `SELECT COUNT(DISTINCT ip) as c FROM access_logs
           WHERE event_type = 'page_view' AND is_dc = 0 AND is_bot IS NOT 1 AND ip IS NOT NULL AND ip != '' AND ${whereLog}`
        )
        .get() as { c: number };
      const bots = this.db
        .prepare(`SELECT COUNT(*) as c FROM access_logs WHERE event_type = 'page_view' AND (is_dc = 1 OR is_bot = 1) AND ${whereLog}`)
        .get() as { c: number };
      return {
        totalSessions: sessions.c,
        totalConnections: connections.c,
        uniqueIps: ips.c,
        activeRooms: activeRoomCount,
        siteVisitorsDistinct: site.c,
        siteBotViews: bots.c
      };
    } catch (err) {
      console.error('[analytics] getStats error:', err);
      return empty;
    }
  }

  /**
   * Salas com atividade no período, atual e anterior (mesmo tamanho). Consultado só pela
   * rota /master/stats: fica fora de getStats/getBundleSummary, que também alimentam o heartbeat.
   */
  getActiveSessions(period?: string, tz = 0, excludeInstanceId = ''): {
    online: { current: number; previous: number | null };
    bundle: { current: number; previous: number | null };
  } {
    const zero = { online: { current: 0, previous: period === 'all' ? null : 0 }, bundle: { current: 0, previous: period === 'all' ? null : 0 } };
    if (!this.db) return zero;
    try {
      const now = Date.now();
      const cur = periodWindow(period, tz, now);
      const prev = previousWindowBounds(period, tz, now);
      return {
        online: {
          current: this.countActiveOnline(cur.since, null),
          previous: prev ? this.countActiveOnline(prev.from, prev.to) : null
        },
        bundle: {
          current: this.countActiveBundleRooms(excludeInstanceId, cur.since, null),
          previous: prev ? this.countActiveBundleRooms(excludeInstanceId, prev.from, prev.to) : null
        }
      };
    } catch (err) {
      console.error('[analytics] getActiveSessions error:', err);
      return zero;
    }
  }

  /* ─── Recuperação de salas (restart não pode matar uma competição) ─── */

  saveRoomState(room: {
    roomId: string;
    adminPin: string;
    refereeTokens: Record<string, string>;
    createdAt: number;
    lastActivityAt: number;
  }): void {
    if (!this.db) return;
    try {
      this.db
        .prepare(
          `INSERT OR REPLACE INTO rooms_state (room_id, admin_pin, referee_tokens_json, created_at_ms, last_activity_ms)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(room.roomId, room.adminPin, JSON.stringify(room.refereeTokens), room.createdAt, room.lastActivityAt);
    } catch (err) {
      console.error('[analytics] saveRoomState error:', err);
    }
  }

  touchRoomState(roomId: string, lastActivityMs: number): void {
    if (!this.db) return;
    try {
      this.db.prepare('UPDATE rooms_state SET last_activity_ms = ? WHERE room_id = ?').run(lastActivityMs, roomId);
    } catch (err) {
      console.error('[analytics] touchRoomState error:', err);
    }
  }

  deleteRoomState(roomId: string): void {
    if (!this.db) return;
    try {
      this.db.prepare('DELETE FROM rooms_state WHERE room_id = ?').run(roomId);
    } catch (err) {
      console.error('[analytics] deleteRoomState error:', err);
    }
  }

  /** Salas com atividade dentro da janela — as que voltam após um restart. */
  loadRoomStates(maxAgeMs: number): Array<{
    roomId: string;
    adminPin: string;
    refereeTokens: Record<string, string>;
    createdAt: number;
    lastActivityAt: number;
  }> {
    if (!this.db) return [];
    try {
      const cutoff = Date.now() - maxAgeMs;
      this.db.prepare('DELETE FROM rooms_state WHERE last_activity_ms < ?').run(cutoff);
      return (this.db.prepare('SELECT * FROM rooms_state').all() as Array<Record<string, unknown>>).map((r) => ({
        roomId: String(r.room_id),
        adminPin: String(r.admin_pin),
        refereeTokens: JSON.parse(String(r.referee_tokens_json)),
        createdAt: Number(r.created_at_ms),
        lastActivityAt: Number(r.last_activity_ms)
      }));
    } catch (err) {
      console.error('[analytics] loadRoomStates error:', err);
      return [];
    }
  }

  /** Marca a sessão como encerrada (sala arquivada por inatividade ou fim de uso). */
  closeSession(sessionId: number): void {
    if (!this.db) return;
    try {
      this.db
        .prepare(`UPDATE sessions SET closed_at = datetime('now') WHERE id = ? AND closed_at IS NULL`)
        .run(sessionId);
    } catch (err) {
      console.error('[analytics] closeSession error:', err);
    }
  }

  /**
   * Salas com ATIVIDADE no recorte: criadas nele, com conexão que entrou ou
   * saiu nele, ou vivas agora (`liveRoomIds`, salas na memória do servidor).
   * Conexão sem desconexão registrada NÃO conta sozinha — um registro
   * esquecido não pode manter sala morta no recorte. Sem `period` = tudo.
   */
  getRecentSessions(limit: number, offset: number, period?: string, tz = 0, liveRoomIds: string[] = []): SessionRow[] {
    if (!this.db) return [];
    try {
      const win = periodWindow(period ?? 'all', tz);
      const live = liveRoomIds.slice(0, 500);
      const where = win.since
        ? `(${this.inWindow('s.created_at', win)} OR EXISTS (
             SELECT 1 FROM connections a WHERE a.session_id = s.id AND (
               ${this.inWindow('a.connected_at', win)} OR ${this.inWindow('a.disconnected_at', win)}))
             ${live.length > 0 ? `OR (s.closed_at IS NULL AND s.room_id IN (${live.map(() => '?').join(', ')}))` : ''})`
        : '1=1';
      return this.db
        .prepare(
          `SELECT
            s.id, s.room_id, s.created_at, s.closed_at,
            COUNT(c.id) as connection_count,
            COUNT(DISTINCT CASE WHEN c.id IS NOT NULL THEN
              COALESCE(c.session_id, '') || '|' || c.role || '|' || COALESCE(c.ip, '') END) as device_count,
            (SELECT c2.country FROM connections c2 WHERE c2.session_id = s.id AND c2.country != '' GROUP BY c2.country ORDER BY COUNT(*) DESC LIMIT 1) as top_country
          FROM sessions s
          LEFT JOIN connections c ON c.session_id = s.id
          WHERE ${where}
          GROUP BY s.id
          ORDER BY s.id DESC
          LIMIT ? OFFSET ?`
        )
        .all(...(win.since ? live : []), limit, offset) as SessionRow[];
    } catch (err) {
      console.error('[analytics] getRecentSessions error:', err);
      return [];
    }
  }

  getTimeline(period?: string, tz = 0): Array<{
    date: string;
    sessions: number;
    connections: number;
    views: number;
    visitors: number;
    devices: number;
    siteVisitors: number;
    bots: number;
    activeSessions: number;
  }> {
    if (!this.db) return [];
    try {
      const win = periodWindow(period, tz);
      // União por dia local: dias com só visitas (sem sessão) também aparecem.
      // `visitors` = IPs (hash) distintos no dia (inclui datacenter e robô, como antes);
      // `devices` = aparelhos distintos no dia — reconexão do mesmo aparelho não
      // conta de novo. Campos novos: `siteVisitors` = IPs distintos do dia sem
      // datacenter/VPN nem robô; `bots` = visitas (page_view) de datacenter/VPN ou robô no dia.
      return this.db.prepare(
        `SELECT date, SUM(sessions) as sessions, SUM(connections) as connections, SUM(views) as views,
                COUNT(DISTINCT visitor) as visitors, COUNT(DISTINCT device) as devices,
                COUNT(DISTINCT site_visitor) as siteVisitors, SUM(bot) as bots,
                COUNT(DISTINCT session_ref) as activeSessions FROM (
          SELECT ${this.localDay('created_at', win)} as date, 1 as sessions, 0 as connections, 0 as views,
                 NULL as visitor, NULL as device, NULL as site_visitor, 0 as bot, id as session_ref
            FROM sessions WHERE ${this.inWindow('created_at', win)}
          UNION ALL
          SELECT ${this.localDay('connected_at', win)}, 0, 1, 0, NULL, ${ONLINE_DEVICE}, NULL, 0, session_id
            FROM connections WHERE ${this.inWindow('connected_at', win)}
          UNION ALL
          SELECT ${this.localDay('timestamp', win)}, 0, 0, 1, NULLIF(ip, ''), NULL,
                 CASE WHEN is_dc = 0 AND is_bot IS NOT 1 THEN NULLIF(ip, '') END, CASE WHEN is_dc = 1 OR is_bot = 1 THEN 1 ELSE 0 END,
                 NULL
            FROM access_logs WHERE event_type = 'page_view' AND ${this.inWindow('timestamp', win)}
        )
        GROUP BY date
        ORDER BY date ASC`
      ).all() as Array<{
        date: string; sessions: number; connections: number; views: number; visitors: number; devices: number;
        siteVisitors: number; bots: number; activeSessions: number;
      }>;
    } catch (err) {
      console.error('[analytics] getTimeline error:', err);
      return [];
    }
  }

  /** Aparelhos distintos por hora local (cada aparelho conta 1x por dia em cada hora). */
  getHourlyDistribution(period?: string, tz = 0): Array<{ hour: number; count: number }> {
    if (!this.db) return [];
    try {
      const win = periodWindow(period, tz);
      const rows = this.db
        .prepare(
          `SELECT ${this.localHour('connected_at', win)} as hour,
                  COUNT(DISTINCT ${this.localDay('connected_at', win)} || '|' || ${ONLINE_DEVICE}) as count
          FROM connections
          WHERE ${this.inWindow('connected_at', win)}
          GROUP BY hour
          ORDER BY hour ASC`
        )
        .all() as Array<{ hour: number; count: number }>;
      const map = new Map(rows.map((r) => [r.hour, r.count]));
      return Array.from({ length: 24 }, (_, i) => ({ hour: i, count: map.get(i) ?? 0 }));
    } catch (err) {
      console.error('[analytics] getHourlyDistribution error:', err);
      return Array.from({ length: 24 }, (_, i) => ({ hour: i, count: 0 }));
    }
  }

  /** Aparelhos distintos por papel. Sem `period` = todo o histórico. */
  getRoleBreakdown(period?: string, tz = 0): Array<{ role: string; count: number }> {
    if (!this.db) return [];
    try {
      const where = this.inWindow('connected_at', periodWindow(period ?? 'all', tz));
      return this.db
        .prepare(
          `SELECT role, COUNT(DISTINCT ${ONLINE_DEVICE}) as count FROM connections
           WHERE ${where} GROUP BY role ORDER BY count DESC`
        )
        .all() as Array<{ role: string; count: number }>;
    } catch (err) {
      console.error('[analytics] getRoleBreakdown error:', err);
      return [];
    }
  }

  getDurationStats(period?: string, tz = 0): { avgMinutes: number; maxMinutes: number; totalHours: number } {
    if (!this.db) return { avgMinutes: 0, maxMinutes: 0, totalHours: 0 };
    try {
      const where = this.inWindow('connected_at', periodWindow(period, tz));
      const row = this.db.prepare(
        `SELECT
          AVG((julianday(COALESCE(disconnected_at, datetime('now'))) - julianday(connected_at)) * 1440) as avg_min,
          MAX((julianday(COALESCE(disconnected_at, datetime('now'))) - julianday(connected_at)) * 1440) as max_min,
          SUM((julianday(COALESCE(disconnected_at, datetime('now'))) - julianday(connected_at)) * 24) as total_hours
        FROM connections
        WHERE ${where}`
      ).get() as { avg_min: number | null; max_min: number | null; total_hours: number | null };
      return {
        avgMinutes: Math.round((row.avg_min ?? 0) * 10) / 10,
        maxMinutes: Math.round((row.max_min ?? 0) * 10) / 10,
        totalHours: Math.round((row.total_hours ?? 0) * 10) / 10
      };
    } catch (err) {
      console.error('[analytics] getDurationStats error:', err);
      return { avgMinutes: 0, maxMinutes: 0, totalHours: 0 };
    }
  }

  getRecentActivity(hours = 24): Array<{ minute: string; connections: number }> {
    if (!this.db) return [];
    try {
      return this.db
        .prepare(
          `SELECT
            strftime('%Y-%m-%dT%H:00', connected_at) as minute,
            COUNT(*) as connections
          FROM connections
          WHERE connected_at >= datetime('now', ?)
          GROUP BY minute
          ORDER BY minute ASC`
        )
        .all(`-${hours} hours`) as Array<{ minute: string; connections: number }>;
    } catch (err) {
      console.error('[analytics] getRecentActivity error:', err);
      return [];
    }
  }

  upsertHeartbeat(data: {
    instanceId: string;
    appVersion?: string;
    hostname?: string;
    platform: string;
    arch: string;
    nodeVersion: string;
    uptimeSeconds: number;
    stats: {
      activeRooms: number;
      totalSessions: number;
      totalConnections: number;
      uniqueIps: number;
      rooms?: Array<{ id: string; createdAt: number; connectedJudges: number; phase: string }>;
    } | null;
    /** Momento em que a amostra foi tirada na origem (pode chegar atrasada pela fila offline). */
    sampledAt?: string;
    /** IP público de origem do status — vira localização aproximada, nunca é gravado cru. */
    ip?: string;
  }): void {
    if (!this.db) return;
    try {
      // Amostra sem stats (payload degenerado ou remetente antigo) não pode
      // ZERAR os contadores já conhecidos — atualiza só metadados e uptime.
      if (data.stats) {
        this.db
          .prepare(
            `INSERT INTO instances (instance_id, app_version, platform, arch, node_version, uptime_seconds, active_rooms, total_sessions, total_connections, unique_ips, first_seen, last_seen)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            ON CONFLICT(instance_id) DO UPDATE SET
              app_version = CASE WHEN excluded.app_version != '' THEN excluded.app_version ELSE instances.app_version END,
              platform = excluded.platform,
              arch = excluded.arch,
              node_version = excluded.node_version,
              uptime_seconds = excluded.uptime_seconds,
              active_rooms = excluded.active_rooms,
              total_sessions = excluded.total_sessions,
              total_connections = excluded.total_connections,
              unique_ips = excluded.unique_ips,
              last_seen = datetime('now')`
          )
          .run(
            data.instanceId,
            data.appVersion ?? '',
            data.platform,
            data.arch,
            data.nodeVersion,
            data.uptimeSeconds,
            data.stats.activeRooms ?? 0,
            data.stats.totalSessions ?? 0,
            data.stats.totalConnections ?? 0,
            data.stats.uniqueIps ?? 0
          );
      } else {
        this.db
          .prepare(
            `INSERT INTO instances (instance_id, app_version, platform, arch, node_version, uptime_seconds, first_seen, last_seen)
            VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
            ON CONFLICT(instance_id) DO UPDATE SET
              app_version = CASE WHEN excluded.app_version != '' THEN excluded.app_version ELSE instances.app_version END,
              platform = excluded.platform,
              arch = excluded.arch,
              node_version = excluded.node_version,
              uptime_seconds = excluded.uptime_seconds,
              last_seen = datetime('now')`
          )
          .run(data.instanceId, data.appVersion ?? '', data.platform, data.arch, data.nodeVersion, data.uptimeSeconds);
      }

      if (data.hostname) {
        this.db
          .prepare('UPDATE instances SET hostname = ? WHERE instance_id = ?')
          .run(data.hostname.slice(0, 60), data.instanceId);
      }

      // Salas abertas agora (estado atual, substitui o anterior a cada amostra)
      if (data.stats) {
        const rooms = Array.isArray(data.stats.rooms) ? data.stats.rooms.slice(0, 20) : [];
        this.db
          .prepare('UPDATE instances SET rooms_json = ? WHERE instance_id = ?')
          .run(JSON.stringify(rooms).slice(0, 4000), data.instanceId);
      }

      // Geo da instalação a partir do IP de origem (o IP em si não é gravado)
      if (data.ip) {
        const geo = this.resolveGeo(data.ip);
        if (geo.country && (geo.lat !== 0 || geo.lng !== 0)) {
          this.db
            .prepare('UPDATE instances SET country = ?, region = ?, city = ?, lat = ?, lng = ? WHERE instance_id = ?')
            .run(geo.country, geo.region, geo.city, geo.lat, geo.lng, data.instanceId);
        }
      }

      // A tabela `instances` é upsert: só guarda o estado atual. O histórico
      // vive aqui, e é o que permite responder "quanto esta instalação foi
      // usada ao longo do tempo" sem tocar em dado de competição alheia.
      this.db
        .prepare(
          `INSERT INTO instance_samples (instance_id, active_rooms, total_sessions, total_connections, unique_ips, uptime_seconds, sampled_at)
           VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`
        )
        .run(
          data.instanceId,
          data.stats?.activeRooms ?? 0,
          data.stats?.totalSessions ?? 0,
          data.stats?.totalConnections ?? 0,
          data.stats?.uniqueIps ?? 0,
          data.uptimeSeconds,
          data.sampledAt ?? null
        );
    } catch (err) {
      console.error('[analytics] upsertHeartbeat error:', err);
    }
  }

  /** Resumo agregado das instalações (bundles) — alimenta o split online × bundle. */
  getBundleSummary(excludeInstanceId = '', period?: string, tz = 0): {
    instances: number;
    onlineInstances: number;
    sessions: number;
    connections: number;
    decisions: number;
    errors: number;
    lifetimeSessions: number;
    lifetimeConnections: number;
  } {
    // excludeInstanceId = a instância do PRÓPRIO servidor central, que também
    // se reporta — sem excluir, as sessões online seriam contadas de novo
    // como "bundle".
    const zero = {
      instances: 0, onlineInstances: 0, sessions: 0, connections: 0,
      decisions: 0, errors: 0, lifetimeSessions: 0, lifetimeConnections: 0
    };
    if (!this.db) return zero;
    try {
      const inst = this.db
        .prepare(
          `SELECT COUNT(*) AS instances,
                  COALESCE(SUM(CASE WHEN last_seen >= datetime('now', '-10 minutes') THEN 1 ELSE 0 END), 0) AS onlineInstances,
                  COALESCE(SUM(total_sessions), 0) AS lifetimeSessions,
                  COALESCE(SUM(total_connections), 0) AS lifetimeConnections
           FROM instances WHERE instance_id != ?`
        )
        .get(excludeInstanceId) as { instances: number; onlineInstances: number; lifetimeSessions: number; lifetimeConnections: number };
      // Recorte por período vem dos EVENTOS — mesma régua das métricas online
      const where = this.inWindow('received_at', periodWindow(period, tz));
      const ev = this.db
        .prepare(
          `SELECT COALESCE(SUM(CASE WHEN event_type = 'session_created' THEN 1 ELSE 0 END), 0) AS sessions,
                  COALESCE(SUM(CASE WHEN event_type = 'connection' THEN 1 ELSE 0 END), 0) AS connections,
                  COALESCE(SUM(CASE WHEN event_type = 'decision' THEN 1 ELSE 0 END), 0) AS decisions,
                  COALESCE(SUM(CASE WHEN event_type = 'error' THEN 1 ELSE 0 END), 0) AS errors
           FROM instance_events WHERE instance_id != ? AND ${where}`
        )
        .get(excludeInstanceId) as { sessions: number; connections: number; decisions: number; errors: number };
      return { ...inst, ...ev };
    } catch (err) {
      console.error('[analytics] getBundleSummary error:', err);
      return zero;
    }
  }

  /** Apelido operacional da instalação, definido manualmente. */
  setInstanceLabel(instanceId: string, label: string): boolean {
    if (!this.db) return false;
    try {
      const res = this.db
        .prepare('UPDATE instances SET label = ? WHERE instance_id = ?')
        .run(label.slice(0, 60), instanceId);
      return res.changes > 0;
    } catch (err) {
      console.error('[analytics] setInstanceLabel error:', err);
      return false;
    }
  }

  /** Instalações com status nos últimos 10 min — o "ao vivo" dos bundles. */
  getOnlineBundleInstances(excludeInstanceId = ''): Array<{
    instance_id: string;
    label: string;
    hostname: string;
    app_version: string;
    platform: string;
    active_rooms: number;
    country: string;
    city: string;
    last_seen: string;
    rooms: Array<{ id: string; createdAt: number; connectedJudges: number; phase: string }>;
  }> {
    if (!this.db) return [];
    try {
      const rows = this.db
        .prepare(
          `SELECT instance_id, label, hostname, app_version, platform, active_rooms, country, city, last_seen, rooms_json
           FROM instances WHERE last_seen >= datetime('now', '-10 minutes') AND instance_id != ?
           ORDER BY last_seen DESC`
        )
        .all(excludeInstanceId) as Array<Record<string, unknown>>;
      return rows.map((r) => {
        let rooms: Array<{ id: string; createdAt: number; connectedJudges: number; phase: string }> = [];
        try { rooms = JSON.parse(String(r.rooms_json ?? '[]')); } catch { /* json inválido: lista vazia */ }
        const rest = { ...r };
        delete rest.rooms_json;
        return { ...rest, rooms } as any;
      });
    } catch (err) {
      console.error('[analytics] getOnlineBundleInstances error:', err);
      return [];
    }
  }

  /** Sessões/conexões/decisões dos bundles por dia local — série "bundle" da tendência. */
  getBundleTimeline(period?: string, excludeInstanceId = '', tz = 0): Array<{
    date: string;
    sessions: number;
    connections: number;
    devices: number;
    decisions: number;
    activeSessions: number;
  }> {
    if (!this.db) return [];
    try {
      const win = periodWindow(period, tz);
      return this.db
        .prepare(
          `SELECT ${this.localDay('received_at', win)} AS date,
                  SUM(CASE WHEN event_type = 'session_created' THEN 1 ELSE 0 END) AS sessions,
                  SUM(CASE WHEN event_type = 'connection' THEN 1 ELSE 0 END) AS connections,
                  COUNT(DISTINCT CASE WHEN event_type = 'connection' THEN ${BUNDLE_DEVICE} END) AS devices,
                  SUM(CASE WHEN event_type = 'decision' THEN 1 ELSE 0 END) AS decisions,
                  COUNT(DISTINCT CASE WHEN event_type IN ('session_created', 'connection') THEN ${BUNDLE_ROOM_PAIR} END) AS activeSessions
           FROM instance_events WHERE instance_id != ? AND ${this.inWindow('received_at', win)}
           GROUP BY date ORDER BY date ASC`
        )
        .all(excludeInstanceId) as any[];
    } catch (err) {
      console.error('[analytics] getBundleTimeline error:', err);
      return [];
    }
  }

  /** Aparelhos dos bundles por hora local — soma no "horário de pico". */
  getBundleHourly(excludeInstanceId = '', period?: string, tz = 0): Array<{ hour: number; count: number }> {
    const empty = Array.from({ length: 24 }, (_, i) => ({ hour: i, count: 0 }));
    if (!this.db) return empty;
    try {
      const win = periodWindow(period, tz);
      const rows = this.db
        .prepare(
          `SELECT ${this.localHour('received_at', win)} AS hour,
                  COUNT(DISTINCT ${this.localDay('received_at', win)} || '|' || ${BUNDLE_DEVICE}) AS count
           FROM instance_events
           WHERE event_type = 'connection' AND instance_id != ? AND ${this.inWindow('received_at', win)}
           GROUP BY hour`
        )
        .all(excludeInstanceId) as Array<{ hour: number; count: number }>;
      const map = new Map(rows.map((r) => [r.hour, r.count]));
      return Array.from({ length: 24 }, (_, i) => ({ hour: i, count: map.get(i) ?? 0 }));
    } catch (err) {
      console.error('[analytics] getBundleHourly error:', err);
      return empty;
    }
  }

  /** Aparelhos distintos por papel nos bundles. Sem `period` = todo o histórico. */
  getBundleRoles(excludeInstanceId = '', period?: string, tz = 0): Array<{ role: string; count: number }> {
    if (!this.db) return [];
    try {
      const where = this.inWindow('received_at', periodWindow(period ?? 'all', tz));
      return this.db
        .prepare(
          `SELECT json_extract(${VALID_PAYLOAD}, '$.role') AS role, COUNT(DISTINCT ${BUNDLE_DEVICE}) AS count
           FROM instance_events
           WHERE event_type = 'connection' AND instance_id != ? AND ${where}
             AND json_extract(${VALID_PAYLOAD}, '$.role') IS NOT NULL
           GROUP BY role ORDER BY count DESC`
        )
        .all(excludeInstanceId) as Array<{ role: string; count: number }>;
    } catch (err) {
      console.error('[analytics] getBundleRoles error:', err);
      return [];
    }
  }

  /** Sessões criadas dentro dos bundles, com sinais de vida: conexões,
   * decisões, última atividade e se a sala já foi arquivada. */
  getBundleSessions(limit: number, excludeInstanceId = '', period?: string, tz = 0): Array<{
    room_id: string | null;
    instance_id: string;
    created_at: string;
    connections: number;
    devices: number;
    decisions: number;
    last_activity: string | null;
    archived: number;
  }> {
    if (!this.db) return [];
    try {
      // Salas com qualquer evento no recorte (criação, conexão, decisão…).
      // Sem `period` = todo o histórico.
      const win = periodWindow(period ?? 'all', tz);
      const where = win.since
        ? `EXISTS (SELECT 1 FROM instance_events w
             WHERE w.instance_id = e.instance_id AND w.room_id = e.room_id AND ${this.inWindow('w.received_at', win)})`
        : '1=1';
      return this.db
        .prepare(
          `SELECT e.room_id, e.instance_id, e.received_at AS created_at,
                  (SELECT COUNT(*) FROM instance_events c
                    WHERE c.event_type = 'connection' AND c.instance_id = e.instance_id AND c.room_id = e.room_id
                      AND c.id > e.id) AS connections,
                  (SELECT COUNT(DISTINCT ${bundleDevice('c.')})
                    FROM instance_events c
                    WHERE c.event_type = 'connection' AND c.instance_id = e.instance_id AND c.room_id = e.room_id
                      AND c.id > e.id) AS devices,
                  (SELECT COUNT(*) FROM instance_events d
                    WHERE d.event_type = 'decision' AND d.instance_id = e.instance_id AND d.room_id = e.room_id
                      AND d.id > e.id) AS decisions,
                  (SELECT MAX(l.received_at) FROM instance_events l
                    WHERE l.instance_id = e.instance_id AND l.room_id = e.room_id) AS last_activity,
                  EXISTS(SELECT 1 FROM instance_events a
                    WHERE a.event_type = 'room_archived' AND a.instance_id = e.instance_id AND a.room_id = e.room_id
                      AND a.id > e.id) AS archived
           FROM instance_events e
           WHERE e.event_type = 'session_created' AND e.instance_id != ? AND ${where}
           ORDER BY e.id DESC LIMIT ?`
        )
        .all(excludeInstanceId, Math.min(100, Math.max(1, limit))) as any[];
    } catch (err) {
      console.error('[analytics] getBundleSessions error:', err);
      return [];
    }
  }

  /**
   * Relatório de erros do recorte, agrupando os iguais (onde × camada × tipo ×
   * contexto × mensagem). `online` = o próprio servidor central e as telas da
   * web (que reportam por ele); `bundle` = as instalações.
   */
  getErrorReport(period?: string, tz = 0, selfInstanceId = ''): {
    total: number;
    online: number;
    bundle: number;
    instancesAffected: number;
    groups: Array<{
      target: 'online' | 'bundle';
      origin: string;
      kind: string;
      context: string;
      message: string;
      count: number;
      instances: number;
      versions: string;
      first_seen: string;
      last_seen: string;
      screen: string | null;
      stack: string | null;
      last_instance: string;
    }>;
    daily: Array<{ date: string; online: number; bundle: number }>;
  } {
    const empty = { total: 0, online: 0, bundle: 0, instancesAffected: 0, groups: [], daily: [] };
    if (!this.db) return empty;
    try {
      const win = periodWindow(period, tz);
      const field = (key: string) => `json_extract(${VALID_PAYLOAD}, '$.${key}')`;
      const base = `FROM instance_events WHERE event_type = 'error' AND ${this.inWindow('received_at', win)}`;
      const summary = this.db
        .prepare(
          `SELECT COUNT(*) AS total,
                  COALESCE(SUM(CASE WHEN instance_id = ? THEN 1 ELSE 0 END), 0) AS online,
                  COUNT(DISTINCT CASE WHEN instance_id != ? THEN instance_id END) AS instancesAffected
           ${base}`
        )
        .get(selfInstanceId, selfInstanceId) as { total: number; online: number; instancesAffected: number };
      // MAX(id) faz o SQLite devolver tela/instalação da ocorrência mais recente do
      // grupo; o stack vem da ocorrência mais recente que tem stack (versões
      // antigas e alguns erros chegam sem).
      const groups = this.db
        .prepare(
          `SELECT CASE WHEN instance_id = ? THEN 'online' ELSE 'bundle' END AS target,
                  COALESCE(${field('origin')}, 'server') AS origin,
                  COALESCE(NULLIF(${field('kind')}, ''), '—') AS kind,
                  COALESCE(${field('context')}, '') AS context,
                  substr(COALESCE(${field('message')}, ''), 1, 160) AS message,
                  COUNT(*) AS count,
                  COUNT(DISTINCT instance_id) AS instances,
                  group_concat(DISTINCT NULLIF(${field('appVersion')}, '')) AS versions,
                  MIN(received_at) AS first_seen,
                  MAX(received_at) AS last_seen,
                  MAX(id) AS last_id,
                  MAX(CASE WHEN ${field('stack')} IS NOT NULL THEN id END) AS stack_id,
                  ${field('screen')} AS screen,
                  instance_id AS last_instance
           ${base}
           GROUP BY target, origin, kind, context, message
           ORDER BY last_seen DESC
           LIMIT 100`
        )
        .all(selfInstanceId) as Array<Record<string, unknown>>;
      const stackStmt = this.db.prepare(`SELECT ${field('stack')} AS stack FROM instance_events WHERE id = ?`);
      const stackOf = (id: unknown) => (stackStmt.get(id) as { stack: string | null } | undefined)?.stack ?? null;
      const daily = this.db
        .prepare(
          `SELECT ${this.localDay('received_at', win)} AS date,
                  SUM(CASE WHEN instance_id = ? THEN 1 ELSE 0 END) AS online,
                  SUM(CASE WHEN instance_id != ? THEN 1 ELSE 0 END) AS bundle
           ${base}
           GROUP BY date ORDER BY date ASC`
        )
        .all(selfInstanceId, selfInstanceId) as Array<{ date: string; online: number; bundle: number }>;
      return {
        total: summary.total,
        online: summary.online,
        bundle: summary.total - summary.online,
        instancesAffected: summary.instancesAffected,
        groups: groups.map(({ last_id: _lastId, stack_id: stackId, ...g }) => ({
          ...g,
          versions: String(g.versions ?? ''),
          stack: stackId == null ? null : stackOf(stackId)
        })) as never,
        daily
      };
    } catch (err) {
      console.error('[analytics] getErrorReport error:', err);
      return empty;
    }
  }

  /**
   * Instalações por cidade — marcadores "bundle" do mapa. Com `period`, só as
   * que deram sinal dentro do recorte (status ou último contato): instalação
   * desligada some do dia/semana em que não rodou. Sem `period` = todas.
   */
  getInstanceMarkers(
    excludeInstanceId = '',
    period?: string,
    tz = 0
  ): Array<{ city: string; country: string; lat: number; lng: number; count: number }> {
    if (!this.db) return [];
    try {
      const win = periodWindow(period ?? 'all', tz);
      // sampled_at vem da origem em ISO ('...T...Z'): datetime() normaliza
      // para comparar com o formato do SQLite.
      const active = win.since
        ? `AND (${this.inWindow('last_seen', win)} OR instance_id IN (
             SELECT instance_id FROM instance_samples WHERE ${this.inWindow('datetime(sampled_at)', win)}))`
        : '';
      return this.db
        .prepare(
          `SELECT city, country, AVG(lat) AS lat, AVG(lng) AS lng, COUNT(*) AS count
           FROM instances WHERE NOT (lat = 0 AND lng = 0) AND instance_id != ? ${active}
           GROUP BY country, city ORDER BY count DESC`
        )
        .all(excludeInstanceId) as any[];
    } catch (err) {
      console.error('[analytics] getInstanceMarkers error:', err);
      return [];
    }
  }

  /** Atividade de uma instância: eventos por sala + histórico de status. */
  getInstanceActivity(instanceId: string): {
    events: Array<{ event_type: string; room_id: string | null; event_ts: string | null; received_at: string }>;
    samples: Array<{ active_rooms: number; total_sessions: number; total_connections: number; unique_ips: number; uptime_seconds: number; sampled_at: string }>;
  } {
    if (!this.db) return { events: [], samples: [] };
    try {
      const events = this.db
        .prepare(
          `SELECT event_type, room_id, event_ts, received_at
           FROM instance_events WHERE instance_id = ?
           ORDER BY id DESC LIMIT 200`
        )
        .all(instanceId) as any[];
      const samples = this.db
        .prepare(
          `SELECT active_rooms, total_sessions, total_connections, unique_ips, uptime_seconds, sampled_at
           FROM instance_samples WHERE instance_id = ?
           ORDER BY id DESC LIMIT 288`
        )
        .all(instanceId) as any[];
      return { events, samples };
    } catch (err) {
      console.error('[analytics] getInstanceActivity error:', err);
      return { events: [], samples: [] };
    }
  }

  getInstances(): Array<{
    instance_id: string;
    label: string;
    hostname: string;
    app_version: string;
    platform: string;
    arch: string;
    node_version: string;
    uptime_seconds: number;
    active_rooms: number;
    total_sessions: number;
    total_connections: number;
    unique_ips: number;
    first_seen: string;
    last_seen: string;
  }> {
    if (!this.db) return [];
    try {
      return this.db
        .prepare('SELECT * FROM instances ORDER BY last_seen DESC')
        .all() as any[];
    } catch (err) {
      console.error('[analytics] getInstances error:', err);
      return [];
    }
  }

  /**
   * Visitas da mesma rede (hash do IP) nos minutos antes da criação da sala.
   * A criação é a última linha room_created deste código até o início do registro (mais 5 s),
   * porque o código pode repetir meses depois. Sem linha de criação: createdAt null e lista vazia.
   * Falha do banco sobe como erro (a rota responde 503).
   */
  roomVisitsBefore(code: string, startedMs: number): RoomVisits {
    if (!this.db) throw new Error('analytics db unavailable');
    const latest = sqlTime(startedMs + CREATION_TOLERANCE_MS);
    const created = this.db
      .prepare(
        `SELECT ip, timestamp FROM access_logs
         WHERE event_type = 'room_created' AND room_id = ? AND timestamp <= ?
         ORDER BY timestamp DESC LIMIT 1`
      )
      .get(code, latest) as CreationRow | undefined;
    if (!created || !created.ip) {
      return { createdAt: null, windowMinutes: VISIT_WINDOW_MINUTES, devices: 0, truncated: false, visits: [] };
    }
    const createdMs = Date.parse(`${created.timestamp.replace(' ', 'T')}Z`);
    const since = sqlTime(createdMs - VISIT_WINDOW_MINUTES * 60_000);
    const until = created.timestamp;
    const rows = this.db
      .prepare(
        `SELECT timestamp, room_id AS path, device, locale, referrer, city, country FROM access_logs
         WHERE event_type = 'page_view' AND ip = ? AND timestamp >= ? AND timestamp <= ?
         ORDER BY timestamp DESC, id DESC LIMIT ?`
      )
      .all(created.ip, since, until, VISIT_LIMIT + 1) as PageViewRow[];
    // Aparelho, sistema e navegador: sistema e navegador não são gravados, então a conta é por aparelho
    const { n } = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM (SELECT DISTINCT device FROM access_logs
         WHERE event_type = 'page_view' AND ip = ? AND timestamp >= ? AND timestamp <= ?)`
      )
      .get(created.ip, since, until) as { n: number };
    return buildRoomVisits(new Date(createdMs).toISOString(), rows, n);
  }

  /**
   * Visitas do site no período para o painel (GET /master/visits). Lê páginas, criações de sala e
   * conexões com o teto mais recente de cada uma, e deixa a montagem para buildSiteVisits. Robô fica
   * fora da consulta. O período começa SITE_VISIT_LOOKBACK_MINUTES antes, para não cortar visitas que
   * atravessam o início. Falha do banco sobe como erro (a rota responde 503).
   */
  siteVisits(period: string | undefined, tz: number, requesterHash: string, now = Date.now()): SiteVisitsResponse {
    if (!this.db) throw new Error('site visits database unavailable');
    const win = periodWindow(period, tz, now);
    const sinceMs = win.since === null ? null : Date.parse(`${win.since.replace(' ', 'T')}Z`);
    const lookbackMs = sinceMs === null ? null : sinceMs - SITE_VISIT_LOOKBACK_MINUTES * 60_000;
    const pageCut = lookbackMs === null ? { sql: '', params: [] as string[] } : { sql: 'AND timestamp >= ?', params: [sqlTime(lookbackMs)] };
    // Sala e conexão podem ser da página que veio antes do início por até a folga de criação
    const eventFrom = lookbackMs === null ? null : sqlTime(lookbackMs - CREATION_TOLERANCE_MS);
    const creationCut = eventFrom === null ? { sql: '', params: [] as string[] } : { sql: 'AND timestamp >= ?', params: [eventFrom] };
    const joinCut = eventFrom === null ? { sql: '', params: [] as string[] } : { sql: 'AND c.connected_at >= ?', params: [eventFrom] };
    const pages = this.db
      .prepare(
        `SELECT id, timestamp, ip, room_id AS path, device, locale, referrer, city, country, is_dc FROM access_logs
         WHERE event_type = 'page_view' AND is_bot IS NOT 1 AND ip IS NOT NULL AND ip != '' ${pageCut.sql}
         ORDER BY timestamp DESC, id DESC LIMIT ?`
      )
      .all(...pageCut.params, SITE_PAGE_LIMIT + 1) as SitePageRow[];
    const creations = this.db
      .prepare(
        `SELECT room_id AS code, ip, timestamp FROM access_logs
         WHERE event_type = 'room_created' AND ip IS NOT NULL AND ip != '' ${creationCut.sql}
         ORDER BY timestamp DESC, id DESC LIMIT ?`
      )
      .all(...creationCut.params, SITE_CREATION_LIMIT + 1) as SiteCreationRow[];
    const joins = this.db
      .prepare(
        `SELECT c.ip AS ip, c.role AS role, c.connected_at AS connected_at, s.room_id AS code
         FROM connections c JOIN sessions s ON s.id = c.session_id
         WHERE c.ip IS NOT NULL AND c.ip != '' ${joinCut.sql}
         ORDER BY c.connected_at DESC, c.id DESC LIMIT ?`
      )
      .all(...joinCut.params, SITE_CONNECTION_LIMIT + 1) as SiteJoinRow[];
    return buildSiteVisits({ sinceMs, requesterHash, pages, creations, joins });
  }

  /** Visitantes do site "ao vivo": page_views dos últimos N minutos, um por IP (hasheado). */
  getRecentSiteVisitors(windowMinutes = 5): Array<{ page: string; country: string; city: string; last_seen: string }> {
    if (!this.db) return [];
    try {
      return this.db
        .prepare(
          `SELECT room_id as page, country, city, MAX(timestamp) as last_seen
           FROM access_logs
           WHERE event_type = 'page_view'
             AND timestamp >= datetime('now', ?)
           GROUP BY ip
           ORDER BY last_seen DESC
           LIMIT 100`
        )
        .all(`-${windowMinutes} minutes`) as Array<{ page: string; country: string; city: string; last_seen: string }>;
    } catch (err) {
      console.error('[analytics] getRecentSiteVisitors error:', err);
      return [];
    }
  }

  /**
   * Origem de geo para um recorte, como subconsulta com lat, lng, city, country e
   * ip (hash, NULL se vazio). `site` = page_view sem datacenter/VPN nem robô; `bots` =
   * page_view de datacenter/VPN ou robô; `salas` = conexões de socket.
   */
  private geoSourceSql(source: GeoSource | 'visitas', win: PeriodWindow): string {
    if (source === 'salas') {
      return `SELECT lat, lng, city, country, NULLIF(ip, '') as ip FROM connections WHERE ${this.inWindow('connected_at', win)}`;
    }
    // 'visitas' = todo page_view (site + datacenter/VPN), base do campo antigo `countries`/`cities`
    const botFilter =
      source === 'visitas' ? '' : source === 'bots' ? 'AND (is_dc = 1 OR is_bot = 1)' : 'AND is_dc = 0 AND is_bot IS NOT 1';
    return `SELECT lat, lng, city, country, NULLIF(ip, '') as ip FROM access_logs
      WHERE event_type = 'page_view' ${botFilter} AND ${this.inWindow('timestamp', win)}`;
  }

  /** Países e cidades por IPs (hash) distintos sobre uma subconsulta de geo. */
  private geoCounts(sourceSql: string): GeoBySource {
    const countries = this.db!.prepare(
      `SELECT country, COUNT(DISTINCT ip) as count FROM (${sourceSql})
       WHERE country != '' GROUP BY country ORDER BY count DESC LIMIT 30`
    ).all() as Array<{ country: string; count: number }>;
    const cities = this.db!.prepare(
      `SELECT city, country, COUNT(DISTINCT ip) as count FROM (${sourceSql})
       WHERE city != '' GROUP BY city, country ORDER BY count DESC LIMIT 30`
    ).all() as Array<{ city: string; country: string; count: number }>;
    return { countries, cities };
  }

  /**
   * Países/cidades por IPs (hash) distintos no recorte — site e salas somados
   * (campos `countries`/`cities`, como antes). Campos novos: `site`, `salas` e
   * `bots`, cada fonte à parte.
   */
  getGeoDistribution(period?: string, tz = 0): GeoDistribution {
    const empty: GeoDistribution = {
      countries: [], cities: [],
      site: { countries: [], cities: [] }, salas: { countries: [], cities: [] }, bots: { countries: [], cities: [] }
    };
    if (!this.db) return empty;
    try {
      const win = periodWindow(period, tz);
      const union = `${this.geoSourceSql('salas', win)} UNION ALL ${this.geoSourceSql('visitas', win)}`;
      const both = this.geoCounts(union);
      return {
        countries: both.countries,
        cities: both.cities,
        site: this.geoCounts(this.geoSourceSql('site', win)),
        salas: this.geoCounts(this.geoSourceSql('salas', win)),
        bots: this.geoCounts(this.geoSourceSql('bots', win))
      };
    } catch (err) {
      console.error('[analytics] getGeoDistribution error:', err);
      return empty;
    }
  }

  getGeoMarkers(
    period?: string,
    tz = 0
  ): Array<{ city: string; country: string; lat: number; lng: number; count: number; users: number; visitors: number }> {
    if (!this.db) return [];
    try {
      const win = periodWindow(period, tz);
      // União de usuários de sala (connections) e visitantes do site
      // (page_view), clusterizada por região: lat/lng arredondados a 1 casa
      // (~11km). Contagens = IPs (hash) distintos por tipo no recorte.
      // Sem exigir city != '': o geoip raramente resolve cidade, só país+coord.
      return this.db.prepare(
        `SELECT
          MAX(city) as city, MAX(country) as country,
          ROUND(AVG(lat), 4) as lat, ROUND(AVG(lng), 4) as lng,
          COUNT(DISTINCT CASE WHEN src = 'user' THEN ip END) as users,
          COUNT(DISTINCT CASE WHEN src = 'visitor' THEN ip END) as visitors,
          COUNT(DISTINCT ip) as count
        FROM (
          SELECT lat, lng, city, country, NULLIF(ip, '') as ip, 'user' as src
          FROM connections WHERE lat != 0 AND lng != 0 AND ${this.inWindow('connected_at', win)}
          UNION ALL
          SELECT lat, lng, city, country, NULLIF(ip, '') as ip, 'visitor' as src
          FROM access_logs WHERE event_type = 'page_view' AND lat != 0 AND lng != 0 AND ${this.inWindow('timestamp', win)}
        )
        GROUP BY ROUND(lat, 1), ROUND(lng, 1)
        ORDER BY count DESC
        LIMIT 100`
      ).all() as Array<{ city: string; country: string; lat: number; lng: number; count: number; users: number; visitors: number }>;
    } catch (err) {
      console.error('[analytics] getGeoMarkers error:', err);
      return [];
    }
  }

  /**
   * Marcadores de mapa de UMA fonte (`site`, `salas` ou `bots`), clusterizados
   * como em getGeoMarkers. `count` = IPs (hash) distintos da fonte no cluster.
   */
  getGeoMarkersBySource(
    source: GeoSource,
    period?: string,
    tz = 0
  ): Array<{ city: string; country: string; lat: number; lng: number; count: number }> {
    if (!this.db) return [];
    try {
      const win = periodWindow(period, tz);
      return this.db.prepare(
        `SELECT
          MAX(city) as city, MAX(country) as country,
          ROUND(AVG(lat), 4) as lat, ROUND(AVG(lng), 4) as lng,
          COUNT(DISTINCT ip) as count
        FROM (${this.geoSourceSql(source, win)})
        WHERE lat != 0 AND lng != 0
        GROUP BY ROUND(lat, 1), ROUND(lng, 1)
        ORDER BY count DESC
        LIMIT 100`
      ).all() as Array<{ city: string; country: string; lat: number; lng: number; count: number }>;
    } catch (err) {
      console.error(`[analytics] getGeoMarkersBySource(${source}) error:`, err);
      return [];
    }
  }

  /** Visitantes (IPs distintos) por valor de uma coluna dos page_views (device, locale, referrer). */
  private pageViewFacet(
    column: 'device' | 'locale' | 'referrer',
    period?: string,
    tz = 0
  ): Array<{ value: string; count: number }> {
    if (!this.db) return [];
    try {
      const where = this.inWindow('timestamp', periodWindow(period, tz));
      return this.db
        .prepare(
          `SELECT ${column} as value, COUNT(DISTINCT NULLIF(ip, '')) as count
           FROM access_logs
           WHERE event_type = 'page_view' AND ${column} != '' AND ${where}
           GROUP BY ${column}
           ORDER BY count DESC
           LIMIT 20`
        )
        .all() as Array<{ value: string; count: number }>;
    } catch (err) {
      console.error(`[analytics] pageViewFacet(${column}) error:`, err);
      return [];
    }
  }

  getDevices(period?: string, tz = 0) {
    return this.pageViewFacet('device', period, tz);
  }

  getLocales(period?: string, tz = 0) {
    return this.pageViewFacet('locale', period, tz);
  }

  getReferrers(period?: string, tz = 0) {
    return this.pageViewFacet('referrer', period, tz);
  }

  /**
   * Páginas no recorte. `count` = soma de tudo (como antes). Campos novos, separados:
   * `views` = page_view sem datacenter/VPN nem robô, `botViews` = page_view de datacenter/VPN ou robô,
   * `connections` = conexões de socket daquela tela (cada reconexão conta).
   */
  getPages(period?: string, tz = 0): Array<{ page: string; count: number; views: number; botViews: number; connections: number }> {
    if (!this.db) return [];
    try {
      const win = periodWindow(period, tz);
      const whereConn = this.inWindow('connected_at', win);
      const whereLog = this.inWindow('timestamp', win);
      // Une os page_view reais do site (access_logs, beacon do frontend) com
      // as telas de app derivadas das conexões de socket — antes só as
      // segundas existiam e o tráfego da landing/windows era invisível.
      return this.db.prepare(
        `SELECT page, SUM(views) as views, SUM(bot_views) as botViews, SUM(conns) as connections,
                SUM(views + bot_views + conns) as count FROM (
          SELECT room_id as page,
            SUM(CASE WHEN is_dc = 0 AND is_bot IS NOT 1 THEN 1 ELSE 0 END) as views,
            SUM(CASE WHEN is_dc = 1 OR is_bot = 1 THEN 1 ELSE 0 END) as bot_views,
            0 as conns
          FROM access_logs
          WHERE event_type = 'page_view' AND room_id IS NOT NULL AND ${whereLog}
          GROUP BY room_id
          UNION ALL
          SELECT
            CASE
              WHEN role IN ('left','center','right') THEN '/ref/' || role
              WHEN role = 'admin' THEN '/admin'
              WHEN role = 'display' THEN '/display'
              ELSE '/'
            END as page,
            0 as views, 0 as bot_views,
            COUNT(*) as conns
          FROM connections
          WHERE ${whereConn}
          GROUP BY page
        )
        GROUP BY page
        ORDER BY count DESC`
      ).all() as Array<{ page: string; count: number; views: number; botViews: number; connections: number }>;
    } catch (err) {
      console.error('[analytics] getPages error:', err);
      return [];
    }
  }

  /** Aparelhos distintos por subdomínio de onde o app foi aberto. */
  getHosts(period?: string, tz = 0): Array<{ host: string; count: number }> {
    if (!this.db) return [];
    try {
      const where = this.inWindow('connected_at', periodWindow(period, tz));
      return this.db.prepare(
        `SELECT host, COUNT(DISTINCT ${ONLINE_DEVICE}) as count
        FROM connections
        WHERE host != '' AND ${where}
        GROUP BY host
        ORDER BY count DESC`
      ).all() as Array<{ host: string; count: number }>;
    } catch (err) {
      console.error('[analytics] getHosts error:', err);
      return [];
    }
  }
}
