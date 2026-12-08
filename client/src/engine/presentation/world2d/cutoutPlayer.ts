import { babushkaMotionAtlas } from './babushkaMotionArt';
import { gameConfig } from '../../../config/gameConfig';
import type { ActiveEquipment, InventoryItem, ItemDefinition } from '../../../generated/types';
import type { WornArmor } from '../wornArmor';
import { getRangedItemPose } from '../../../utils/renderers/equippedItemRenderingUtils';
import { paintBabushka, type BabushkaMotion, type Facing, type HeldItem } from './cutoutPuppets';
import { asGearSprite, getPaintedItemArt, resolvePaintedGrip, resolveWristGrip } from './cutoutHeldGear';
import { CUTOUT_PLAYER_GROUND_FRACTION } from './grassLayout';
import heroUrl from './art/babushka.webp';
import propsUrl from './art/hare-and-gear.webp';
import armorUrl from './art/armor.webp';

let art: { hero: HTMLImageElement; props: HTMLImageElement; armor: HTMLImageElement } | undefined;
let propsAtlas: HTMLImageElement | undefined;
export const CUTOUT_FRAME_RESOLUTION = 2;
const bodyPixelWidth = gameConfig.playerSpriteWidth * CUTOUT_FRAME_RESOLUTION;
const bodyPixelHeight = gameConfig.playerSpriteHeight * CUTOUT_FRAME_RESOLUTION;
const frames = new Map<number, CanvasRenderingContext2D>();

function loadAtlas(url: string) {
  const image = new Image();
  image.src = url;
  return image;
}

/** Called from the 2D world passes. The sprite sheet covers the loading frame. */
export function cutoutPlayerReady() {
  art ??= { hero: loadAtlas(heroUrl), props: propsAtlas ??= loadAtlas(propsUrl), armor: loadAtlas(armorUrl) };
  const { hero, props, armor } = art;
  const motion = babushkaMotionAtlas();
  return motion.complete && motion.naturalWidth > 0 && hero.complete && props.complete && armor.complete &&
    hero.naturalWidth > 0 && props.naturalWidth > 0 && armor.naturalWidth > 0;
}

export function getCutoutPropsAtlas() {
  const image = propsAtlas ??= loadAtlas(propsUrl);
  return image.complete && image.naturalWidth > 0 ? image : null;
}

export interface CutoutPlayerLoadout {
  armor: WornArmor;
  item?: HeldItem | null;
  swing?: number;
}

// These items still have dedicated painters.
const separateItemPoses = new Set([
  'Flashlight', 'Bandage', 'Selo Olive Oil',
]);

export function resolvePlayerHeldItem(
  equipment: ActiveEquipment | undefined, isLocal: boolean,
  inventory: ReadonlyMap<string, InventoryItem>, definitions: ReadonlyMap<string, ItemDefinition>,
  icons: ReadonlyMap<string, HTMLImageElement>,
): { itemDef: ItemDefinition | null; itemImg: HTMLImageElement | null } {
  const itemDefId = equipment?.equippedItemDefId;
  const instanceId = equipment?.equippedItemInstanceId;
  const present = instanceId != null && (inventory.get(String(instanceId))?.quantity ?? 0) > 0;
  const itemDef = itemDefId != null && (isLocal || present) ? definitions.get(String(itemDefId)) ?? null : null;
  return { itemDef, itemImg: itemDef ? icons.get(itemDef.iconAssetName) ?? null : null };
}

interface HeldItemContext {
  equipment: ActiveEquipment;
  definitions: ReadonlyMap<string, ItemDefinition>;
  icons: ReadonlyMap<string, HTMLImageElement>;
  isLocal: boolean;
  nowMs: number;
  bladeSlash?: boolean;
}

