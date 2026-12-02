import { z } from 'zod';
import { codeSchema, idSchema, isoDateSchema, shiftSchema, violations, weekOf, type Shift, type Worker } from '@rosterline/shared';
import { parseJson, type Conn } from '../db/pool';
import { DomainError, NotFoundError, invariant } from '../errors';
import type { RequestContext } from '../http/context';
import type { Change, CommandRegistry } from '../sync/engine';

const SCHEDULER = 'SCHEDULER';
const SUPERVISOR = 'SUPERVISOR';
const WORKER = 'WORKER';

function requireRole(ctx: RequestContext, ...roles: string[]): void {
  if (!roles.some((r) => ctx.roles.includes(r))) throw new DomainError(`Requires role ${roles.join(' or ')}`, 'FORBIDDEN');
}
async function lockSite(conn: Conn, code: string, ctx: RequestContext) {
  if (!ctx.scopes.includes(code)) throw new DomainError(`Device is not scoped to site ${code}`, 'FORBIDDEN');
  const [s] = await conn.query('SELECT * FROM sites WHERE code = ? FOR UPDATE', [code]);
  if (!s) throw new NotFoundError(`Site ${code}`);
  return s;
}
const toShift = (r: Record<string, unknown>): Shift => ({ id: String(r.id), date: String(r.shift_date), start: String(r.start_time), end: String(r.end_time), skill: String(r.skill) });
async function workerOf(conn: Conn, code: string): Promise<Worker & { siteCode: string; active: boolean }> {
  const [w] = await conn.query('SELECT * FROM workers WHERE code = ?', [code]);
  if (!w) throw new NotFoundError(`Worker ${code}`);
  return { code: w.code, siteCode: w.site_code, skills: parseJson(w.skills), contractMinutesPerWeek: Number(w.contract_minutes), maxMinutesPerWeek: Number(w.max_minutes), hourlyRate: Number(w.hourly_rate), active: Boolean(w.active) };
}
async function shiftsOf(conn: Conn, worker: string): Promise<Shift[]> {
  return (await conn.query('SELECT s.* FROM shifts s JOIN assignments a ON a.shift_id = s.id WHERE a.worker_code = ? AND s.shift_date BETWEEN DATE_SUB(CURDATE(), INTERVAL 60 DAY) AND DATE_ADD(CURDATE(), INTERVAL 400 DAY)', [worker])).map(toShift);
}
async function leaveOf(conn: Conn, worker: string): Promise<string[]> {
  return (await conn.query('SELECT leave_date FROM leave_days WHERE worker_code = ?', [worker])).map((r: { leave_date: string }) => String(r.leave_date));
}
async function shiftChange(conn: Conn, id: string): Promise<Change> {
  const [s] = await conn.query('SELECT * FROM shifts WHERE id = ?', [id]);
  const workers = (await conn.query('SELECT worker_code FROM assignments WHERE shift_id = ? ORDER BY worker_code', [id])).map((r: { worker_code: string }) => r.worker_code);
  return { entity: 'shift', id, scope: s.site_code, data: { ...toShift(s), siteCode: s.site_code, headcount: Number(s.headcount), workers } };
}
async function isPublished(conn: Conn, site: string, date: string): Promise<boolean> {
  const [p] = await conn.query('SELECT week_start FROM published_weeks WHERE site_code = ? AND week_start = ?', [site, weekOf(date)]);
  return Boolean(p);
}
/** Validate under lock that a worker can take a shift; throws a readable error. */
async function assertCanWork(conn: Conn, workerCode: string, shift: Shift, site: string): Promise<void> {
  await conn.query('SELECT code FROM workers WHERE code = ? FOR UPDATE', [workerCode]);
  const w = await workerOf(conn, workerCode);
  invariant(w.active && w.siteCode === site, `${workerCode} does not work at ${site}`);
  const v = violations(w, shift, await shiftsOf(conn, workerCode), await leaveOf(conn, workerCode));
  if (v.length) throw new DomainError(`${workerCode}: ${v.join('; ')}`);
}

const assignSchema = z.object({ shiftId: idSchema, workerCode: codeSchema });
const leaveSchema = z.object({ siteCode: codeSchema, workerCode: codeSchema, date: isoDateSchema, type: z.enum(['ANNUAL', 'SICK', 'TRAINING', 'OTHER']) });
const publishSchema = z.object({ siteCode: codeSchema, weekStart: isoDateSchema });
const swapSchema = z.object({ id: idSchema, shiftId: idSchema, toWorker: codeSchema });
const swapIdSchema = z.object({ id: idSchema });
const swapDecideSchema = z.object({ id: idSchema, decision: z.enum(['APPROVE', 'DECLINE']) });

