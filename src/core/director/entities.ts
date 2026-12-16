import { z } from 'zod';
import type {
  ApproveEntitiesResult,
  GeneratedCastAndWorld,
  ProjectSetupInput,
  StoryBibleDraft,
} from '../../shared/director';
import type { ConsistencyEntity } from '../../shared/libraries';
import { extractJsonObject } from '../ai/json';
import { normalizeTagHandle, type ConsistencyStore } from '../consistency';
import type { StudioService } from '../studio/service';
import type { DirectorLlmDeps } from './bible';
import { parseScript } from '../script';

const GeneratedCharacterSchema = z.object({
  name: z.string().trim().min(1).max(80),
  tag: z.string().trim().min(1).max(64),
  role: z.string().trim().min(1).max(80),
  bio: z.string().trim().min(4).max(600),
  relationships: z.array(z.string().trim().min(1)).max(12),
  face: z.string().trim().min(2).max(200),
  body: z.string().trim().min(2).max(200),
  attire: z.string().trim().min(2).max(200),
  voicePrompt: z.string().trim().min(2).max(200),
  voiceStyle: z.string().trim().min(2).max(120),
  suggestedVoice: z.string().trim().min(2).max(80),
});

const GeneratedWorldEntitySchema = z.object({
  type: z.enum(['place', 'building', 'object', 'tool']),
  name: z.string().trim().min(1).max(80),
  tag: z.string().trim().min(1).max(64),
  description: z.string().trim().min(4).max(400),
  visualPrompt: z.string().trim().min(4).max(400),
});

export const GeneratedCastAndWorldSchema = z.object({
  characters: z.array(GeneratedCharacterSchema).min(1).max(20),
  places: z.array(GeneratedWorldEntitySchema).max(20),
  buildings: z.array(GeneratedWorldEntitySchema).max(20),
  objects: z.array(GeneratedWorldEntitySchema).max(20),
  tools: z.array(GeneratedWorldEntitySchema).max(20),
});

export async function generateCastAndWorld(
  input: { setup: ProjectSetupInput; bible: StoryBibleDraft },
  deps: DirectorLlmDeps = {},
): Promise<GeneratedCastAndWorld> {
  if (deps.runLlm) {
    const prompt = [
      'You are the Director LLM. Return ONLY a single JSON object with keys: characters, places, buildings, objects, tools.',
      'Each character must have: name, tag (@handle), role, bio, relationships (array), face, body, attire, voicePrompt, voiceStyle, suggestedVoice.',
      'Each place/building/object/tool must have: type ("place"|"building"|"object"|"tool"), name, tag (@handle), description, visualPrompt.',
      `Story Bible:\n${input.bible.rawText.slice(0, 4000)}`,
      `Source story and declarations:\n${input.setup.storyInputText.slice(0, 6000)}`,
      `Style: ${input.setup.visualStyle} | Cultural Version: ${input.setup.culturalVersion}`,
    ].join('\n\n');

    try {
      const res = await deps.runLlm(prompt);
      const extracted = extractJsonObject(res.text);
      const parsed = GeneratedCastAndWorldSchema.parse(extracted ?? JSON.parse(res.text));
      return { ...parsed, provider: res.provider, model: res.model };
    } catch {
      // Fall through to deterministic schema-validated cast & world
    }
  }

  const source = parseScript(input.setup.storyInputText);
  if (source.cast.length || source.places.length) {
    return {
      characters: source.cast.map(({ name, description }) => ({
        name, tag: normalizeTagHandle(name), role: 'Declared character', bio: description,
        relationships: [], face: 'Unspecified', body: 'Unspecified', attire: 'Unspecified',
        voicePrompt: 'Unspecified', voiceStyle: 'Unspecified', suggestedVoice: '',
      })),
      places: source.places.map(({ name, description }) => ({
        type: 'place', name, tag: normalizeTagHandle(name), description, visualPrompt: description,
      })),
      buildings: [], objects: [], tools: [], provider: 'local-director', model: 'source-declarations',
    };
  }
  const slug = normalizeTagHandle(input.bible.title).slice(1, 16) || 'story';
  const base = GeneratedCastAndWorldSchema.parse({
    characters: [
      {
        name: 'Lin Mei',
        tag: `@lin_mei_${slug}`,
        role: 'Protagonist',
        bio: `Resourceful lead navigating the central conflict of ${input.bible.title}.`,
        relationships: ['Mentor to @kai_ren', 'Rival of @magistrate_zhou'],
        face: 'Expressive dark eyes, determined brow, faint scar near left temple',
        body: 'Athletic, agile posture',
        attire: `${input.setup.culturalVersion} layered traveler coat in muted indigo and brass trim`,
        voicePrompt: 'Warm, focused alto with steady cadence',
        voiceStyle: 'Measured & resolute',
        suggestedVoice: 'en-US-AriaNeural',
      },
      {
        name: 'Kai Ren',
        tag: `@kai_ren_${slug}`,
        role: 'Ally',
        bio: 'Observant chronicler and tactician who keeps the group grounded.',
        relationships: ['Trusted companion of @lin_mei'],
        face: 'Sharp cheekbones, warm amber eyes, slight grin',
        body: 'Lean build',
        attire: 'Practical courier vest with leather satchel',
        voicePrompt: 'Crisp, upbeat tenor with quick delivery',
        voiceStyle: 'Witty & alert',
        suggestedVoice: 'en-US-GuyNeural',
      },
    ],
    places: [
      {
        type: 'place',
        name: 'Lantern Courtyard',
        tag: `@lantern_courtyard_${slug}`,
        description: `Primary gathering square in ${input.setup.culturalVersion} aesthetic.`,
        visualPrompt: `${input.setup.visualStyle} wide courtyard, wet stone cobbles, warm paper lanterns`,
      },
    ],
    buildings: [
      {
        type: 'building',
        name: 'Archive Pavilion',
        tag: `@archive_pavilion_${slug}`,
        description: 'Timber-and-stone hall housing scrolls and blueprints.',
        visualPrompt: `${input.setup.visualStyle} multi-tiered pavilion, carved eaves, warm interior glow`,
      },
    ],
    objects: [
      {
        type: 'object',
        name: 'Brass Seal',
        tag: `@brass_seal_${slug}`,
        description: 'Engraved heirloom token unlocking restricted gates.',
        visualPrompt: 'Detailed engraved brass medallion, weathered patina, macro lighting',
      },
    ],
    tools: [
      {
        type: 'tool',
        name: 'Surveyor Compass',
        tag: `@surveyor_compass_${slug}`,
        description: 'Precision brass-and-glass navigation instrument.',
        visualPrompt: 'Ornate brass surveyor compass with glowing needle, studio close-up',
      },
    ],
  });

  return {
    ...base,
    provider: 'local-director',
    model: 'cast-and-world-template',
  };
}

