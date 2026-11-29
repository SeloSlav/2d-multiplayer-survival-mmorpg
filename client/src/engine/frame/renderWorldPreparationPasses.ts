import { mark } from '../../utils/profiler';
import { renderWorldBackground, renderShorelineOverlay } from '../../utils/renderers/worldRenderingUtils';
import { renderCyberpunkGridBackground } from '../../utils/renderers/cyberpunkGridBackground';
import { renderWaterPatches } from '../../utils/renderers/waterPatchRenderingUtils';
import { renderFertilizerPatches } from '../../utils/renderers/fertilizerPatchRenderingUtils';
import { renderFirePatches } from '../../utils/renderers/firePatchRenderingUtils';
import { renderPlacedExplosives } from '../../utils/renderers/explosiveRenderingUtils';
import { getTileTypeFromChunkData, isPlacementTooFar, worldPosToTileCoords } from '../../utils/renderers/placementRenderingUtils';
import { renderCampfire } from '../../utils/renderers/campfireRenderingUtils';
import { renderBarbecue } from '../../utils/renderers/barbecueRenderingUtils';
import {
  renderSeaStackUnderwaterSilhouette,
  renderSeaStackBottomOnly,
} from '../../utils/renderers/seaStackRenderingUtils';
import { renderSeaBarrelWaterShadowOnly } from '../../utils/renderers/barrelRenderingUtils';
import {
  updateUnderwaterEffects,
  renderUnderwaterEffectsUnder,
} from '../../utils/renderers/underwaterEffectsUtils';
import {
  renderUnderwaterShadowIfOverWater,
} from '../../utils/renderers/swimmingEffectsUtils';
import {
  getPlayerForRendering,
  isPlayerHovered,
  renderPlayer,
  getSpriteCoordinates,
} from '../../utils/renderers/playerRenderingUtils';
import { gameConfig, isPlayerMoving } from '../../config/gameConfig';
import { renderWaterOverlay } from '../../utils/renderers/waterOverlayUtils';
import { setShelterClippingData, setGlobalShadowsEnabled } from '../../utils/renderers/shadowUtils';
import { cutoutPlayerReady, drawCutoutPlayerFrame, resolveCutoutHeldItem, resolvePlayerHeldItem } from '../presentation/world2d/cutoutPlayer';
import { resolveWornArmor } from '../presentation/wornArmor';
import { getPlayerSwingProgress } from '../../utils/renderers/equippedItemRenderingUtils';
import type { ActiveEquipment, InventoryItem, ItemDefinition, Player } from '../../generated/types';

const TOTAL_SWIMMING_FRAMES = 24;

function isWorldPositionOverDeepSea(
  connection: any | null | undefined,
  worldX: number,
  worldY: number
): boolean {
  if (!connection) return false;
  const { tileX, tileY } = worldPosToTileCoords(worldX, worldY);
  return getTileTypeFromChunkData(connection, tileX, tileY) === 'DeepSea';
}

