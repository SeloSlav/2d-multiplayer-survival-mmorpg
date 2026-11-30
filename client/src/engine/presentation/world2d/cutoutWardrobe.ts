import regions from './art/wardrobe-regions.json';
import { factionGear, factionItemArt } from '../factionAppearance';

type WardrobeView = 'front' | 'side' | 'back' | 'single' | 'sleeve';
type Crop = readonly [x: number, y: number, width: number, height: number];
type Placement = readonly [x: number, y: number, width: number, height: number];
type Region = { atlas: string; source: readonly number[]; placement?: readonly number[] };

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
  return Promise.allSettled(Object.values(urls).map(url => getAtlas(url).decode()));
}

export function getWardrobeSprite(name: string | undefined, view: WardrobeView) {
  if (!name || !Object.prototype.hasOwnProperty.call(wardrobe, name)) return null;
  const entry = wardrobe[name];
  const region = entry[view] ?? (view === 'sleeve' ? undefined : entry.single);
  const url = region && urls[`./art/wardrobe/${region.atlas}.webp`];
  if (!url || !region) return null;
  const image = getAtlas(url);
  return image.complete && image.naturalWidth > 0
    ? { image, source: region.source as Crop, placement: region.placement as Placement | undefined }
    : null;
}

export function paintWardrobePart(
  ctx: CanvasRenderingContext2D, name: string | undefined, view: WardrobeView,
  x: number, y: number, width: number, height: number,
) {
  const factionPiece = factionGear(name);
  if (factionPiece?.slot) {
    const art = factionItemArt(factionPiece, view);
    if (art) {
      ctx.drawImage(art, x, y, width, height);
      return true;
    }
  }
  const part = getWardrobeSprite(name, view);
  if (!part) return false;
  ctx.drawImage(part.image, ...part.source, ...(part.placement ?? [x, y, width, height] as const));
  return true;
}
