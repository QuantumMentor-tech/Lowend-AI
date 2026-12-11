import fs from 'node:fs';
import path from 'node:path';
import type { ConsistencyAssetItem, Part4AssetsState } from '../../shared/director';
import type { ConsistencyEntityType } from '../../shared/libraries';
import type { ConsistencyStore } from '../consistency';
import { sanitizeFolderName } from '../studio/folders';
import type { StudioService } from '../studio/service';

const ENTITY_SUBFOLDER: Record<'character' | 'place' | 'building' | 'object' | 'tool', string> = {
  character: 'Characters',
  place: 'Places',
  building: 'Buildings',
  object: 'Objects',
  tool: 'Tools',
};

// Minimal valid 1x1 PNG placeholder when offline/no image key
const FALLBACK_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

// Minimal valid 44-byte silent WAV header when offline/no TTS
function fallbackWav(): Buffer {
  const buf = Buffer.alloc(44);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(0, 40);
  return buf;
}

export interface Part4Deps {
  studioService: StudioService;
  consistencyStore: ConsistencyStore;
  generateImage?: (prompt: string, outPath: string) => Promise<{ bytes: Uint8Array; mime: string }>;
  synthesizeVoice?: (text: string, voice: string, outPath: string) => Promise<{ bytes: Uint8Array; mime: string }>;
}

export async function generateConsistencyAssets(
  input: {
    projectId: string;
    imageModel?: string;
    ttsProvider?: string;
    ttsVoice?: string;
  },
  deps: Part4Deps,
): Promise<Part4AssetsState> {
  const state = deps.studioService.state(input.projectId);
  if (!state) throw new Error(`Studio project not found: ${input.projectId}`);
  const folderPath = state.folder?.folderPath ?? process.cwd();

  const entities = deps.consistencyStore
    .list({ scope: 'project', projectId: input.projectId })
    .filter((e): e is typeof e & { type: Exclude<ConsistencyEntityType, 'voice'> } =>
      e.type !== 'voice',
    );

  const items: ConsistencyAssetItem[] = [];
  const voicesDir = path.join(folderPath, 'Voices');
  fs.mkdirSync(voicesDir, { recursive: true });

  for (const entity of entities) {
    const sub = ENTITY_SUBFOLDER[entity.type];
    const dir = path.join(folderPath, 'Images_and_Consistency', sub);
    fs.mkdirSync(dir, { recursive: true });

    const safeName = sanitizeFolderName(entity.name).replace(/\s+/g, '_');
    const imagePath = path.join(dir, `${safeName}_sheet.png`);
    const prompt =
      entity.type === 'character'
        ? `Character turnaround consistency sheet for ${entity.name} (${entity.tag}): ${entity.prompt}`
        : `Consistency reference sheet for ${entity.type} ${entity.name} (${entity.tag}): ${entity.prompt}`;

    let imgBytes: Uint8Array = FALLBACK_PNG;
    let imgMime = 'image/png';
    if (deps.generateImage) {
      try {
        const res = await deps.generateImage(prompt, imagePath);
        imgBytes = res.bytes;
        imgMime = res.mime || 'image/png';
      } catch {
        imgBytes = FALLBACK_PNG;
      }
    }
    fs.writeFileSync(imagePath, imgBytes);
    const imageDataUrl = `data:${imgMime};base64,${Buffer.from(imgBytes).toString('base64')}`;

    let voiceAudioPath: string | null = null;
    let voiceAudioDataUrl: string | null = null;
    if (entity.type === 'character') {
      const voiceFile = path.join(voicesDir, `${safeName}_voice_sample.wav`);
      const sampleText = `Hello, I am ${entity.name}. ${entity.voicePrompt || 'Ready for the scene.'}`;
      const voiceName = input.ttsVoice || 'en-US-AriaNeural';
      let audioBytes: Uint8Array = fallbackWav();
      let audioMime = 'audio/wav';
      if (deps.synthesizeVoice) {
        try {
          const res = await deps.synthesizeVoice(sampleText, voiceName, voiceFile);
          audioBytes = res.bytes;
          audioMime = res.mime || 'audio/wav';
        } catch {
          audioBytes = fallbackWav();
        }
      }
      fs.writeFileSync(voiceFile, audioBytes);
      voiceAudioPath = voiceFile;
      voiceAudioDataUrl = `data:${audioMime};base64,${Buffer.from(audioBytes).toString('base64')}`;
    }

    items.push({
      entityId: entity.id,
      type: entity.type,
      name: entity.name,
      tag: entity.tag,
      imagePath,
      imageDataUrl,
      voiceAudioPath,
      voiceAudioDataUrl,
      voicePrompt: entity.voicePrompt,
    });
  }

  return {
    projectId: input.projectId,
    imageModel: input.imageModel || 'default-image',
    ttsProvider: input.ttsProvider || 'edge',
    ttsVoice: input.ttsVoice || 'en-US-AriaNeural',
    items,
    approved: false,
    approvedAt: null,
  };
}

/**
 * Approve Part 4 assets and sync all generated sheets + voice audio samples
 * back into the Consistency Library.
 */
export function approveAssetsAndSync(
  _projectId: string,
  state: Part4AssetsState,
  deps: { consistencyStore: ConsistencyStore },
): { state: Part4AssetsState; syncedCount: number } {
  let syncedCount = 0;

  for (const item of state.items) {
    const existing = deps.consistencyStore.get(item.entityId);
    if (!existing) continue;
    const nextImages = Array.from(new Set([...existing.images, item.imagePath]));
    deps.consistencyStore.save({
      id: existing.id,
      type: existing.type,
      scope: existing.scope,
      projectId: existing.projectId,
      name: existing.name,
      tag: existing.tag,
      aliases: existing.aliases,
      prompt: existing.prompt,
      images: nextImages,
      sheetPath: existing.type === 'character' ? item.imagePath : existing.sheetPath,
      voiceId: existing.voiceId,
      voicePrompt: existing.voicePrompt,
      voiceAudioPath:
        existing.type === 'character'
          ? (item.voiceAudioPath ?? existing.voiceAudioPath)
          : existing.voiceAudioPath,
      note: 'Synced from Part 4 Asset Approval',
    });
    syncedCount++;
  }

  return {
    state: {
      ...state,
      approved: true,
      approvedAt: Date.now(),
    },
    syncedCount,
  };
}