interface RenderWorldPreparationPassesOptions {
  ctx: CanvasRenderingContext2D;
  canvasWidth: number;
  canvasHeight: number;
  cameraOffsetX: number;
  cameraOffsetY: number;
  showFpsProfiler: boolean;
  allShadowsEnabled: boolean;
  shelterClippingData: any;
  localPlayer: any;
  visibleWorldTiles: Map<string, any>;
  showAutotileDebug: boolean;
  waterPatches: Map<string, any>;
  fertilizerPatches: Map<string, any>;
  firePatches: Map<string, any>;
  placedExplosives: Map<string, any>;
  nowMs: number;
  placementInfo: any;
  currentWorldMouseX: number | null;
  currentWorldMouseY: number | null;
  visibleCampfires: any[];
  visibleBarbecues: any[];
  visibleSeaStacks: any[];
  visibleBarrels: any[];
  currentCycleProgress: number;
  currentPredictedPosition: { x: number; y: number } | null;
  doodadImages: Map<string, any>;
  deltaTimeMs: number;
  waterTileLookup: Map<string, boolean>;
  seaTransitionTileLookup: Map<string, boolean>;
  swimmingPlayersForBottomHalf: any[];
  players: Map<string, any>;
  localPlayerId?: string;
  currentLocalFacingDirection?: string;
  remotePlayerInterpolation: any;
  lastPositionsRef: { current: Map<string, { x: number; y: number }> };
  swimmingPlayerScratchRef: { current: any };
  localPlayerScratchRef: { current: any };
  heroImage: HTMLImageElement | null;
  heroSprintImage: HTMLImageElement | null;
  heroIdleImage: HTMLImageElement | null;
  heroWaterImage: HTMLImageElement | null;
  heroCrouchImage: HTMLImageElement | null;
  heroDodgeImage: HTMLImageElement | null;
  currentIdleAnimationFrame: number;
  /** Walk/swim cycle while moving — matches main `renderYSortedEntities` player pass. */
  currentWalkingAnimationFrame: number;
  activeConnections: Map<string, any> | null | undefined;
  worldMousePos: { x: number | null; y: number | null };
  activeConsumableEffects: Map<string, any>;
  activeEquipments: ReadonlyMap<string, ActiveEquipment>;
  inventoryItems: ReadonlyMap<string, InventoryItem>;
  itemDefinitions: ReadonlyMap<string, ItemDefinition>;
  itemImages: ReadonlyMap<string, HTMLImageElement>;
  alwaysShowPlayerNames: boolean;
  localPlayerIsCrouching: boolean;
  localWaterEntryGraceActive: boolean;
  waterSurfaceEffectsEnabled: boolean;
  connection?: any | null;
}

