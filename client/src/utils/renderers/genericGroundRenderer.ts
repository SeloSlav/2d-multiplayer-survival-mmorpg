import { imageManager } from './imageManager';
import { renderCyberpunkAssetPlaceholder } from './cyberpunkAssetPlaceholder';

interface BaseEntity {
    posX: number;
    posY: number;
    isDestroyed?: boolean; // Optional because not all entities that use this will be destructible
    destroyed_at?: { microsSinceUnixEpoch: bigint } | null; // For destruction animation timing
    health?: number; // Optional: For health bar
    maxHealth?: number; // Optional: For health bar
    lastHitTime?: { microsSinceUnixEpoch: bigint } | null; // Optional: For shake effect and health bar visibility
    // Add other common fields if necessary, e.g., id, lastHitTime etc. if they become common
}

/**
 * Configuration for rendering a specific type of ground entity.
 */
export interface GroundEntityConfig<T extends BaseEntity> {
    /**
     * Function to get the image source URL based on entity state.
     * Return null if no image should be drawn for this entity/state.
     */
    getImageSource: (entity: T) => string | null;

    /**
     * Function to calculate the desired drawing dimensions.
     * @param img The loaded HTMLImageElement.
     * @param entity The entity data.
     * @returns Object with width and height.
     */
    getTargetDimensions: (img: HTMLImageElement, entity: T) => { width: number; height: number };

    /**
     * Function to calculate the top-left draw position (for ctx.drawImage).
     * @param entity The entity data.
     * @param drawWidth The calculated draw width.
     * @param drawHeight The calculated draw height.
     * @returns Object with drawX and drawY.
     */
    calculateDrawPosition: (entity: T, drawWidth: number, drawHeight: number) => { drawX: number; drawY: number };

    /**
     * Function to get parameters for drawing the shadow.
     * Return null if no shadow should be drawn.
     * @param entity The entity data.
     * @param drawWidth The calculated draw width.
     * @param drawHeight The calculated draw height.
     * @returns Object with offsetX, offsetY (relative to entity pos), radiusX, radiusY, or null.
     */
    getShadowParams?: (entity: T, drawWidth: number, drawHeight: number) => 
        { offsetX?: number; offsetY?: number; radiusX: number; radiusY: number } | null;

    /**
     * Optional function to apply pre-render effects (like shaking) and return drawing offsets.
     * @param ctx Canvas rendering context.
     * @param entity The entity data.
     * @param nowMs Current timestamp.
     * @param baseDrawX Base calculated draw X.
     * @param baseDrawY Base calculated draw Y.
     * @param cycleProgress Cycle progress (time-of-day dependent effects).
     * @param targetImgWidth The target image width.
     * @param targetImgHeight The target image height.
     * @returns Object with offsetX, offsetY, rotation, and scale to apply to the final drawImage call.
     */
    applyEffects?: (
        ctx: CanvasRenderingContext2D, 
        entity: T, 
        nowMs: number, 
        baseDrawX: number, 
        baseDrawY: number,
        cycleProgress: number,
        targetImgWidth: number,
        targetImgHeight: number
    ) => 
        { offsetX: number; offsetY: number; rotation?: number; scale?: number };
    
    /**
     * Optional callback to draw a custom shadow on the ground before the entity image.
     * This is for shadows that are separate shapes, not context effects on the image itself.
     * It's called after ctx.save() and before applyEffects/drawImage.
     */
    drawCustomGroundShadow?: (
        ctx: CanvasRenderingContext2D,
        entity: T,
        entityImage: HTMLImageElement,
        entityPosX: number, 
        entityPosY: number, 
        imageDrawWidth: number,
        imageDrawHeight: number,
        cycleProgress: number
    ) => void;

