import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { formatMinor, weekOf } from '@rosterline/shared';
import { db } from '../db/local';
import { useScope } from './useScope';

export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

export function useRoster() {
  const scope = useScope();
  const [week, setWeek] = useState(weekOf(new Date().toISOString().slice(0, 10)));
  const data = useLiveQuery(async () => {
    const site = await db.sites.get(scope.code);
    const workers = await db.workers.where('siteCode').equals(scope.code).sortBy('code');
    const shifts = (await db.shifts.where('siteCode').equals(scope.code).toArray()).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
    const leave = await db.leave.toArray();
    const published = !!(await db.weeks.get(`${scope.code}:${week}`));
    const swaps = await db.swaps.where('siteCode').equals(scope.code).toArray();
    return { site, workers, shifts, leave, published, swaps };
  }, [scope.code, week]);
  const fmt = (n: number) => formatMinor(n, data?.site?.currency ?? 'USD');
  return { ...scope, week, setWeek, data, fmt };
}
