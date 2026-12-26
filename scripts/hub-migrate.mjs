#!/usr/bin/env node
// hub 스키마 마이그레이션 도구. 사용: DATABASE_URL=... node scripts/hub-migrate.mjs status|up|down [번호]
// 운영 DB에 down 을 쓰기 전에는 반드시 백업을 먼저 받으세요(001 down 은 hub 스키마 전체를 지웁니다).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { hubMigrationStatus, rollbackHubMigration, runHubMigrations } from '../lib/hub/migrate.mjs';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'db', 'hub');
const [cmd = 'status', version] = process.argv.slice(2);
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL 이 필요합니다.'); process.exit(2); }
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
try {
  if (cmd === 'status') console.log(JSON.stringify(await hubMigrationStatus(pool, { dir }), null, 2));
  else if (cmd === 'up') console.log(JSON.stringify(await runHubMigrations(pool, { dir }), null, 2));
  else if (cmd === 'down') console.log('되돌림:', await rollbackHubMigration(pool, { dir, version }));
  else { console.error('명령: status | up | down [번호]'); process.exitCode = 2; }
} catch (error) {
  console.error(error?.message || error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
