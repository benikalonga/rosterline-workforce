import { z } from 'zod';
import { applyBps } from './money';
import { codeSchema, idSchema, isoDateSchema } from './sync';

/** Rostering rules and premium-pay costing. Times are site-local "HH:MM"; a shift ending at or before its start crosses midnight. */
export interface Shift { id: string; date: string; start: string; end: string; skill: string }
export interface Worker { code: string; skills: string[]; contractMinutesPerWeek: number; maxMinutesPerWeek: number; hourlyRate: number }

export interface Rules {
  minRestMinutes: number;
  maxConsecutiveDays: number;
}
export const DEFAULT_RULES: Rules = { minRestMinutes: 11 * 60, maxConsecutiveDays: 6 };

const toMin = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const dayMs = (d: string) => Date.parse(d + 'T00:00:00Z');

/** Absolute [start, end) in minutes since epoch (UTC arithmetic on local wall-clock times). */
export function interval(s: Pick<Shift, 'date' | 'start' | 'end'>): [number, number] {
  const base = dayMs(s.date) / 60_000;
  const a = base + toMin(s.start);
  let b = base + toMin(s.end);
  if (b <= a) b += 24 * 60;
  return [a, b];
}

export function durationMinutes(s: Pick<Shift, 'date' | 'start' | 'end'>): number {
  const [a, b] = interval(s);
  return b - a;
}

/** Monday of the ISO week of a date. */
export function weekOf(date: string): string {
  const d = new Date(date + 'T00:00:00Z');
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Check whether a worker can take a shift given their other assignments and leave.
 * Returns human-readable violations (empty = allowed).
 */
export function violations(worker: Worker, shift: Shift, assigned: Shift[], leaveDates: string[], rules: Rules = DEFAULT_RULES): string[] {
  const out: string[] = [];
  const others = assigned.filter((s) => s.id !== shift.id);
  if (!worker.skills.includes(shift.skill)) out.push(`${worker.code} lacks skill ${shift.skill}`);
  if (leaveDates.includes(shift.date)) out.push(`${worker.code} is on leave on ${shift.date}`);
  const [a, b] = interval(shift);
  for (const o of others) {
    const [c, d] = interval(o);
    if (a < d && c < b) out.push(`Overlaps shift on ${o.date} ${o.start}-${o.end}`);
    else if ((c >= b && c - b < rules.minRestMinutes) || (a >= d && a - d < rules.minRestMinutes)) out.push(`Less than ${rules.minRestMinutes / 60} h rest around the ${o.date} ${o.start}-${o.end} shift`);
  }
  const week = weekOf(shift.date);
  const weekMinutes = [...others, shift].filter((s) => weekOf(s.date) === week).reduce((x, s) => x + durationMinutes(s), 0);
  if (weekMinutes > worker.maxMinutesPerWeek) out.push(`${weekMinutes / 60} h in the week of ${week} exceeds the ${worker.maxMinutesPerWeek / 60} h maximum`);
  const days = new Set([...others, shift].map((s) => s.date));
  let run = 0;
  for (let i = -rules.maxConsecutiveDays; i <= rules.maxConsecutiveDays; i++) {
    const day = new Date(dayMs(shift.date) + i * 86_400_000).toISOString().slice(0, 10);
    run = days.has(day) ? run + 1 : 0;
    if (run > rules.maxConsecutiveDays) {
      out.push(`More than ${rules.maxConsecutiveDays} consecutive working days`);
      break;
    }
  }
  return out;
}

/** Minutes of a shift falling in the night window 22:00-06:00. */
export function nightMinutes(s: Pick<Shift, 'date' | 'start' | 'end'>): number {
  const [a, b] = interval(s);
  let n = 0;
  for (let t = a; t < b; t++) {
    const m = ((t % 1440) + 1440) % 1440;
    if (m >= 22 * 60 || m < 6 * 60) n++;
  }
  return n;
}

/** Minutes of a shift falling on a given calendar date (for Sunday / holiday premiums). */
export function minutesOnDate(s: Pick<Shift, 'date' | 'start' | 'end'>, date: string): number {
  const [a, b] = interval(s);
  const d0 = dayMs(date) / 60_000;
  return Math.max(0, Math.min(b, d0 + 1440) - Math.max(a, d0));
}

export interface PayPolicy { nightBps: number; sundayBps: number; holidayBps: number; overtimeBps: number }
export const DEFAULT_PAY: PayPolicy = { nightBps: 2_500, sundayBps: 5_000, holidayBps: 10_000, overtimeBps: 5_000 };

/**
 * Weekly cost of a worker's shifts: base pay, the single highest calendar premium per minute
 * (holiday > Sunday), night premium on top, and overtime above contract minutes for the week.
 */
export function weeklyCost(worker: Worker, shifts: Shift[], holidays: string[], pay: PayPolicy = DEFAULT_PAY): { minutes: number; base: number; premiums: number; overtime: number; total: number } {
  const perMinute = (amount: number) => Math.round((amount * worker.hourlyRate) / 60);
  let minutes = 0;
  let premiums = 0;
  for (const s of shifts) {
    const dur = durationMinutes(s);
    minutes += dur;
    const [a] = interval(s);
    const days = [new Date(a * 60_000).toISOString().slice(0, 10), new Date((a + 1440) * 60_000).toISOString().slice(0, 10)];
    for (const d of days) {
      const m = minutesOnDate(s, d);
      if (!m) continue;
      const bps = holidays.includes(d) ? pay.holidayBps : new Date(d + 'T00:00:00Z').getUTCDay() === 0 ? pay.sundayBps : 0;
      premiums += applyBps(perMinute(m), bps);
    }
    premiums += applyBps(perMinute(nightMinutes(s)), pay.nightBps);
  }
  const base = perMinute(minutes);
  const overtime = applyBps(perMinute(Math.max(0, minutes - worker.contractMinutesPerWeek)), pay.overtimeBps);
  return { minutes, base, premiums, overtime, total: base + premiums + overtime };
}

export const shiftSchema = z.object({
  id: idSchema,
  siteCode: codeSchema,
  date: isoDateSchema,
  start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  skill: codeSchema,
  headcount: z.number().int().min(1).max(50),
});
