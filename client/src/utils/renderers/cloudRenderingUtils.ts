import { Cloud } from '../../generated/types'; // Import generated types
import { InterpolatedCloudData } from '../../engine/runtime/cloudInterpolationRuntime';

export type { Cloud };

interface RenderCloudsParams {
  ctx: CanvasRenderingContext2D;
  clouds: Map<string, InterpolatedCloudData>; // <<< Changed type
  cloudImages: Map<string, HTMLImageElement>; // Added to accept loaded cloud images
  worldScale: number;
  viewBounds: { minX: number; maxX: number; minY: number; maxY: number };
}

// Pre-computed constants
const DEG_TO_RAD = Math.PI / 180;
const CLOUD_SIZE_MULTIPLIER = 1.5;

// Cache for cloud image name extraction (avoid regex in hot path)
const cloudImageNameCache = new Map<string, string>();

function getCloudImageName(shapeTag: string): string {
  let cached = cloudImageNameCache.get(shapeTag);
  if (cached) return cached;
  
  // Extract number from shape.tag (e.g., "CloudImage1" -> "cloud1.png")
  const match = shapeTag.match(/(\d+)$/);
  cached = match && match[1] ? `cloud${match[1]}.png` : 'cloud1.png';
  cloudImageNameCache.set(shapeTag, cached);
  return cached;
}

const SHADOW_SIZE = 128;
const shadows = new WeakMap<HTMLImageElement, Map<number, HTMLCanvasElement>>();

function getShadow(image: HTMLImageElement, blur: number): HTMLCanvasElement | null {
  let variants = shadows.get(image);
  if (!variants) {
    variants = new Map();
    shadows.set(image, variants);
  }
  const cached = variants.get(blur);
  if (cached) return cached;

  const shadow = document.createElement('canvas');
  const padding = blur * 3;
  shadow.width = shadow.height = SHADOW_SIZE + padding * 2;
  const ctx = shadow.getContext('2d');
  if (!ctx) return null;
  ctx.filter = 'brightness(0%) blur(' + blur + 'px)';
  ctx.drawImage(image, padding, padding, SHADOW_SIZE, SHADOW_SIZE);
  variants.set(blur, shadow);
  return shadow;
}

export function renderCloudsDirectly({ ctx, clouds, cloudImages, worldScale, viewBounds }: RenderCloudsParams): void {
  if (!clouds?.size || !cloudImages?.size) return;

  for (const cloud of clouds.values()) {
    const { width, height, currentOpacity } = cloud;
    if (currentOpacity <= 0 || width <= 0 || height <= 0) continue;
    const worldWidth = width * CLOUD_SIZE_MULTIPLIER;
    const worldHeight = height * CLOUD_SIZE_MULTIPLIER;
    // Quantize the blur in sprite pixels so moving clouds share a bounded set of shadows.
    const blur = Math.min(16, Math.max(0, Math.round(cloud.blurStrength * SHADOW_SIZE / Math.sqrt(worldWidth * worldHeight))));
    const paddedScale = 1 + 6 * blur / SHADOW_SIZE;
    const radius = Math.hypot(worldWidth, worldHeight) * paddedScale / 2;
    const x = cloud.currentRenderPosX;
    const y = cloud.currentRenderPosY;
    if (x + radius < viewBounds.minX || x - radius > viewBounds.maxX ||
        y + radius < viewBounds.minY || y - radius > viewBounds.maxY) continue;

    const image = cloudImages.get(getCloudImageName(cloud.shape.tag));
    if (!image?.complete || !image.naturalWidth) continue;
    const shadow = getShadow(image, blur);
    if (!shadow) continue;

    const drawWidth = worldWidth * paddedScale * worldScale;
    const drawHeight = worldHeight * paddedScale * worldScale;
    ctx.save();
    ctx.translate(x * worldScale, y * worldScale);
    ctx.rotate(cloud.rotationDegrees * DEG_TO_RAD);
    ctx.globalAlpha = Math.min(currentOpacity * 1.5, 0.15);
    ctx.drawImage(shadow, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    ctx.restore();
  }
}
