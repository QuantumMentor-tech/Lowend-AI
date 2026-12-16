// Pre-flight checklist. Pure and side-effect free: main gathers the facts
// (keys, tags, disk, catalog prices) and this decides what blocks a build.
import { parseScript } from '../script';
import type { BuildCheck, BuildEstimate, BuildPreflight } from '../../shared/build';
import { formatTimeRange, formatUsdRange } from './estimate';

export interface BuildPreflightInput {
  /** Script text as written on the Create tab. */
  script: string;
  /** Scenes on the storyboard that the build will actually cover. */
  sceneCount: number;
  /** Scenes that already have a picture on disk. */
  picturesReady: number;
  /** The picture plan may fill missing pictures during the build. */
  autoFill: boolean;
  voice: { ready: boolean; detail: string };
  pictureSource: 'auto' | 'stock' | 'ai';
  stockReady: boolean;
  aiImagesReady: boolean;
  /** Free bytes on the output volume, or null when it could not be read. */
  freeDiskBytes: number | null;
  /** Bytes the build is expected to write. */
  requiredDiskBytes: number;
  estimate: BuildEstimate;
  /** True when local video would be too slow for this machine. */
  weakForLocalVideo: boolean;
  /** The build would like to use local video models. */
  wantsLocalVideo: boolean;
}

const GB = 1024 * 1024 * 1024;

function check(
  id: BuildCheck['id'],
  label: string,
  detail: string,
  status: BuildCheck['status'],
  fix: BuildCheck['fix'] = null,
): BuildCheck {
  return { id, label, detail, status, fix };
}

export function buildPreflight(input: BuildPreflightInput): BuildPreflight {
  const checks: BuildCheck[] = [];
  const warnings: string[] = [];
  const parsedScenes = parseScript(input.script).scenes.length;
  const scenes = Math.max(input.sceneCount, parsedScenes);

  // Script: the storyboard is what a build consumes, so no scenes is blocking.
  checks.push(
    scenes > 0
      ? check('script', 'Script', `${scenes} scene${scenes === 1 ? '' : 's'} ready`, 'pass')
      : check('script', 'Script', 'Write a script with at least one scene', 'fail', 'script'),
  );

  checks.push(
    input.voice.ready
      ? check('voice', 'Voice engine', input.voice.detail, 'pass')
      : check('voice', 'Voice engine', 'Choose or install a voice engine', 'fail', 'voice'),
  );

  const missingPictures = Math.max(0, input.sceneCount - input.picturesReady);
  if (input.sceneCount === 0) {
    checks.push(check('pictures', 'Pictures', 'Add scenes first', 'warn'));
  } else if (missingPictures === 0) {
    checks.push(check('pictures', 'Pictures', `All ${input.sceneCount} scenes have a picture`, 'pass'));
  } else if (input.autoFill) {
    checks.push(
      check('pictures', 'Pictures', `${missingPictures} missing — will be filled during the build`, 'warn', 'visuals'),
    );
    warnings.push(`${missingPictures} picture${missingPictures === 1 ? '' : 's'} will be generated during the build.`);
  } else {
    checks.push(
      check('pictures', 'Pictures', `${missingPictures} scene${missingPictures === 1 ? '' : 's'} have no picture`, 'fail', 'visuals'),
    );
  }

  // Sources: the chosen picture path must be runnable right now.
  if (input.sceneCount > 0 && missingPictures === 0) {
    checks.push(check('sources', 'Models & keys', 'Storyboard pictures ready', 'pass'));
  } else if (input.pictureSource === 'stock') {
    checks.push(
      input.stockReady
        ? check('sources', 'Models & keys', 'Stock pictures ready', 'pass')
        : check('sources', 'Models & keys', 'Stock pictures need an account or key', 'fail', 'models'),
    );
  } else if (input.pictureSource === 'ai') {
    checks.push(
      input.aiImagesReady
        ? check('sources', 'Models & keys', 'Image model ready', 'pass')
        : check('sources', 'Models & keys', 'No image model or API key configured', 'fail', 'models'),
    );
  } else if (input.stockReady || input.aiImagesReady) {
    checks.push(check('sources', 'Models & keys', 'Picture source ready', 'pass'));
  } else {
    checks.push(check('sources', 'Models & keys', 'No picture source configured', 'fail', 'models'));
  }

  if (input.freeDiskBytes === null) {
    checks.push(check('disk', 'Disk space', 'Free space could not be read', 'warn', 'storage'));
    warnings.push('Free disk space could not be checked.');
  } else if (input.freeDiskBytes < input.requiredDiskBytes) {
    checks.push(
      check(
        'disk',
        'Disk space',
        `${(input.freeDiskBytes / GB).toFixed(1)} GB free — about ${(input.requiredDiskBytes / GB).toFixed(1)} GB needed`,
        'fail',
        'storage',
      ),
    );
  } else {
    checks.push(
      check(
        'disk',
        'Disk space',
        `${(input.freeDiskBytes / GB).toFixed(1)} GB free`,
        'pass',
      ),
    );
  }

  checks.push(
    check(
      'estimate',
      'Estimate',
      `${formatTimeRange(input.estimate)} · ${formatUsdRange(input.estimate)} including retries`,
      'pass',
    ),
  );

  if (input.weakForLocalVideo && input.wantsLocalVideo) {
    warnings.push('This PC is too weak for local video, using cloud or stills.');
  }

  const blocking = checks.filter((entry) => entry.status === 'fail').map((entry) => entry.id);
  return { checks, blocking, estimate: input.estimate, warnings, ready: blocking.length === 0 };
}