    /**
     * Optional callback to draw an overlay (like a health bar) on top of the entity image.
     * It's called after drawImage and ctx.restore().
     */
    drawOverlay?: (
        ctx: CanvasRenderingContext2D,
        entity: T,
        // The final draw coordinates and dimensions, including effects:
        finalDrawX: number, 
        finalDrawY: number, 
        finalDrawWidth: number,
        finalDrawHeight: number,
        nowMs: number,
        // Base draw coordinates BEFORE any effects (shake, etc.)
        baseDrawX: number,
        baseDrawY: number
    ) => void;

    /**
     * Optional custom draw function to replace the default drawImage behavior.
     * If provided, this will be called instead of the standard drawImage.
     * Useful for vertex-based effects like segmented shaking.
     * @param ctx Canvas rendering context (already saved/transformed)
     * @param entity The entity data
     * @param img The image to draw
     * @param finalDrawX Final X position (after effects)
     * @param finalDrawY Final Y position (after effects)
     * @param targetImgWidth Target image width
     * @param targetImgHeight Target image height
     * @param effectsResult Result from applyEffects (may contain custom data)
     */
    customDraw?: (
        ctx: CanvasRenderingContext2D,
        entity: T,
        img: HTMLImageElement,
        finalDrawX: number,
        finalDrawY: number,
        targetImgWidth: number,
        targetImgHeight: number,
        effectsResult: { offsetX: number; offsetY: number; rotation?: number; scale?: number; [key: string]: any }
    ) => void;

    /**
     * Optional fallback fill style if image fails to load.
     * Defaults to 'grey'.
     */
    fallbackColor?: string;

    /** Use filtered sampling for painted sprites even on a pixel-art canvas. */
    imageSmoothing?: boolean;
}

export interface RenderConfiguredGroundEntityParams<T extends BaseEntity> {
    ctx: CanvasRenderingContext2D;
    entity: T;
    config: GroundEntityConfig<T>;
    nowMs: number;
    entityPosX: number;
    entityPosY: number;
    cycleProgress: number;
    onlyDrawShadow?: boolean;
    skipDrawingShadow?: boolean;
}

/**
 * Generic function to render a ground-based entity using a configuration object.
 */
