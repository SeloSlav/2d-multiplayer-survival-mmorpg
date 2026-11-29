import type { WornArmor } from '../wornArmor';
import { paintGearSprite, type MountedGear } from './cutoutHeldGear';
import { getWardrobeSprite, paintWardrobePart } from './cutoutWardrobe';

type Bounds = readonly [left: number, top: number, right: number, bottom: number];

export type Facing = 'front' | 'back' | 'left' | 'right';
export type HeldItem = 'hatchet' | 'metal-hatchet' | 'lantern' | MountedGear | { image: HTMLImageElement; reach: number };
export type BabushkaMotion = 'stand' | 'crouch' | 'swim' | 'jump' | 'dodge' | 'downed';

// The atlas bounds include a little transparent padding. The sleeve and leg
// cuts overlap at their joints so articulation doesn't expose a gap.
const views = {
  front: { head: [30, 38, 288, 391], dress: [24, 428, 307, 856], vest: [23, 885, 311, 1228] },
  side: { head: [319, 39, 604, 393], dress: [351, 427, 586, 856], vest: [378, 880, 580, 1221] },
  back: { head: [650, 37, 917, 382], dress: [630, 427, 927, 856], vest: [627, 884, 926, 1229] },
} satisfies Record<string, Record<string, Bounds>>;

const boot: Bounds = [1017, 87, 1209, 393];
const stocking: Bounds = [1018, 52, 1144, 209];
const upperSleeve: Bounds = [1025, 442, 1158, 666];
const lowerSleeve: Bounds = [1025, 629, 1158, 840];
const hand: Bounds = [1000, 963, 1193, 1131];
const hatchet: Bounds = [365, 698, 596, 1161];
const lantern: Bounds = [647, 710, 879, 1155];
const hearth: Bounds = [916, 795, 1253, 1099];
const cape: Bounds = [942, 55, 1247, 299];
const charm: Bounds = [958, 327, 1210, 623];
const greave: Bounds = [1015, 635, 1172, 921];
const mitten: Bounds = [963, 953, 1225, 1225];
const armorViews = {
  front: { hood: [33, 19, 296, 334], helmet: [46, 335, 289, 603], plate: [43, 632, 294, 926], coat: [21, 924, 312, 1245] },
  side: { hood: [323, 17, 616, 334], helmet: [343, 335, 598, 605], plate: [362, 629, 575, 926], coat: [351, 923, 584, 1245] },
  back: { hood: [646, 20, 915, 328], helmet: [658, 338, 898, 604], plate: [648, 631, 907, 926], coat: [629, 923, 930, 1245] },
} satisfies Record<string, Record<string, Bounds>>;

const hareParts = {
  body: [6, 232, 310, 497],
  head: [332, 238, 619, 500],
  ears: [659, 154, 918, 513],
  hind: [944, 185, 1241, 535],
  fore: [30, 776, 280, 1117],
} satisfies Record<string, Bounds>;

function paint(
  ctx: CanvasRenderingContext2D, atlas: CanvasImageSource, bounds: Bounds,
  x: number, y: number, width: number, height: number,
) {
  const [left, top, right, bottom] = bounds;
  ctx.drawImage(atlas, left, top, right - left, bottom - top, x, y, width, height);
}

