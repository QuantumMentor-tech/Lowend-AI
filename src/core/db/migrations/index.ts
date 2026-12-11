import type { Migration } from '../migrate';
import { migration001 } from './001-initial';
import { migration002 } from './002-job-engine';
import { migration003 } from './003-cost-ledger';
import { migration004 } from './004-narration';
import { migration005 } from './005-visuals';
import { migration006 } from './006-characters';
import { migration007 } from './007-render';
import { migration008 } from './008-visual-warnings';
import { migration009 } from './009-look';
import { migration010 } from './010-scene-edit';
import { migration011 } from './011-seasons';
import { migration012 } from './012-formats';
import { migration013 } from './013-model-queue';
import { migration014 } from './014-build-history';
import { migration015 } from './015-studio';
import { migration016 } from './016-provider-models';
import { migration017 } from './017-libraries';
import { migration018 } from './018-screening';
import { migration019 } from './019-eval';

export const MIGRATIONS: readonly Migration[] = [
  migration001,
  migration002,
  migration003,
  migration004,
  migration005,
  migration006,
  migration007,
  migration008,
  migration009,
  migration010,
  migration011,
  migration012,
  migration013,
  migration014,
  migration015,
  migration016,
  migration017,
  migration018,
  migration019,
];
