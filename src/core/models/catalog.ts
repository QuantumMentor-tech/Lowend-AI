import type {
  CatalogFile,
  HardwareTier,
  InstallType,
  ModelCatalog,
  ModelGroup,
  ModelItem,
  CatalogParseResult,
  ModelPythonSpec,
} from '../../shared/models';

const TIERS: HardwareTier[] = ['cpu', 'gpu4', 'gpu8', 'gpu16'];
const GROUPS: ModelGroup[] = [
  'core',
  'captions',
  'voice',
  'ai_text',
  'image_video_engine',
  'images',
  'video',
  'music',
];
const INSTALL_TYPES: InstallType[] = [
  'files',
  'archive_zip',
  'archive_7z',
  'exe_installer',
  'ollama_pull',
  'files_plus_python_package',
];

/** Catalog tiers describe hardware, not model identity. Normalise legacy spellings. */
export function normalizeTier(value: unknown): HardwareTier | null {
  if (value === 'gpu8_or_16gb_ram' || value === 'gpu8_or_16gb' || value === '8gb') return 'gpu8';
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  return TIERS.find((tier) => tier === trimmed) ?? null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function parseFile(raw: unknown, issues: string[], id: string): CatalogFile | null {
  if (!isObject(raw)) {
    issues.push(`model "${id}": file entry is not an object`);
    return null;
  }
  const filename = str(raw.filename);
  const url = str(raw.url);
  if (!filename || !url) {
    issues.push(`model "${id}": file needs filename and url`);
    return null;
  }
  if (!/^https?:\/\//i.test(url)) {
    issues.push(`model "${id}": file "${filename}" has an invalid URL`);
    return null;
  }
  const trust =
    raw.sha256Trust === 'huggingface_lfs_page' ||
    raw.sha256Trust === 'third_party' ||
    raw.sha256Trust === 'official'
      ? raw.sha256Trust
      : undefined;
  const sha = str(raw.sha256);
  if (sha && !/^[a-f0-9]{64}$/i.test(sha)) {
    issues.push(`model "${id}": file "${filename}" has an invalid sha256`);
  }
  return {
    filename,
    url,
    destSub: str(raw.destSub),
    extractTo: str(raw.extractTo),
    sha256: sha && /^[a-f0-9]{64}$/i.test(sha) ? sha.toLowerCase() : undefined,
    sha256Trust: sha ? trust : undefined,
    sizeApprox: str(raw.sizeApprox),
    shared: raw.shared === true,
    verify: str(raw.verify),
  };
}

function parsePythonSpec(raw: unknown, issues: string[], id: string): ModelPythonSpec | null {
  if (!isObject(raw)) {
    issues.push(`model "${id}": python package needs an object`);
    return null;
  }
  const engine = str(raw.engine);
  const label = str(raw.label);
  const requirements = isObject(raw.requirements) ? raw.requirements : null;
  const cpu = requirements ? str(requirements.cpu) : undefined;
  const cu124 = requirements ? str(requirements.cu124) : undefined;
  const packages = Array.isArray(raw.packages)
    ? raw.packages.filter((pkg): pkg is string => typeof pkg === 'string' && pkg.trim().length > 0)
    : [];
  if (!engine || !cpu) {
    issues.push(`model "${id}": python package needs engine and requirements.cpu`);
    return null;
  }
  if (packages.length === 0) issues.push(`model "${id}": python package has no packages`);
  return { engine, label, requirements: { cpu, cu124 }, packages };
}

function parseItem(raw: unknown, issues: string[], seen: Set<string>): ModelItem | null {
  if (!isObject(raw)) {
    issues.push('catalog item is not an object');
    return null;
  }
  const id = str(raw.id);
  const name = str(raw.name);
  if (!id || !name) {
    issues.push('catalog item needs id and name');
    return null;
  }
  if (seen.has(id)) {
    issues.push(`duplicate model id "${id}"`);
    return null;
  }
  seen.add(id);
  const group = str(raw.group) as ModelGroup | undefined;
  const tier = normalizeTier(raw.tier);
  const installType = str(raw.installType) as InstallType | undefined;
  if (!group || !GROUPS.includes(group)) issues.push(`model "${id}": unknown group "${String(raw.group)}"`);
  if (!tier) issues.push(`model "${id}": unknown tier "${String(raw.tier)}"`);
  if (!installType || !INSTALL_TYPES.includes(installType)) {
    issues.push(`model "${id}": unknown installType "${String(raw.installType)}"`);
  }
  if (!group || !tier || !installType) return null;
  const files = Array.isArray(raw.files)
    ? raw.files.map((file) => parseFile(file, issues, id)).filter((file): file is CatalogFile => file !== null)
    : [];
  if (installType !== 'ollama_pull' && files.length === 0) {
    issues.push(`model "${id}": no usable files`);
    return null;
  }
  const ollamaTag = str(raw.ollamaTag);
  if (installType === 'ollama_pull' && !ollamaTag) {
    issues.push(`model "${id}": ollama_pull needs ollamaTag`);
    return null;
  }
  const python = raw.python === undefined ? null : parsePythonSpec(raw.python, issues, id);
  if (installType === 'files_plus_python_package' && !python) {
    issues.push(`model "${id}": files_plus_python_package needs a python spec`);
    return null;
  }
  return {
    id,
    name,
    group,
    tier,
    installType,
    license: str(raw.license),
    sizeApprox: str(raw.sizeApprox),
    description: str(raw.description),
    sizeBytesApprox: typeof raw.sizeBytesApprox === 'number' ? raw.sizeBytesApprox : null,
    licenceShort: str(raw.licenceShort),
    badge: str(raw.badge),
    badgeTone: ['neutral', 'success', 'warning', 'danger', 'info', 'tier'].includes(String(raw.badgeTone))
      ? (raw.badgeTone as ModelItem['badgeTone'])
      : 'neutral',
    devNotes: str(raw.devNotes),
    requirements: Array.isArray(raw.requirements)
      ? raw.requirements
          .filter((entry): entry is { label: string; itemId?: string | null } =>
            Boolean(entry) && typeof entry === 'object' && typeof (entry as { label?: unknown }).label === 'string')
          .map((entry) => ({ label: entry.label, itemId: entry.itemId ?? null }))
      : [],
    files,
    alternates: Array.isArray(raw.alternates) ? raw.alternates.filter((a): a is string => typeof a === 'string') : undefined,
    notes: str(raw.notes),
    source: str(raw.source),
    requires: Array.isArray(raw.requires) ? raw.requires.filter((r): r is string => typeof r === 'string') : undefined,
    ollamaTag,
    hfTokenMayBeNeeded: str(raw.hfTokenMayBeNeeded),
    verify: str(raw.verify),
    python: python ?? undefined,
  };
}

/** Validate the shipped catalog without ever throwing on a bad edit. */
export function parseModelCatalog(raw: unknown): CatalogParseResult {
  const issues: string[] = [];
  if (!isObject(raw)) return { catalog: emptyCatalog(), issues: ['catalog root is not an object'] };
  const version = typeof raw.version === 'number' ? raw.version : 1;
  const base = isObject(raw.baseUrls) ? raw.baseUrls : {};
  const hf = str(base.hf) ?? 'https://huggingface.co';
  const subfolders = Array.isArray(base.comfyui_models_subfolders)
    ? base.comfyui_models_subfolders.filter((s): s is string => typeof s === 'string' && s.length > 0)
    : [];
  if (subfolders.length === 0) issues.push('catalog: no ComfyUI model subfolders');
  const seen = new Set<string>();
  const items = Array.isArray(raw.items)
    ? raw.items.map((item) => parseItem(item, issues, seen)).filter((item): item is ModelItem => item !== null)
    : [];
  if (items.length === 0) issues.push('catalog: no usable models');
  return {
    catalog: { version, baseUrls: { hf, comfyuiModelsSubfolders: subfolders }, items },
    issues,
  };
}

function emptyCatalog(): ModelCatalog {
  return { version: 1, baseUrls: { hf: 'https://huggingface.co', comfyuiModelsSubfolders: [] }, items: [] };
}

const TIER_RANK: Record<HardwareTier, number> = { cpu: 0, gpu4: 1, gpu8: 2, gpu16: 3 };

export function tierSupported(tier: HardwareTier, hardware: HardwareTier, ramGb: number | null): boolean {
  if (tier === 'cpu') return true;
  if (hardware === 'gpu16') return true;
  if (hardware === 'gpu8') return TIER_RANK[tier] <= 2;
  if (hardware === 'gpu4') return TIER_RANK[tier] <= 1;
  if (tier === 'gpu8' && ramGb !== null && ramGb >= 16) return true;
  return false;
}

export function tierReason(tier: HardwareTier, hardware: HardwareTier, ramGb: number | null): string | undefined {
  if (tierSupported(tier, hardware, ramGb)) return undefined;
  if (tier === 'gpu8') return 'Requires a GPU with 8 GB VRAM or a machine with 16 GB RAM.';
  if (tier === 'gpu16') return 'Requires a GPU with 16 GB VRAM.';
  return `Requires a GPU with at least ${tier.slice(3)} GB VRAM.`;
}