export const rosterCommands: CommandRegistry = {
  async 'shift.create'(conn, raw, ctx) {
    requireRole(ctx, SCHEDULER);
    const d = shiftSchema.parse(raw);
    await lockSite(conn, d.siteCode, ctx);
    invariant(!(await isPublished(conn, d.siteCode, d.date)), 'The week is published; create the shift in an unpublished week or unpublish first');
    await conn.query('INSERT INTO shifts (id, site_code, shift_date, start_time, end_time, skill, headcount) VALUES (?, ?, ?, ?, ?, ?, ?)', [d.id, d.siteCode, d.date, d.start, d.end, d.skill, d.headcount]);
    return [await shiftChange(conn, d.id)];
  },

  async 'assignment.add'(conn, raw, ctx) {
    requireRole(ctx, SCHEDULER);
    const d = assignSchema.parse(raw);
    const [s] = await conn.query('SELECT * FROM shifts WHERE id = ?', [d.shiftId]);
    if (!s) throw new NotFoundError('Shift');
    await lockSite(conn, s.site_code, ctx);
    invariant(!(await isPublished(conn, s.site_code, s.shift_date)), 'The week is published; use a shift swap');
    const [{ n }] = await conn.query('SELECT COUNT(*) AS n FROM assignments WHERE shift_id = ?', [d.shiftId]);
    invariant(Number(n) < Number(s.headcount), 'Shift is fully staffed');
    await assertCanWork(conn, d.workerCode, toShift(s), s.site_code);
    await conn.query('INSERT INTO assignments (shift_id, worker_code, assigned_by) VALUES (?, ?, ?)', [d.shiftId, d.workerCode, ctx.actorId]);
    return [await shiftChange(conn, d.shiftId)];
  },

  async 'assignment.remove'(conn, raw, ctx) {
    requireRole(ctx, SCHEDULER);
    const d = assignSchema.parse(raw);
    const [s] = await conn.query('SELECT * FROM shifts WHERE id = ?', [d.shiftId]);
    if (!s) throw new NotFoundError('Shift');
    await lockSite(conn, s.site_code, ctx);
    invariant(!(await isPublished(conn, s.site_code, s.shift_date)), 'The week is published; use a shift swap');
    await conn.query('DELETE FROM assignments WHERE shift_id = ? AND worker_code = ?', [d.shiftId, d.workerCode]);
    return [await shiftChange(conn, d.shiftId)];
  },

  /** Leave cannot be booked on a day the worker is already rostered in a published week. */
  async 'leave.record'(conn, raw, ctx) {
    requireRole(ctx, SUPERVISOR, SCHEDULER);
    const d = leaveSchema.parse(raw);
    await lockSite(conn, d.siteCode, ctx);
    const rostered = (await shiftsOf(conn, d.workerCode)).filter((s) => s.date === d.date);
    if (rostered.length) invariant(d.type === 'SICK' || !(await isPublished(conn, d.siteCode, d.date)), `${d.workerCode} is rostered on ${d.date} in a published week; arrange a swap first`);
    await conn.query('INSERT INTO leave_days (worker_code, leave_date, leave_type, recorded_by) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE leave_type = VALUES(leave_type)', [d.workerCode, d.date, d.type, ctx.actorId]);
    const id = `${d.workerCode}:${d.date}`;
    return [{ entity: 'leave', id, scope: d.siteCode, data: { id, workerCode: d.workerCode, date: d.date, type: d.type, conflicts: rostered.map((s) => s.id) } }];
  },

  /** Publishing requires every shift of the week to be fully staffed. */
  async 'week.publish'(conn, raw, ctx) {
    requireRole(ctx, SCHEDULER);
    const d = publishSchema.parse(raw);
    await lockSite(conn, d.siteCode, ctx);
    invariant(weekOf(d.weekStart) === d.weekStart, 'Weeks start on Monday');
    const gaps = await conn.query(
      `SELECT s.shift_date, s.start_time, s.skill, s.headcount - COUNT(a.worker_code) AS missing
       FROM shifts s LEFT JOIN assignments a ON a.shift_id = s.id
       WHERE s.site_code = ? AND s.shift_date BETWEEN ? AND DATE_ADD(?, INTERVAL 6 DAY)
       GROUP BY s.id, s.shift_date, s.start_time, s.skill, s.headcount HAVING missing > 0`,
      [d.siteCode, d.weekStart, d.weekStart],
    );
    invariant(gaps.length === 0, `Understaffed shifts: ${gaps.map((g: Record<string, unknown>) => `${g.shift_date} ${g.start_time} ${g.skill} (−${g.missing})`).join(', ')}`);
    await conn.query('INSERT IGNORE INTO published_weeks (site_code, week_start, published_by) VALUES (?, ?, ?)', [d.siteCode, d.weekStart, ctx.actorId]);
    const id = `${d.siteCode}:${d.weekStart}`;
    return [{ entity: 'publishedWeek', id, scope: d.siteCode, data: { id, siteCode: d.siteCode, weekStart: d.weekStart, publishedBy: ctx.actorId } }];
  },

  /** Worker offers their published shift to a colleague; colleague accepts; supervisor approves. */
  async 'swap.request'(conn, raw, ctx) {
    requireRole(ctx, WORKER);
    const d = swapSchema.parse(raw);
    const [s] = await conn.query('SELECT * FROM shifts WHERE id = ?', [d.shiftId]);
    if (!s) throw new NotFoundError('Shift');
    await lockSite(conn, s.site_code, ctx);
    const [mine] = await conn.query('SELECT worker_code FROM assignments WHERE shift_id = ? AND worker_code = ?', [d.shiftId, ctx.actorId]);
    invariant(mine, 'You can only offer your own shifts');
    invariant(d.toWorker !== ctx.actorId, 'Choose a colleague');
    await conn.query('INSERT INTO swaps (id, site_code, shift_id, from_worker, to_worker) VALUES (?, ?, ?, ?, ?)', [d.id, s.site_code, d.shiftId, ctx.actorId, d.toWorker]);
    return [{ entity: 'swap', id: d.id, scope: s.site_code, data: { id: d.id, siteCode: s.site_code, shiftId: d.shiftId, fromWorker: ctx.actorId, toWorker: d.toWorker, status: 'REQUESTED', decidedBy: null } }];
  },

  async 'swap.accept'(conn, raw, ctx) {
    requireRole(ctx, WORKER);
    const { id } = swapIdSchema.parse(raw);
    const [sw] = await conn.query('SELECT * FROM swaps WHERE id = ? FOR UPDATE', [id]);
    if (!sw) throw new NotFoundError('Swap');
    await lockSite(conn, sw.site_code, ctx);
    invariant(sw.to_worker === ctx.actorId, 'This swap was offered to someone else');
    invariant(sw.status === 'REQUESTED', `Swap is ${sw.status}`);
    const [s] = await conn.query('SELECT * FROM shifts WHERE id = ?', [sw.shift_id]);
    await assertCanWork(conn, sw.to_worker, toShift(s), sw.site_code);
    await conn.query("UPDATE swaps SET status = 'ACCEPTED' WHERE id = ?", [id]);
    return [{ entity: 'swap', id, scope: sw.site_code, data: { id, siteCode: sw.site_code, shiftId: sw.shift_id, fromWorker: sw.from_worker, toWorker: sw.to_worker, status: 'ACCEPTED', decidedBy: null } }];
  },

  async 'swap.decide'(conn, raw, ctx) {
    requireRole(ctx, SUPERVISOR);
    const d = swapDecideSchema.parse(raw);
    const [sw] = await conn.query('SELECT * FROM swaps WHERE id = ? FOR UPDATE', [d.id]);
    if (!sw) throw new NotFoundError('Swap');
    await lockSite(conn, sw.site_code, ctx);
    invariant(sw.status === 'ACCEPTED', 'Only accepted swaps can be decided');
    const changes: Change[] = [];
    if (d.decision === 'APPROVE') {
      const [s] = await conn.query('SELECT * FROM shifts WHERE id = ?', [sw.shift_id]);
      // Re-validate: the colleague's roster may have changed since acceptance.
      await assertCanWork(conn, sw.to_worker, toShift(s), sw.site_code);
      await conn.query('UPDATE assignments SET worker_code = ?, assigned_by = ? WHERE shift_id = ? AND worker_code = ?', [sw.to_worker, ctx.actorId, sw.shift_id, sw.from_worker]);
      changes.push(await shiftChange(conn, sw.shift_id));
    }
    await conn.query('UPDATE swaps SET status = ?, decided_by = ? WHERE id = ?', [d.decision === 'APPROVE' ? 'APPROVED' : 'DECLINED', ctx.actorId, d.id]);
    changes.push({ entity: 'swap', id: d.id, scope: sw.site_code, data: { id: d.id, siteCode: sw.site_code, shiftId: sw.shift_id, fromWorker: sw.from_worker, toWorker: sw.to_worker, status: d.decision === 'APPROVE' ? 'APPROVED' : 'DECLINED', decidedBy: ctx.actorId } });
    return changes;
  },
};
