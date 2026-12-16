import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ConsistencyAssetItem, DirectorMediaStatus, Part4AssetsState } from '../../shared/director';
import type { ConsistencyStore } from '../consistency';
import { sanitizeFolderName } from '../studio/folders';
import type { StudioService } from '../studio/service';
import { available, inspectAudio, inspectImage, readMedia, type ImageDecoder } from './media';

const ENTITY_SUBFOLDER = { character: 'Characters', place: 'Places', building: 'Buildings', object: 'Objects', tool: 'Tools' };
type GeneratedMedia = { bytes: Uint8Array; mime: string };

export interface Part4Deps {
  studioService: StudioService;
  consistencyStore: ConsistencyStore;
  decodeImage?: ImageDecoder;
  generateImage?: (prompt: string, outPath: string) => Promise<GeneratedMedia>;
  synthesizeVoice?: (text: string, voice: string, outPath: string) => Promise<GeneratedMedia>;
}

function mediaStatus(ready: boolean, prior?: DirectorMediaStatus, placeholder = false): DirectorMediaStatus {
  if (ready) return available(prior) ? prior! : { status: 'user-supplied', provenance: 'existing' };
  if (placeholder) return { status: 'placeholder', provenance: 'existing', detail: '1×1 preview placeholder' };
  return { status: 'failed', provenance: 'none', detail: prior?.detail ?? 'No usable file' };
}

function manifest(deps: Pick<Part4Deps, 'studioService'>, projectId: string): string {
  const root = deps.studioService.state(projectId)?.folder?.folderPath;
  if (!root) throw new Error('Open the Studio project folder first.');
  return path.join(root, 'Images_and_Consistency', 'director-assets.json');
}

function saveState(file: string, state: Part4AssetsState) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const items = state.items.map(({ imageDataUrl: _image, voiceAudioDataUrl: _audio, ...item }) => item);
  const temporary = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify({ ...state, items }, null, 2));
  fs.renameSync(temporary, file);
}

function dataUrl(mime: string, bytes: Uint8Array) {
  return 'data:' + mime + ';base64,' + Buffer.from(bytes).toString('base64');
}

export function assetsReady(state: Part4AssetsState): boolean {
  return state.items.length > 0 && state.items.every((item) =>
    available(item.imageStatus) && (item.type !== 'character' || available(item.voiceStatus)));
}