export function renderConfiguredGroundEntity<T extends BaseEntity>({ 
    ctx, 
    entity, 
    config, 
    nowMs,
    entityPosX, 
    entityPosY,
    cycleProgress,
    onlyDrawShadow,
    skipDrawingShadow
}: RenderConfiguredGroundEntityParams<T>): void {
    const imgSrc = config.getImageSource(entity);
    if (!imgSrc && !entity.isDestroyed) { // Allow rendering overlay even if image source is null (e.g. for destroyed state)
        return;
    }
    const img = imgSrc ? imageManager.getImage(imgSrc) : null;

    if ((img && img.complete && img.naturalHeight !== 0) || (entity.isDestroyed && config.drawOverlay)) {
        const { width: targetImgWidth, height: targetImgHeight } = img ? config.getTargetDimensions(img, entity) : {width: 0, height: 0};
        const { drawX: baseDrawX, drawY: baseDrawY } = config.calculateDrawPosition(entity, targetImgWidth, targetImgHeight);

        if (onlyDrawShadow) {
            if (config.drawCustomGroundShadow && img) {
                config.drawCustomGroundShadow(ctx, entity, img, entityPosX, entityPosY, targetImgWidth, targetImgHeight, cycleProgress);
            }
            return;
        }

        ctx.save();

        if (config.drawCustomGroundShadow && img && !skipDrawingShadow) {
            config.drawCustomGroundShadow(ctx, entity, img, entityPosX, entityPosY, targetImgWidth, targetImgHeight, cycleProgress);
        }

        let effectOffsetX = 0;
        let effectOffsetY = 0;
        let effectRotation = 0; // Default rotation
        let effectScale = 1;    // Default scale
        let effectsResult: { offsetX: number; offsetY: number; rotation?: number; scale?: number; [key: string]: any } = { offsetX: 0, offsetY: 0 };

        if (config.applyEffects) {
            effectsResult = config.applyEffects(ctx, entity, nowMs, baseDrawX, baseDrawY, cycleProgress, targetImgWidth, targetImgHeight);
            effectOffsetX = effectsResult.offsetX;
            effectOffsetY = effectsResult.offsetY;
            if (effectsResult.rotation) effectRotation = effectsResult.rotation;
            if (effectsResult.scale) effectScale = effectsResult.scale;
        }
        
        const finalDrawX = baseDrawX + effectOffsetX;
        const finalDrawY = baseDrawY + effectOffsetY;

        if (img && !entity.isDestroyed) { // Don't draw main image if destroyed
            ctx.save(); // Save context before transformations for this specific entity
            if (config.imageSmoothing) ctx.imageSmoothingEnabled = true;

            // Calculate pivot point for rotation and scaling (center of the drawing area)
            const pivotX = finalDrawX + targetImgWidth / 2;
            const pivotY = finalDrawY + targetImgHeight / 2;

            // Translate to pivot, rotate, scale, then translate back
            ctx.translate(pivotX, pivotY);
            if (effectRotation) ctx.rotate(effectRotation);
            if (effectScale !== 1) ctx.scale(effectScale, effectScale);

            // Use custom draw function if provided, otherwise use default drawImage
            if (config.customDraw) {
                config.customDraw(
                    ctx,
                    entity,
                    img,
                    finalDrawX,
                    finalDrawY,
                    targetImgWidth,
                    targetImgHeight,
                    effectsResult
                );
            } else {
                // Draw the image centered around the new (transformed) origin
                ctx.drawImage(
                    img, 
                    -targetImgWidth / 2, 
                    -targetImgHeight / 2, 
                    targetImgWidth, 
                    targetImgHeight
                );
            }
            ctx.restore(); // Restore context after drawing this entity
        }

        ctx.restore(); // Restore before drawing overlay so overlay isn't affected by image effects

        // Draw overlay if defined (e.g., health bar or destruction effect)
        if (config.drawOverlay) {
            // For destroyed state, calculate fallback dimensions if no image
            const overlayWidth = img ? targetImgWidth : config.getTargetDimensions({naturalWidth: 64, naturalHeight: 64} as HTMLImageElement, entity).width; // Provide dummy image for dimensions
            const overlayHeight = img ? targetImgHeight : config.getTargetDimensions({naturalWidth: 64, naturalHeight: 64} as HTMLImageElement, entity).height;
            const overlayDrawX = img ? finalDrawX : entity.posX - overlayWidth / 2; // Recalculate if no img
            const overlayDrawY = img ? finalDrawY : entity.posY - overlayHeight;    // Recalculate if no img
            
            config.drawOverlay(ctx, entity, overlayDrawX, overlayDrawY, overlayWidth, overlayHeight, nowMs, baseDrawX, baseDrawY);
        }

    } else if (config.fallbackColor && !entity.isDestroyed) {
        if (onlyDrawShadow) return;
        const fallbackDimensions = config.getTargetDimensions(
            { naturalWidth: 64, naturalHeight: 64 } as HTMLImageElement,
            entity,
        );
        const fallbackWidth = Math.max(24, Math.min(180, fallbackDimensions.width || 32));
        const fallbackHeight = Math.max(24, Math.min(220, fallbackDimensions.height || 32));
        const { drawX: baseDrawX, drawY: baseDrawY } = config.calculateDrawPosition(entity, fallbackWidth, fallbackHeight);
        renderCyberpunkAssetPlaceholder(ctx, {
            x: baseDrawX + fallbackWidth / 2,
            y: baseDrawY + fallbackHeight / 2,
            width: fallbackWidth,
            height: fallbackHeight,
            nowMs,
            shape: fallbackHeight > fallbackWidth * 1.35 ? 'plant' : 'diamond',
        });
    }
} 