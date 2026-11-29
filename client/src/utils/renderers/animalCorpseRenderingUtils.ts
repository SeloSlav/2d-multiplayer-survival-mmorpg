import { AnimalCorpse as SpacetimeDBAnimalCorpse } from '../../generated/types';
import { imageManager } from './imageManager';
import { calculateShakeOffsets } from './shadowUtils';
import { renderCyberpunkAssetPlaceholder } from './cyberpunkAssetPlaceholder';
import { getWildlifeCutout, paintWildlifeCutout, type WildlifeCutout } from '../../engine/presentation/world2d/cutoutWildlife';

// Import release pattern spritesheets (4x4 layout) - used for most animals
import cableViperWalkingSheet from '../../assets/cable_viper_walking_release.png';
import foxWalkingAnimatedSheet from '../../assets/fox_walking_release.png';
import tundraWolfWalkingAnimatedSheet from '../../assets/tundra_wolf_walking_release.png';
import walrusWalkingAnimatedSheet from '../../assets/walrus_walking_release.png';
import ternWalkingAnimatedSheet from '../../assets/tern_walking_release.png';
import wolverineWalkingAnimatedSheet from '../../assets/wolverine_walking_release.png';
import caribouWalkingAnimatedSheet from '../../assets/caribou_walking_release.png';
import salmonSharkWalkingAnimatedSheet from '../../assets/salmon_shark_walking_release.png';
import jellyfishWalkingAnimatedSheet from '../../assets/jellyfish_walking_release.png';
// Alpine animals (4x4 release pattern)
import polarBearWalkingAnimatedSheet from '../../assets/polar_bear_walking_release.png';
import hareWalkingAnimatedSheet from '../../assets/hare_walking_release.png';
import snowyOwlWalkingAnimatedSheet from '../../assets/owl_walking_release.png';
// Crow (4x4 release pattern)
import crowWalkingAnimatedSheet from '../../assets/crow_walking_release.png';
import crabWalkingAnimatedSheet from '../../assets/crab_release_walking.png';
import voleWalkingAnimatedSheet from '../../assets/vole_walking_release.png';
import {
    usesSplitDirectionalSheets,
    getWildAnimalCorpseDirectionalSheetUrl,
    getWildAnimalDirectionalStripLayout,
} from './wildAnimalSplitSheetConfig';
import {
    getDirectionalWalkingStripSourceRect,
    DEFAULT_DIRECTIONAL_WALKING_STRIP_LAYOUT,
} from './npcDirectionalWalkingSheetAssets';

// Sprite sheet configuration for 4x4 sheets (Phase 6: 256x256, all animals)
const SPRITE_SHEET_CONFIG_4X4 = {
    sheetWidth: 256,
    sheetHeight: 256,
    sheetCols: 4,
    sheetRows: 4,
};

const FRAME_WIDTH_4X4 = Math.floor(SPRITE_SHEET_CONFIG_4X4.sheetWidth / SPRITE_SHEET_CONFIG_4X4.sheetCols);
const FRAME_HEIGHT_4X4 = Math.floor(SPRITE_SHEET_CONFIG_4X4.sheetHeight / SPRITE_SHEET_CONFIG_4X4.sheetRows);

// For 4x4 pattern: use frame 0, direction 0 (down-facing, first frame)
// This gives us a good corpse pose - then flip it upside down
const CORPSE_FRAME_4X4 = 0; // First animation frame
const CORPSE_DIRECTION_4X4 = 0; // Down-facing (row 0)

// Animal corpse dimensions and rendering constants
export const ANIMAL_CORPSE_HEIGHT = 96; // Height for interaction indicators
export const ANIMAL_CORPSE_COLLISION_RADIUS = 16; // From server-side constant

// --- Client-side animation tracking for animal corpse shakes (optimistic) ---
const clientAnimalCorpseShakeStartTimes = new Map<string, number>();
const lastKnownServerAnimalCorpseShakeTimes = new Map<string, number>();

