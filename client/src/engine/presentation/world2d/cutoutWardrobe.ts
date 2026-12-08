import regions from './art/wardrobe-regions.json';
import { factionWardrobeSprite } from './factionWardrobeArt';
import { babushkaMotionAtlas } from './babushkaMotionArt';

type WardrobeView = 'front' | 'side' | 'back' | 'single' | 'sleeve';
type Crop = readonly [x: number, y: number, width: number, height: number];
type Placement = readonly [x: number, y: number, width: number, height: number];
type Region = { atlas: string; source: readonly number[]; placement?: readonly number[] };

export interface WardrobeSprite {
  image: HTMLImageElement;
  source: Crop;
  placement?: Placement;
  replacesBody?: boolean;
}

const wardrobe: Readonly<Record<string, Partial<Record<WardrobeView, Region>>>> = regions;
const urls = import.meta.glob<string>('./art/wardrobe/*.webp', { eager: true, import: 'default', query: '?url' });
const atlases = new Map<string, HTMLImageElement>();

function getAtlas(url: string) {
  let image = atlases.get(url);
  if (!image) {
    image = new Image();
    image.src = url;
    atlases.set(url, image);
  }
  return image;
}

export function preloadCutoutWardrobe() {
  return Promise.allSettled([babushkaMotionAtlas().decode(), ...Object.values(urls).map(url => getAtlas(url).decode())]);
}

export function getWardrobeSprite(name: string | undefined, view: WardrobeView): WardrobeSprite | null {
  if (!name) return null;
  if (!Object.prototype.hasOwnProperty.call(wardrobe, name)) {
    const part = factionWardrobeSprite(name, view);
    return part && { ...part, replacesBody: true };
  }
  const entry = wardrobe[name];
  const region = entry[view] ?? (view === 'sleeve' ? undefined : entry.single);
  const url = region && urls[`./art/wardrobe/${region.atlas}.webp`];
  if (!url || !region) return null;
  const image = getAtlas(url);
  return image.complete && image.naturalWidth > 0
    ? { image, source: region.source as Crop, placement: region.placement as Placement | undefined }
    : null;
}

export function paintWardrobeSprite(
  ctx: CanvasRenderingContext2D, part: WardrobeSprite | null,
  x: number, y: number, width: number, height: number,
) {
  if (!part) return false;
  ctx.drawImage(part.image, ...part.source, ...(part.placement ?? [x, y, width, height] as const));
  return true;
}

// Cuff attachment in the trimmed painting and its rotation onto a downward
// forearm. The original fist paintings face several different directions.
type Cuff = readonly [x: number, y: number, degrees: number];
const gloveCuffs: Readonly<Record<string, Cuff>> = {
  'Black Wolf Gloves': [0.35, 0.94, 158],
  'Black Wolf Night Gloves': [0.05, 0.58, 103],
  'Hive Foundry Gloves': [0.05, 0.58, 101],
  'Hive Venom Gloves': [0.42, 0.94, 166],
  'University Alloy Gloves': [0.20, 0.94, 147],
  'University Archive Gloves': [0.07, 0.73, 110],
  'Angel Circuit Gloves': [0.42, 0.94, 166],
  'Angel Phantom Gloves': [0.05, 0.72, 108],
  'Battalion Bastion Gloves': [0.31, 0.94, 160],
  'Battalion Recon Gloves': [0.08, 0.77, 117],
  'Admiralty Deck Gloves': [0.05, 0.60, 101],
  'Admiralty Storm Gloves': [0.05, 0.57, 103],
  'dockmaster hands': [0.10, 0.74, 124],
  'warden hands': [0.05, 0.61, 99],
  'keeper hands': [0.07, 0.58, 103],
};

export function paintMountedGlove(ctx: CanvasRenderingContext2D, glove: WardrobeSprite, name: string, mirror: boolean) {
  const [x, y, degrees] = gloveCuffs[name] ?? [0.05, 0.6, 100];
  const [, , sw, sh] = glove.source;
  const scale = 12 / Math.max(sw, sh);
  const width = sw * scale;
  const height = sh * scale;
  ctx.save();
  ctx.translate(0, -4);
  if (mirror) ctx.scale(-1, 1);
  ctx.rotate(degrees * Math.PI / 180);
  ctx.drawImage(glove.image, ...glove.source, -x * width, -y * height, width, height);
  ctx.restore();
}
