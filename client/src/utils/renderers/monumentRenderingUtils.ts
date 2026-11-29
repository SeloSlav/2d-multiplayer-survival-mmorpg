/**
 * monumentRenderingUtils.ts
 * 
 * Rendering utility for all monument structures in the game.
 * Handles both:
 * - Static monuments: Defined in client config (e.g., compound buildings, guard posts)
 * - Dynamic monuments: Generated during world creation (e.g., shipwrecks on beaches)
 * 
 * Server handles collision detection for all monuments.
 */

import React from 'react';
import { 
    CompoundBuilding, 
    COMPOUND_BUILDINGS, 
    getBuildingWorldPosition 
} from '../../config/compoundBuildings';
import { drawDynamicGroundShadow } from './shadowUtils';
import { SEA_BARREL_WATER_CONFIG } from './barrelRenderingUtils';
import { getPaintedScenerySource } from '../../engine/presentation/world2d/paintedScenery';
import { paintCutoutFlame } from '../../engine/presentation/world2d/cutoutFlame';
import { getStaticMonumentCampfireFireAnchorWorld } from './campfireRenderingUtils';
import { isCampfireFireWebGLOverlayAvailable } from './campfireFireOverlayUtils';

/** Isometric hut/lodge doodads: footprint extends down-right; shadow needs R(45° CW) * S(1, 0.5).
 * Alpine village buildings (av_lodge, av_hut, av_banya) excluded - they use normal dynamic shadows. */
const ISOMETRIC_DOODAD_IMAGES = new Set([
  'fv_lodge.png', 'fv_hut2.png', 'fv_hut3.png',
  'hv_lodge.png', 'hv_hut2.png', 'hv_hut3.png',
  'ws_station.png', 'ws_radar.png', // Weather station (central building + radar dishes)
  'wbg_hermit_hut.png', 'hs_shack.png',
  // Whale Bone Graveyard monument parts (ancient whale bones on beach)
  'wbg_ribcage.png', 'wbg_skull.png', 'wbg_spine.png', 'wbg_jawbone.png',
]);

// Image cache for compound buildings (same pattern as alkStationRenderingUtils.ts)
const buildingImages: Map<string, HTMLImageElement> = new Map();
const loadingImages: Set<string> = new Set();
// Track images that failed to load or don't have loaders to prevent infinite retry loops
const failedImages: Set<string> = new Set();

/**
 * Load a single building image with explicit dynamic import
 */
function loadImage(imageName: string, loadOriginal?: () => Promise<{ default: string }>): void {
    if (buildingImages.has(imageName) || loadingImages.has(imageName) || failedImages.has(imageName)) return;

    loadingImages.add(imageName);
    const fetchImage = (source: string) => new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = source;
    });
    const load = async () => {
        const painted = getPaintedScenerySource(imageName);
        if (painted) {
            try {
                return await fetchImage(painted);
            } catch (error) {
                if (!loadOriginal) throw error;
            }
        }
        if (!loadOriginal) throw new Error('No image source for ' + imageName);
        return fetchImage((await loadOriginal()).default);
    };
    void load().then((img) => {
        buildingImages.set(imageName, img);
    }).catch((err) => {
        failedImages.add(imageName);
        console.error('[Monument] Failed to load image', imageName, err);
    }).finally(() => loadingImages.delete(imageName));
}

/**
 * ALK central compound + on-site monument props — fetch these first so production CDN
 * bandwidth and decode queue prioritize the densest player hub (large PNGs).
 * Safe to call multiple times; loadImage dedupes.
 */
export function preloadAlkCompoundCriticalImages(): void {
    loadImage('shed.png', () => import('../../assets/doodads/shed.png?url'));
    loadImage('garage.png', () => import('../../assets/doodads/garage.png?url'));
    loadImage('warehouse.png', () => import('../../assets/doodads/warehouse.png?url'));
    loadImage('barracks.png', () => import('../../assets/doodads/barracks.png?url'));
    loadImage('fuel_depot.png', () => import('../../assets/doodads/fuel_depot.png?url'));
    loadImage('alk_food_processor.png', () => import('../../assets/doodads/alk_food_processor.png?url'));
    loadImage('alk_weapons_depot.png', () => import('../../assets/doodads/alk_weapons_depot.png?url'));
}

function scheduleNonCriticalMonumentPreload(run: () => void): void {
    if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(() => run(), { timeout: 2500 });
    } else {
        setTimeout(run, 32);
    }
}

