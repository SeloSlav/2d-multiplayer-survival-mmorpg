import type { TileType } from '../../../generated/types';
import alpine from '../../../assets/tiles/painterly/alpine.webp';
import asphalt from '../../../assets/tiles/painterly/asphalt.webp';
import beach from '../../../assets/tiles/painterly/beach.webp';
import deepSea from '../../../assets/tiles/painterly/deep-sea.webp';
import dirt from '../../../assets/tiles/painterly/dirt.webp';
import dirtRoad from '../../../assets/tiles/painterly/dirt-road.webp';
import forest from '../../../assets/tiles/painterly/forest.webp';
import grass from '../../../assets/tiles/painterly/grass.webp';
import hotSpring from '../../../assets/tiles/painterly/hot-spring.webp';
import quarry from '../../../assets/tiles/painterly/quarry.webp';
import sea from '../../../assets/tiles/painterly/sea.webp';
import tundra from '../../../assets/tiles/painterly/tundra.webp';
import tundraGrass from '../../../assets/tiles/painterly/tundra-grass.webp';

export const PAINTERLY_TERRAIN_URLS = {
    Alpine: alpine,
    Asphalt: asphalt,
    Beach: beach,
    DeepSea: deepSea,
    Dirt: dirt,
    DirtRoad: dirtRoad,
    Forest: forest,
    Grass: grass,
    HotSpringWater: hotSpring,
    Quarry: quarry,
    Sand: beach,
    Sea: sea,
    Tundra: tundra,
    TundraGrass: tundraGrass,
} satisfies Record<Exclude<TileType['tag'], 'Tilled'>, string>;

const PAINTED_REPEAT_TILES = 6;
const paintedImages = new WeakSet<HTMLImageElement>();
const patternsByContext = new WeakMap<CanvasRenderingContext2D, WeakMap<HTMLImageElement, CanvasPattern>>();

export function registerPaintedTerrainImage(image: HTMLImageElement): void {
    paintedImages.add(image);
}

export function terrainTextureRepeatTiles(image: HTMLImageElement): number {
    return paintedImages.has(image) ? PAINTED_REPEAT_TILES : 1;
}

/** Sample at world coordinates so the same ground stays in place as chunks stream in. */
export function drawTerrainTexture(
    ctx: CanvasRenderingContext2D, image: HTMLImageElement,
    x: number, y: number, size: number, tileSize: number,
): void {
    if (paintedImages.has(image)) {
        let patterns = patternsByContext.get(ctx);
        if (!patterns) {
            patterns = new WeakMap();
            patternsByContext.set(ctx, patterns);
        }
        let pattern = patterns.get(image);
        if (!pattern) {
            const created = ctx.createPattern(image, 'repeat');
            if (created) {
                const span = tileSize * PAINTED_REPEAT_TILES;
                created.setTransform({ a: span / image.naturalWidth, d: span / image.naturalHeight });
                patterns.set(image, created);
                pattern = created;
            }
        }
        if (pattern) {
            ctx.fillStyle = pattern;
            ctx.fillRect(x, y, size, size);
            return;
        }
    }
    ctx.drawImage(image, x, y, size, size);
}
