import suppliesUrl from './art/held-supplies.webp';
import trophiesUrl from './art/held-trophies.webp';
import materialsUrl from './art/pickup-materials.webp';
import forageUrl from './art/pickup-forage.webp';
import toolsUrl from './art/held-field-tools.webp';
import cookedCropsUrl from './art/prepared-crops.webp';
import cookedFishUrl from './art/prepared-fish.webp';
import cookedMeatUrl from './art/prepared-meat.webp';
import cookedPantryUrl from './art/prepared-pantry.webp';
import meleeUrl from './art/held-melee.webp';
import rangedUrl from './art/held-ranged.webp';
import ammoUrl from './art/held-ammo.webp';
import heldRegions from './art/held-gear-regions.json';
import fieldTools from './art/field-tool-regions.json';
import armoryRegions from './art/held-armory-regions.json';
import forageRegions from './art/painted-pickup-regions.json';
import preparedFoods from './art/prepared-food-regions.json';
import reusedRegions from './art/reused-pickup-regions.json';
import { getPaintedScenerySource } from './paintedScenery';
import { getWardrobeSprite } from './cutoutWardrobe';
import { imageManager } from '../../../utils/renderers/imageManager';
import type { ItemDefinition } from '../../../generated/types';
import { factionItemIcon } from '../factionAppearance';
import { factionArsenalUrl, preloadFactionArsenal } from './factionArsenalArt';
import { preloadFactionEffectArt } from './paintFactionEffect';

const urls = {
  supplies: suppliesUrl, trophies: trophiesUrl, materials: materialsUrl, forage: forageUrl,
  tools: toolsUrl, crops: cookedCropsUrl, fish: cookedFishUrl, meat: cookedMeatUrl, pantry: cookedPantryUrl,
  melee: meleeUrl, ranged: rangedUrl, ammo: ammoUrl,
};
const regions = { ...heldRegions, ...fieldTools, ...armoryRegions };
const pickupRegions = { ...forageRegions, ...preparedFoods };
type Atlas = keyof typeof urls;
type Rect = readonly [x: number, y: number, width: number, height: number];
export type GripPoint = readonly [x: number, y: number];

export interface GearSprite {
  image: HTMLImageElement;
  source: Rect;
}

export interface MountedGear {
  sprite: GearSprite;
  grip: GripPoint;
  supportGrip?: GripPoint;
  size: number;
  mode: 'upright' | 'carry' | 'aim' | 'thrust' | 'drink';
  drinkLift?: number;
  torchTipInFrame?: DOMPoint;
  artAngle?: number;
  mirrorArt?: boolean;
  twoHanded?: boolean;
  recoil?: number;
  reload?: number;
  ammo?: { sprite: GearSprite; length: number; x: number; y: number; artAngle?: number };
}

type GearDrawingContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const atlases = new Map<Atlas, HTMLImageElement>();

function getAtlas(key: Atlas) {
  let atlas = atlases.get(key);
  if (!atlas) {
    atlas = new Image();
    atlas.src = urls[key];
    atlases.set(key, atlas);
  }
  return atlas;
}

export function preloadPaintedGear() {
  for (const key of Object.keys(urls) as Atlas[]) getAtlas(key);
  preloadFactionArsenal();
  void preloadFactionEffectArt().catch(error => console.error('Faction effects could not preload', error));
}

function getAtlasSprite(region: readonly (string | number)[]): GearSprite | null {
  const [atlasKey, x, y, w, h] = region;
  const image = getAtlas(atlasKey as Atlas);
  if (!image.complete || !image.naturalWidth) return null;
  return { image, source: [Number(x), Number(y), Number(w), Number(h)] };
}

export function getPaintedGear(name: string): GearSprite | null {
  const factionUrl = factionArsenalUrl(name);
  if (factionUrl) {
    imageManager.preloadImage(factionUrl);
    return asGearSprite(imageManager.getImage(factionUrl));
  }
  if (!Object.prototype.hasOwnProperty.call(regions, name)) return null;
  return getAtlasSprite(regions[name as keyof typeof regions]);
}