function preloadRemainingMonumentImages(): void {
    // Shipwreck monument images (hull1, hull2, hull3, etc.)
    loadImage('hull1.png', () => import('../../assets/doodads/hull1.png?url'));
    loadImage('hull2.png', () => import('../../assets/doodads/hull2.png?url'));
    loadImage('hull3.png', () => import('../../assets/doodads/hull3.png?url'));
    loadImage('hull4.png', () => import('../../assets/doodads/hull4.png?url'));
    loadImage('hull5.png', () => import('../../assets/doodads/hull5.png?url'));
    loadImage('hull6.png', () => import('../../assets/doodads/hull6.png?url'));
    loadImage('hull7.png', () => import('../../assets/doodads/hull7.png?url'));
    
    // Fishing village monument images (Aleut-style village)
    loadImage('fv_campfire.png', () => import('../../assets/doodads/fv_campfire.png?url')); // Visual campfire at center
    loadImage('fv_lodge.png', () => import('../../assets/doodads/fv_lodge.png?url'));
    loadImage('fv_hut2.png', () => import('../../assets/doodads/fv_hut2.png?url'));
    loadImage('fv_hut3.png', () => import('../../assets/doodads/fv_hut3.png?url'));
    loadImage('fv_drying_rack.png', () => import('../../assets/doodads/fv_drying_rack.png?url'));
    
    // Whale Bone Graveyard monument images (ancient whale bone graveyard on beach)
    // Note: Campfire is a functional monument placeable, not a visual doodad
    loadImage('wbg_ribcage.png', () => import('../../assets/doodads/wbg_ribcage.png?url'));
    loadImage('wbg_skull.png', () => import('../../assets/doodads/wbg_skull.png?url'));
    loadImage('wbg_spine.png', () => import('../../assets/doodads/wbg_spine.png?url'));
    loadImage('wbg_jawbone.png', () => import('../../assets/doodads/wbg_jawbone.png?url'));
    loadImage('wbg_hermit_hut.png', () => import('../../assets/doodads/wbg_hermit_hut.png?url'));
    
    // Hunting Village monument images (boreal Aleutian-style hunting village in forest)
    // Uses fv_campfire.png for the campfire (shared with fishing village)
    loadImage('hv_lodge.png', () => import('../../assets/doodads/hv_lodge.png?url'));
    loadImage('hv_hut2.png', () => import('../../assets/doodads/hv_hut2.png?url'));
    loadImage('hv_hut3.png', () => import('../../assets/doodads/hv_hut3.png?url'));
    loadImage('hv_drying_rack.png', () => import('../../assets/doodads/hv_drying_rack.png?url'));
    loadImage('scarecrow.png', () => import('../../assets/doodads/scarecrow.png?url'));
    
    // Crashed Research Drone monument images (tundra crash site)
    loadImage('cd_drone.png', () => import('../../assets/doodads/cd_drone.png?url'));
    
    // Hot Spring monument images (abandoned bath house shack)
    loadImage('hs_shack.png', () => import('../../assets/doodads/hs_shack.png?url'));
    
    // Weather Station monument images (central building + alpine radar dishes)
    loadImage('ws_station.png', () => import('../../assets/doodads/ws_station.png?url'));
    loadImage('ws_radar.png', () => import('../../assets/doodads/ws_radar.png?url'));
    
    // Wolf Den monument images (tundra wolf mound)
    loadImage('wd_mound.png', () => import('../../assets/doodads/wd_mound.png?url'));
    
    // Alpine Village monument images (lodge, huts, banya, campfire + scatter doodads)
    loadImage('av_lodge.png', () => import('../../assets/doodads/av_lodge.png?url'));
    loadImage('av_campfire.png', () => import('../../assets/doodads/av_campfire.png?url'));
    loadImage('av_hut.png', () => import('../../assets/doodads/av_hut.png?url'));
    loadImage('av_banya.png', () => import('../../assets/doodads/av_banya.png?url'));
    loadImage('av_drying_rack.png', () => import('../../assets/doodads/av_drying_rack.png?url'));
    loadImage('av_weather_station_mast.png', () => import('../../assets/doodads/av_weather_station_mast.png?url'));

    // Aleutian whale oil road lampposts (along dirt roads)
    loadImage('road_lamp.png', () => import('../../assets/doodads/road_lamp.png?url'));
    loadImage('road_lamp_off.png', () => import('../../assets/doodads/road_lamp_off.png?url'));
}