const SHAKE_DURATION_MS = 200;
const SHAKE_INTENSITY_PX = 6;
const CORPSE_SPAWN_FLASH_MS = 140;
const ANIMAL_CORPSE_DESTRUCTION_DURATION_MS = 1000;
const ANIMAL_CORPSE_CHUNK_SLICE_LEVELS = 2;

/** Trigger animal corpse shake immediately (optimistic feedback) when player initiates a hit. */
export function triggerAnimalCorpseShakeOptimistic(corpseId: string): void {
  clientAnimalCorpseShakeStartTimes.set(corpseId, Date.now());
}

// Map species to their sprite sheets
// All animals use 4x4 pattern (256x256 sheet, 64x64 frames)
const speciesSpriteSheets: Record<string, string> = {
    // 4x4 release pattern animals
    'CinderFox': foxWalkingAnimatedSheet,
    'TundraWolf': tundraWolfWalkingAnimatedSheet,
    'ArcticWalrus': walrusWalkingAnimatedSheet,
    'Tern': ternWalkingAnimatedSheet,
    'Wolverine': wolverineWalkingAnimatedSheet,
    'Caribou': caribouWalkingAnimatedSheet,
    'SalmonShark': salmonSharkWalkingAnimatedSheet,
    'Jellyfish': jellyfishWalkingAnimatedSheet,
    'Crow': crowWalkingAnimatedSheet,
    // Alpine animals (4x4 release pattern)
    'PolarBear': polarBearWalkingAnimatedSheet,
    'Hare': hareWalkingAnimatedSheet,
    'SnowyOwl': snowyOwlWalkingAnimatedSheet,
    // BeachCrab: split directional sheets when enabled (see getCorpseSpriteSheet); else monolithic atlas
    'BeachCrab': crabWalkingAnimatedSheet,
    'Vole': voleWalkingAnimatedSheet,
    // CableViper uses 4x4 (same as other wildlife)
    'CableViper': cableViperWalkingSheet,
};

interface AnimalCorpseDestructionChunk {
  srcX: number;
  srcY: number;
  srcW: number;
  srcH: number;
  drawW: number;
  drawH: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  rotationSpeed: number;
  gravity: number;
}

interface AnimalCorpseDestructionEffect {
  corpseId: string;
  startTime: number;
  duration: number;
  chunks: AnimalCorpseDestructionChunk[];
  image: CanvasImageSource;
  flipY: boolean;
}

const activeAnimalCorpseDestructions = new Map<string, AnimalCorpseDestructionEffect>();
const animalCorpseDestructionsToRemove: string[] = [];

function sliceRectIntoChunks(
  x: number,
  y: number,
  w: number,
  h: number,
  level: number,
  maxLevel: number,
  out: Array<{ srcX: number; srcY: number; srcW: number; srcH: number }>
): void {
  if (level >= maxLevel || w < 8 || h < 8) {
    out.push({ srcX: x, srcY: y, srcW: w, srcH: h });
    return;
  }

  if (level % 2 === 0) {
    const mid = Math.floor(h / 2);
    sliceRectIntoChunks(x, y, w, mid, level + 1, maxLevel, out);
    sliceRectIntoChunks(x, y + mid, w, h - mid, level + 1, maxLevel, out);
  } else {
    const mid = Math.floor(w / 2);
    sliceRectIntoChunks(x, y, mid, h, level + 1, maxLevel, out);
    sliceRectIntoChunks(x + mid, y, w - mid, h, level + 1, maxLevel, out);
  }
}

function getCorpseFrameSourceBase(species: { tag: string }): { sx: number; sy: number; fw: number; fh: number } {
  if (usesSplitDirectionalSheets(species.tag)) {
    const layout =
      getWildAnimalDirectionalStripLayout(species.tag) ?? DEFAULT_DIRECTIONAL_WALKING_STRIP_LAYOUT;
    const r = getDirectionalWalkingStripSourceRect(0, layout);
    return { sx: r.sx, sy: r.sy, fw: r.sw, fh: r.sh };
  }
  return {
    sx: CORPSE_FRAME_4X4 * FRAME_WIDTH_4X4,
    sy: CORPSE_DIRECTION_4X4 * FRAME_HEIGHT_4X4,
    fw: FRAME_WIDTH_4X4,
    fh: FRAME_HEIGHT_4X4,
  };
}

