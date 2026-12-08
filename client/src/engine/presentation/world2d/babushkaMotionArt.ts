import atlasUrl from './art/babushka-motion.webp';
import regions from './art/babushka-motion-regions.json';
import type { WardrobeSprite } from './cutoutWardrobe';

type MotionView = 'toe' | 'heel' | 'sole' | 'crown' | 'crouchFront' | 'crouchSide' | 'crouchBack' | 'rollFront' | 'rollBack';
const cells: Readonly<Record<string, Partial<Record<MotionView, readonly number[]>>>> = regions;
const sprites = new WeakMap<readonly number[], WardrobeSprite>();
let atlas: HTMLImageElement | undefined;

export function babushkaMotionAtlas() {
  if (!atlas) {
    atlas = new Image();
    atlas.src = atlasUrl;
  }
  return atlas;
}

export function motionSprite(name: string | undefined, view: MotionView): WardrobeSprite | null {
  const source = cells[name ?? 'Babushka']?.[view];
  if (!source) return null;
  const cached = sprites.get(source);
  if (cached) return cached;
  const image = babushkaMotionAtlas();
  if (!image.complete || !image.naturalWidth) return null;
  const sprite = { image, source: source as WardrobeSprite['source'] };
  sprites.set(source, sprite);
  return sprite;
}
