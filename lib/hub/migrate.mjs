/**
 * lib/hub/migrate.mjs – hub 스키마 번호 마이그레이션
 *
 * - db/hub/NNN_이름.sql (또는 .mjs) 를 번호 순서대로 한 번씩 적용하고 hub.schema_migrations 에 남깁니다.
 * - 같은 번호의 되돌리기 파일 NNN_이름.down.sql 을 함께 둡니다(scripts/hub-migrate.mjs down NNN).
 * - 이미 적용한 파일의 내용(체크섬)이 바뀌었으면 거기서 멈춥니다. 적용한 파일은 고치지 말고 새 번호를 만드세요.
 * - 여러 서버가 동시에 떠도 한 곳만 적용하도록 advisory lock을 잡습니다.
 * - 각 파일은 하나의 트랜잭션입니다. 실패하면 그 파일 전체가 취소되고 다음 파일로 넘어가지 않습니다.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** 'hub' 를 숫자로 만든 고정 키(다른 advisory lock과 겹치지 않게). */
export const HUB_MIGRATION_LOCK_KEY = 4_874_209_331;
const FILE_RE = /^(\d{3})_([a-z0-9_]+)\.(sql|mjs)$/;

export const checksumOf = text => crypto.createHash('sha256').update(String(text)).digest('hex');

/** 폴더에서 적용할 파일 목록을 번호 순서로 읽습니다(.down.sql 제외). */
export function listHubMigrations(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const file of fs.readdirSync(dir).sort()) {
    const m = FILE_RE.exec(file);
    if (!m) continue;
    const full = path.join(dir, file);
    const text = fs.readFileSync(full, 'utf8');
    const downFile = path.join(dir, `${m[1]}_${m[2]}.down.sql`);
    out.push({
      version: m[1], name: m[2], kind: m[3], file: full, text,
      checksum: checksumOf(text),
      downSql: fs.existsSync(downFile) ? fs.readFileSync(downFile, 'utf8') : null,
    });
  }
  const seen = new Set();
  for (const mig of out) {
    if (seen.has(mig.version)) throw new Error(`hub 마이그레이션 번호가 겹칩니다: ${mig.version}`);
    seen.add(mig.version);
  }
  return out;
}

/** 적용된 기록과 파일을 비교해 무엇을 할지 정합니다(순수 함수, 테스트용). */
export function planHubMigrations(files, applied) {
  const byVersion = new Map(applied.map(r => [r.version, r]));
  const problems = [];
  for (const row of applied) {
    const file = files.find(f => f.version === row.version);
    if (!file) problems.push(`적용 기록은 있는데 파일이 없습니다: ${row.version}_${row.name}`);
    else if (file.checksum !== row.checksum) problems.push(`이미 적용한 파일 내용이 바뀌었습니다: ${row.version}_${row.name}`);
  }
  const pending = files.filter(f => !byVersion.has(f.version));
  return { pending, problems };
}

async function ensureLedger(client) {
  await client.query('CREATE SCHEMA IF NOT EXISTS hub');
  await client.query(`CREATE TABLE IF NOT EXISTS hub.schema_migrations (
    version TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    checksum TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
}

async function runOne(client, mig) {
  if (mig.kind === 'sql') { await client.query(mig.text); return; }
  const mod = await import(`${pathToFileURL(mig.file).href}?v=${mig.checksum.slice(0, 12)}`);
  if (typeof mod.up !== 'function') throw new Error(`${mig.version}_${mig.name}.mjs 에 up(client) 가 없습니다.`);
  await mod.up(client);
}

/**
 * 밀린 마이그레이션을 적용합니다. 반환: { applied: ['001_x'], problems: [] }
 * problems 가 있으면 아무것도 적용하지 않습니다.
 */
export async function runHubMigrations(pool, { dir, log = console } = {}) {
  const files = listHubMigrations(dir);
  const client = await pool.connect();
  const appliedNow = [];
  try {
    await client.query(`SET lock_timeout = '5s'`);
    await client.query(`SET statement_timeout = '60s'`);
    await client.query('SELECT pg_advisory_lock($1)', [HUB_MIGRATION_LOCK_KEY]);
    try {
      await ensureLedger(client);
      const applied = (await client.query('SELECT version, name, checksum FROM hub.schema_migrations ORDER BY version')).rows;
      const { pending, problems } = planHubMigrations(files, applied);
      if (problems.length) return { applied: [], problems };
      for (const mig of pending) {
        await client.query('BEGIN');
        try {
          await runOne(client, mig);
          await client.query('INSERT INTO hub.schema_migrations (version, name, checksum) VALUES ($1,$2,$3)', [mig.version, mig.name, mig.checksum]);
          await client.query('COMMIT');
          appliedNow.push(`${mig.version}_${mig.name}`);
          log.log?.(`[hub] 마이그레이션 적용: ${mig.version}_${mig.name}`);
        } catch (error) {
          await client.query('ROLLBACK').catch(() => {});
          throw Object.assign(new Error(`hub 마이그레이션 ${mig.version}_${mig.name} 실패: ${error?.message || error}`), { cause: error, applied: appliedNow });
        }
      }
      return { applied: appliedNow, problems: [] };
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [HUB_MIGRATION_LOCK_KEY]).catch(() => {});
    }
  } finally {
    client.release();
  }
}

/** 마지막으로 적용한 마이그레이션 하나를 되돌립니다(되돌리기 파일이 있어야 함). */
export async function rollbackHubMigration(pool, { dir, version, log = console }) {
  const files = listHubMigrations(dir);
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [HUB_MIGRATION_LOCK_KEY]);
    try {
      await ensureLedger(client);
      const applied = (await client.query('SELECT version, name FROM hub.schema_migrations ORDER BY version')).rows;
      const last = applied[applied.length - 1];
      if (!last) throw new Error('되돌릴 hub 마이그레이션이 없습니다.');
      if (version && last.version !== version) throw new Error(`마지막에 적용한 것은 ${last.version}_${last.name} 입니다. 그것부터 되돌리세요.`);
      const file = files.find(f => f.version === last.version);
      if (!file?.downSql) throw new Error(`${last.version}_${last.name} 의 되돌리기 파일(.down.sql)이 없습니다.`);
      await client.query('BEGIN');
      try {
        await client.query(file.downSql);
        // 001 되돌리기는 스키마째 지우므로 기록 표도 같이 사라집니다.
        const ledger = await client.query(`SELECT to_regclass('hub.schema_migrations') AS t`);
        if (ledger.rows[0].t) await client.query('DELETE FROM hub.schema_migrations WHERE version = $1', [last.version]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      }
      log.log?.(`[hub] 되돌림: ${last.version}_${last.name}`);
      return `${last.version}_${last.name}`;
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [HUB_MIGRATION_LOCK_KEY]).catch(() => {});
    }
  } finally {
    client.release();
  }
}

export async function hubMigrationStatus(pool, { dir }) {
  const files = listHubMigrations(dir);
  const t = await pool.query(`SELECT to_regclass('hub.schema_migrations') AS t`);
  const applied = t.rows[0].t ? (await pool.query('SELECT version, name, checksum, applied_at FROM hub.schema_migrations ORDER BY version')).rows : [];
  return { files: files.map(f => ({ version: f.version, name: f.name, hasDown: Boolean(f.downSql) })), applied, ...planHubMigrations(files, applied) };
}