/**
 * Preload monument images: compound/ALK hub first, then defer other monuments so production
 * does not starve the central compound behind dozens of parallel chunk fetches.
 */
export function preloadMonumentImages(): void {
    preloadAlkCompoundCriticalImages();
    scheduleNonCriticalMonumentPreload(preloadRemainingMonumentImages);
}

/**
 * Get a building's image, triggering load if needed
 * PERFORMANCE FIX: Prevents infinite retry loops for missing/unknown images
 */
export function getBuildingImage(imagePath: string): HTMLImageElement | null {
    // Fast path: already loaded
    const img = buildingImages.get(imagePath);
    if (img) return img;
    
    // Skip if already loading or known to have failed
    if (loadingImages.has(imagePath) || failedImages.has(imagePath)) {
        return null;
    }
    
    // Image not loaded and not loading - try to trigger load
        const imageMap: Record<string, () => Promise<{ default: string }>> = {
            'shed.png': () => import('../../assets/doodads/shed.png?url'),
            'garage.png': () => import('../../assets/doodads/garage.png?url'),
            'alk_food_processor.png': () => import('../../assets/doodads/alk_food_processor.png?url'),
            'alk_weapons_depot.png': () => import('../../assets/doodads/alk_weapons_depot.png?url'),
            'warehouse.png': () => import('../../assets/doodads/warehouse.png?url'),
            'barracks.png': () => import('../../assets/doodads/barracks.png?url'),
            'fuel_depot.png': () => import('../../assets/doodads/fuel_depot.png?url'),
            
            // Shipwreck monument images (hull1, hull2, hull3, etc.)
            'hull1.png': () => import('../../assets/doodads/hull1.png?url'),
            'hull2.png': () => import('../../assets/doodads/hull2.png?url'),
            'hull3.png': () => import('../../assets/doodads/hull3.png?url'),
            'hull4.png': () => import('../../assets/doodads/hull4.png?url'),
            'hull5.png': () => import('../../assets/doodads/hull5.png?url'),
            'hull6.png': () => import('../../assets/doodads/hull6.png?url'),
            'hull7.png': () => import('../../assets/doodads/hull7.png?url'),
            
            // Fishing village monument images (Aleut-style village)
            'fv_campfire.png': () => import('../../assets/doodads/fv_campfire.png?url'), // Visual campfire at center
            'fv_lodge.png': () => import('../../assets/doodads/fv_lodge.png?url'),
            'fv_hut2.png': () => import('../../assets/doodads/fv_hut2.png?url'),
            'fv_hut3.png': () => import('../../assets/doodads/fv_hut3.png?url'),
            'fv_drying_rack.png': () => import('../../assets/doodads/fv_drying_rack.png?url'),
            
            // Whale Bone Graveyard monument images (ancient whale bone graveyard on beach)
            // Note: Campfire is a functional monument placeable, not a visual doodad
            'wbg_ribcage.png': () => import('../../assets/doodads/wbg_ribcage.png?url'),
            'wbg_skull.png': () => import('../../assets/doodads/wbg_skull.png?url'),
            'wbg_spine.png': () => import('../../assets/doodads/wbg_spine.png?url'),
            'wbg_jawbone.png': () => import('../../assets/doodads/wbg_jawbone.png?url'),
            'wbg_hermit_hut.png': () => import('../../assets/doodads/wbg_hermit_hut.png?url'),
            
            // Hunting Village monument images (boreal Aleutian-style hunting village in forest)
            // Uses fv_campfire.png for the campfire (shared with fishing village)
            'hv_lodge.png': () => import('../../assets/doodads/hv_lodge.png?url'),
            'hv_hut2.png': () => import('../../assets/doodads/hv_hut2.png?url'),
            'hv_hut3.png': () => import('../../assets/doodads/hv_hut3.png?url'),
            'hv_drying_rack.png': () => import('../../assets/doodads/hv_drying_rack.png?url'),
            'scarecrow.png': () => import('../../assets/doodads/scarecrow.png?url'),
            
            // Crashed Research Drone monument images (tundra crash site)
            'cd_drone.png': () => import('../../assets/doodads/cd_drone.png?url'),
            
            // Hot Spring monument images (abandoned bath house shack)
            'hs_shack.png': () => import('../../assets/doodads/hs_shack.png?url'),
            
            // Weather Station monument images (central building + alpine radar dishes)
            'ws_station.png': () => import('../../assets/doodads/ws_station.png?url'),
            'ws_radar.png': () => import('../../assets/doodads/ws_radar.png?url'),
            
            // Wolf Den monument images (tundra wolf mound)
            'wd_mound.png': () => import('../../assets/doodads/wd_mound.png?url'),
            
            // Alpine Village monument images (lodge, huts, banya, campfire + scatter doodads)
            'av_lodge.png': () => import('../../assets/doodads/av_lodge.png?url'),
            'av_campfire.png': () => import('../../assets/doodads/av_campfire.png?url'),
            'av_hut.png': () => import('../../assets/doodads/av_hut.png?url'),
            'av_banya.png': () => import('../../assets/doodads/av_banya.png?url'),
            'av_drying_rack.png': () => import('../../assets/doodads/av_drying_rack.png?url'),
            'av_weather_station_mast.png': () => import('../../assets/doodads/av_weather_station_mast.png?url'),

            // Aleutian whale oil road lampposts (along dirt roads)
            'road_lamp.png': () => import('../../assets/doodads/road_lamp.png?url'),
            'road_lamp_off.png': () => import('../../assets/doodads/road_lamp_off.png?url'),
        };
    
        const loader = imageMap[imagePath];
        if (loader || getPaintedScenerySource(imagePath)) {
            if (import.meta.env.DEV) {
                console.log(`[Monument] Starting load for: ${imagePath}`);
            }
            loadImage(imagePath, loader);
    } else {
        // No loader for this image - mark as failed to prevent retry spam
        // Log only once to notify developers
        console.warn(`[Monument] No loader configured for: ${imagePath} - skipping`);
        failedImages.add(imagePath);
    }
    
    return null;
}

