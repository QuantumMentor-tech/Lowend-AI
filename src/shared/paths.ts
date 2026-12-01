// Types for the on-disk data layout. Shared by main, preload and the renderer;
// no Electron or Node imports so the renderer bundle stays clean.

export const CONFIG_SCHEMA_VERSION = 2;

export type DataFolderId =
  | 'config'
  | 'projects'
  | 'seasons'
  | 'library'
  | 'assets'
  | 'examples'
  | 'models'
  | 'engines'
  | 'tools'
  | 'workflows'
  | 'downloads'
  | 'cache'
  | 'logs'
  | 'batches'
  | 'shorts';

/** Folder ids the Storage panel shows and can open or clean. */
export const DATA_FOLDER_IDS: readonly DataFolderId[] = [
  'config',
  'projects',
  'seasons',
  'library',
  'assets',
  'examples',
  'models',
  'engines',
  'tools',
  'workflows',
  'downloads',
  'cache',
  'logs',
  'batches',
  'shorts',
];

export interface UsageCounters {
  /** Finished builds (renders), counted locally only. */
  builds: number;
  /** Estimated spend from the cost ledger, in USD. */
  estimatedCostUsd: number;
  /** Downloads that finished, counted locally only. */
  downloads: number;
  updatedAt: number;
}

export interface StorageFolderInfo {
  id: DataFolderId;
  path: string;
  exists: boolean;
  bytes: number;
  files: number;
  /** True when "Clean" is meaningful for this folder. */
  cleanable: boolean;
}

export interface StorageSnapshot {
  appRoot: string;
  dataRoot: string;
  defaultRoot: string;
  portable: boolean;
  /** True until the user has answered the first-run folder question. */
  firstRun: boolean;
  /** Where the bootstrap pointer lives (outside the data root). */
  bootstrapPath: string;
  configPath: string;
  usagePath: string;
  dbPath: string;
  logsPath: string;
  folders: StorageFolderInfo[];
  totalBytes: number;
  cacheCapBytes: number;
  usage: UsageCounters;
  issues: string[];
}

export interface MoveDataResult {
  ok: boolean;
  error?: string;
  restartRequired?: boolean;
  copiedBytes?: number;
  copiedFiles?: number;
  verified?: boolean;
}

export interface ChooseRootResult {
  canceled: boolean;
  path?: string;
}

export interface CleanResult {
  ok: boolean;
  freedBytes: number;
  removedFiles: number;
  error?: string;
}

export interface StorageApi {
  snapshot(): Promise<StorageSnapshot>;
  /** Native folder picker for a new data root. Does not move anything yet. */
  chooseRoot(): Promise<ChooseRootResult>;
  /** Copy, verify and switch the data root. Needs a restart to take effect. */
  moveRoot(target: string): Promise<MoveDataResult>;
  open(folder: DataFolderId): Promise<{ ok: boolean }>;
  /** Delete cache files, oldest first, until the size cap is met. */
  cleanCache(): Promise<CleanResult>;
  setCacheCap(bytes: number): Promise<StorageSnapshot>;
  readUsage(): Promise<UsageCounters>;
  /** Delete the local usage counters file. */
  resetUsage(): Promise<UsageCounters>;
  /** First-run answer: keep the default root or the chosen one. */
  completeFirstRun(root: string | null): Promise<{ ok: boolean; dataRoot?: string; error?: string }>;
}
