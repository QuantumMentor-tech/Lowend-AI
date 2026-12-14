import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ModelItem } from '../../shared/models';
import type {
  AllowlistEntry,
  ArchitectureAllowlist,
  FolderScanResult,
  ModelCapabilityCategory,
  ModelConfidence,
  ModelHeaderFormat,
  ModelIntegrityStatus,
  ScannedModelEntry,
} from '../../shared/model-scanner';

const MAX_SAFETENSORS_HEADER = 32 * 1024 * 1024; // 32 MB safety cap
const MODEL_EXTENSIONS = new Set(['.safetensors', '.gguf', '.onnx', '.ckpt', '.pt', '.pth', '.bin']);

export function loadArchitectureAllowlist(filePath: string): ArchitectureAllowlist {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<ArchitectureAllowlist>;
    return {
      version: Number(raw.version) || 1,
      entries: Array.isArray(raw.entries) ? raw.entries : [],
    };
  } catch {
    return { version: 1, entries: [] };
  }
}

function readSlice(fd: number, offset: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  const bytesRead = fs.readSync(fd, buf, 0, length, offset);
  return bytesRead === length ? buf : buf.subarray(0, bytesRead);
}

function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function detectActualMagic(head: Buffer): ModelHeaderFormat | null {
  if (head.length >= 4 && head.subarray(0, 4).toString('ascii') === 'GGUF') {
    return 'gguf';
  }
  if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) {
    return 'comfy_ckpt';
  }
  if (head.length >= 2 && head[0] === 0x80 && head[1]! >= 2 && head[1]! <= 5) {
    return 'comfy_ckpt';
  }
  if (head.length >= 10) {
    const len = Number(head.readBigUInt64LE(0));
    if (len > 0 && len <= MAX_SAFETENSORS_HEADER && head[8] === 0x7b) {
      return 'safetensors';
    }
  }
  return null;
}

interface HeaderInspection {
  detectedFormat: ModelHeaderFormat;
  integrity: ModelIntegrityStatus;
  diagnostic: string;
  architecture: string | null;
  tensorKeys: string[];
  headerMetadata: Record<string, unknown>;
}