// Color palette for placeholder buildings (cycles through these)
const PLACEHOLDER_COLORS = [
    { fill: 'rgba(70, 130, 180, 0.4)', stroke: 'rgba(70, 130, 180, 0.9)' },   // Steel Blue
    { fill: 'rgba(178, 102, 255, 0.4)', stroke: 'rgba(178, 102, 255, 0.9)' }, // Purple
    { fill: 'rgba(255, 165, 0, 0.4)', stroke: 'rgba(255, 165, 0, 0.9)' },     // Orange
    { fill: 'rgba(50, 205, 50, 0.4)', stroke: 'rgba(50, 205, 50, 0.9)' },     // Lime Green
    { fill: 'rgba(255, 99, 71, 0.4)', stroke: 'rgba(255, 99, 71, 0.9)' },     // Tomato Red
    { fill: 'rgba(0, 206, 209, 0.4)', stroke: 'rgba(0, 206, 209, 0.9)' },     // Turquoise
];

// Get a consistent color for a building based on its ID
function getPlaceholderColor(buildingId: string): { fill: string; stroke: string } {
    let hash = 0;
    for (let i = 0; i < buildingId.length; i++) {
        hash = ((hash << 5) - hash) + buildingId.charCodeAt(i);
        hash = hash & hash;
    }
    return PLACEHOLDER_COLORS[Math.abs(hash) % PLACEHOLDER_COLORS.length];
}

/**
 * Lightweight placeholder while monument textures resolve (production-safe: no text,
 * minimal paths). Matches diegetic "implant still resolving" without hammering fillText.
 */
function renderPlaceholder(
    ctx: CanvasRenderingContext2D,
    building: CompoundBuilding,
    worldX: number,
    worldY: number,
    nowMs?: number
): void {
    const drawX = worldX - building.width / 2;
    const drawY = worldY - building.height + building.anchorYOffset;
    const color = getPlaceholderColor(building.id);
    const pulse = nowMs != null ? 0.62 + Math.sin(nowMs / 180) * 0.18 : 0.72;

    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.shadowColor = color.stroke;
    ctx.shadowBlur = 12;
    ctx.fillStyle = color.fill;
    ctx.fillRect(drawX, drawY, building.width, building.height);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color.stroke;
    ctx.lineWidth = 2;
    ctx.strokeRect(drawX, drawY, building.width, building.height);
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.moveTo(drawX, drawY);
    ctx.lineTo(drawX + building.width, drawY + building.height);
    ctx.moveTo(drawX + building.width, drawY);
    ctx.lineTo(drawX, drawY + building.height);
    ctx.stroke();
    ctx.restore();

    if (import.meta.env.DEV) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 0, 0, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        const collisionY = worldY - building.collisionYOffset;
        ctx.arc(worldX, collisionY, building.collisionRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }
}

