import wardrobeRegions from './art/faction-wardrobe-regions.json';

type View = 'front' | 'side' | 'back' | 'sleeve' | 'single';
type Region = { atlas: string } & Partial<Record<View, readonly number[]>>;
const regions: Readonly<Record<string, Region>> = wardrobeRegions;
const atlases = import.meta.glob<string>('./art/faction-wardrobe/*.webp', { eager: true, import: 'default', query: '?url' });
const images = new Map<string, HTMLImageElement>();

function atlasImage(url: string) {
  let image = images.get(url);
  if (!image) {
    image = new Image();
    image.src = url;
    images.set(url, image);
  }
  return image;
}

export async function preloadFactionWardrobe(): Promise<void> {
  await Promise.all(Object.values(atlases).map(url => atlasImage(url).decode()));
}

export function factionWardrobeSprite(name: string | undefined, view: View) {
  const region = name ? regions[name] : undefined;
  const bounds = region?.[view];
  if (!region || !bounds) return null;
  const url = atlases[`./art/faction-wardrobe/${region.atlas}.webp`];
  if (!url) return null;
  const image = atlasImage(url);
  return image.complete && image.naturalWidth
    ? { image, source: bounds as readonly [number, number, number, number] }
    : null;
}

export function hasFactionWardrobePart(name: string) {
  return Object.prototype.hasOwnProperty.call(regions, name);
}