export function getPaintedItemArt(item: Pick<ItemDefinition, 'name' | 'iconAssetName'>): GearSprite | null {
  const gear = getPaintedGear(item.name);
  if (gear) return gear;
  // A square inventory thumbnail has different wrist coordinates than the cropped painting.
  if (factionArsenalUrl(item.name)) return null;
  const factionArt = factionItemIcon(item.iconAssetName);
  if (factionArt) {
    imageManager.preloadImage(factionArt);
    return asGearSprite(imageManager.getImage(factionArt));
  }
  const garment = getWardrobeSprite(item.name, 'front') ?? getWardrobeSprite(item.name, 'back');
  if (garment) return garment;
  const key = item.iconAssetName?.replace(/\.png$/i, '');
  if (!key) return null;
  if (Object.prototype.hasOwnProperty.call(pickupRegions, key)) {
    return getAtlasSprite(pickupRegions[key as keyof typeof pickupRegions]);
  }
  if (!Object.prototype.hasOwnProperty.call(reusedRegions, key)) return null;
  const [scenery, x, y, width, height] = reusedRegions[key as keyof typeof reusedRegions];
  const source = getPaintedScenerySource(String(scenery));
  if (!source) return null;
  imageManager.preloadImage(source);
  const image = imageManager.getImage(source);
  return image ? { image, source: [Number(x), Number(y), Number(width), Number(height)] } : null;
}

export function asGearSprite(image: HTMLImageElement | null | undefined): GearSprite | null {
  if (!image?.complete || !image.naturalWidth || !image.naturalHeight) return null;
  return { image, source: [0, 0, image.naturalWidth, image.naturalHeight] };
}

export function paintGearSprite(
  ctx: GearDrawingContext, sprite: GearSprite, x: number, y: number, width: number, height: number,
) {
  ctx.drawImage(sprite.image, ...sprite.source, x, y, width, height);
}

export function paintGearInBox(
  ctx: GearDrawingContext, sprite: GearSprite, x: number, y: number, width: number, height: number,
) {
  const [, , sw, sh] = sprite.source;
  const scale = Math.min(width / sw, height / sh);
  const drawWidth = sw * scale;
  const drawHeight = sh * scale;
  paintGearSprite(ctx, sprite, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight);
}

export function resolvePaintedGrip(name: string, sprite: GearSprite): MountedGear {
  const armoryGrip = armoryGrips[name];
  if (armoryGrip) return { sprite, ...armoryGrip };
  switch (name) {
    case 'Torch': return { sprite, grip: [0.51, 0.76], size: 37, mode: 'upright', torchTipInFrame: new DOMPoint() };
    case 'Reed Water Bottle': return { sprite, grip: [0.48, 0.22], size: 21, mode: 'drink' };
    case 'Plastic Water Jug': return { sprite, grip: [0.73, 0.15], size: 25, mode: 'drink' };
    case 'Stone Pickaxe': return { sprite, grip: [0.5, 0.78], size: 42, mode: 'upright' };
    case 'Repair Hammer': return { sprite, grip: [0.52, 0.78], size: 38, mode: 'upright' };
    case 'Kayak Paddle': return { sprite, grip: [0.49, 0.84], size: 53, mode: 'upright' };
    case 'Scythe': return { sprite, grip: [0.67, 0.64], size: 50, mode: 'upright' };
    case 'Stone Tiller': return { sprite, grip: [0.29, 0.79], size: 37, mode: 'upright' };
    case 'Diving Pick': return { sprite, grip: [0.48, 0.76], size: 34, mode: 'upright' };
    case 'Bone Gaff Hook': return { sprite, grip: [0.34, 0.78], size: 30, mode: 'upright' };
    case 'Tidebreaker Blade': return { sprite, grip: [0.47, 0.82], size: 29, mode: 'upright' };
    case 'Primitive Reed Fishing Rod': return { sprite, grip: [0.18, 0.86], size: 47, mode: 'upright' };
    case 'Blueprint': return { sprite, grip: [0.47, 0.64], size: 26, mode: 'upright' };
    case 'Vole Skull':
    case 'Hare Skull': return { sprite, grip: [0.50, 0.61], size: 15, mode: 'carry' };
    case 'Transistor Radio': return { sprite, grip: [0.52, 0.20], size: 25, mode: 'carry' };
    default: return { sprite, grip: [0.46, 0.63], size: name.endsWith('Skull') ? 25 : 21, mode: 'carry' };
  }
}