/**
 * On Approve:
 * 1. Ensure Studio folder tree exists and generate the master .docx (Step 31).
 * 2. Register all approved Characters (with Voice profiles), Places, Buildings,
 *    Objects, and Tools in the Consistency Library.
 */
export async function approveCastAndWorld(
  projectId: string,
  generated: GeneratedCastAndWorld,
  deps: {
    studioService: StudioService;
    consistencyStore: ConsistencyStore;
  },
): Promise<ApproveEntitiesResult> {
  const state = deps.studioService.state(projectId);
  if (!state) throw new Error(`Studio project not found: ${projectId}`);

  // Update snapshot cast/places for master .docx & regenerate folder/docx
  const docResult = await deps.studioService.regenerateDoc(projectId);
  const docxPath = docResult.path ?? '';

  const registered: ConsistencyEntity[] = [];

  for (const ch of generated.characters) {
    // Register distinct Voice profile first
    const voiceEntity = deps.consistencyStore.save({
      type: 'voice',
      scope: 'project',
      projectId,
      name: `${ch.name} Voice`,
      tag: `${normalizeTagHandle(ch.tag)}_voice`,
      prompt: `${ch.voicePrompt} (${ch.voiceStyle}) — ${ch.suggestedVoice}`,
      note: 'Registered from Director Studio approval',
    });
    registered.push(voiceEntity);

    const charPrompt = [
      `${ch.role}: ${ch.bio}`,
      `Face: ${ch.face}`,
      `Body: ${ch.body}`,
      `Attire: ${ch.attire}`,
      ch.relationships.length > 0 ? `Relationships: ${ch.relationships.join('; ')}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    const charEntity = deps.consistencyStore.save({
      type: 'character',
      scope: 'project',
      projectId,
      name: ch.name,
      tag: ch.tag,
      prompt: charPrompt,
      voiceId: voiceEntity.id,
      voicePrompt: `${ch.voicePrompt} (${ch.voiceStyle})`,
      note: 'Registered from Director Studio approval',
    });
    registered.push(charEntity);
  }

  const worldGroups = [
    ...generated.places,
    ...generated.buildings,
    ...generated.objects,
    ...generated.tools,
  ];
  for (const item of worldGroups) {
    const saved = deps.consistencyStore.save({
      type: item.type,
      scope: 'project',
      projectId,
      name: item.name,
      tag: item.tag,
      prompt: `${item.description} | ${item.visualPrompt}`,
      note: 'Registered from Director Studio approval',
    });
    registered.push(saved);
  }

  return {
    projectId,
    folderPath: state.folder?.folderPath ?? '',
    docxPath,
    registeredCount: registered.length,
    entities: registered,
  };
}