function generateAnimalCorpseDestructionChunks(
  corpse: SpacetimeDBAnimalCorpse,
  renderWidth: number,
  renderHeight: number,
  cutoutFrame: HTMLCanvasElement | null,
): AnimalCorpseDestructionChunk[] {
  const srcRects: Array<{ srcX: number; srcY: number; srcW: number; srcH: number }> = [];
  sliceRectIntoChunks(0, 0, renderWidth, renderHeight, 0, ANIMAL_CORPSE_CHUNK_SLICE_LEVELS, srcRects);

  const { sx: sxBase, sy: syBase, fw: frameW, fh: frameH } = cutoutFrame
    ? { sx: 0, sy: 0, fw: cutoutFrame.width, fh: cutoutFrame.height }
    : getCorpseFrameSourceBase(corpse.animalSpecies);
  const scaleX = frameW / renderWidth;
  const scaleY = frameH / renderHeight;
  const baseSpeed = 3.5 + Math.random() * 3.5;
  const centerX = corpse.posX;
  const centerY = corpse.posY;

  return srcRects.map((rect) => {
    const chunkCenterX = centerX - renderWidth / 2 + rect.srcX + rect.srcW / 2;
    const chunkCenterY = centerY - renderHeight / 2 + rect.srcY + rect.srcH / 2;
    const dx = chunkCenterX - centerX;
    const dy = chunkCenterY - centerY;
    const angle = Math.atan2(dy, dx);
    const speed = baseSpeed * (0.75 + Math.random() * 0.55);

    return {
      srcX: sxBase + rect.srcX * scaleX,
      srcY: syBase + rect.srcY * scaleY,
      srcW: rect.srcW * scaleX,
      srcH: rect.srcH * scaleY,
      drawW: rect.srcW,
      drawH: rect.srcH,
      x: chunkCenterX,
      y: chunkCenterY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1.8 - Math.random() * 2.6,
      rotation: (Math.random() - 0.5) * 0.5,
      rotationSpeed: (Math.random() - 0.5) * 0.14,
      gravity: 0.2,
    };
  });
}

export function triggerAnimalCorpseDestructionEffect(corpse: SpacetimeDBAnimalCorpse): void {
  const corpseId = corpse.id.toString();
  if (activeAnimalCorpseDestructions.has(corpseId)) return;
  if (corpse.animalSpecies.tag === 'Bee') return;

  const renderSize = getCorpseRenderSize(corpse.animalSpecies);
  const cutout = getWildlifeCutout(corpse.animalSpecies.tag);
  const frame = cutout ? drawCutoutCorpseFrame(document.createElement('canvas'), cutout, renderSize) : null;
  const image = frame ?? imageManager.getImage(getCorpseSpriteSheet(corpse.animalSpecies));
  if (!image || (image instanceof HTMLImageElement && (!image.complete || image.naturalWidth === 0))) return;

  const effect: AnimalCorpseDestructionEffect = {
    corpseId,
    startTime: Date.now(),
    duration: ANIMAL_CORPSE_DESTRUCTION_DURATION_MS,
    chunks: generateAnimalCorpseDestructionChunks(corpse, renderSize.width, renderSize.height, frame),
    image,
    flipY: frame === null,
  };

  activeAnimalCorpseDestructions.set(corpseId, effect);
}

