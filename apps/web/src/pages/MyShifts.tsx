import { weeklyCost, weekOf } from '@rosterline/shared';
import { Card, Empty, PendingTag } from '../components/ui';
import { db } from '../db/local';
import { useRoster } from '../hooks/useRoster';
import { syncManager } from '../sync/manager';

export function MyShifts() {
  const { code, data, actorId, fmt } = useRoster();
  if (!data) return null;
  const me = data.workers.find((w) => w.code === actorId);
  const mine = data.shifts.filter((s) => s.workers.includes(actorId));
  const offeredToMe = data.swaps.filter((s) => s.toWorker === actorId && s.status === 'REQUESTED');
  const offer = (shiftId: string) => {
    const to = prompt('Offer this shift to (worker code)')?.toUpperCase();
    if (to) void syncManager.enqueue('swap', 'request', { id: crypto.randomUUID(), shiftId, toWorker: to });
  };
  const accept = async (id: string) => {
    await db.swaps.update(id, { status: 'ACCEPTED', _pending: 1 });
    await syncManager.enqueue('swap', 'accept', { id });
  };
  if (!me) return <Card><Empty>Set your operator code to your WORKER_ code in Settings.</Empty></Card>;
  const weeks = [...new Set(mine.map((s) => weekOf(s.date)))].sort();
  return (
    <>
      {offeredToMe.length > 0 && (
        <Card title="Shifts offered to you">
          <ul className="list">
            {offeredToMe.map((sw) => {
              const s = data.shifts.find((x) => x.id === sw.shiftId);
              return <li key={sw.id}><span>{s?.date} {s?.start}–{s?.end} from {sw.fromWorker}</span><button className="primary" onClick={() => void accept(sw.id)}>Accept</button></li>;
            })}
          </ul>
        </Card>
      )}
      {weeks.length === 0 && <Card><Empty>No shifts rostered.</Empty></Card>}
      {weeks.map((w) => {
        const list = mine.filter((s) => weekOf(s.date) === w);
        const c = weeklyCost(me, list, data.site?.holidays ?? []);
        return (
          <Card key={w} title={`Week of ${w} · ${(c.minutes / 60).toFixed(1)} h · ${fmt(c.total)}`}>
            <ul className="list">
              {list.map((s) => (
                <li key={s.id}>
                  <span>{s.date} {s.start}–{s.end} · {s.skill} <PendingTag pending={s._pending} /></span>
                  <button onClick={() => offer(s.id)}>Offer swap</button>
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
      <p className="muted">Site {code}. Swaps need your colleague's acceptance and a supervisor's approval; labour rules are re-checked at each step.</p>
    </>
  );
}
