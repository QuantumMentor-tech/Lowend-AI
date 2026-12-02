import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { Channel } from '../src/shared/channels';
import { assertPayloadPaths, type PathPolicy } from '../src/core/security/path-policy';
import { IPC_SCHEMAS } from './ipc-schemas';

interface IpcGuardOptions {
  paths: PathPolicy;
  isTrustedSender(event: IpcMainInvokeEvent): boolean;
}

let guard: IpcGuardOptions | null = null;

/** Channels whose positional arguments are filesystem paths. */
const PATH_ARG_INDEXES: Partial<Record<Channel, number[]>> = {
  'models:set-ollama-path': [0],
  'models:set-comfy-path': [0],
  'storage:move-root': [0],
  'storage:complete-first-run': [0],
  'characters:open-asset': [0],
  'visuals:open-asset': [0],
  'render:open': [0],
};

export function configureIpcGuard(options: IpcGuardOptions): void {
  guard = options;
}

/** Registers an IPC handler only after sender, schema and path validation. */
export function handleIpc(
  channel: Channel,
  listener: (event: IpcMainInvokeEvent, ...args: never[]) => unknown,
): void {
  const schema = IPC_SCHEMAS[channel];
  if (!schema) throw new Error(`Refusing to register an unknown IPC channel: ${channel}`);
  ipcMain.handle(channel, async (event, ...args) => {
    if (!guard) throw new Error('IPC guard is not configured.');
    if (!guard.isTrustedSender(event)) throw new Error('Untrusted IPC sender.');
    const parsed = schema.safeParse(args);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue?.path.length ? ` at ${issue.path.join('.')}` : '';
      throw new Error(`Invalid IPC request for ${channel}${where}.`);
    }
    assertPayloadPaths(parsed.data, guard.paths);
    for (const index of PATH_ARG_INDEXES[channel] ?? []) {
      const value = (parsed.data as unknown[])[index];
      if (typeof value === 'string' && value.trim()) {
        guard.paths.assertAllowed(value, { label: channel, allowMissing: true });
      }
    }
    return listener(event, ...(parsed.data as never[]));
  });
}