export function resolveCutoutHeldItem(
  item: ItemDefinition | null, icon: HTMLImageElement | null, context: HeldItemContext,
): HeldItem | null {
  if (!item) return null;
  if (item.name === 'Stone Hatchet') return 'hatchet';
  if (item.name === 'Metal Hatchet') return 'metal-hatchet';
  if (item.name === 'Lantern') return 'lantern';
  if (separateItemPoses.has(item.name)) return null;
  const painted = getPaintedItemArt(item);
  // The legacy painter covers the loading frame with its own icon orientation.
  if (!painted && (item.name === 'Torch' || item.name === 'Reed Water Bottle' || item.name === 'Plastic Water Jug')) return null;
  const sprite = painted ?? asGearSprite(icon);
  if (!sprite) return null;
  const mounted = painted ? resolvePaintedGrip(item.name, sprite) : resolveWristGrip(item.name, sprite);
  if (mounted && context.bladeSlash && item.name === 'Black Wolf Gunblade') {
    return { ...mounted, mode: 'upright', artAngle: -Math.PI / 2, twoHanded: false };
  }
  if (mounted?.mode === 'aim') {
    const pose = getRangedItemPose(context.equipment, item.name, context.nowMs, context.isLocal);
    const ammoDef = pose.ammoVisible ? context.definitions.get(String(context.equipment.loadedAmmoDefId)) : undefined;
    const paintedAmmo = ammoDef ? getPaintedItemArt(ammoDef) : null;
    const ammo = paintedAmmo ?? asGearSprite(ammoDef ? context.icons.get(ammoDef.iconAssetName) : undefined);
    const bow = item.name === 'Hunting Bow';
    const harpoon = item.name === 'Reed Harpoon Gun';
    return {
      ...mounted,
      recoil: pose.recoil,
      reload: pose.reload,
      ammo: ammo ? {
        sprite: ammo, length: harpoon ? 30 : 36, x: bow ? 0 : 8,
        y: painted ? (bow ? -1 : harpoon ? -13 : -9) : bow ? -1 : -5,
        artAngle: paintedAmmo ? Math.PI / 4 : undefined,
      } : undefined,
    };
  }
  if (mounted) return mounted;
  const category = item.category?.tag;
  if (!icon || (category !== 'Weapon' && category !== 'Tool')) return null;
  return { image: icon, reach: category === 'Weapon' ? 39 : 32 };
}

function getFacing(direction: string): Facing {
  if (direction.includes('left')) return 'left';
  if (direction.includes('right')) return 'right';
  return direction === 'up' ? 'back' : 'front';
}

interface CutoutFramePose {
  direction: string;
  nowMs: number;
  moving: boolean;
  sprinting?: boolean;
  still?: boolean;
  motion: BabushkaMotion;
  dodge?: number;
  loadout?: CutoutPlayerLoadout;
}

/** One native-resolution pose used immediately by the body's shadows, tint, and split swim passes. */
export function drawCutoutPlayerFrame(pose: CutoutFramePose): HTMLCanvasElement | null {
  if (!cutoutPlayerReady() || !art) return null;
  // Keep the body at its original resolution and give held items room for
  // horizontal aiming, overhead strikes, and rotated dodge/downed poses.
  const swim = pose.motion === 'swim';
  const padding = pose.loadout?.item ? Math.ceil(bodyPixelHeight / 4) : swim ? 8 : 0;
  let frame = frames.get(padding);
  if (!frame) {
    const canvas = document.createElement('canvas');
    canvas.width = bodyPixelWidth + padding * 2;
    canvas.height = bodyPixelHeight + padding * 2;
    frame = canvas.getContext('2d') ?? undefined;
    if (!frame) return null;
    frames.set(padding, frame);
  }

  const { canvas } = frame;
  frame.clearRect(0, 0, canvas.width, canvas.height);
  const time = pose.still ? 0 : pose.nowMs / 1000;
  const crouch = pose.motion === 'crouch';
  const pace = swim ? 6.8 : crouch ? 7.5 : pose.sprinting ? 15 : 10.5;
  const stride = pose.moving ? (pose.sprinting ? 1.25 : crouch ? 0.68 : 1) : 0;
  frame.imageSmoothingEnabled = true;
  paintBabushka(frame, art.hero, art.props, {
    x: canvas.width * 0.5,
    y: padding + bodyPixelHeight * (swim ? 0.79 : CUTOUT_PLAYER_GROUND_FRACTION),
    scale: bodyPixelHeight / 118,
    facing: getFacing(pose.direction),
    time,
    gait: time * pace,
    stride,
    armor: pose.loadout?.armor,
    item: pose.loadout?.item ?? null,
    use: pose.loadout?.swing ?? 0,
    motion: pose.motion,
    dodge: pose.dodge,
    shadow: false,
  }, art.armor);
  return canvas;
}