function shadow(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.fillStyle = '#241d12';
  ctx.globalAlpha = 0.24;
  ctx.beginPath();
  ctx.ellipse(0, 0, width, height, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

export interface BabushkaPose {
  x: number;
  y: number;
  scale: number;
  facing: Facing;
  time: number;
  gait: number;
  stride: number;
  vested?: boolean;
  armor?: WornArmor;
  item: HeldItem | null;
  use: number;
  motion?: BabushkaMotion;
  dodge?: number;
  shadow?: boolean;
}

function isPlate(name: string) {
  return name.startsWith('Bone ') || name.startsWith('Wooden ') || name.startsWith('Scale ');
}

function armorFilter(name: string) {
  if (name.startsWith('Wooden ')) return 'sepia(45%) brightness(72%) saturate(120%)';
  if (name.startsWith('Scale ')) return 'sepia(45%) hue-rotate(63deg) saturate(65%) brightness(88%)';
  if (name.startsWith('Wolf Fur ')) return 'grayscale(82%) brightness(80%)';
  if (name.startsWith('Fox Fur ')) return 'saturate(118%)';
  if (name.startsWith('Cloth ')) return 'sepia(30%) saturate(70%) brightness(110%)';
  if (name.startsWith('Reed ') || name.startsWith('Shark ')) return 'sepia(30%) hue-rotate(110deg) saturate(65%)';
  if (name.startsWith("Babushka's ")) return 'saturate(145%) brightness(125%)';
  return 'none';
}

function paintArmor(
  ctx: CanvasRenderingContext2D, atlas: CanvasImageSource, name: string, part: Bounds,
  x: number, y: number, width: number, height: number,
) {
  ctx.save();
  ctx.filter = armorFilter(name);
  paint(ctx, atlas, part, x, y, width, height);
  ctx.restore();
}

function paintLeg(
  ctx: CanvasRenderingContext2D, atlas: CanvasImageSource, armorAtlas: CanvasImageSource | undefined,
  armor: WornArmor | undefined, x: number, swing: number, toe: number,
) {
  ctx.save();
  ctx.translate(x, -24);
  ctx.rotate(swing * 0.55);
  paint(ctx, atlas, stocking, -4, -5, 9, 14);
  ctx.translate(0, 8);
  ctx.rotate(Math.max(0, -swing) * 0.6);
  ctx.scale(toe, 1);
  const flipper = armor?.feet?.endsWith('Flippers');
  if (!paintWardrobePart(ctx, armor?.feet, 'single', -5, flipper ? 0 : -4, flipper ? 27 : 15, flipper ? 17 : 21)) {
    if (armor?.feet) paintArmor(ctx, atlas, armor.feet, boot, -4, -5, flipper ? 22 : 14, 22);
    else paint(ctx, atlas, boot, -4, -4, 13, 21);
  }
  if (!paintWardrobePart(ctx, armor?.legs, 'single', -5, -7, 10, 16) && armorAtlas && armor?.legs) {
    paintArmor(ctx, armorAtlas, armor.legs, greave, -4, -6, 8.5, 16);
  }
  ctx.restore();
}

function paintArm(
  ctx: CanvasRenderingContext2D, hero: CanvasImageSource, props: CanvasImageSource,
  armorAtlas: CanvasImageSource | undefined, gloves: string | undefined,
  sleeve: ReturnType<typeof getWardrobeSprite>,
  x: number, shoulder: number, elbow: number, item: HeldItem | null, use: number, aimAngle: number,
) {
  const mounted = item && typeof item === 'object' && 'sprite' in item ? item : null;
  const reach = mounted?.mode === 'thrust' ? 4.5 * use : 0;
  ctx.save();
  ctx.translate(x, -56);
  ctx.rotate(shoulder);
  if (sleeve) {
    const [sx, sy, sw, sh] = sleeve.source;
    ctx.drawImage(sleeve.image, sx, sy, sw, sh * 0.62, -6, -4, 12, 18);
  } else {
    paint(ctx, hero, upperSleeve, -5.5, -4, 11, 18);
  }
  ctx.translate(0, 10);
  ctx.rotate(elbow);
  if (sleeve) {
    const [sx, sy, sw, sh] = sleeve.source;
    ctx.drawImage(sleeve.image, sx, sy + sh * 0.39, sw, sh * 0.61, -6, -4, 12, 17 + reach);
  } else {
    paint(ctx, hero, lowerSleeve, -5.5, -4, 11, 17 + reach);
  }
  ctx.translate(0, 11 + reach);
  if (item === 'hatchet' || item === 'metal-hatchet') {
    ctx.rotate(-shoulder - elbow + 0.28 - use * 0.95);
    if (item === 'hatchet') ctx.filter = 'sepia(30%) saturate(72%)';
    paint(ctx, props, hatchet, -4, -28, 17, 32);
    ctx.filter = 'none';
  } else if (item === 'lantern') {
    ctx.rotate(-shoulder - elbow);
    const glow = ctx.createRadialGradient(2, 11, 0, 2, 11, 22 + use * 9);
    glow.addColorStop(0, '#ffc06c5e');
    glow.addColorStop(1, '#ffc06c00');
    ctx.fillStyle = glow;
    ctx.fillRect(-32, -21, 68, 64);
    paint(ctx, props, lantern, -6, -1, 13, 23);
  } else if (mounted) {
    paintMountedGear(ctx, mounted, shoulder + elbow, use, aimAngle);
  } else if (item && typeof item === 'object' && 'reach' in item) {
    const { image, reach } = item;
    ctx.rotate(-0.18 - use * 0.65);
    const width = reach * Math.min(1, image.naturalWidth / image.naturalHeight);
    ctx.drawImage(image, -width * 0.25, -reach * 0.76, width, reach);
  }
  if (!paintWardrobePart(ctx, gloves, 'single', -5.5, -3, 12, 11)) {
    if (armorAtlas && gloves) paintArmor(ctx, armorAtlas, gloves, mitten, -5, -3, 11, 11);
    else paint(ctx, hero, hand, -4.5, -1, 9, 8);
  }
  ctx.restore();
}

function paintMountedGear(
  ctx: CanvasRenderingContext2D, gear: MountedGear, wristAngle: number, action: number, aimAngle: number,
) {
  ctx.save();
  const aiming = gear.mode === 'aim' || gear.mode === 'thrust';
  const recoil = Math.max(gear.recoil ?? 0, gear.mode === 'aim' ? action * 0.45 : 0);
  const reload = gear.reload ?? 0;
  ctx.rotate(aiming ? aimAngle - wristAngle + reload * 0.73 - recoil * 0.22
    : gear.mode === 'upright' ? -wristAngle + 0.26 - action * 1.12 : -action * 0.3);
  const [, , sw, sh] = gear.sprite.source;
  const unit = gear.size / Math.max(sw, sh);
  const width = sw * unit;
  const height = sh * unit;
  ctx.save();
  ctx.rotate(gear.artAngle ?? 0);
  if (gear.mirrorArt) ctx.scale(-1, 1);
  paintGearSprite(ctx, gear.sprite, -gear.grip[0] * width, -gear.grip[1] * height, width, height);
  ctx.restore();
  if (gear.ammo) {
    const { sprite, x, y, length, artAngle = Math.PI * 0.75 } = gear.ammo;
    const [, , aw, ah] = sprite.source;
    const height = length * ah / aw;
    ctx.translate(x, y);
    ctx.rotate(artAngle);
    paintGearSprite(ctx, sprite, -length / 2, -height / 2, length, height);
  }
  ctx.restore();
}

export function paintBabushka(
  ctx: CanvasRenderingContext2D, hero: CanvasImageSource, props: CanvasImageSource, pose: BabushkaPose,
  armorAtlas?: CanvasImageSource,
) {
  const side = pose.facing === 'left' || pose.facing === 'right';
  const back = pose.facing === 'back';
  const view = side ? 'side' : back ? 'back' : 'front';
  const artwork = views[view];
  const wardrobe = armorViews[view];
  const armor = pose.armor;
  const swimming = pose.motion === 'swim';
  const swing = Math.sin(pose.gait) * pose.stride;
  const lift = Math.abs(swing) * -1.9 + Math.sin(pose.time * 2.4) * (swimming ? 2 : 0.5);
  // The windup and follow-through use the same wrist attachment as the idle pose.
  const action = pose.use > 0 ? Math.sin(Math.PI * pose.use) : 0;
  const actionAngle = pose.item === 'lantern' ? -0.85 * action : action * (-2.3 + pose.use * 0.8);

  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.scale(pose.scale, pose.scale);
  if (pose.shadow !== false) shadow(ctx, side ? 18 : 20, 4);
  ctx.scale(pose.facing === 'left' ? -1 : 1, 1);
  if (pose.motion === 'crouch') ctx.scale(1.05, 0.78);
  if (pose.motion === 'jump') ctx.rotate(side ? -0.10 : 0);
  if (pose.motion === 'dodge' || pose.motion === 'downed') {
    const roll = pose.dodge ?? 0;
    ctx.translate(0, -40);
    ctx.rotate(pose.motion === 'downed' ? Math.PI / 2 : -roll * Math.PI * 2);
    if (pose.motion === 'dodge') ctx.scale(1, 1 - Math.sin(roll * Math.PI) * 0.35);
    ctx.translate(0, 40);
  }

  ctx.globalAlpha = 0.76;
  paintLeg(ctx, hero, armorAtlas, armor, side ? -5 : -7, -swing, side || back ? 1 : -1);
  ctx.globalAlpha = 1;
  paintLeg(ctx, hero, armorAtlas, armor, side ? 5 : 7, swing, back ? -1 : 1);

  ctx.translate(0, lift);
  const nearShoulder = side ? -4 : 12;
  const farShoulder = side ? 5 : -12;
  const armTravel = swimming ? swing * 0.85 : swing * 0.47;
  const farItem = back ? pose.item : null;
  const mounted = pose.item && typeof pose.item === 'object' && 'sprite' in pose.item ? pose.item : null;
  const aiming = mounted?.mode === 'aim' || mounted?.mode === 'thrust';
  const holdingToolUpright = mounted?.mode === 'upright';
  const aimAngle = side ? -0.06 : back ? -1.21 : 1.16;
  const movingThroughAim = aiming ? armTravel * 0.20 : armTravel;
  const actionInHold = mounted?.mode === 'thrust' ? -0.37 * action : 0;
  const recoil = Math.max(mounted?.recoil ?? 0, mounted?.mode === 'aim' ? action * 0.45 : 0);
  const recovery = (mounted?.reload ?? 0) * 0.52 + recoil * 0.22;
  const primaryShoulder = aiming ? (side ? -1.02 : -0.58) + recovery + actionInHold
    : (holdingToolUpright ? -0.47 : -0.13) + movingThroughAim + actionAngle;
  const primaryElbow = aiming ? -0.64 + recovery * 0.4
    : (holdingToolUpright ? -0.54 : -0.32) - action * 0.28;
  const supportShoulder = aiming && mounted?.twoHanded ? -0.79 + recovery - movingThroughAim
    : 0.17 - movingThroughAim;
  const supportElbow = aiming && mounted?.twoHanded ? -0.73 : -0.27;
  const backGear = armor?.back;
  const hasCape = backGear?.endsWith('Cape');
  if (backGear && hasCape && !back) {
    if (!paintWardrobePart(ctx, backGear, side ? 'side' : 'back', side ? -24 : -20, -60, side ? 28 : 40, 46) && armorAtlas) {
      paintArmor(ctx, armorAtlas, backGear, cape, side ? -24 : -19, -60, 34, 45);
    }
  }
  const chest = armor?.chest;
  const sleeve = getWardrobeSprite(chest, 'sleeve');
  paintArm(ctx, hero, props, armorAtlas, armor?.hands, sleeve, farShoulder,
    back ? primaryShoulder : supportShoulder, back ? primaryElbow : supportElbow,
    farItem, back ? action : 0, aimAngle);
  paint(ctx, hero, artwork.dress, side ? -12 : -17, -60, side ? 27 : 34, 49);
  if (!paintWardrobePart(ctx, chest, view, side ? -12 : -16, -60, side ? 26 : 32, 27)) {
    if (armorAtlas && chest && (isPlate(chest) || chest.includes('Fur '))) {
      paintArmor(ctx, armorAtlas, chest, isPlate(chest) ? wardrobe.plate : wardrobe.coat,
        side ? -11 : -16, -58, side ? 25 : 32, 27);
    } else if (chest) {
      paintArmor(ctx, hero, chest, artwork.vest, side ? -9 : -12, -57, side ? 20 : 24, 22);
    } else if (pose.vested) {
      paint(ctx, hero, artwork.vest, side ? -9 : -12, -57, side ? 20 : 24, 22);
    }
  }
  if (backGear) {
    if (hasCape && back && !paintWardrobePart(ctx, backGear, 'back', -18, -59, 36, 44) && armorAtlas) {
      paintArmor(ctx, armorAtlas, backGear, cape, -18, -58, 36, 43);
    }
    if (!hasCape && !paintWardrobePart(ctx, backGear, view, side ? -13 : -8, -56, 16, 20) && armorAtlas) {
      paintArmor(ctx, armorAtlas, backGear, charm, side ? -13 : -10, -51, 18, 23);
    }
  }
  ctx.save();
  ctx.translate(side ? 2 : 0, -57);
  ctx.rotate(swing * -0.06 + Math.sin(pose.time * 1.7) * 0.02);
  paint(ctx, hero, artwork.head, -15, -33, 30, 38);
  const head = armor?.head;
  if (!paintWardrobePart(ctx, head, view, -17, -38, 34, 39) && armorAtlas && head) {
    const plated = isPlate(head) || head.startsWith('Leather ');
    const part = plated ? wardrobe.helmet : wardrobe.hood;
    paintArmor(ctx, armorAtlas, head, part, -17, -37, 34, plated ? 36 : 42);
  }
  ctx.restore();
  paintArm(ctx, hero, props, armorAtlas, armor?.hands, sleeve, nearShoulder,
    back ? supportShoulder : primaryShoulder, back ? supportElbow : primaryElbow,
    back ? null : pose.item, action, aimAngle);
  ctx.restore();
}

export function paintHare(
  ctx: CanvasRenderingContext2D, atlas: CanvasImageSource, pose: {
    x: number; y: number; time: number; scale: number; facing: string;
    gait: number; moving: boolean; shadow?: boolean;
  },
) {
  const hop = pose.moving ? Math.max(0, Math.sin(pose.gait)) : 0;
  const swing = pose.moving ? Math.cos(pose.gait) : 0;
  const foreshortened = pose.facing === 'up' || pose.facing === 'down';
  const mirrored = pose.facing === 'up' || pose.facing.includes('left');

  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.scale(pose.scale, pose.scale);
  if (pose.shadow !== false) shadow(ctx, 16 - hop * 3, 3);
  ctx.translate(0, -hop * 11);
  ctx.scale((mirrored ? -1 : 1) * (foreshortened ? 0.82 : 1), 1);
  ctx.rotate(hop * -0.13);
  ctx.save();
  ctx.translate(7, -11);
  ctx.rotate(swing * 0.42);
  paint(ctx, atlas, hareParts.fore, -3, -2, 9, 15);
  ctx.restore();
  paint(ctx, atlas, hareParts.body, -18, -21, 33, 20);
  ctx.save();
  ctx.translate(-9, -13);
  ctx.rotate(-swing * 0.55);
  paint(ctx, atlas, hareParts.hind, -8, -4, 18, 18);
  ctx.restore();
  ctx.save();
  ctx.translate(9, -20);
  ctx.rotate(hop * -0.1);
  ctx.save();
  ctx.translate(0, -2);
  ctx.rotate(hop * -0.42 + Math.sin(pose.time * 4) * 0.12);
  paint(ctx, atlas, hareParts.ears, -5, -19, 13, 20);
  ctx.restore();
  paint(ctx, atlas, hareParts.head, -4, -5, 17, 14);
  ctx.restore();
  ctx.restore();
}

export function paintHearth(ctx: CanvasRenderingContext2D, atlas: CanvasImageSource, x: number, y: number) {
  paint(ctx, atlas, hearth, x - 34, y - 44, 68, 48);
}
