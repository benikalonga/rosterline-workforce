import { Card, Empty, PendingTag } from '../components/ui';
import { useRoster } from '../hooks/useRoster';
import { syncManager } from '../sync/manager';

export function Swaps() {
  const { data, hasRole } = useRoster();
  if (!data) return null;
  const list = [...data.swaps].reverse();
  return (
    <Card title="Shift swaps">
      {list.length === 0 && <Empty>No swaps.</Empty>}
      <ul className="list">
        {list.map((sw) => {
          const s = data.shifts.find((x) => x.id === sw.shiftId);
          return (
            <li key={sw.id}>
              <div>
                <strong>{sw.fromWorker} → {sw.toWorker}</strong> <span className={`tag ${sw.status === 'APPROVED' ? 'tag-ok' : sw.status === 'DECLINED' ? 'tag-danger' : 'tag-warn'}`}>{sw.status}</span> <PendingTag pending={sw._pending} />
                <p className="muted">{s?.date} {s?.start}–{s?.end} · {s?.skill}</p>
              </div>
              {sw.status === 'ACCEPTED' && hasRole('SUPERVISOR') && (
                <div className="row">
                  <button className="primary" onClick={() => void syncManager.enqueue('swap', 'decide', { id: sw.id, decision: 'APPROVE' })}>Approve</button>
                  <button className="danger" onClick={() => void syncManager.enqueue('swap', 'decide', { id: sw.id, decision: 'DECLINE' })}>Decline</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
