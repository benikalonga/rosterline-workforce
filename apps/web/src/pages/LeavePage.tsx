import { useState } from 'react';
import { Card, Field, PendingTag } from '../components/ui';
import { db } from '../db/local';
import { useRoster } from '../hooks/useRoster';
import { syncManager } from '../sync/manager';

export function LeavePage() {
  const { code, data, hasRole } = useRoster();
  const [f, setF] = useState({ workerCode: '', date: new Date().toISOString().slice(0, 10), type: 'ANNUAL' });
  if (!data) return null;
  const save = async () => {
    const workerCode = f.workerCode || data.workers[0]?.code || '';
    const payload = { siteCode: code, workerCode, date: f.date, type: f.type };
    await db.leave.put({ id: `${workerCode}:${f.date}`, workerCode, date: f.date, type: f.type, _pending: 1 });
    await syncManager.enqueue('leave', 'record', payload);
  };
  return (
    <>
      {hasRole('SUPERVISOR', 'SCHEDULER') && (
        <Card title="Record leave">
          <div className="grid">
            <Field label="Worker"><select value={f.workerCode} onChange={(e) => setF({ ...f, workerCode: e.target.value })}>{data.workers.map((w) => <option key={w.code}>{w.code}</option>)}</select></Field>
            <Field label="Date"><input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
            <Field label="Type"><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{['ANNUAL', 'SICK', 'TRAINING', 'OTHER'].map((t) => <option key={t}>{t}</option>)}</select></Field>
          </div>
          <button onClick={() => void save()}>Save</button>
          <p className="muted">Leave on a day already rostered in a published week requires a swap first (sickness excepted).</p>
        </Card>
      )}
      <Card title="Upcoming leave">
        <ul className="list">
          {data.leave.filter((l) => l.date >= new Date().toISOString().slice(0, 10)).sort((a, b) => a.date.localeCompare(b.date)).map((l) => (
            <li key={l.id}><span>{l.date} · {l.workerCode} <PendingTag pending={l._pending} /></span><span className="tag">{l.type}</span></li>
          ))}
        </ul>
      </Card>
    </>
  );
}