export function renderAnimalCorpseDestructionEffects(ctx: CanvasRenderingContext2D, nowMs: number): void {
  if (activeAnimalCorpseDestructions.size === 0) return;

  animalCorpseDestructionsToRemove.length = 0;

  activeAnimalCorpseDestructions.forEach((effect, corpseId) => {
    const elapsed = nowMs - effect.startTime;
    const progress = elapsed / effect.duration;
    if (progress >= 1) {
      animalCorpseDestructionsToRemove.push(corpseId);
      return;
    }

    const fadeStart = 0.45;
    const alphaMultiplier = progress > fadeStart ? 1 - (progress - fadeStart) / (1 - fadeStart) : 1;

    for (const chunk of effect.chunks) {
      chunk.vy += chunk.gravity;
      chunk.x += chunk.vx;
      chunk.y += chunk.vy;
      chunk.rotation += chunk.rotationSpeed;
      chunk.vx *= 0.98;

      if (alphaMultiplier < 0.02) continue;

      ctx.save();
      ctx.translate(chunk.x, chunk.y);
      ctx.rotate(chunk.rotation);
      if (effect.flipY) ctx.scale(1, -1);
      ctx.globalAlpha = alphaMultiplier;
      ctx.drawImage(
        effect.image,
        chunk.srcX, chunk.srcY, chunk.srcW, chunk.srcH,
        -chunk.drawW / 2, -chunk.drawH / 2, chunk.drawW, chunk.drawH
      );
      ctx.restore();
    }
  });

  for (const corpseId of animalCorpseDestructionsToRemove) {
    activeAnimalCorpseDestructions.delete(corpseId);
  }
}

// Get corpse render size based on species (match live animal sizes)
function getCorpseRenderSize(species: any): { width: number; height: number } {
    switch (species.tag) {
        case 'ArcticWalrus':
            return { width: 128, height: 128 };
        case 'TundraWolf':
            return { width: 128, height: 128 };
        case 'CinderFox':
            return { width: 128, height: 128 };
        case 'CableViper':
            return { width: 96, height: 96 };
        case 'BeachCrab':
            return { width: 64, height: 64 };
        case 'Bee':
            // Bees don't produce corpses (they just poof when killed by fire)
            // Return 0 size to skip rendering
            return { width: 0, height: 0 };
        case 'Jellyfish':
            // Jellyfish corpses - harvestable with Tidebreaker Blade
            return { width: 96, height: 96 };
        case 'Tern':
            return { width: 96, height: 96 }; // Medium-sized coastal bird
        case 'Crow':
            return { width: 88, height: 88 }; // Medium-sized inland bird
        case 'Vole':
            return { width: 48, height: 48 }; // Tiny rodent
        case 'Wolverine':
            return { width: 112, height: 112 }; // Stocky medium predator
        case 'Caribou':
            return { width: 128, height: 128 }; // Large herd herbivore
        case 'SalmonShark':
            return { width: 160, height: 160 }; // Large aquatic predator
        // Alpine animals
        case 'PolarBear':
            return { width: 160, height: 160 }; // Massive apex predator
        case 'Hare':
            return { width: 80, height: 80 }; // Small fast prey animal
        case 'SnowyOwl':
            return { width: 96, height: 96 }; // Medium aggressive flying bird
        default:
            return { width: 96, height: 96 };
    }
}

// Helper function to get sprite sheet for animal corpse
function getCorpseSpriteSheet(species: any): string {
    const directional = getWildAnimalCorpseDirectionalSheetUrl(species.tag);
    if (directional) return directional;
    return speciesSpriteSheets[species.tag] || foxWalkingAnimatedSheet;
}

const corpseFlashCanvas = document.createElement('canvas');

function paintFallen(
  ctx: CanvasRenderingContext2D, cutout: WildlifeCutout, width: number, height: number,
) {
  paintWildlifeCutout(ctx, cutout, {
    x: width / 2, y: height * 0.71, size: height, facing: 'right',
    time: 0, gait: 0, moving: false, fallen: true,
  });
}

