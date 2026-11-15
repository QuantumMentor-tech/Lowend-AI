import { beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { openDatabase, type Db } from '../../src/core/db/sqlite';
import { CostLedger } from '../../src/core/costs/ledger';

function makeLedger(): CostLedger {
  const db: Db = openDatabase(':memory:');
  migrate(db, MIGRATIONS);
  return new CostLedger(db);
}

const base = {
  projectId: 'p1',
  action: 'script-writer',
  kind: 'llm' as const,
  provider: 'openrouter',
  model: 'model',
  estimated: 0.002,
  actual: 0.0015,
  currency: 'USD',
  units: 420,
  unit: 'tokens',
  status: 'ok' as const,
  errorCode: null,
};

describe('CostLedger', () => {
  let ledger: CostLedger;
  beforeEach(() => {
    ledger = makeLedger();
  });

  it('records estimated and actual cost per call', () => {
    const entry = ledger.record({ ...base, createdAt: 1000 });
    expect(entry.id).toBeTruthy();
    expect(entry).toMatchObject({ estimated: 0.002, actual: 0.0015, projectId: 'p1', status: 'ok' });

    const rows = ledger.list();
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe('script-writer');
    expect(rows[0].createdAt).toBe(1000);
  });

  it('records failed attempts with the error code and no actual cost', () => {
    ledger.record({ ...base, status: 'failed', actual: 0, errorCode: 'rate_limit', action: 'hook-doctor' });
    const rows = ledger.list();
    expect(rows[0]).toMatchObject({ status: 'failed', actual: 0, errorCode: 'rate_limit' });
  });

  it('totals every call and can filter by project', () => {
    ledger.record({ ...base, createdAt: 1 });
    ledger.record({ ...base, actual: 0.0005, createdAt: 2 });
    ledger.record({ ...base, projectId: 'p2', actual: 1, createdAt: 3 });

    const all = ledger.totals();
    expect(all.calls).toBe(3);
    expect(all.estimated).toBeCloseTo(0.006, 6);
    expect(all.actual).toBeCloseTo(1.002, 6);

    const p1 = ledger.totals('p1');
    expect(p1.calls).toBe(2);
    expect(p1.actual).toBeCloseTo(0.002, 6);
  });

  it('lists newest first and respects the limit', () => {
    ledger.record({ ...base, createdAt: 1 });
    ledger.record({ ...base, createdAt: 2 });
    ledger.record({ ...base, createdAt: 3 });
    const rows = ledger.list(2);
    expect(rows.map((r) => r.createdAt)).toEqual([3, 2]);
  });
});