export function renderWorldPreparationPasses({
  ctx,
  canvasWidth,
  canvasHeight,
  cameraOffsetX,
  cameraOffsetY,
  showFpsProfiler,
  allShadowsEnabled,
  shelterClippingData,
  localPlayer,
  visibleWorldTiles,
  showAutotileDebug,
  waterPatches,
  fertilizerPatches,
  firePatches,
  placedExplosives,
  nowMs,
  placementInfo,
  currentWorldMouseX,
  currentWorldMouseY,
  visibleCampfires,
  visibleBarbecues,
  visibleSeaStacks,
  visibleBarrels,
  currentCycleProgress,
  currentPredictedPosition,
  doodadImages,
  deltaTimeMs,
  waterTileLookup,
  seaTransitionTileLookup,
  swimmingPlayersForBottomHalf,
  players,
  localPlayerId,
  currentLocalFacingDirection,
  remotePlayerInterpolation,
  lastPositionsRef,
  swimmingPlayerScratchRef,
  localPlayerScratchRef,
  heroImage,
  heroSprintImage,
  heroIdleImage,
  heroWaterImage,
  heroCrouchImage,
  heroDodgeImage,
  currentIdleAnimationFrame,
  currentWalkingAnimationFrame,
  activeConnections,
  worldMousePos,
  activeConsumableEffects,
  activeEquipments,
  inventoryItems,
  itemDefinitions,
  itemImages,
  alwaysShowPlayerNames,
  localPlayerIsCrouching,
  localWaterEntryGraceActive,
  waterSurfaceEffectsEnabled,
  connection,
}: RenderWorldPreparationPassesOptions) {
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  renderCyberpunkGridBackground(ctx, canvasWidth, canvasHeight, cameraOffsetX, cameraOffsetY);
  ctx.save();
  ctx.translate(cameraOffsetX, cameraOffsetY);
  const t0 = mark(showFpsProfiler);

  setGlobalShadowsEnabled(allShadowsEnabled);
  setShelterClippingData(shelterClippingData);
  const isSnorkeling = localPlayer?.isSnorkeling ?? false;

  const worldBackgroundTimings = renderWorldBackground(
    ctx,
    cameraOffsetX,
    cameraOffsetY,
    canvasWidth,
    canvasHeight,
    visibleWorldTiles,
    showAutotileDebug,
    isSnorkeling,
    showFpsProfiler,
  );
  const t0a = mark(showFpsProfiler);

  renderWaterPatches(ctx, waterPatches, -cameraOffsetX, -cameraOffsetY, canvasWidth, canvasHeight);
  renderFertilizerPatches(ctx, fertilizerPatches, -cameraOffsetX, -cameraOffsetY, canvasWidth, canvasHeight);
  renderFirePatches(ctx, firePatches, -cameraOffsetX, -cameraOffsetY, canvasWidth, canvasHeight, nowMs);
  renderPlacedExplosives(ctx, placedExplosives, -cameraOffsetX, -cameraOffsetY, canvasWidth, canvasHeight, nowMs);
  const t1 = mark(showFpsProfiler);

  const isPlacementTooFarValue = Boolean(
    placementInfo &&
    localPlayer &&
    currentWorldMouseX !== null &&
    currentWorldMouseY !== null &&
    isPlacementTooFar(
      placementInfo,
      localPlayer.positionX,
      localPlayer.positionY,
      currentWorldMouseX,
      currentWorldMouseY,
    ),
  );

  if (allShadowsEnabled) {
    visibleCampfires.forEach((campfire) => {
      renderCampfire(ctx, campfire, nowMs, currentCycleProgress, true);
    });
    visibleBarbecues.forEach((barbecue) => {
      renderBarbecue(ctx, barbecue, nowMs, currentCycleProgress, true);
    });
  }

  if (isSnorkeling) {
    visibleSeaStacks.forEach((seaStack) => {
      renderSeaStackUnderwaterSilhouette(ctx, seaStack, currentCycleProgress);
    });
  } else {
    const localPlayerPositionForSeaStacks =
      currentPredictedPosition ?? (localPlayer ? { x: localPlayer.positionX, y: localPlayer.positionY } : null);
    visibleSeaStacks.forEach((seaStack) => {
      renderSeaStackBottomOnly(
        ctx,
        seaStack,
        doodadImages,
        currentCycleProgress,
        nowMs,
        localPlayerPositionForSeaStacks,
      );
    });
  }
  const t1a = mark(showFpsProfiler);

  if (isSnorkeling) {
    updateUnderwaterEffects(deltaTimeMs / 1000, -cameraOffsetX, -cameraOffsetY, canvasWidth, canvasHeight);
    renderUnderwaterEffectsUnder(ctx, -cameraOffsetX, -cameraOffsetY, canvasWidth, canvasHeight, nowMs);
  }
  const t1b = mark(showFpsProfiler);

  const isOnSeaTileForBarrels = (worldX: number, worldY: number): boolean => {
    const { tileX, tileY } = worldPosToTileCoords(worldX, worldY);
    return waterTileLookup.get(`${tileX},${tileY}`) ?? false;
  };

  if (allShadowsEnabled && !isSnorkeling) {
    visibleBarrels.forEach((barrel) => {
      renderSeaBarrelWaterShadowOnly(
        ctx,
        barrel,
        nowMs,
        currentCycleProgress,
        isOnSeaTileForBarrels,
        seaTransitionTileLookup,
      );
    });
  }

  // Split-render: bottom half must draw before the water overlay. This is NOT optional shadow work —
  // gating it on allShadowsEnabled hid the swimmer's legs whenever shadows were disabled.
  swimmingPlayersForBottomHalf.forEach((player) => {
    const playerId = player.identity.toHexString();
    const isLocalPlayer = localPlayerId === playerId;
    const playerForRendering = getPlayerForRendering(
      player,
      isLocalPlayer,
      currentPredictedPosition,
      currentLocalFacingDirection,
      remotePlayerInterpolation,
      localPlayerId,
      swimmingPlayerScratchRef.current,
    );
    const lastPos = lastPositionsRef.current?.get(playerId);
    const moving = isPlayerMoving(lastPos, playerForRendering.positionX, playerForRendering.positionY);
    const currentAnimFrame = moving ? currentWalkingAnimationFrame : currentIdleAnimationFrame;
    // Do not update lastPositionsRef here — the top-half pass runs later in the same frame and must
    // see the same previous position so `moving` matches. Updating here made the top use idle frames
    // while the bottom used walk frames (legs animating faster than the torso).
    const effectiveHeroImage = heroWaterImage || heroImage;

    if (effectiveHeroImage || cutoutPlayerReady()) {
      const isOnline = activeConnections ? activeConnections.has(playerId) : false;
      const isHovered = worldMousePos ? isPlayerHovered(worldMousePos.x, worldMousePos.y, playerForRendering) : false;
      const forceFullSpriteForLocalWaterEntry = isLocalPlayer && localWaterEntryGraceActive;

      const hsTileX = Math.floor(playerForRendering.positionX / gameConfig.tileSize);
      const hsTileY = Math.floor(playerForRendering.positionY / gameConfig.tileSize);
      const hsTileType = connection ? getTileTypeFromChunkData(connection, hsTileX, hsTileY) : null;
      const isSwimmingInHotSpringWater = hsTileType === 'HotSpringWater';
      const equipment = activeEquipments.get(playerId);
      const { itemDef, itemImg } = resolvePlayerHeldItem(equipment, isLocalPlayer, inventoryItems, itemDefinitions, itemImages);
      const item = equipment?.equippedItemInstanceId != null ? resolveCutoutHeldItem(itemDef, itemImg, {
        equipment, definitions: itemDefinitions, icons: itemImages, nowMs, isLocal: isLocalPlayer,
      }) : null;

      renderPlayer(
        ctx,
        playerForRendering,
        effectiveHeroImage,
        heroSprintImage || effectiveHeroImage,
        heroIdleImage || effectiveHeroImage,
        heroCrouchImage || effectiveHeroImage,
        heroWaterImage || heroImage || effectiveHeroImage,
        heroDodgeImage || effectiveHeroImage,
        isOnline,
        moving,
        isHovered,
        currentAnimFrame,
        nowMs,
        0,
        alwaysShowPlayerNames || isHovered,
        activeConsumableEffects,
        localPlayerId,
        false,
        currentCycleProgress,
        localPlayerIsCrouching,
        forceFullSpriteForLocalWaterEntry ? 'full' : 'bottom',
        false,
        0,
        false,
        isSnorkeling,
        undefined,
        true,
        undefined,
        isSwimmingInHotSpringWater,
        { armor: resolveWornArmor(equipment, inventoryItems, itemDefinitions), item,
          swing: item && equipment ? getPlayerSwingProgress(playerId, equipment, nowMs, localPlayerId) ?? 0 : 0 },
      );
    }
  });

  const drawSwimmerShadow = (player: Player, fallback: HTMLImageElement | null, moving: boolean, legacyFrame: number) => {
    const equipment = activeEquipments.get(player.identity.toHexString());
    const cutout = drawCutoutPlayerFrame({
      direction: player.direction,
      nowMs,
      moving,
      motion: 'swim',
      loadout: { armor: resolveWornArmor(equipment, inventoryItems, itemDefinitions) },
    });
    const image = cutout ?? fallback;
    if (!image) return;
    const { sx, sy } = cutout ? { sx: 0, sy: 0 } : getSpriteCoordinates(
      player, moving, legacyFrame, false, TOTAL_SWIMMING_FRAMES, false, false, true, false, 0);
    const x = player.positionX;
    const y = player.positionY;
    renderUnderwaterShadowIfOverWater(
      ctx, image, x, y, sx, sy, waterTileLookup, seaTransitionTileLookup,
      isWorldPositionOverDeepSea(connection, x, y), cutout ?? undefined);
  };

  if (allShadowsEnabled) {
    swimmingPlayersForBottomHalf.forEach(player => {
      const id = player.identity.toHexString();
      const isLocal = id === localPlayerId;
      const presented = getPlayerForRendering(
        player, isLocal, currentPredictedPosition, currentLocalFacingDirection, remotePlayerInterpolation,
        localPlayerId, swimmingPlayerScratchRef.current);
      const moving = isPlayerMoving(lastPositionsRef.current?.get(id), presented.positionX, presented.positionY);
      const crouching = isLocal && localPlayerIsCrouching !== undefined ? localPlayerIsCrouching : player.isCrouching;
      const fallback = (player.isOnWater ? heroWaterImage : crouching ? heroCrouchImage : heroImage) || heroImage;
      drawSwimmerShadow(presented, fallback, moving, moving ? currentWalkingAnimationFrame : currentIdleAnimationFrame);
    });

    if (isSnorkeling && localPlayer && currentPredictedPosition) {
      const { x, y } = currentPredictedPosition;
      const moving = isPlayerMoving(lastPositionsRef.current?.get(localPlayerId ?? ''), x, y);
      const presented = Object.assign(localPlayerScratchRef.current, localPlayer, {
        positionX: x,
        positionY: y,
        direction: currentLocalFacingDirection ?? localPlayer.direction,
      });
      drawSwimmerShadow(presented, heroWaterImage || heroImage, moving, 0);
    }

    players.forEach(player => {
      const id = player.identity.toHexString();
      if (id === localPlayerId || !player.isSnorkeling || player.isDead || player.isKnockedOut) return;
      const presented = getPlayerForRendering(
        player, false, null, undefined, remotePlayerInterpolation, localPlayerId, swimmingPlayerScratchRef.current);
      const moving = isPlayerMoving(lastPositionsRef.current?.get(id), presented.positionX, presented.positionY);
      drawSwimmerShadow(presented, heroWaterImage || heroImage, moving, currentIdleAnimationFrame);
    });
  }

  const t1c = mark(showFpsProfiler);

  if (!isSnorkeling && waterSurfaceEffectsEnabled) {
    const waterOverlayTimings = renderWaterOverlay(
      ctx,
      -cameraOffsetX,
      -cameraOffsetY,
      canvasWidth,
      canvasHeight,
      deltaTimeMs / 1000,
      visibleWorldTiles,
      undefined,
      showFpsProfiler,
    );
    const t1d = mark(showFpsProfiler);
    renderShorelineOverlay(ctx, cameraOffsetX, cameraOffsetY, canvasWidth, canvasHeight, isSnorkeling);
    const t2 = mark(showFpsProfiler);
    return {
      t0,
      t0a,
      t1,
      t1a,
      t1b,
      t1c,
      t1d,
      t2,
      worldCacheUpdateMs: worldBackgroundTimings.cacheUpdate,
      worldBaseTilesMs: worldBackgroundTimings.baseTiles,
      worldTransitionsMs: worldBackgroundTimings.transitions,
      worldDoodadsMs: worldBackgroundTimings.doodads,
      worldDoodadsTransitionChecksMs: worldBackgroundTimings.doodadsTransitionChecks,
      worldDoodadsSpawnEvaluationMs: worldBackgroundTimings.doodadsSpawnEvaluation,
      worldDoodadsBlurredDrawsMs: worldBackgroundTimings.doodadsBlurredDraws,
      worldDoodadsOpaqueDrawsMs: worldBackgroundTimings.doodadsOpaqueDraws,
      waterOverlayGridMs: waterOverlayTimings.grid,
      waterOverlayShaderMs: waterOverlayTimings.shader,
      waterOverlayMaskMs: waterOverlayTimings.mask,
      waterOverlayCompositeMs: waterOverlayTimings.composite,
      waterOverlayDrawMs: waterOverlayTimings.draw,
      isPlacementTooFarValue,
      isSnorkeling,
    };
  }
  const t2 = mark(showFpsProfiler);

  return {
    t0,
    t0a,
    t1,
    t1a,
    t1b,
    t1c,
    t1d: t1c,
    t2,
    worldCacheUpdateMs: worldBackgroundTimings.cacheUpdate,
    worldBaseTilesMs: worldBackgroundTimings.baseTiles,
    worldTransitionsMs: worldBackgroundTimings.transitions,
    worldDoodadsMs: worldBackgroundTimings.doodads,
    worldDoodadsTransitionChecksMs: worldBackgroundTimings.doodadsTransitionChecks,
    worldDoodadsSpawnEvaluationMs: worldBackgroundTimings.doodadsSpawnEvaluation,
    worldDoodadsBlurredDrawsMs: worldBackgroundTimings.doodadsBlurredDraws,
    worldDoodadsOpaqueDrawsMs: worldBackgroundTimings.doodadsOpaqueDraws,
    waterOverlayGridMs: 0,
    waterOverlayShaderMs: 0,
    waterOverlayMaskMs: 0,
    waterOverlayCompositeMs: 0,
    waterOverlayDrawMs: 0,
    isPlacementTooFarValue,
    isSnorkeling,
  };
}
