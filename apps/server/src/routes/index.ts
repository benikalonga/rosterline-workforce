import { Router } from 'express';
import { z } from 'zod';
import { weeklyCost, type Shift, type Worker } from '@rosterline/shared';
import { parseJson, pool } from '../db/pool';
import { ah } from '../http/context';

export const domainRouter = Router();

/** Labour cost of a week per worker: base, premiums and overtime. */
domainRouter.get(
  '/reports/week-cost',
  ah(async (req, res) => {
    const { site, week } = z.object({ site: z.string(), week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.query);
    const [s] = await pool.query('SELECT holidays FROM sites WHERE code = ?', [site]);
    const holidays = s ? parseJson<string[]>(s.holidays) : [];
    const rows = await pool.query(
      `SELECT a.worker_code, sh.id, sh.shift_date, sh.start_time, sh.end_time, sh.skill FROM assignments a JOIN shifts sh ON sh.id = a.shift_id
       WHERE sh.site_code = ? AND sh.shift_date BETWEEN ? AND DATE_ADD(?, INTERVAL 6 DAY)`,
      [site, week, week],
    );
    const workers = await pool.query('SELECT * FROM workers WHERE site_code = ?', [site]);
    const out = workers.map((w: Record<string, unknown>) => {
      const worker: Worker = { code: String(w.code), skills: parseJson(w.skills), contractMinutesPerWeek: Number(w.contract_minutes), maxMinutesPerWeek: Number(w.max_minutes), hourlyRate: Number(w.hourly_rate) };
      const shifts: Shift[] = rows.filter((r: { worker_code: string }) => r.worker_code === w.code).map((r: Record<string, unknown>) => ({ id: String(r.id), date: String(r.shift_date), start: String(r.start_time), end: String(r.end_time), skill: String(r.skill) }));
      return { worker: w.code, shifts: shifts.length, ...weeklyCost(worker, shifts, holidays) };
    }).filter((r: { shifts: number }) => r.shifts > 0);
    res.json({ site, week, rows: out, total: out.reduce((a: number, r: { total: number }) => a + r.total, 0) });
  }),
);
