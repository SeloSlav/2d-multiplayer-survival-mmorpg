import { gameConfig } from '../../../config/gameConfig';

export const GRASS_LAYERS = ['rear', 'middle', 'front'] as const;
export type GrassLayer = typeof GRASS_LAYERS[number];
const GRASS_ROOT_OFFSETS: Record<GrassLayer, number> = { rear: 32, middle: 55, front: 87 };

const tallGrassTags = new Set([
  'TallGrassA', 'TallGrassB', 'TallGrassTundraA', 'TallGrassTundraB',
  'TallGrassAlpineA', 'TallGrassAlpineB', 'BeachGrassA',
]);

export function isTallGrass(tag: string): boolean {
  return tallGrassTags.has(tag);
}

// The cutout's feet sit at 89.5% of its frame, which is centered on positionY.
export const CUTOUT_PLAYER_GROUND_FRACTION = 0.895;
export const CUTOUT_PLAYER_GROUND_OFFSET = gameConfig.playerSpriteHeight * (CUTOUT_PLAYER_GROUND_FRACTION - 0.5);
export const CUTOUT_PLAYER_DRAW_SCALE = 1.5;

export function grassRootY(y: number, layer?: GrassLayer): number {
  return y + (layer ? GRASS_ROOT_OFFSETS[layer] : 5);
}
