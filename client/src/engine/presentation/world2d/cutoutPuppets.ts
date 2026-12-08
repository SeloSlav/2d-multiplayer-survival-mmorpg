import { bodyMotion, paintPlantedLeg, pitchY } from './babushkaMotion';
import { motionSprite } from './babushkaMotionArt';
import type { WornArmor } from '../wornArmor';
import { paintGearSprite, type MountedGear } from './cutoutHeldGear';
import { getWardrobeSprite, paintMountedGlove, paintWardrobeSprite, type WardrobeSprite } from './cutoutWardrobe';
import { hasFactionWardrobePart } from './factionWardrobeArt';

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

// A continuous painted limb is cut on both sides of the joint. The two
// crops overlap and share a pivot, including when the elbow or knee bends.
function paintLimbSection(
  ctx: CanvasRenderingContext2D, part: WardrobeSprite, start: number, end: number,
  top: number, width: number, height: number, mirror: boolean,
) {
  const [sx, sy, sw, sh] = part.source;
  ctx.save();
  if (mirror) ctx.scale(-1, 1);
  ctx.drawImage(part.image, sx, sy + sh * start, sw, sh * (end - start), -width / 2, top, width, height);
  ctx.restore();
}

function paintLeg(
  ctx: CanvasRenderingContext2D, atlas: CanvasImageSource, armorAtlas: CanvasImageSource | undefined,
  armor: WornArmor | undefined, pants: WardrobeSprite | null, footwear: WardrobeSprite | null,
  x: number, swing: number, toe: number,
) {
  ctx.save();
  const trousers = pants?.replacesBody;
  ctx.translate(x, trousers ? -29 : -24);
  ctx.rotate(swing * 0.55);
  if (trousers) {
    paintLimbSection(ctx, pants, 0, 0.62, -3, 13, 19, toe < 0);
  } else {
    paint(ctx, atlas, stocking, -4, -5, 9, 14);
  }
  ctx.translate(0, trousers ? 13 : 8);
  ctx.rotate(Math.max(0, -swing) * 0.6);
  ctx.scale(toe, 1);
  if (trousers) paintLimbSection(ctx, pants, 0.45, 1, -3, 13, 17, false);
  const flipper = armor?.feet?.endsWith('Flippers');
  const bootTop = footwear?.replacesBody ? 1 : flipper ? 0 : -4;
  if (!paintWardrobeSprite(ctx, footwear, -5, bootTop, flipper ? 27 : 15, 17 - bootTop)) {
    if (armor?.feet && !hasFactionWardrobePart(armor.feet)) paintArmor(ctx, atlas, armor.feet, boot, -4, -5, flipper ? 22 : 14, 22);
    else paint(ctx, atlas, boot, -4, -4, 13, 21);
  }
  if (!trousers && !paintWardrobeSprite(ctx, pants, -5, -7, 10, 16) && armorAtlas && armor?.legs && !hasFactionWardrobePart(armor.legs)) {
    paintArmor(ctx, armorAtlas, armor.legs, greave, -4, -6, 8.5, 16);
  }
  ctx.restore();
}

