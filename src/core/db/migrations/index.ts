import type { Migration } from '../migrate';
import { migration001 } from './001-initial';
import { migration002 } from './002-job-engine';
import { migration003 } from './003-cost-ledger';
import { migration004 } from './004-narration';
import { migration005 } from './005-visuals';

export const MIGRATIONS: readonly Migration[] = [migration001, migration002, migration003, migration004, migration005];