type GearGrip = Omit<MountedGear, 'sprite'>;

function uprightGrip(x: number, y: number, size: number): GearGrip {
  return { grip: [x, y], size, mode: 'upright' };
}

function spearGrip(x: number): GearGrip {
  return { grip: [x, 0.61], size: 53, mode: 'thrust', artAngle: Math.PI / 2, twoHanded: true };
}

// Mounts are measured on the cropped art. The legacy sprites use separate
// anchors because they are diagonal and include transparent padding.
const armoryGrips: Record<string, GearGrip | undefined> = {
  'Black Wolf Gunblade': { grip: [0.10, 0.68], supportGrip: [0.27, 0.59], size: 62, mode: 'aim', twoHanded: true },
  'Flash Hammer': { grip: [0.15, 0.77], supportGrip: [0.37, 0.61], size: 43, mode: 'aim', twoHanded: true },
  'Battalion SMG': { grip: [0.37, 0.74], supportGrip: [0.57, 0.55], size: 50, mode: 'aim', twoHanded: true },
  'Acid Sprayer': { grip: [0.17, 0.84], supportGrip: [0.40, 0.68], size: 41, mode: 'aim', twoHanded: true },
  'Net Cannon': { grip: [0.19, 0.81], supportGrip: [0.39, 0.67], size: 49, mode: 'aim', twoHanded: true },
  'Shock Pike': { grip: [0.29, 0.45], supportGrip: [0.45, 0.45], size: 70, mode: 'thrust', twoHanded: true },
  'Venom Knife': uprightGrip(0.59, 0.77, 32),
  'Neurochef Decryptor': { grip: [0.66, 0.78], size: 26, mode: 'carry' },
  'Signal Scrubber': uprightGrip(0.30, 0.84, 29),
  'Field Ration Kit': { grip: [0.43, 0.80], size: 24, mode: 'carry' },
  'Hive Protein Ration': { grip: [0.39, 0.70], size: 16, mode: 'carry' },
  'Flash Round': { grip: [0.49, 0.72], size: 13, mode: 'carry' },
  'Acid Capsule': { grip: [0.45, 0.55], size: 14, mode: 'carry' },
  'Mortar Shell': { grip: [0.48, 0.55], size: 24, mode: 'carry' },
  'Reef Net': { grip: [0.33, 0.18], size: 26, mode: 'carry' },
  'Battalion Match Round': { grip: [0.55, 0.80], size: 15, mode: 'carry' },
  'Naval Cutlass': uprightGrip(0.39, 0.82, 45),
  'AK74 Bayonet': uprightGrip(0.5, 0.81, 32),
  'Engineers Maul': uprightGrip(0.49, 0.76, 45),
  'Military Crowbar': uprightGrip(0.29, 0.8, 42),
  'Stone Mace': uprightGrip(0.5, 0.8, 35),
  'War Hammer': uprightGrip(0.46, 0.8, 43),
  'Bone Shiv': uprightGrip(0.54, 0.81, 29),
  'Metal Dagger': uprightGrip(0.51, 0.81, 30),
  'Battle Axe': uprightGrip(0.5, 0.8, 46),
  'Reed Harpoon': spearGrip(0.54),
  'Wooden Spear': spearGrip(0.48),
  'Stone Spear': spearGrip(0.51),
  'Bush Knife': uprightGrip(0.52, 0.81, 37),
  'Bone Club': uprightGrip(0.5, 0.81, 37),
  'Bone Knife': uprightGrip(0.7, 0.81, 31),
  'Metal Pickaxe': uprightGrip(0.5, 0.8, 43),
  'Hunting Bow': { grip: [0.65, 0.54], size: 48, mode: 'aim', twoHanded: true },
  'Crossbow': { grip: [0.28, 0.78], size: 52, mode: 'aim', twoHanded: true },
  'Reed Harpoon Gun': { grip: [0.12, 0.79], size: 54, mode: 'aim', twoHanded: true },
  'Makarov PM': { grip: [0.18, 0.8], size: 33, mode: 'aim' },
  'PP-91 KEDR': { grip: [0.14, 0.76], size: 48, mode: 'aim', twoHanded: true },
  'Grenade': { grip: [0.5, 0.62], size: 20, mode: 'carry' },
  'Flare': uprightGrip(0.5, 0.8, 27),
  'Combat Ladle': uprightGrip(0.55, 0.8, 34),
};

