import type { Table } from 'dexie';
import type { Shift, Worker } from '@rosterline/shared';
import { BASE_STORES, BaseDb, type Pending } from './base';

export interface Site { id: string; code: string; name: string; currency: 'USD' | 'CDF' | 'EUR' | 'XAF'; holidays: string[] }
export interface WorkerRow extends Worker { id: string; siteCode: string; active: boolean }
export interface ShiftRow extends Shift, Pending { siteCode: string; headcount: number; workers: string[] }
export interface Leave extends Pending { id: string; workerCode: string; date: string; type: string; conflicts?: string[] }
export interface PublishedWeek { id: string; siteCode: string; weekStart: string; publishedBy: string }
export interface Swap extends Pending { id: string; siteCode: string; shiftId: string; fromWorker: string; toWorker: string; status: 'REQUESTED' | 'ACCEPTED' | 'APPROVED' | 'DECLINED'; decidedBy: string | null }

class RosterDb extends BaseDb {
  declare sites: Table<Site, string>;
  declare workers: Table<WorkerRow, string>;
  declare shifts: Table<ShiftRow, string>;
  declare leave: Table<Leave, string>;
  declare weeks: Table<PublishedWeek, string>;
  declare swaps: Table<Swap, string>;

  constructor() {
    super('rosterline');
    this.version(1).stores({ ...BASE_STORES, sites: 'id', workers: 'id, siteCode', shifts: 'id, siteCode, date', leave: 'id, workerCode, date', weeks: 'id, siteCode', swaps: 'id, siteCode, status' });
  }
}

export const db = new RosterDb();

export const ENTITY_TABLES: Record<string, string> = { site: 'sites', worker: 'workers', shift: 'shifts', leave: 'leave', publishedWeek: 'weeks', swap: 'swaps' };