function paintArm(
  ctx: CanvasRenderingContext2D, hero: CanvasImageSource, props: CanvasImageSource,
  armorAtlas: CanvasImageSource | undefined, gloves: string | undefined, glove: WardrobeSprite | null,
  sleeve: WardrobeSprite | null, mirror: boolean,
  x: number, shoulder: number, elbow: number, item: HeldItem | null, use: number, aimAngle: number,
) {
  const mounted = item && typeof item === 'object' && 'sprite' in item ? item : null;
  const reach = mounted?.mode === 'thrust' ? 4.5 * use : 0;
  ctx.save();
  ctx.translate(x, -56);
  // In the rear view the carrying arm reaches away from the back of the coat.
  if (mirror && (mounted?.mode === 'drink' || mounted?.torchTipInFrame)) ctx.scale(-1, 1);
  ctx.rotate(shoulder);
  if (sleeve) {
    paintLimbSection(ctx, sleeve, 0, 0.62, -4, 12, 18, mirror && !!sleeve.replacesBody);
  } else {
    paint(ctx, hero, upperSleeve, -5.5, -4, 11, 18);
  }
  ctx.translate(0, 10);
  ctx.rotate(elbow);
  if (sleeve) {
    paintLimbSection(ctx, sleeve, 0.39, 1, -4, 12, 17 + reach, mirror && !!sleeve.replacesBody);
  } else {
    paint(ctx, hero, lowerSleeve, -5.5, -4, 11, 17 + reach);
  }
  ctx.translate(0, 11 + reach);
  if (glove?.replacesBody && gloves) ctx.save();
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
  if (glove?.replacesBody && gloves) {
    ctx.restore();
    paintMountedGlove(ctx, glove, gloves, mirror);
  } else if (!paintWardrobeSprite(ctx, glove, -5.5, -3, 12, 11)) {
    if (armorAtlas && gloves && !hasFactionWardrobePart(gloves)) paintArmor(ctx, armorAtlas, gloves, mitten, -5, -3, 11, 11);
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
    : gear.mode === 'drink' ? -wristAngle - (gear.drinkLift ?? 0) * 1.12
    : gear.mode === 'upright' ? -wristAngle + (gear.torchTipInFrame ? 0.46 : 0.26) - action * 1.12 : -action * 0.3);
  if (aiming && gear.supportGrip && Math.abs(aimAngle) > 0.7) ctx.scale(0.72, 1);
  const [, , sw, sh] = gear.sprite.source;
  const unit = gear.size / Math.max(sw, sh);
  const width = sw * unit;
  const height = sh * unit;
  ctx.save();
  ctx.rotate(gear.artAngle ?? 0);
  if (gear.mirrorArt) ctx.scale(-1, 1);
  if (gear.torchTipInFrame) {
    // The top of the wrapped wick in the cropped torch painting, in the same transform as the grip.
    const tip = ctx.getTransform().transformPoint({ x: (0.54 - gear.grip[0]) * width, y: (0.09 - gear.grip[1]) * height });
    gear.torchTipInFrame.x = tip.x;
    gear.torchTipInFrame.y = tip.y;
  }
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

// Place the second wrist at the painted foregrip using the same two link lengths as paintArm.
function fitSupportArm(
  gear: MountedGear, grip: readonly [number, number], shoulderOffset: number,
  shoulder: number, elbow: number, aimAngle: number, action: number, side: boolean,
) {
  const [, , w, h] = gear.sprite.source;
  const unit = gear.size / Math.max(w, h);
  const gripX = (grip[0] - gear.grip[0]) * w * unit * (side ? 1 : 0.72);
  const gripY = (grip[1] - gear.grip[1]) * h * unit;
  const primaryForearm = 11 + (gear.mode === 'thrust' ? 4.5 * action : 0);
  const x = shoulderOffset - 10 * Math.sin(shoulder) - primaryForearm * Math.sin(shoulder + elbow)
    + gripX * Math.cos(aimAngle) - gripY * Math.sin(aimAngle);
  const y = 10 * Math.cos(shoulder) + primaryForearm * Math.cos(shoulder + elbow)
    + gripX * Math.sin(aimAngle) + gripY * Math.cos(aimAngle);
  const cosine = Math.max(-1, Math.min(1, (x * x + y * y - 10 * 10 - 11 * 11) / (2 * 10 * 11)));
  const bend = -Math.acos(cosine);
  return { shoulder: Math.atan2(-x, y) - Math.atan2(11 * Math.sin(bend), 10 + 11 * Math.cos(bend)), elbow: bend };
}

type BodyView = keyof typeof views;

function paintBackSlot(ctx: CanvasRenderingContext2D, armorAtlas: CanvasImageSource | undefined,
  armor: WornArmor | undefined, view: BodyView) {
  const side = view === 'side';
  const back = view === 'back';
  const backGear = armor?.back;
  const hasCape = backGear?.endsWith('Cape') || backGear === 'Backdoor Cloak';
  const shield = backGear === 'Slab Shield';
  const backPart = getWardrobeSprite(backGear, backGear?.endsWith('Cape') && !side ? 'back' : view);
  if (backGear && !back) {
    if (backPart?.replacesBody) {
      const width = hasCape ? (side ? 25 : 39) : shield ? (side ? 15 : 30) : side ? 14 : 25;
      const height = hasCape ? 45 : shield ? 36 : 28;
      paintWardrobeSprite(ctx, backPart, side ? -width - 1 : -width / 2 - (shield ? 9 : 0), -59, width, height);
    } else if (hasCape && !paintWardrobeSprite(ctx, backPart, side ? -24 : -20, -60, side ? 28 : 40, 46)
      && armorAtlas && !hasFactionWardrobePart(backGear)) {
      paintArmor(ctx, armorAtlas, backGear, cape, side ? -24 : -19, -60, 34, 45);
    }
  }
  if (backPart?.replacesBody) {
    if (back) {
      const width = hasCape ? 36 : shield ? 30 : 26;
      const height = hasCape ? 44 : shield ? 36 : 28;
      paintWardrobeSprite(ctx, backPart, -width / 2, -59, width, height);
    }
  } else if (backGear && !hasFactionWardrobePart(backGear)) {
    if (hasCape && back && !paintWardrobeSprite(ctx, backPart, -18, -59, 36, 44) && armorAtlas) {
      paintArmor(ctx, armorAtlas, backGear, cape, -18, -58, 36, 43);
    }
    if (!hasCape && !paintWardrobeSprite(ctx, backPart, side ? -13 : -8, -56, 16, 20) && armorAtlas) {
      paintArmor(ctx, armorAtlas, backGear, charm, side ? -13 : -10, -51, 18, 23);
    }
  }
}

function paintBodyLayers(ctx: CanvasRenderingContext2D, hero: CanvasImageSource, armorAtlas: CanvasImageSource | undefined,
  pose: BabushkaPose, view: BodyView, pants: WardrobeSprite | null, folded: boolean, rolling: boolean) {
  const armor = pose.armor;
  const side = view === 'side';
  const artwork = views[view];
  const wardrobe = armorViews[view];
  const chest = armor?.chest;
  const torso = getWardrobeSprite(chest, view);
  const poseView = rolling ? (view === 'back' ? 'rollBack' : 'rollFront')
    : view === 'side' ? 'crouchSide' : view === 'back' ? 'crouchBack' : 'crouchFront';
  const foldedDress = folded ? motionSprite(undefined, poseView) : null;
  const foldedChest = folded && chest ? motionSprite(chest, poseView) : null;
  const dressHeight = folded && !rolling ? 40 : 49;
  if (!torso?.replacesBody || !pants?.replacesBody) {
    // The dress shares one source image. Keep just the bodice or just the
    // skirt when its other half has been replaced by independently worn gear.
    const [left, top, right, bottom] = artwork.dress;
    const start = torso?.replacesBody ? 0.64 : 0;
    const end = pants?.replacesBody ? 0.72 : 1;
    const [sx, sy, sw, sh] = foldedDress?.source ?? [left, top, right - left, bottom - top];
    ctx.drawImage(foldedDress?.image ?? hero, sx, sy + sh * start, sw, sh * (end - start),
      side ? -12 : -17, -60 + dressHeight * start, side ? 27 : 34, dressHeight * (end - start));
  }
  if (torso?.replacesBody) {
    paintWardrobeSprite(ctx, foldedChest || torso, side ? -12 : -16.5, -60, side ? 24 : 33, 37);
  } else if (!paintWardrobeSprite(ctx, foldedChest || torso, side ? -12 : -16, -60, side ? 26 : 32, 27)) {
    if (armorAtlas && chest && (isPlate(chest) || chest.includes('Fur '))) {
      paintArmor(ctx, armorAtlas, chest, isPlate(chest) ? wardrobe.plate : wardrobe.coat,
        side ? -11 : -16, -58, side ? 25 : 32, 27);
    } else if (chest && !hasFactionWardrobePart(chest)) {
      paintArmor(ctx, hero, chest, artwork.vest, side ? -9 : -12, -57, side ? 20 : 24, 22);
    } else if (pose.vested) {
      paint(ctx, hero, artwork.vest, side ? -9 : -12, -57, side ? 20 : 24, 22);
    }
  }
}

const replacementKerchiefs = new Set(['Red Silk Wolf Headscarf', 'Blue Silk Wolf Headscarf', 'dockmaster head', 'keeper head']);
// Face, silver hair and exposed neck in each original head painting, in percent
// of its source rectangle. A new tied scarf replaces the original fabric.
const underKerchiefContours = {
  front: 'M 53 10 Q 71 15 84 27 L 91 40 90 51 84 61 76 69 62 74 47 74 31 71 22 63 15 54 18 42 21 29 38 16 Z M 45 73 L 59 73 64 96 38 96 Z',
  side: 'M 81 11 Q 91 15 98 23 L 100 70 88 75 66 75 53 70 44 62 39 55 38 45 46 34 61 22 Z M 34 69 L 64 71 65 93 29 93 Z',
  back: 'M 42 73 L 55 73 62 98 34 98 Z',
};
const underKerchiefPaths = new Map<BodyView, Path2D>();

function paintDressedHead(ctx: CanvasRenderingContext2D, hero: CanvasImageSource, armorAtlas: CanvasImageSource | undefined,
  armor: WornArmor | undefined, view: BodyView) {
  const artwork = views[view];
  const wardrobe = armorViews[view];
  const head = armor?.head;
  const headPart = getWardrobeSprite(head, view);
  if (headPart && head && replacementKerchiefs.has(head)) {
    let path = underKerchiefPaths.get(view);
    if (!path) {
      path = new Path2D(underKerchiefContours[view]);
      underKerchiefPaths.set(view, path);
    }
    ctx.save();
    ctx.translate(-15, -33);
    ctx.scale(0.30, 0.38);
    ctx.clip(path);
    paint(ctx, hero, artwork.head, 0, 0, 100, 100);
    ctx.restore();
  } else {
    paint(ctx, hero, artwork.head, -15, -33, 30, 38);
  }
  // Faction sheets use a common untrimmed frame registered to her brow;
  // the other wardrobe pieces carry their own per-view placement.
  if (head && hasFactionWardrobePart(head)) {
    paintWardrobeSprite(ctx, headPart, -21, -42, 42, 54);
  } else if (!paintWardrobeSprite(ctx, headPart, -16, -34, 32, 39) && armorAtlas && head) {
    const plated = isPlate(head) || head.startsWith('Leather ');
    const part = plated ? wardrobe.helmet : wardrobe.hood;
    paintArmor(ctx, armorAtlas, head, part, -17, -37, 34, plated ? 36 : 42);
  }
}

export function paintBabushka(
  ctx: CanvasRenderingContext2D, hero: CanvasImageSource, props: CanvasImageSource, pose: BabushkaPose,
  armorAtlas?: CanvasImageSource,
) {
  const motion = bodyMotion(pose);
  const { side, back, bend, tuck, cos, sin } = motion;
  const view = side ? 'side' : back ? 'back' : 'front';
  const armor = pose.armor;
  const swimming = pose.motion === 'swim';
  const swing = Math.sin(pose.gait) * pose.stride * (1 - tuck);
  const lift = Math.abs(swing) * -1.9 + Math.sin(pose.time * 2.4) * (swimming ? 2 : 0.5);
  // The windup and follow-through use the same wrist attachment as the idle pose.
  const action = pose.use > 0 ? Math.sin(Math.PI * pose.use) : 0;
  const actionAngle = pose.item === 'lantern' ? -0.85 * action : action * (-2.3 + pose.use * 0.8);

  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.scale(pose.scale, pose.scale);
  if (pose.shadow !== false) shadow(ctx, side ? 18 : 20, 4);
  ctx.scale(pose.facing === 'left' ? -1 : 1, 1);
  if (pose.motion === 'jump') ctx.rotate(side ? -0.10 : 0);
  if ((side && pose.motion === 'dodge') || pose.motion === 'downed') {
    const roll = pose.dodge ?? 0;
    ctx.translate(0, -40);
    // The side artwork faces right. The facing transform mirrors this spin for leftward rolls.
    const dodgeAngle = roll * Math.PI * 2;
    ctx.rotate(pose.motion === 'downed' ? Math.PI / 2 : dodgeAngle);
    if (pose.motion === 'dodge') ctx.scale(1, 1 - Math.sin(roll * Math.PI) * 0.35);
    ctx.translate(0, 40);
  }

  const pants = getWardrobeSprite(armor?.legs, 'single');
  const boots = side ? getWardrobeSprite(armor?.feet, 'single') : null;
  const paintLegs = () => {
    if (side && !bend) {
      ctx.globalAlpha = 0.76;
      paintLeg(ctx, hero, armorAtlas, armor, pants, boots, -5, -swing, 1);
      ctx.globalAlpha = 1;
      paintLeg(ctx, hero, armorAtlas, armor, pants, boots, 5, swing, 1);
    } else {
      const leading = (motion.away ? -swing : swing) >= 0 ? 1 : -1;
      const passing = Math.cos(pose.gait) * pose.stride * (1 - tuck);
      paintPlantedLeg(ctx, hero, armor, pants, boots, -leading, -leading * swing, Math.max(0, -leading * passing), lift, motion);
      paintPlantedLeg(ctx, hero, armor, pants, boots, leading, leading * swing, Math.max(0, leading * passing), lift, motion);
    }
  };
  const feetInFront = sin < -0.38;
  if (!feetInFront) paintLegs();

  const lean = side ? -2 * bend : 0;
  const torsoMid = -36 + 15 * bend - 5 * tuck;
  const torsoHeight = 1 - 0.31 * bend;
  const shoulderY = pitchY(torsoMid - 20 * torsoHeight, 0, motion);
  const inverted = cos < 0;
  const nearShoulder = side ? -4 : inverted ? -12 : 12;
  const farShoulder = side ? 5 : -nearShoulder;
  const armTravel = swimming ? swing * 0.85 : swing * 0.47;
  const farItem = back ? pose.item : null;
  const mounted = pose.item && typeof pose.item === 'object' && 'sprite' in pose.item ? pose.item : null;
  const aiming = mounted?.mode === 'aim' || mounted?.mode === 'thrust';
  const holdingToolUpright = mounted?.mode === 'upright' || mounted?.mode === 'drink';
  const sip = mounted?.drinkLift ?? 0;
  const aimAngle = side ? -0.06 : back ? -1.21 : 1.16;
  const movingThroughAim = aiming ? armTravel * 0.20 : armTravel;
  const actionInHold = mounted?.mode === 'thrust' ? -0.37 * action : 0;
  const recoil = Math.max(mounted?.recoil ?? 0, mounted?.mode === 'aim' ? action * 0.45 : 0);
  const recovery = (mounted?.reload ?? 0) * 0.52 + recoil * 0.22;
  const forwardGrip = aiming && mounted?.twoHanded ? mounted.supportGrip : undefined;
  const crossBody = !!forwardGrip && !side && !back;
  const carryShoulder = mounted?.torchTipInFrame ? -0.9 + armTravel * 0.65
    : (holdingToolUpright ? -0.47 : -0.13) + movingThroughAim;
  const carryElbow = holdingToolUpright ? -0.54 : -0.32;
  // Bring the bottle neck to the mouth from the side or across the chest.
  const primaryShoulder = aiming ? (crossBody ? 0.72 : side ? -1.02 : -0.58) + recovery + actionInHold
    : carryShoulder * (1 - sip) + (side ? -1.72 : -2.86) * sip + actionAngle
      - (mounted ? 0 : 0.20 * bend + 0.58 * tuck);
  const primaryElbow = aiming ? (crossBody ? 1.21 : -0.64) + recovery * 0.4
    : carryElbow * (1 - sip) + (side ? -0.70 : -1.62) * sip - action * 0.28 - (mounted ? 0 : 0.36 * bend);
  const support = mounted && forwardGrip ? fitSupportArm(mounted, forwardGrip,
    back ? farShoulder - nearShoulder : nearShoulder - farShoulder,
    primaryShoulder, primaryElbow, aimAngle + (mounted.reload ?? 0) * 0.73 - recoil * 0.22, action, side) : null;
  const supportShoulder = support?.shoulder ?? (aiming && mounted?.twoHanded ? -0.79 + recovery - movingThroughAim
    : 0.17 - movingThroughAim + 0.42 * bend);
  const supportElbow = support?.elbow ?? (aiming && mounted?.twoHanded ? -0.73 : -0.27 - 0.78 * bend);
  const chest = armor?.chest;
  const torso = getWardrobeSprite(chest, view);
  const sleeve = getWardrobeSprite(chest, 'sleeve');
  const glove = getWardrobeSprite(armor?.hands, 'single');
  const supportInFront = crossBody || (view === 'front' && torso?.replacesBody);
  const folded = bend > 0.04;

  // A tucked torso retains thickness when viewed end-on. Blend the two
  // painted surfaces across that angle while the scarf or soles pass in front.
  const surface = (paintSurface: (surfaceView: BodyView) => void) => {
    const draw = (flipped: boolean, alpha: number) => {
      if (alpha <= 0) return;
      const surfaceView = side ? 'side' : motion.away !== flipped ? 'back' : 'front';
      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.translate(lean, pitchY(torsoMid, 0, motion) + lift);
      ctx.scale(1 + bend * 0.12, torsoHeight * Math.hypot(cos, 0.86 * sin) * (flipped ? -1 : 1));
      if (side && bend) ctx.transform(1, 0, -0.33 * bend, 1, 0, 0);
      ctx.translate(0, 36);
      paintSurface(surfaceView);
      ctx.restore();
    };
    const upright = Math.max(0, Math.min(1, 0.5 + cos * 4));
    draw(false, upright);
    draw(true, 1 - upright);
  };

  const drawHead = () => {
    ctx.save();
    const nod = side ? 0.32 * bend : 0;
    ctx.translate(side ? 2 + 11 * bend : 0, pitchY(-71 + 24 * bend + 4 * tuck, motion.away ? -9 : 9, motion) + lift);
    ctx.rotate(nod + swing * -0.06 + Math.sin(pose.time * 1.7) * 0.02);
    if (motion.crown < 1) {
      ctx.save();
      ctx.globalAlpha *= 1 - motion.crown;
      ctx.scale(1, cos);
      ctx.translate(0, 14);
      paintDressedHead(ctx, hero, armorAtlas, armor, view);
      ctx.restore();
    }
    if (motion.crown > 0) {
      ctx.globalAlpha *= motion.crown;
      if (motion.away) ctx.scale(1, -1);
      const head = armor?.head;
      if (head === 'Headlamp') paintWardrobeSprite(ctx, motionSprite(undefined, 'crown'), -15, -13, 30, 26);
      paintWardrobeSprite(ctx, motionSprite(head, 'crown') ?? motionSprite(undefined, 'crown'), -16, -14, 32, 28);
    }
    ctx.restore();
  };
  const arm = (mirror: boolean, x: number, shoulder: number, elbow: number, item: HeldItem | null, use: number) => {
    ctx.save();
    ctx.translate(side ? 5 * bend : 0, shoulderY + lift);
    ctx.scale(1, 1 - tuck * 0.19);
    ctx.translate(0, 56);
    // Bring both empty wrists across the chest during a somersault.
    // An equipped item's support hand keeps its existing foregrip solution.
    const fold = pose.item ? 0 : tuck;
    const across = Math.sign(x);
    const armAngle = shoulder * (1 - fold) + across * (1.72 + (1 - cos) * 0.20) * fold;
    const elbowAngle = elbow * (1 - fold) - across * 2.32 * fold;
    paintArm(ctx, hero, props, armorAtlas, armor?.hands, glove, sleeve, inverted ? x < 0 : mirror,
      x, armAngle, elbowAngle, item, use, aimAngle);
    ctx.restore();
  };

  if (feetInFront) drawHead();
  const accessory = armor?.back;
  const backLayer = accessory && !back && (hasFactionWardrobePart(accessory) || accessory.endsWith('Cape'));
  if (backLayer) surface(v => paintBackSlot(ctx, armorAtlas, armor, v));
  if (!supportInFront) {
    arm(!side, farShoulder, back ? primaryShoulder : supportShoulder,
      back ? primaryElbow : supportElbow, farItem, back ? action : 0);
  }
  if (back && forwardGrip) arm(false, nearShoulder, supportShoulder, supportElbow, null, 0);
  surface(v => paintBodyLayers(ctx, hero, armorAtlas, pose, v, pants, folded, motion.verticalRoll && tuck > 0.8));
  if (accessory && !backLayer) surface(v => paintBackSlot(ctx, armorAtlas, armor, v));
  if (!feetInFront) drawHead();
  if (supportInFront) arm(true, farShoulder, supportShoulder, supportElbow, null, 0);
  if (!back || !forwardGrip) {
    arm(false, nearShoulder, back ? supportShoulder : primaryShoulder, back ? supportElbow : primaryElbow,
      back ? null : pose.item, action);
  }
  if (feetInFront) paintLegs();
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
