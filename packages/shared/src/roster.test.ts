import { describe, expect, it } from 'vitest';
import { durationMinutes, minutesOnDate, nightMinutes, violations, weekOf, weeklyCost, type Shift, type Worker } from './roster';

const w: Worker = { code: 'WORKER_001', skills: ['FORKLIFT', 'PICKER'], contractMinutesPerWeek: 40 * 60, maxMinutesPerWeek: 48 * 60, hourlyRate: 1_200 };
const s = (id: string, date: string, start: string, end: string, skill = 'PICKER'): Shift => ({ id, date, start, end, skill });

describe('time maths', () => {
  it('handles shifts crossing midnight', () => {
    expect(durationMinutes(s('a', '2026-12-05', '22:00', '06:00'))).toBe(480);
    expect(nightMinutes(s('a', '2026-12-05', '20:00', '04:00'))).toBe(360);
    expect(minutesOnDate(s('a', '2026-12-05', '22:00', '06:00'), '2026-12-06')).toBe(360);
    expect(weekOf('2026-12-06')).toBe('2026-11-30');
  });
});

describe('violations', () => {
  it('checks skill, leave, overlap and rest', () => {
    const night = s('n', '2026-12-01', '22:00', '06:00');
    expect(violations(w, s('x', '2026-12-02', '05:00', '09:00'), [night], [])).toEqual(['Overlaps shift on 2026-12-01 22:00-06:00']);
    expect(violations(w, s('x', '2026-12-02', '14:00', '22:00'), [night], [])[0]).toMatch(/rest/);
    expect(violations(w, s('x', '2026-12-02', '17:00', '23:00'), [night], [])).toEqual([]);
    expect(violations(w, s('x', '2026-12-03', '08:00', '16:00', 'WELDER'), [], ['2026-12-03'])).toEqual(['WORKER_001 lacks skill WELDER', 'WORKER_001 is on leave on 2026-12-03']);
  });
  it('caps weekly hours and consecutive days', () => {
    const week = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d, i) => s(`w${i}`, d, '08:00', '18:00'));
    expect(violations(w, s('x', '2026-12-05', '08:00', '12:00'), week, []).join()).toMatch(/54 h .* exceeds the 48 h/);
    const six = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map((d, i) => s(`d${i}`, d, '09:00', '13:00'));
    expect(violations(w, s('x', '2026-12-06', '09:00', '13:00'), six, []).join()).toMatch(/consecutive/);
  });
});

describe('weeklyCost', () => {
  it('adds night, Sunday/holiday and overtime premiums', () => {
    // Saturday 22:00 → Sunday 06:00: 8 h base 96.00; Sunday part 6 h × 50 % = 36.00; night 8 h × 25 % = 24.00
    const c = weeklyCost(w, [s('a', '2026-12-05', '22:00', '06:00')], []);
    expect(c).toEqual({ minutes: 480, base: 9_600, premiums: 3_600 + 2_400, overtime: 0, total: 15_600 });
    const holiday = weeklyCost(w, [s('b', '2026-12-08', '08:00', '12:00')], ['2026-12-08']);
    expect(holiday.premiums).toBe(4_800);
    const long = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d, i) => s(`l${i}`, d, '08:00', '17:00'));
    expect(weeklyCost(w, long, []).overtime).toBe(Math.round((5 * 60 * 1_200) / 60 / 2));
  });
});