function diagonalGrip(x: number, y: number, size: number): GearGrip {
  return { grip: [x, y], size, mode: 'upright', artAngle: Math.PI / 4 };
}

// The grip positions are authored in the full, padded inventory sprites.
const wristGrips: Record<string, GearGrip | undefined> = {
  'Hunting Bow': { grip: [0.38, 0.65], size: 48, mode: 'aim', artAngle: -Math.PI * 0.75, twoHanded: true },
  'Crossbow': { grip: [0.54, 0.44], size: 52, mode: 'aim', artAngle: -Math.PI * 0.75, twoHanded: true },
  'Reed Harpoon Gun': { grip: [0.61, 0.47], size: 54, mode: 'aim', artAngle: -Math.PI * 0.75, twoHanded: true },
  'Makarov PM': { grip: [0.77, 0.58], size: 33, mode: 'aim', mirrorArt: true },
  'PP-91 KEDR': { grip: [0.66, 0.53], size: 48, mode: 'aim', mirrorArt: true, twoHanded: true },
  'Wooden Spear': { grip: [0.55, 0.56], size: 53, mode: 'thrust', artAngle: Math.PI * 0.75, twoHanded: true },
  'Stone Spear': { grip: [0.55, 0.56], size: 53, mode: 'thrust', artAngle: Math.PI * 0.75, twoHanded: true },
  'Reed Harpoon': { grip: [0.54, 0.55], size: 53, mode: 'thrust', artAngle: Math.PI * 0.75, twoHanded: true },
  'Grenade': { grip: [0.53, 0.61], size: 20, mode: 'carry' },
  'Flare': { grip: [0.46, 0.68], size: 27, mode: 'upright' },
  'Kayak Paddle': diagonalGrip(0.53, 0.55, 53),
  'Bush Knife': diagonalGrip(0.73, 0.74, 37),
  'Bone Club': diagonalGrip(0.76, 0.71, 37),
  'Bone Knife': diagonalGrip(0.73, 0.75, 31),
  'Repair Hammer': diagonalGrip(0.75, 0.74, 38),
  'Combat Ladle': diagonalGrip(0.75, 0.73, 34),
  'Stone Pickaxe': diagonalGrip(0.72, 0.72, 42),
  'Metal Pickaxe': diagonalGrip(0.72, 0.71, 43),
  'Naval Cutlass': diagonalGrip(0.69, 0.76, 45),
  'AK74 Bayonet': diagonalGrip(0.73, 0.74, 32),
  'Engineers Maul': diagonalGrip(0.77, 0.75, 45),
  'Military Crowbar': diagonalGrip(0.77, 0.74, 42),
  'Stone Mace': diagonalGrip(0.69, 0.71, 35),
  'War Hammer': diagonalGrip(0.72, 0.72, 43),
  'Bone Shiv': diagonalGrip(0.73, 0.72, 29),
  'Metal Dagger': diagonalGrip(0.73, 0.72, 30),
  'Battle Axe': diagonalGrip(0.72, 0.72, 46),
  'Scythe': diagonalGrip(0.67, 0.64, 50),
};

export function resolveWristGrip(name: string, icon: GearSprite): MountedGear | null {
  if (!Object.prototype.hasOwnProperty.call(wristGrips, name)) return null;
  const profile = wristGrips[name];
  return profile ? { ...profile, sprite: icon } : null;
}
