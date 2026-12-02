import { FuseState, FuseV1Options, getCurrentFuseWire } from '@electron/fuses';

const exe = process.argv[2];
if (!exe) {
  console.error('Usage: node scripts/check-fuses.mjs <packaged-electron.exe>');
  process.exit(1);
}

const wire = await getCurrentFuseWire(exe);
const expected = [
  [FuseV1Options.RunAsNode, FuseState.DISABLE, 'RunAsNode'],
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable, FuseState.DISABLE, 'EnableNodeOptionsEnvironmentVariable'],
  [FuseV1Options.EnableNodeCliInspectArguments, FuseState.DISABLE, 'EnableNodeCliInspectArguments'],
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation, FuseState.ENABLE, 'EnableEmbeddedAsarIntegrityValidation'],
  [FuseV1Options.OnlyLoadAppFromAsar, FuseState.ENABLE, 'OnlyLoadAppFromAsar'],
];

let failed = false;
for (const [fuse, want, name] of expected) {
  const actual = wire[fuse];
  if (actual !== want) {
    failed = true;
    console.error(`FAIL: ${name} is ${actual}, expected ${want}.`);
  } else {
    console.info(`OK: ${name}`);
  }
}
process.exit(failed ? 1 : 0);