export async function generateConsistencyAssets(
  input: { projectId: string; imageModel?: string; ttsProvider?: string; ttsVoice?: string; inspectOnly?: boolean },
  deps: Part4Deps,
): Promise<Part4AssetsState> {
  const file = manifest(deps, input.projectId);
  const root = path.dirname(path.dirname(file));
  const priorBytes = readMedia(file);
  const previous = priorBytes ? JSON.parse(Buffer.from(priorBytes).toString('utf8')) as Part4AssetsState : null;
  const entities = deps.consistencyStore.list({ scope: 'project', projectId: input.projectId })
    .filter((entity) => entity.type !== 'voice');
  const items: ConsistencyAssetItem[] = [];
  const voice = input.ttsVoice || 'en-US-AriaNeural';
  for (const entity of entities) {
    if (entity.type === 'voice') continue;
    const prior = previous?.items.find((item) => item.entityId === entity.id);
    const name = sanitizeFolderName(entity.name).replace(/\s+/g, '_');
    const imageBase = path.join(path.dirname(file), ENTITY_SUBFOLDER[entity.type], name + '_sheet');
    const voiceBase = path.join(root, 'Voices', name + '_voice_sample');
    const imagePaths = [prior?.imagePath, entity.sheetPath, ...entity.images, imageBase + '.png'];
    let imagePath = '';
    let imageBytes: Uint8Array | null = null;
    let image = null;
    for (const candidate of imagePaths) {
      const bytes = readMedia(candidate);
      const inspected = inspectImage(bytes, deps.decodeImage);
      if (!candidate || !inspected) continue;
      imagePath = candidate;
      imageBytes = bytes;
      image = inspected;
      if (inspected.usable) break;
    }
    const importedImage = imagePath && (imagePath === entity.sheetPath || entity.images.includes(imagePath));
    const recordedImage = imagePath === prior?.imagePath ? prior?.imageStatus : undefined;
    let imageStatus = mediaStatus(Boolean(image?.usable), recordedImage ?? (importedImage
      ? { status: 'user-supplied', provenance: 'imported' } : undefined), Boolean(image && !image.usable));
    if (!input.inspectOnly && !image?.usable && deps.generateImage) {
      try {
        const result = await deps.generateImage('Consistency reference sheet for ' + entity.name + ': ' + entity.prompt, imageBase + '.png');
        const info = inspectImage(result.bytes, deps.decodeImage);
        if (!info?.usable) throw new Error('Image provider returned empty or invalid media.');
        imagePath = imageBase + '_' + randomUUID() + '.' + info.extension;
        fs.mkdirSync(path.dirname(imagePath), { recursive: true });
        fs.writeFileSync(imagePath, result.bytes);
        image = info;
        imageBytes = result.bytes;
        imageStatus = { status: 'usable', provenance: 'generated' };
      } catch (error) {
        imageStatus = { ...imageStatus, detail: error instanceof Error ? error.message : 'Image generation failed.' };
      }
    } else if (!image?.usable && !deps.generateImage && !input.inspectOnly) {
      imageStatus.detail = 'No image provider is available.';
    }

    let voiceAudioPath: string | null = null;
    let voiceAudioDataUrl: string | undefined;
    let voiceStatus: DirectorMediaStatus | undefined;
    if (entity.type === 'character') {
      voiceStatus = mediaStatus(false, prior?.voiceStatus);
      for (const candidate of [prior?.voiceAudioPath, entity.voiceAudioPath, voiceBase + '.wav', voiceBase + '.mp3']) {
        const bytes = readMedia(candidate);
        const info = inspectAudio(bytes);
        if (!candidate || !bytes || !info) continue;
        const needsCorrection = path.extname(candidate).toLowerCase() !== '.' + info.extension;
        if (input.inspectOnly && needsCorrection) {
          voiceStatus.detail = 'The voice file extension does not match its audio. Run Generate to repair it.';
          continue;
        }
        voiceAudioPath = candidate;
        if (needsCorrection) {
          voiceAudioPath = voiceBase + '_' + randomUUID() + '.' + info.extension;
          fs.mkdirSync(path.dirname(voiceAudioPath), { recursive: true });
          fs.writeFileSync(voiceAudioPath, bytes);
        }
        const recordedVoice = candidate === prior?.voiceAudioPath ? prior?.voiceStatus : undefined;
        voiceStatus = mediaStatus(true, recordedVoice ?? (candidate === entity.voiceAudioPath
          ? { status: 'user-supplied', provenance: 'imported' } : undefined));
        voiceAudioDataUrl = dataUrl(info.mime, bytes);
        break;
      }
      if (!input.inspectOnly && !voiceAudioPath && deps.synthesizeVoice) {
        try {
          const result = await deps.synthesizeVoice('Hello, I am ' + entity.name + '. ' + (entity.voicePrompt || ''), voice, voiceBase + '.wav');
          const info = inspectAudio(result.bytes);
          if (!info) throw new Error('Voice provider returned empty or invalid audio.');
          voiceAudioPath = voiceBase + '_' + randomUUID() + '.' + info.extension;
          fs.mkdirSync(path.dirname(voiceAudioPath), { recursive: true });
          fs.writeFileSync(voiceAudioPath, result.bytes);
          voiceAudioDataUrl = dataUrl(info.mime, result.bytes);
          voiceStatus = { status: 'usable', provenance: 'generated' };
        } catch (error) {
          voiceStatus.detail = error instanceof Error ? error.message : 'Voice generation failed.';
          voiceAudioPath = null;
        }
      }
    }
    items.push({ entityId: entity.id, name: entity.name, tag: entity.tag, type: entity.type, imagePath,
      imageDataUrl: image && imageBytes ? dataUrl(image.mime, imageBytes) : undefined,
      imageStatus, voiceStatus, voiceAudioPath, voiceAudioDataUrl, voicePrompt: entity.voicePrompt });
  }
  const state: Part4AssetsState = {
    projectId: input.projectId, imageModel: input.imageModel || previous?.imageModel || 'default-image',
    ttsProvider: input.ttsProvider || previous?.ttsProvider || 'edge', ttsVoice: input.ttsVoice || previous?.ttsVoice || voice,
    items, approved: false, approvedAt: null,
  };
  state.approved = Boolean(previous?.approved && assetsReady(state) && items.every((item) =>
    previous.items.some((before) => before.entityId === item.entityId && before.imagePath === item.imagePath &&
      before.voiceAudioPath === item.voiceAudioPath)) && previous.items.length === items.length);
  state.approvedAt = state.approved ? previous?.approvedAt ?? null : null;
  if (!input.inspectOnly) saveState(file, state);
  return state;
}

export function approveAssetsAndSync(
  projectId: string,
  state: Part4AssetsState,
  deps: Pick<Part4Deps, 'consistencyStore' | 'decodeImage'> & Partial<Pick<Part4Deps, 'studioService'>>,
): { state: Part4AssetsState; syncedCount: number } {
  const entities = deps.consistencyStore.list({ scope: 'project', projectId }).filter((entity) => entity.type !== 'voice');
  if (projectId !== state.projectId || !assetsReady(state) || entities.length !== state.items.length ||
      entities.some((entity) => !state.items.some((item) => item.entityId === entity.id && item.type === entity.type)) ||
      state.items.some((item) => !inspectImage(readMedia(item.imagePath), deps.decodeImage)?.usable ||
        (item.type === 'character' && path.extname(item.voiceAudioPath ?? '').toLowerCase() !==
          '.' + inspectAudio(readMedia(item.voiceAudioPath))?.extension))) {
    throw new Error('Every consistency sheet and character voice sample must be usable before approval.');
  }
  for (const item of state.items) {
    const existing = deps.consistencyStore.get(item.entityId)!;
    deps.consistencyStore.save({
      ...existing,
      images: Array.from(new Set([...existing.images, item.imagePath])),
      sheetPath: item.imagePath,
      voiceAudioPath: item.type === 'character' ? item.voiceAudioPath ?? null : existing.voiceAudioPath,
      note: 'Synced from Part 4 Asset Approval',
    });
  }
  const approved = { ...state, approved: true, approvedAt: Date.now() };
  if (deps.studioService) saveState(manifest({ studioService: deps.studioService }, projectId), approved);
  return { state: approved, syncedCount: state.items.length };
}
