// One job step per picture: 4 portrait candidates, a 7-picture character sheet,
// or a 3-angle place sheet. Resumable and cached by description + variant.
import type { JobDefinition } from '../jobs/types';
import { FACE_VARIANTS } from '../../shared/characters';
import type { CharacterService } from './service';

export interface CharactersJobParams {
  projectId: string;
  entityId: string;
  action: 'portraits' | 'sheet' | 'place-sheet';
  /**
   * Per-enqueue nonce. Mirrors the demo job's "salt": pressing "New portraits"
   * with the same description must actually produce new pictures, while a
   * crash/restart resume still reuses the cache for this enqueue.
   */
  nonce?: string;
}

export function createCharactersJob(service: CharacterService): JobDefinition {
  return {
    id: 'characters.generate',
    title: 'Character Studio',
    build(params) {
      const input = params as unknown as CharactersJobParams;
      const variants = service.variantsFor(input.action);
      return variants.map((variant) => ({
        key: input.action + '-' + variant,
        title: input.action + ' · ' + variant,
        cacheKey: JSON.stringify({
          entityId: input.entityId,
          action: input.action,
          variant,
          nonce: input.nonce ?? null,
        }),
        async run(ctx) {
          const entity = service.findProfile(input.entityId);
          if (!entity) throw new Error('That character no longer exists');
          const isFace = (FACE_VARIANTS as readonly string[]).includes(variant);
          const result =
            input.action === 'portraits'
              ? await service.generatePortrait(entity, Number(variant.split('-')[1] ?? 1))
              : input.action === 'sheet'
                ? isFace
                  ? await service.generateFace(entity, variant)
                  : await service.generateView(entity, variant)
                : await service.generatePlaceAngle(entity, variant);
          for (const warning of result.warnings) ctx.log(warning);
          ctx.log('saved ' + result.asset.provider + '/' + result.asset.model);
          return { path: result.asset.path, provider: result.asset.provider, model: result.asset.model };
        },
      }));
    },
  };
}
