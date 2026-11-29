import type { PlantedSeed, PlantType } from '../../generated/types';
import { getPaintedScenerySource } from '../../engine/presentation/world2d/paintedScenery';
import { imageManager } from './imageManager';
import { getResourceConfig } from './resourceConfigurations';
import { getTreeSpriteSource } from './treeRenderingUtils';

export type PlantedSeedData = PlantedSeed;

const saplingTypes = new Set<PlantType['tag']>([
    'ConiferSapling',
    'DeciduousSapling',
    'CrabAppleSapling',
    'HazelnutSapling',
    'RowanberrySapling',
    'OliveSapling',
]);

function getPlantImage(plantedSeed: PlantedSeedData, isSapling: boolean): HTMLImageElement | null {
    const tag = plantedSeed.plantType.tag;
    const source = isSapling
        ? plantedSeed.targetTreeType
            ? getTreeSpriteSource(plantedSeed.targetTreeType)
            : getPaintedScenerySource(tag === 'ConiferSapling' ? 'ConiferSapling' : 'DeciduousSapling')
        : getResourceConfig(tag)?.imageSource;
    return source ? imageManager.getImage(source) : null;
}

/**
 * Get the growth progress from the server-calculated value
 * The server now handles sophisticated growth calculations based on weather and time of day
 */
function getGrowthProgress(plantedSeed: PlantedSeedData): number {
    // Use the server-calculated growth progress directly
    return Math.max(0, Math.min(1, plantedSeed.growthProgress || 0));
}

/**
 * Calculate the size of the plant based on growth progress
 * Plants start small (25% of final size) at 25% growth and scale to full size at 100%
 */
function calculatePlantSize(growthProgress: number, finalSize: number): number {
    if (growthProgress < 0.25) {
        return finalSize; // Still showing dirt patch at full size
    }
    
    // Map growth progress from 0.25-1.0 to size scale 0.25-1.0
    const sizeProgress = (growthProgress - 0.25) / 0.75;
    const minScale = 0.25;
    const maxScale = 1.0;
    
    return finalSize * (minScale + sizeProgress * (maxScale - minScale));
}

// Tree sapling final dimensions (when fully grown they become actual trees)
// These match the tree rendering sizes so the transition looks smooth
const TREE_SAPLING_FINAL_WIDTH = 240; // Half of full tree width (480px) - saplings are young trees
const TREE_SAPLING_FINAL_HEIGHT = 360; // Proportional height for tree sprite aspect ratio

/**
 * Renders a planted seed on the ground
 */
export function renderPlantedSeed(
    ctx: CanvasRenderingContext2D,
    plantedSeed: PlantedSeedData,
    nowMs: number,
    cycleProgress: number,
    plantedSeedImage?: HTMLImageElement | null
): void {
    const { posX, posY } = plantedSeed;
    const growthProgress = getGrowthProgress(plantedSeed);
    const isSapling = saplingTypes.has(plantedSeed.plantType.tag);
    
    // Tree saplings have larger final sizes than regular plants
    const finalSize = isSapling ? TREE_SAPLING_FINAL_WIDTH : 48;
    
    // Determine which image to show based on growth progress
    const shouldShowPlant = growthProgress >= 0.25;
    const imageToShow = shouldShowPlant ? getPlantImage(plantedSeed, isSapling) : plantedSeedImage;
    const currentSize = shouldShowPlant ? calculatePlantSize(growthProgress, finalSize) : 48; // Dirt patch is always 48
    
    if (!imageToShow || !imageToShow.complete) {
        // Draw a simple placeholder if image not loaded
        ctx.save();
        ctx.fillStyle = shouldShowPlant ? (isSapling ? '#2D5016' : '#4CAF50') : '#8B4513'; // Darker green for tree saplings
        ctx.beginPath();
        ctx.arc(posX, posY, shouldShowPlant ? currentSize / 8 : 4, 0, 2 * Math.PI);
        ctx.fill();
        ctx.restore();
        return;
    }
    
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    
    // Apply subtle shadow effect
    ctx.shadowColor = 'rgba(0, 0, 0, 0.3)';
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 2;
    ctx.shadowBlur = 4;
    
    // Add a subtle growing animation when the plant is actively growing
    let animationScale = 1.0;
    if (shouldShowPlant && growthProgress < 1.0) {
        // Very subtle breathing animation for growing plants
        const breathingCycle = Math.sin(nowMs * 0.001) * 0.02 + 1.0;
        animationScale = breathingCycle;
    }
    
    const renderSize = currentSize * animationScale;
    
    // Special rendering for tree saplings - maintain aspect ratio and anchor at bottom
    if (shouldShowPlant && isSapling && imageToShow) {
        // Calculate height based on image aspect ratio
        const aspectRatio = imageToShow.naturalHeight / imageToShow.naturalWidth;
        const renderWidth = renderSize;
        const renderHeight = renderSize * aspectRatio;
        
        // Draw tree sprite anchored at bottom (trunk base at posY)
        // This matches how full trees are rendered
        ctx.drawImage(
            imageToShow,
            posX - renderWidth / 2,
            posY - renderHeight + 40, // Offset to place trunk base near the ground
            renderWidth,
            renderHeight
        );
    } else {
        // Regular plant rendering (centered)
        ctx.drawImage(
            imageToShow,
            posX - renderSize / 2,
            posY - renderSize / 2,
            renderSize,
            renderSize
        );
    }
    
    // Optional: Draw growth progress indicator for debugging (can be removed)
    if (process.env.NODE_ENV === 'development' && growthProgress > 0) {
        ctx.restore(); // Reset for clean drawing
        ctx.save();
        
        // Small progress circle around the seed/plant - always same size based on planted seed
        const progressRadius = 48 / 2 + 6; // Use base size for consistency
        ctx.strokeStyle = `hsl(${120 * growthProgress}, 70%, 50%)`; // Red to green
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(posX, posY, progressRadius, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * growthProgress);
        ctx.stroke();
    }
    
    ctx.restore();
}

/**
 * Check if a planted seed should show interaction highlight
 */
export function isPlantedSeedInteractable(plantedSeed: PlantedSeedData): boolean {
    // Seeds become "interactable" when they're fully grown (for debugging/info purposes)
    const growthProgress = getGrowthProgress(plantedSeed);
    return growthProgress >= 1.0;
} 