/** Water line config for monuments in water (e.g. weather station radar) - matches barrel style */
const MONUMENT_WATER_LINE = {
    WAVE_AMPLITUDE: 1.5,
    WAVE_FREQUENCY: 0.003,
    WAVE_SECONDARY_AMPLITUDE: 0.8,
    WAVE_SECONDARY_FREQUENCY: 0.005,
};

/** Per-sprite waterline: fraction from sprite top; line drawn between width fractions (narrow for thin radar mast). */
function getMonumentWaterLineLayout(imagePath: string): { fraction: number; lineStartFrac: number; lineEndFrac: number } {
    if (imagePath === 'ws_radar.png') {
        // Tall lattice legs: line near feet only; narrow segment matches tower width (not full 512px canvas)
        return { fraction: 0.9, lineStartFrac: 0.38, lineEndFrac: 0.62 };
    }
    if (imagePath === 'av_weather_station_mast.png') {
        return { fraction: 0.84, lineStartFrac: 0.22, lineEndFrac: 0.78 };
    }
    return { fraction: 0.78, lineStartFrac: 0.15, lineEndFrac: 0.85 };
}

let monumentWaterOffscreen: OffscreenCanvas | HTMLCanvasElement | null = null;
let monumentWaterOffscreenCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;

function getMonumentWaterOffscreenCanvas(
    width: number,
    height: number
): { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } {
    if (!monumentWaterOffscreen || monumentWaterOffscreen.width < width || monumentWaterOffscreen.height < height) {
        if (monumentWaterOffscreen) {
            monumentWaterOffscreen.width = 0;
            monumentWaterOffscreen.height = 0;
        }
        try {
            monumentWaterOffscreen = new OffscreenCanvas(width, height);
        } catch {
            monumentWaterOffscreen = document.createElement('canvas');
            monumentWaterOffscreen.width = width;
            monumentWaterOffscreen.height = height;
        }
        monumentWaterOffscreenCtx = monumentWaterOffscreen.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    }
    return { canvas: monumentWaterOffscreen, ctx: monumentWaterOffscreenCtx! };
}

/**
 * Sea-barrel-style water: tinted + darkened below a wavy line, then normal above (respects PNG alpha).
 * Static monuments only (no sway); must be called with the same transform as drawImage (typically unrotated).
 */
function drawMonumentWithSeaWaterEffects(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    drawX: number,
    drawY: number,
    drawWidth: number,
    drawHeight: number,
    worldX: number,
    worldY: number,
    nowMs: number,
    imagePath: string
): void {
    const { fraction: waterLineFraction, lineStartFrac, lineEndFrac } = getMonumentWaterLineLayout(imagePath);
    const waterLineWorldY = drawY + drawHeight * waterLineFraction;

    const getWaveOffset = (x: number) =>
        Math.sin(nowMs * MONUMENT_WATER_LINE.WAVE_FREQUENCY + x * 0.02) * MONUMENT_WATER_LINE.WAVE_AMPLITUDE
        + Math.sin(nowMs * MONUMENT_WATER_LINE.WAVE_SECONDARY_FREQUENCY + x * 0.03 + Math.PI * 0.3)
        * MONUMENT_WATER_LINE.WAVE_SECONDARY_AMPLITUDE;

    const { canvas: offscreen, ctx: offCtx } = getMonumentWaterOffscreenCanvas(drawWidth + 4, drawHeight + 4);
    offCtx.clearRect(0, 0, offscreen.width, offscreen.height);
    offCtx.drawImage(img, 2, 2, drawWidth, drawHeight);
    offCtx.globalCompositeOperation = 'source-atop';
    const { r, g, b } = SEA_BARREL_WATER_CONFIG.UNDERWATER_TINT_COLOR;
    const tintIntensity = SEA_BARREL_WATER_CONFIG.UNDERWATER_TINT_INTENSITY;
    offCtx.fillStyle = `rgba(${r}, ${g}, ${b}, ${tintIntensity})`;
    offCtx.fillRect(0, 0, offscreen.width, offscreen.height);
    offCtx.fillStyle = 'rgba(0, 20, 40, 0.2)';
    offCtx.fillRect(0, 0, offscreen.width, offscreen.height);
    offCtx.globalCompositeOperation = 'source-over';

    const clipPad = Math.max(drawWidth, drawHeight) + 20;
    const clipLeft = worldX - clipPad;
    const clipRight = worldX + clipPad;
    const waveSegments = 16;
    const clipSegmentWidth = (clipRight - clipLeft) / waveSegments;
    const underwaterBottomY = Math.max(drawY + drawHeight + 120, worldY + 200);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(clipLeft, underwaterBottomY);
    ctx.lineTo(clipLeft, waterLineWorldY);
    for (let i = 0; i <= waveSegments; i++) {
        const segX = clipLeft + i * clipSegmentWidth;
        ctx.lineTo(segX, waterLineWorldY + getWaveOffset(segX));
    }
    ctx.lineTo(clipRight, underwaterBottomY);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(offscreen, drawX - 2, drawY - 2);
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(clipLeft, drawY - 5);
    ctx.lineTo(clipRight, drawY - 5);
    ctx.lineTo(clipRight, waterLineWorldY);
    for (let i = waveSegments; i >= 0; i--) {
        const segX = clipLeft + i * clipSegmentWidth;
        ctx.lineTo(segX, waterLineWorldY + getWaveOffset(segX));
    }
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(img, drawX, drawY, drawWidth, drawHeight);
    ctx.restore();

    const lineStartX = drawX + drawWidth * lineStartFrac;
    const lineEndX = drawX + drawWidth * lineEndFrac;
    const lineSegments = 8;
    const lineSegmentWidth = (lineEndX - lineStartX) / lineSegments;

    ctx.strokeStyle = 'rgba(150, 180, 200, 0.5)';
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= lineSegments; i++) {
        const segX = lineStartX + i * lineSegmentWidth;
        const waveOffset = getWaveOffset(segX);
        if (i === 0) ctx.moveTo(segX, waterLineWorldY + waveOffset);
        else ctx.lineTo(segX, waterLineWorldY + waveOffset);
    }
    ctx.stroke();
}

