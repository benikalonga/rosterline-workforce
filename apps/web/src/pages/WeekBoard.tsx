import { useState } from 'react';
import { violations, weeklyCost, weekOf } from '@rosterline/shared';
import { Card, Empty, Field, PendingTag, Stat } from '../components/ui';
import { db, type ShiftRow } from '../db/local';
import { addDays, useRoster } from '../hooks/useRoster';
import { syncManager } from '../sync/manager';

export function WeekBoard() {
  const { code, week, setWeek, data, fmt, hasRole } = useRoster();
  const [f, setF] = useState({ date: week, start: '06:00', end: '14:00', skill: 'PICKER', headcount: 2 });
  const [pick, setPick] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  if (!data) return null;
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const shifts = data.shifts.filter((s) => weekOf(s.date) === week);
  const assignedTo = (w: string) => data.shifts.filter((s) => s.workers.includes(w));
  const leaveOf = (w: string) => data.leave.filter((l) => l.workerCode === w).map((l) => l.date);
  const cost = data.workers.reduce((a, w) => a + weeklyCost(w, assignedTo(w.code).filter((s) => weekOf(s.date) === week), data.site?.holidays ?? []).total, 0);
  const open = shifts.reduce((a, s) => a + Math.max(0, s.headcount - s.workers.length), 0);
  const scheduler = hasRole('SCHEDULER') && !data.published;

  const create = async () => {
    const id = crypto.randomUUID();
    const payload = { id, siteCode: code, ...f };
    await db.transaction('rw', db.shifts, db.outbox, async () => {
      await db.shifts.add({ ...payload, workers: [], _pending: 1 });
      await syncManager.enqueue('shift', 'create', payload, { table: 'shifts', id });
    });
  };
  const assign = async (s: ShiftRow) => {
    setMsg('');
    const w = data.workers.find((x) => x.code === pick[s.id]);
    if (!w) return;
    const v = violations(w, s, assignedTo(w.code), leaveOf(w.code));
    if (v.length) return setMsg(`${w.code}: ${v.join('; ')}`);
    await db.shifts.update(s.id, { workers: [...s.workers, w.code], _pending: 1 });
    await syncManager.enqueue('assignment', 'add', { shiftId: s.id, workerCode: w.code });
  };
  const unassign = async (s: ShiftRow, w: string) => {
    await db.shifts.update(s.id, { workers: s.workers.filter((x) => x !== w), _pending: 1 });
    await syncManager.enqueue('assignment', 'remove', { shiftId: s.id, workerCode: w });
  };

  return (
    <>
      <Card title={`Week of ${week}`} actions={<div className="row"><button onClick={() => setWeek(addDays(week, -7))}>‹</button><button onClick={() => setWeek(addDays(week, 7))}>›</button></div>}>
        <div className="grid">
          <Stat label="Shifts" value={shifts.length} />
          <Stat label="Open positions" value={open} tone={open ? 'warn' : 'ok'} />
          <Stat label="Estimated labour cost" value={fmt(cost)} />
          <Stat label="Status" value={data.published ? 'Published' : 'Draft'} tone={data.published ? 'ok' : 'warn'} />
        </div>
        {hasRole('SCHEDULER') && !data.published && <button className="primary" disabled={open > 0 || !shifts.length} onClick={() => void syncManager.enqueue('week', 'publish', { siteCode: code, weekStart: week })}>Publish week</button>}
        {msg && <p className="error">{msg}</p>}
      </Card>
      {scheduler && (
        <Card title="Add shift">
          <div className="grid">
            <Field label="Date"><select value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })}>{days.map((d) => <option key={d}>{d}</option>)}</select></Field>
            <Field label="Start"><input type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
            <Field label="End"><input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
            <Field label="Skill"><select value={f.skill} onChange={(e) => setF({ ...f, skill: e.target.value })}>{['PICKER', 'FORKLIFT', 'TEAM_LEAD', 'SECURITY'].map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Headcount"><input type="number" min={1} value={f.headcount} onChange={(e) => setF({ ...f, headcount: Number(e.target.value) })} /></Field>
          </div>
          <button onClick={() => void create()}>Add</button>
        </Card>
      )}
      {days.map((d) => {
        const list = shifts.filter((s) => s.date === d);
        return (
          <Card key={d} title={`${new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })} ${d}${data.site?.holidays.includes(d) ? ' · holiday' : ''}`}>
            {list.length === 0 && <Empty>No shifts.</Empty>}
            <ul className="list">
              {list.map((s) => (
                <li key={s.id} style={{ display: 'block' }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <strong>{s.start}–{s.end} · {s.skill}</strong>
                    <span className={`tag ${s.workers.length >= s.headcount ? 'tag-ok' : 'tag-warn'}`}>{s.workers.length}/{s.headcount}</span>
                  </div>
                  <div className="row">
                    {s.workers.map((w) => <span key={w} className="tag">{w}{scheduler && <button style={{ minHeight: 20, padding: '0 0.3rem', marginLeft: 4 }} onClick={() => void unassign(s, w)}>×</button>}</span>)}
                    <PendingTag pending={s._pending} />
                  </div>
                  {scheduler && s.workers.length < s.headcount && (
                    <div className="row">
                      <select value={pick[s.id] ?? ''} onChange={(e) => setPick({ ...pick, [s.id]: e.target.value })} style={{ width: 'auto' }}>
                        <option value="">Assign…</option>
                        {data.workers.filter((w) => !s.workers.includes(w.code)).map((w) => {
                          const v = violations(w, s, assignedTo(w.code), leaveOf(w.code));
                          return <option key={w.code} value={w.code} disabled={v.length > 0}>{w.code}{v.length ? ` ✗ ${v[0]}` : ''}</option>;
                        })}
                      </select>
                      <button onClick={() => void assign(s)} disabled={!pick[s.id]}>Assign</button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </>
  );
}
