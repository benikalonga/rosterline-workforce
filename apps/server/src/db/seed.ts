import { emit } from '../sync/engine';
import { pool, withTx } from './pool';

/** Placeholder site, public holidays and 12 workers identified by codes only. */
const SITE = { code: 'SITE_001', name: 'SITE_NAME', currency: 'USD', holidays: ['2026-12-25', '2027-01-01'] };
const SKILL_SETS = [['PICKER'], ['PICKER', 'FORKLIFT'], ['FORKLIFT'], ['PICKER', 'TEAM_LEAD'], ['SECURITY']];

async function main(): Promise<void> {
  await withTx(async (conn) => {
    await conn.query('INSERT IGNORE INTO sites (code, name, currency, holidays) VALUES (?, ?, ?, ?)', [SITE.code, SITE.name, SITE.currency, JSON.stringify(SITE.holidays)]);
    await emit(conn, [{ entity: 'site', id: SITE.code, scope: SITE.code, data: { id: SITE.code, ...SITE } }]);
    for (let i = 1; i <= 12; i++) {
      const code = `WORKER_${String(i).padStart(3, '0')}`;
      const skills = SKILL_SETS[i % SKILL_SETS.length]!;
      const contract = i % 4 === 0 ? 20 * 60 : 40 * 60;
      const rate = skills.includes('FORKLIFT') ? 1_400 : skills.includes('TEAM_LEAD') ? 1_600 : 1_200;
      await conn.query('INSERT IGNORE INTO workers (code, site_code, skills, contract_minutes, max_minutes, hourly_rate) VALUES (?, ?, ?, ?, ?, ?)', [code, SITE.code, JSON.stringify(skills), contract, 48 * 60, rate]);
      await emit(conn, [{ entity: 'worker', id: code, scope: SITE.code, data: { id: code, code, siteCode: SITE.code, skills, contractMinutesPerWeek: contract, maxMinutesPerWeek: 48 * 60, hourlyRate: rate, active: true } }]);
    }
  });
  console.log('Seed complete.');
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