/**
 * Render a single monument (compound building or shipwreck part)
 */
export function renderMonument(
    ctx: CanvasRenderingContext2D,
    building: CompoundBuilding & { worldX?: number; worldY?: number },
    cycleProgress: number,
    localPlayerPosition?: { x: number; y: number } | null,
    doodadImagesRef?: React.RefObject<Map<string, HTMLImageElement>>,
    isOnSeaTile?: (worldX: number, worldY: number) => boolean,
    nowMs?: number
): void {
    // Use provided world coordinates if available (for dynamic shipwrecks),
    // otherwise calculate from offset (for static compound buildings)
    const worldX = building.worldX !== undefined ? building.worldX : getBuildingWorldPosition(building).x;
    const worldY = building.worldY !== undefined ? building.worldY : getBuildingWorldPosition(building).y;
    
    // Try doodadImagesRef first (like alkStationRenderingUtils.ts), then fallback to module cache
    let img: HTMLImageElement | null | undefined = doodadImagesRef?.current?.get(building.imagePath);
    if (!img) {
        img = getBuildingImage(building.imagePath);
    }
    
    // PERFORMANCE FIX: Removed debug logging that was running every frame
    
    if (!img) {
        renderPlaceholder(ctx, building, worldX, worldY, nowMs);
        return;
    }
    
    // Calculate draw position (anchor at bottom-center, offset by anchorYOffset)
    const drawX = worldX - building.width / 2;
    const drawY = worldY - building.height + building.anchorYOffset;
    
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    
    // ===== TRANSPARENCY WHEN PLAYER IS BEHIND =====
    // Similar to ALK central compound - only trigger when player is in inner 50% of building
    // This prevents transparency from triggering too easily from the sides
    let shouldApplyTransparency = false;
    let transparencyAlpha = 1.0;
    
    if (localPlayerPosition) {
        // Calculate TIGHTER bounds - only inner 50% of building triggers transparency
        // This matches the ALK compound behavior
        const horizontalPadding = building.width * 0.33; // 25% padding on each side = 50% inner area
        const visualHeight = building.height - building.anchorYOffset;
        const topPadding = visualHeight * 0.25; // 25% padding from top = 50% inner area
        
        const buildingLeft = worldX - building.width / 2 + horizontalPadding;
        const buildingRight = worldX + building.width / 2 - horizontalPadding;
        const buildingTop = worldY - building.height + building.anchorYOffset + topPadding;
        const buildingBottom = worldY;
        
        // Player bounding box (approximate)
        const playerSize = 48;
        const playerLeft = localPlayerPosition.x - playerSize / 2;
        const playerRight = localPlayerPosition.x + playerSize / 2;
        const playerTop = localPlayerPosition.y - playerSize;
        const playerBottom = localPlayerPosition.y;
        
        // Check for visual overlap - tighter bounds mean player must be more inside
        const overlapsHorizontally = playerRight > buildingLeft && playerLeft < buildingRight;
        const overlapsVertically = playerBottom > buildingTop && playerTop < buildingBottom;
        
        // Building should be transparent if:
        // 1. Player overlaps with building's inner 50% area
        // 2. Building renders AFTER player (player.y < building anchor Y means player is behind)
        const playerIsBehindBuilding = localPlayerPosition.y < worldY;
        
        if (overlapsHorizontally && overlapsVertically && playerIsBehindBuilding) {
            // Calculate smooth fade based on depth (similar to ALK compound)
            const depthDifference = worldY - localPlayerPosition.y;
            const maxDepthForFade = 200; // Max distance for fade effect (larger for big structures)
            
            if (depthDifference > 0 && depthDifference < maxDepthForFade) {
                // Smooth fade based on depth - more behind = more transparent
                const fadeProgress = Math.min(1.0, depthDifference / maxDepthForFade);
                transparencyAlpha = 1.0 - (fadeProgress * 0.6); // Max 60% transparency
                shouldApplyTransparency = true;
            } else if (depthDifference >= maxDepthForFade) {
                transparencyAlpha = 0.4; // Minimum opacity
                shouldApplyTransparency = true;
            }
        }
    }
    
    // Draw dynamic ground shadow (before building sprite, like ALK central compound)
    // Skip shadow for ground-level items: crashed research drone, village campfire doodads
    // The sprite's visual base (where it touches ground) is at worldY + anchorYOffset
    // (since drawY = worldY - height + anchorYOffset, sprite bottom = drawY + height = worldY + anchorYOffset)
    // So we need to adjust entityBaseY to the visual base, or use negative pivotYOffset
    // Using negative pivotYOffset to move shadow pivot DOWN to match sprite visual base
    const isVisualCampfire = building.imagePath === 'fv_campfire.png' || building.imagePath === 'av_campfire.png';
    const skipShadow = building.id.startsWith('crashed_research_drone') || isVisualCampfire;
    if (!skipShadow) {
        // Compound buildings are large ground-level structures - no noon shadow push needed.
        // The noon push fix is for tall narrow entities (trees, stones) where the short noon
        // shadow detaches from the base. Compound buildings have wide bases so the shadow
        // stays visually connected without any offset adjustment.
        drawDynamicGroundShadow({
            ctx,
            entityImage: img,
            entityCenterX: worldX,
            entityBaseY: worldY,
            imageDrawWidth: building.width,
            imageDrawHeight: building.height,
            cycleProgress,
            maxShadowAlpha: 0.5,
            maxStretchFactor: 2.0,
            minStretchFactor: 0.2,
            shadowBlur: 3,
            pivotYOffset: ISOMETRIC_DOODAD_IMAGES.has(building.imagePath)
                ? 80  // Iso huts need larger pivot to pull shadow up (scaleY=0.5 creates gap)
                : -building.anchorYOffset + 50,
            isometricShadow: ISOMETRIC_DOODAD_IMAGES.has(building.imagePath),
        });
    }
    
    // Apply transparency if needed
    if (shouldApplyTransparency) {
        ctx.globalAlpha = transparencyAlpha;
    }
    
    // Apply rotation if needed (e.g., monument parts with custom orientation)
    const rotationRad = (building as { rotationRad?: number }).rotationRad ?? 0;
    if (Math.abs(rotationRad) > 0.001) {
        ctx.translate(worldX, worldY);
        ctx.rotate(rotationRad);
        ctx.translate(-worldX, -worldY);
    }

    const isPoleOrRadarInWater =
        (building.imagePath === 'ws_radar.png'
            || building.imagePath === 'av_weather_station_mast.png'
            || building.id.startsWith('weather_station_'))
        && isOnSeaTile?.(worldX, worldY)
        && nowMs !== undefined;

    // Barrel-style underwater tint + wavy line (axis-aligned only; radars/masts are unrotated)
    const useSeaWaterComposite = isPoleOrRadarInWater && Math.abs(rotationRad) < 0.001;

    if (useSeaWaterComposite) {
        drawMonumentWithSeaWaterEffects(
            ctx,
            img,
            drawX,
            drawY,
            building.width,
            building.height,
            worldX,
            worldY,
            nowMs!,
            building.imagePath
        );
    } else {
        ctx.drawImage(img, drawX, drawY, building.width, building.height);
        if (building.imagePath === 'fv_campfire.png' && !isCampfireFireWebGLOverlayAvailable()) {
            const paintedFire = getPaintedScenerySource(building.imagePath);
            if (paintedFire && img.src.endsWith(paintedFire)) {
                const anchor = getStaticMonumentCampfireFireAnchorWorld(worldX, worldY);
                paintCutoutFlame(ctx, anchor.x, anchor.y, (nowMs ?? Date.now()) * 0.001, 1.6);
            }
        }
        if (isPoleOrRadarInWater) {
            const { fraction: waterLineFraction, lineStartFrac, lineEndFrac } = getMonumentWaterLineLayout(building.imagePath);
            const waterLineWorldY = drawY + building.height * waterLineFraction;
            const lineStartX = drawX + building.width * lineStartFrac;
            const lineEndX = drawX + building.width * lineEndFrac;
            const lineSegments = 8;
            const lineSegmentWidth = (lineEndX - lineStartX) / lineSegments;
            const getWaveOffset = (x: number) =>
                Math.sin(nowMs! * MONUMENT_WATER_LINE.WAVE_FREQUENCY + x * 0.02) * MONUMENT_WATER_LINE.WAVE_AMPLITUDE
                + Math.sin(nowMs! * MONUMENT_WATER_LINE.WAVE_SECONDARY_FREQUENCY + x * 0.03 + Math.PI * 0.3)
                * MONUMENT_WATER_LINE.WAVE_SECONDARY_AMPLITUDE;

            ctx.strokeStyle = 'rgba(150, 180, 200, 0.5)';
            ctx.lineWidth = 1.2;
            ctx.lineCap = 'round';
            ctx.beginPath();
            for (let i = 0; i <= lineSegments; i++) {
                const segX = lineStartX + i * lineSegmentWidth;
                const waveOffset = getWaveOffset(segX);
                if (i === 0) ctx.moveTo(segX, waterLineWorldY + waveOffset);
                else ctx.lineTo(segX, waterLineWorldY + waveOffset);
            }
            ctx.stroke();
        }
    }

    ctx.restore();
}