function inspectSafetensors(fd: number, fileSize: number, ext: string): HeaderInspection {
  if (fileSize < 10) {
    return {
      detectedFormat: 'safetensors',
      integrity: 'truncated',
      diagnostic: 'Safetensors file is too small (< 10 bytes).',
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  }
  const lenBuf = readSlice(fd, 0, 8);
  const headerLen = lenBuf.readBigUInt64LE(0);
  if (headerLen <= 0n || headerLen > BigInt(MAX_SAFETENSORS_HEADER)) {
    return {
      detectedFormat: 'safetensors',
      integrity: 'corrupt',
      diagnostic: `Invalid safetensors header length (${headerLen.toString()} bytes).`,
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  }
  const n = Number(headerLen);
  if (8 + n > fileSize) {
    return {
      detectedFormat: 'safetensors',
      integrity: 'truncated',
      diagnostic: `Truncated safetensors header: header claims ${8 + n} bytes, file is ${fileSize} bytes.`,
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  }

  let headerJson: Record<string, unknown>;
  try {
    const jsonBuf = readSlice(fd, 8, n);
    headerJson = JSON.parse(jsonBuf.toString('utf8')) as Record<string, unknown>;
  } catch {
    return {
      detectedFormat: 'safetensors',
      integrity: 'corrupt',
      diagnostic: 'Safetensors JSON header is malformed.',
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  }

  const tensorKeys: string[] = [];
  const dataBase = 8 + n;
  for (const [key, val] of Object.entries(headerJson)) {
    if (key === '__metadata__') continue;
    tensorKeys.push(key);
    const entry = val as { data_offsets?: [number, number] };
    if (!Array.isArray(entry?.data_offsets) || entry.data_offsets.length !== 2) {
      return {
        detectedFormat: 'safetensors',
        integrity: 'corrupt',
        diagnostic: `Tensor "${key}" is missing valid data_offsets.`,
        architecture: null,
        tensorKeys,
        headerMetadata: {},
      };
    }
    const [start, end] = entry.data_offsets;
    if (start < 0 || end < start || dataBase + end > fileSize) {
      return {
        detectedFormat: 'safetensors',
        integrity: 'truncated',
        diagnostic: `Tensor "${key}" offset [${start}, ${end}] exceeds file size (${fileSize} bytes).`,
        architecture: null,
        tensorKeys,
        headerMetadata: {},
      };
    }
  }

  const meta =
    (headerJson.__metadata__ && typeof headerJson.__metadata__ === 'object'
      ? (headerJson.__metadata__ as Record<string, unknown>)
      : {}) ?? {};
  const arch =
    (typeof meta['modelspec.architecture'] === 'string' && meta['modelspec.architecture']) ||
    (typeof meta.ss_base_model_version === 'string' && meta.ss_base_model_version) ||
    (typeof meta.architecture === 'string' && meta.architecture) ||
    null;

  const wrongExt = ext !== '.safetensors';
  return {
    detectedFormat: 'safetensors',
    integrity: wrongExt ? 'wrong_extension' : 'valid',
    diagnostic: wrongExt
      ? `Safetensors header found inside "${ext}" file (expected .safetensors).`
      : `Valid safetensors header (${tensorKeys.length} tensors).`,
    architecture: arch,
    tensorKeys: tensorKeys.slice(0, 64),
    headerMetadata: meta,
  };
}

function readGgufString(buf: Buffer, offset: number): { value: string; next: number } | null {
  if (offset + 8 > buf.length) return null;
  const len = Number(buf.readBigUInt64LE(offset));
  if (len < 0 || offset + 8 + len > buf.length) return null;
  return {
    value: buf.subarray(offset + 8, offset + 8 + len).toString('utf8'),
    next: offset + 8 + len,
  };
}

function skipOrReadGgufValue(buf: Buffer, offset: number, vtype: number): { value: unknown; next: number } | null {
  switch (vtype) {
    case 0: // UINT8
    case 1: // INT8
    case 7: // BOOL
      return offset + 1 <= buf.length ? { value: buf[offset], next: offset + 1 } : null;
    case 2: // UINT16
    case 3: // INT16
      return offset + 2 <= buf.length ? { value: buf.readUInt16LE(offset), next: offset + 2 } : null;
    case 4: // UINT32
    case 5: // INT32
    case 6: // FLOAT32
      return offset + 4 <= buf.length ? { value: buf.readUInt32LE(offset), next: offset + 4 } : null;
    case 8: // STRING
      return readGgufString(buf, offset);
    case 10: // UINT64
    case 11: // INT64
    case 12: // FLOAT64
      return offset + 8 <= buf.length ? { value: Number(buf.readBigUInt64LE(offset)), next: offset + 8 } : null;
    default:
      return null;
  }
}

function inspectGguf(fd: number, fileSize: number, ext: string): HeaderInspection {
  if (fileSize < 24) {
    return {
      detectedFormat: 'gguf',
      integrity: 'truncated',
      diagnostic: `GGUF file is truncated (${fileSize} bytes < 24-byte header).`,
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  }

  const buf = readSlice(fd, 0, Math.min(fileSize, 32 * 1024));
  const version = buf.readUInt32LE(4);
  if (version < 1 || version > 3) {
    return {
      detectedFormat: 'gguf',
      integrity: 'corrupt',
      diagnostic: `Unsupported or corrupt GGUF version: ${version}.`,
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  }

  const tensorCount = Number(buf.readBigUInt64LE(8));
  const kvCount = Number(buf.readBigUInt64LE(16));
  if (tensorCount < 0 || kvCount < 0 || (tensorCount > 0 && fileSize <= 24)) {
    return {
      detectedFormat: 'gguf',
      integrity: 'truncated',
      diagnostic: 'GGUF file declares tensors but has no tensor payload.',
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  }

  const metadata: Record<string, unknown> = { version, tensorCount, kvCount };
  let cursor = 24;
  for (let i = 0; i < Math.min(kvCount, 64); i++) {
    const keyRes = readGgufString(buf, cursor);
    if (!keyRes) break;
    cursor = keyRes.next;
    if (cursor + 4 > buf.length) break;
    const vtype = buf.readUInt32LE(cursor);
    cursor += 4;
    const valRes = skipOrReadGgufValue(buf, cursor, vtype);
    if (!valRes) break;
    cursor = valRes.next;
    metadata[keyRes.value] = valRes.value;
  }

  const arch =
    typeof metadata['general.architecture'] === 'string'
      ? metadata['general.architecture']
      : null;

  const wrongExt = ext !== '.gguf';
  return {
    detectedFormat: 'gguf',
    integrity: wrongExt ? 'wrong_extension' : 'valid',
    diagnostic: wrongExt
      ? `GGUF header found inside "${ext}" file (expected .gguf).`
      : `Valid GGUF v${version} (${tensorCount} tensors, ${kvCount} metadata keys).`,
    architecture: arch,
    tensorKeys: [],
    headerMetadata: metadata,
  };
}

function inspectOnnx(fd: number, fileSize: number, ext: string): HeaderInspection {
  if (fileSize < 12) {
    return {
      detectedFormat: 'onnx',
      integrity: 'truncated',
      diagnostic: `ONNX file is too small (${fileSize} bytes).`,
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  }
  const head = readSlice(fd, 0, Math.min(fileSize, 16 * 1024));
  const magic = detectActualMagic(head);
  if (magic && magic !== 'onnx') {
    return {
      detectedFormat: magic,
      integrity: 'wrong_extension',
      diagnostic: `File has ${ext} extension but header is ${magic}.`,
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  }

  // ONNX ModelProto starts with ir_version (field 1, wire type 0 -> 0x08) or producer_name (0x12)
  const validProtoTag = head[0] === 0x08 || head[0] === 0x12 || head[0] === 0x3a;
  if (!validProtoTag) {
    return {
      detectedFormat: 'onnx',
      integrity: 'corrupt',
      diagnostic: 'ONNX protobuf header tag is invalid.',
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  }

  const ascii = head.toString('latin1').toLowerCase();
  const arch = ascii.includes('kokoro')
    ? 'kokoro'
    : ascii.includes('whisper')
      ? 'whisper'
      : ascii.includes('onnx')
        ? 'onnx-generic'
        : null;

  return {
    detectedFormat: 'onnx',
    integrity: 'valid',
    diagnostic: 'Valid ONNX protobuf header.',
    architecture: arch,
    tensorKeys: [],
    headerMetadata: { irTag: head[0] },
  };
}

function inspectComfyCkpt(fd: number, fileSize: number, ext: string): HeaderInspection {
  if (fileSize < 16) {
    return {
      detectedFormat: 'comfy_ckpt',
      integrity: 'truncated',
      diagnostic: `Checkpoint file is truncated (${fileSize} bytes).`,
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  }
  const head = readSlice(fd, 0, Math.min(fileSize, 16 * 1024));
  const magic = detectActualMagic(head);
  if (magic === 'safetensors') {
    return inspectSafetensors(fd, fileSize, ext);
  }
  if (magic === 'gguf') {
    return inspectGguf(fd, fileSize, ext);
  }
  if (magic !== 'comfy_ckpt') {
    return {
      detectedFormat: 'comfy_ckpt',
      integrity: 'corrupt',
      diagnostic: `Unrecognized checkpoint header in ${ext} file.`,
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  }

  const ascii = head.toString('latin1');
  const arch = ascii.includes('StableDiffusionXL')
    ? 'sdxl'
    : ascii.includes('diffusion_model')
      ? 'sd15'
      : null;

  return {
    detectedFormat: 'comfy_ckpt',
    integrity: 'valid',
    diagnostic: 'Valid PyTorch/ComfyUI checkpoint archive header.',
    architecture: arch,
    tensorKeys: [],
    headerMetadata: { archive: head[0] === 0x50 ? 'zip' : 'pickle' },
  };
}

function inspectFileHeader(filePath: string, fileSize: number): HeaderInspection {
  const ext = path.extname(filePath).toLowerCase();
  const fd = fs.openSync(filePath, 'r');
  try {
    const head = readSlice(fd, 0, Math.min(fileSize, 32));
    const magic = detectActualMagic(head);

    if (magic === 'gguf') {
      return inspectGguf(fd, fileSize, ext);
    }
    if (magic === 'safetensors') {
      return inspectSafetensors(fd, fileSize, ext);
    }
    if (ext === '.safetensors') {
      return inspectSafetensors(fd, fileSize, ext);
    }
    if (ext === '.gguf') {
      return inspectGguf(fd, fileSize, ext);
    }
    if (ext === '.onnx') {
      return inspectOnnx(fd, fileSize, ext);
    }
    if (ext === '.ckpt' || ext === '.pt' || ext === '.pth' || ext === '.bin') {
      return inspectComfyCkpt(fd, fileSize, ext);
    }
    return {
      detectedFormat: 'unknown',
      integrity: 'corrupt',
      diagnostic: `Unsupported file extension "${ext}".`,
      architecture: null,
      tensorKeys: [],
      headerMetadata: {},
    };
  } finally {
    fs.closeSync(fd);
  }
}

function classifyAgainstAllowlist(
  inspection: HeaderInspection,
  allowlist: ArchitectureAllowlist,
): {
  entry: AllowlistEntry | null;
  capability: ModelCapabilityCategory;
  confidence: ModelConfidence;
} {
  const archLower = (inspection.architecture ?? '').toLowerCase();
  if (archLower) {
    for (const entry of allowlist.entries) {
      if (entry.architectures.some((a) => a.toLowerCase() === archLower || archLower.includes(a.toLowerCase()))) {
        return { entry, capability: entry.capability, confidence: 'high' };
      }
    }
  }

  // Fallback: tensor key hints
  if (inspection.tensorKeys.length > 0) {
    for (const entry of allowlist.entries) {
      const hits = entry.keyHints.filter((hint) =>
        inspection.tensorKeys.some((k) => k.includes(hint)),
      );
      if (hits.length > 0) {
        return { entry, capability: entry.capability, confidence: 'medium' };
      }
    }
  }

  return { entry: null, capability: 'Unsupported', confidence: 'low' };
}

function walkFilesAndDiffusers(
  rootDir: string,
  outFiles: string[],
  outDiffusersDirs: string[],
  visitedRealDirs: Set<string> = new Set(),
): void {
  if (!fs.existsSync(rootDir)) return;
  let realDir = rootDir;
  try {
    realDir = fs.realpathSync.native(rootDir);
  } catch {
    return;
  }
  if (visitedRealDirs.has(realDir)) return;
  visitedRealDirs.add(realDir);

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return; // Skip unreadable directories instead of aborting the entire scan
  }
  const hasModelIndex = entries.some((e) => e.isFile() && e.name === 'model_index.json');
  if (hasModelIndex) {
    outDiffusersDirs.push(rootDir);
    return; // Treat diffusers directory as one unit
  }
  for (const entry of entries) {
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      walkFilesAndDiffusers(full, outFiles, outDiffusersDirs, visitedRealDirs);
    } else if (entry.isFile() && MODEL_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      outFiles.push(full);
    }
  }
}

export async function scanModelFolder(
  folder: string,
  options: {
    allowlist: ArchitectureAllowlist;
    catalogItems?: readonly ModelItem[];
    confirmedIds?: ReadonlySet<string>;
  },
): Promise<FolderScanResult> {
  const files: string[] = [];
  const diffusersDirs: string[] = [];
  walkFilesAndDiffusers(folder, files, diffusersDirs);

  const results: ScannedModelEntry[] = [];
  const catalogMatchedIds: string[] = [];

  for (const dir of diffusersDirs) {
    const id = createHash('sha256').update(dir).digest('hex').slice(0, 16);
    const indexPath = path.join(dir, 'model_index.json');
    let inspection: HeaderInspection;
    try {
      const idxJson = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as Record<string, unknown>;
      const cls = typeof idxJson._class_name === 'string' ? idxJson._class_name : null;
      inspection = {
        detectedFormat: 'diffusers',
        integrity: cls ? 'valid' : 'corrupt',
        diagnostic: cls ? `Diffusers folder (${cls}).` : 'model_index.json missing _class_name.',
        architecture: cls,
        tensorKeys: [],
        headerMetadata: idxJson,
      };
    } catch {
      inspection = {
        detectedFormat: 'diffusers',
        integrity: 'corrupt',
        diagnostic: 'Diffusers model_index.json is malformed.',
        architecture: null,
        tensorKeys: [],
        headerMetadata: {},
      };
    }
    const { entry, capability, confidence } = classifyAgainstAllowlist(inspection, options.allowlist);
    const confirmed = Boolean(options.confirmedIds?.has(id));
    results.push({
      id,
      path: dir,
      fileName: path.basename(dir),
      sizeBytes: 0,
      detectedFormat: 'diffusers',
      extension: '',
      architecture: inspection.architecture,
      capability,
      backend: entry?.backend ?? null,
      modelGroup: entry?.modelGroup ?? null,
      confidence,
      integrity: inspection.integrity,
      diagnostic: inspection.diagnostic,
      headerMetadata: inspection.headerMetadata,
      catalogMatchId: null,
      hashVerified: null,
      confirmed,
      runnable: inspection.integrity === 'valid' && capability !== 'Unsupported' && confirmed,
    });
  }

  for (const filePath of files) {
    const id = createHash('sha256').update(filePath).digest('hex').slice(0, 16);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch (err) {
      results.push({
        id,
        path: filePath,
        fileName: path.basename(filePath),
        sizeBytes: 0,
        detectedFormat: 'unknown',
        extension: path.extname(filePath).toLowerCase(),
        architecture: null,
        capability: 'Unsupported',
        backend: null,
        modelGroup: null,
        confidence: 'low',
        integrity: 'corrupt',
        diagnostic: `Unreadable model file: ${err instanceof Error ? err.message : String(err)}`,
        headerMetadata: {},
        catalogMatchId: null,
        hashVerified: null,
        confirmed: false,
        runnable: false,
      });
      continue;
    }
    const ext = path.extname(filePath).toLowerCase();
    const inspection = inspectFileHeader(filePath, stat.size);
    const { entry, capability, confidence } = classifyAgainstAllowlist(inspection, options.allowlist);

    const fileName = path.basename(filePath);
    let catalogMatch: ModelItem | undefined;
    let catalogFileSha: string | undefined;
    for (const c of options.catalogItems ?? []) {
      const f = c.files.find((entry) => path.basename(entry.filename).toLowerCase() === fileName.toLowerCase());
      if (f) {
        catalogMatch = c;
        catalogFileSha = f.sha256;
        break;
      }
    }

    let hashVerified: boolean | null = null;
    let integrity = inspection.integrity;
    let diagnostic = inspection.diagnostic;

    if (catalogMatch && catalogFileSha && integrity === 'valid') {
      const actualHash = await sha256File(filePath);
      hashVerified = actualHash.toLowerCase() === catalogFileSha.toLowerCase();
      if (!hashVerified) {
        integrity = 'hash_mismatch';
        diagnostic = `SHA-256 mismatch against catalog entry "${catalogMatch.id}".`;
      } else {
        catalogMatchedIds.push(catalogMatch.id);
      }
    } else if (catalogMatch && integrity === 'valid') {
      catalogMatchedIds.push(catalogMatch.id);
    }

    const confirmed = Boolean(options.confirmedIds?.has(id));
    results.push({
      id,
      path: filePath,
      fileName,
      sizeBytes: stat.size,
      detectedFormat: inspection.detectedFormat,
      extension: ext,
      architecture: inspection.architecture,
      capability,
      backend: entry?.backend ?? null,
      modelGroup: entry?.modelGroup ?? null,
      confidence,
      integrity,
      diagnostic,
      headerMetadata: inspection.headerMetadata,
      catalogMatchId: catalogMatch?.id ?? null,
      hashVerified,
      confirmed,
      runnable: integrity === 'valid' && capability !== 'Unsupported' && confirmed,
    });
  }

  return {
    folder,
    scannedAt: Date.now(),
    entries: results,
    catalogMatchedIds: Array.from(new Set(catalogMatchedIds)),
    unsupportedCount: results.filter((r) => r.capability === 'Unsupported').length,
    corruptCount: results.filter((r) => r.integrity !== 'valid').length,
  };
}