function drawCutoutCorpseFrame(
  canvas: HTMLCanvasElement, cutout: WildlifeCutout, size: { width: number; height: number },
  flashAlpha = 0,
): HTMLCanvasElement | null {
  if (canvas.width !== size.width || canvas.height !== size.height) {
    canvas.width = size.width;
    canvas.height = size.height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size.width, size.height);
  paintFallen(ctx, cutout, size.width, size.height);
  if (flashAlpha > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha})`;
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.restore();
  }
  return canvas;
}

/**
 * Renders an animal corpse as a flipped animal sprite (facing right, upside down)
 */
export const renderAnimalCorpse = (
  ctx: CanvasRenderingContext2D,
  corpse: SpacetimeDBAnimalCorpse,
  currentTime: number
) => {
  // Bees don't produce corpses - they just disappear when killed by fire
  // Skip rendering entirely for bees (shouldn't happen, but just in case)
  if (corpse.animalSpecies.tag === 'Bee') {
    return;
  }

  // Canvas is already translated, so we use world coordinates directly
  const screenX = corpse.posX;
  const screenY = corpse.posY;

  const cutout = getWildlifeCutout(corpse.animalSpecies.tag);
  const spriteSheet = cutout ? null : imageManager.getImage(getCorpseSpriteSheet(corpse.animalSpecies));
  
  // Get render size for this species
  const renderSize = getCorpseRenderSize(corpse.animalSpecies);
  
  if (!cutout && (!spriteSheet || !spriteSheet.complete || spriteSheet.naturalWidth === 0)) {
    renderCyberpunkAssetPlaceholder(ctx, {
      x: screenX,
      y: screenY,
      width: renderSize.width,
      height: renderSize.height,
      nowMs: currentTime,
      shape: 'animal',
      label: 'BIO',
      alpha: 0.72,
      rotation: Math.PI,
    });
    return;
  }

  ctx.save();

  // Use calculateShakeOffsets for server + optimistic shake (consistent with barrels/trees)
  const entityWithLastHit = { lastHitTime: corpse.lastHitTime ?? null };
  const { shakeOffsetX: shakeX, shakeOffsetY: shakeY } = calculateShakeOffsets(
    entityWithLastHit,
    corpse.id.toString(),
    {
      clientStartTimes: clientAnimalCorpseShakeStartTimes,
      lastKnownServerTimes: lastKnownServerAnimalCorpseShakeTimes
    },
    SHAKE_DURATION_MS,
    SHAKE_INTENSITY_PX,
    undefined,
    { suppressRestartIfRecentClientShake: true }
  );

  // Move to corpse position with shake offset
  ctx.translate(screenX + shakeX, screenY + shakeY);
  const corpseSpawnedAtMs = Number(corpse.spawnedAt.microsSinceUnixEpoch / 1000n);
  const corpseFlashAgeMs = Math.max(0, currentTime - corpseSpawnedAtMs);
  const flash = corpseFlashAgeMs < CORPSE_SPAWN_FLASH_MS
    ? Math.min(0.95, 0.95 - corpseFlashAgeMs / CORPSE_SPAWN_FLASH_MS * 0.4)
    : 0;

  if (cutout) {
    ctx.translate(-renderSize.width / 2, -renderSize.height / 2);
    const frame = flash > 0 ? drawCutoutCorpseFrame(corpseFlashCanvas, cutout, renderSize, flash) : null;
    if (frame) ctx.drawImage(frame, 0, 0);
    else paintFallen(ctx, cutout, renderSize.width, renderSize.height);
    ctx.restore();
    return;
  }
  
  // Flip vertically only (upside down but still facing right)
  ctx.scale(1, -1);
  
  const { sx, sy, fw: frameWidth, fh: frameHeight } = getCorpseFrameSourceBase(corpse.animalSpecies);
  
  // Render the sprite frame (flipped vertically)
  ctx.drawImage(
    spriteSheet!,
    sx, sy, frameWidth, frameHeight,  // Source rect from sprite sheet
    -renderSize.width / 2, -renderSize.height / 2, renderSize.width, renderSize.height  // Dest rect
  );

  if (flash > 0) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(255, 255, 255, ${flash})`;
    ctx.fillRect(
      -renderSize.width / 2,
      -renderSize.height / 2,
      renderSize.width,
      renderSize.height
    );
    ctx.globalCompositeOperation = 'source-over';
  }

  ctx.restore();
};

// Export for use in interaction system
export const getAnimalCorpseInteractionBounds = (corpse: SpacetimeDBAnimalCorpse) => ({
  x: corpse.posX - ANIMAL_CORPSE_COLLISION_RADIUS,
  y: corpse.posY - ANIMAL_CORPSE_COLLISION_RADIUS,
  width: ANIMAL_CORPSE_COLLISION_RADIUS * 2,
  height: ANIMAL_CORPSE_COLLISION_RADIUS * 2,
});