/**
 * Render all static monuments (compound buildings)
 * Note: For proper Y-sorting, monuments should be rendered through the Y-sorted entity system.
 * This function is useful for debugging or if you want to render all monuments in a batch.
 * Does NOT include dynamic monuments (shipwrecks) - those come from SpacetimeDB subscription.
 */
export function renderAllStaticMonuments(
    ctx: CanvasRenderingContext2D,
    cycleProgress: number,
    localPlayerPosition?: { x: number; y: number } | null
): void {
    for (const building of COMPOUND_BUILDINGS) {
        renderMonument(ctx, building, cycleProgress, localPlayerPosition);
    }
}

/**
 * Check if a point is within the visual bounds of any static monument.
 * Useful for interaction detection or UI purposes.
 */
export function isPointInStaticMonument(x: number, y: number): CompoundBuilding | null {
    for (const building of COMPOUND_BUILDINGS) {
        const worldPos = getBuildingWorldPosition(building);
        const left = worldPos.x - building.width / 2;
        const right = worldPos.x + building.width / 2;
        const top = worldPos.y - building.height + building.anchorYOffset;
        const bottom = worldPos.y;
        
        if (x >= left && x <= right && y >= top && y <= bottom) {
            return building;
        }
    }
    return null;
}

/**
 * Get static monuments visible in a viewport.
 * Useful for culling monuments outside the camera view.
 */
export function getVisibleStaticMonuments(
    viewMinX: number,
    viewMaxX: number,
    viewMinY: number,
    viewMaxY: number,
    buffer: number = 100
): Array<CompoundBuilding & { worldX: number; worldY: number }> {
    const visible: Array<CompoundBuilding & { worldX: number; worldY: number }> = [];
    
    for (const building of COMPOUND_BUILDINGS) {
        const worldPos = getBuildingWorldPosition(building);
        
        // Calculate building bounds
        const left = worldPos.x - building.width / 2 - buffer;
        const right = worldPos.x + building.width / 2 + buffer;
        const top = worldPos.y - building.height + building.anchorYOffset - buffer;
        const bottom = worldPos.y + buffer;
        
        // Check if building overlaps with viewport
        if (right >= viewMinX && left <= viewMaxX && bottom >= viewMinY && top <= viewMaxY) {
            visible.push({
                ...building,
                worldX: worldPos.x,
                worldY: worldPos.y,
            });
        }
    }
    
    return visible;
}

