import type { WornArmor } from '../wornArmor';
import type { BabushkaPose } from './cutoutPuppets';
import type { WardrobeSprite } from './cutoutWardrobe';
import { motionSprite } from './babushkaMotionArt';

function ease(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

// Pitch is around the horizontal axis through the tucked hips. Depth is
// positive toward the viewer. The player's world position supplies travel.
export function bodyMotion(pose: BabushkaPose) {
  const side = pose.facing === 'left' || pose.facing === 'right';
  const away = pose.facing === 'back';
  const verticalRoll = !side && pose.motion === 'dodge';
  const p = verticalRoll ? Math.max(0, Math.min(1, pose.dodge ?? 0)) : 0;
  const tuck = ease(Math.min(p, 1 - p) / 0.19);
  const bend = pose.motion === 'crouch' ? 1 : tuck;
  const pitch = ease((p - 0.06) / 0.88) * Math.PI * 2;
  const cos = Math.cos(pitch);
  const sin = Math.sin(pitch) * (away ? -1 : 1);
  const back = away !== (cos < 0);
  return { side, back, away, verticalRoll, tuck, bend, cos, sin,
    crown: ease((sin - 0.18) / 0.67), sole: ease((-sin - 0.18) / 0.67) };
}

export type BodyMotion = ReturnType<typeof bodyMotion>;

export function pitchY(y: number, depth: number, motion: BodyMotion) {
  const pivot = -25 - 6 * motion.tuck;
  return pivot + (y - pivot) * motion.cos + depth * motion.sin;
}

// Draw between the projected joints. Taking the two sections from the same
// trouser painting keeps the knee connected in a squat or an inverted roll.
function legSection(
  ctx: CanvasRenderingContext2D, image: CanvasImageSource, source: readonly number[],
  from: number, to: number, x: number, y: number, endX: number, endY: number, width: number,
) {
  const [sx, sy, sw, sh] = source;
  const dx = endX - x, dy = endY - y;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-Math.atan2(dx, dy));
  ctx.drawImage(image, sx, sy + sh * from, sw, sh * (to - from),
    -width / 2, -2, width, Math.hypot(dx, dy) + 4);
  ctx.restore();
}

const stockingCrop = [1018, 52, 126, 157] as const;

export function paintPlantedLeg(
  ctx: CanvasRenderingContext2D, hero: CanvasImageSource, armor: WornArmor | undefined,
  pants: WardrobeSprite | null, sideBoot: WardrobeSprite | null, leg: number,
  step: number, swingLift: number, lift: number, motion: BodyMotion,
) {
  const { side, away, back, bend, tuck, cos, sin, sole } = motion;
  const x = leg * (side ? 4 : 7);
  const direction = away ? -1 : 1;
  const stride = step * (1 - tuck);
  const hipY = pitchY(-29 + bend * 12 + lift, 0, motion);
  const kneeX = x + (side ? 12 * bend + 4 * stride : leg * 4 * bend);
  const kneeY = pitchY(-16 + bend * 6 - 3 * swingLift, direction * (8 * bend + 4 * stride), motion);
  const ankleX = x + (side ? stride * 7 + (leg * 4 - 3) * bend : leg * 1.8 * bend);
  const ankleY = pitchY(-8 + (side ? 0 : direction * stride * 4) - swingLift * 3 - tuck * 10,
    direction * (3 * stride - 7 * tuck), motion);
  const fabric = pants?.image ?? hero;
  const crop = pants?.source ?? stockingCrop;
  const width = pants ? 12 : 8;
  legSection(ctx, fabric, crop, 0, 0.62, x, hipY, kneeX, kneeY, width);
  legSection(ctx, fabric, crop, 0.43, 1, kneeX, kneeY, ankleX, ankleY, width - 0.5);

  const boot = side ? sideBoot : motionSprite(armor?.feet, back ? 'heel' : 'toe');
  const flipper = armor?.feet?.endsWith('Flippers');
  const bootHeight = (flipper ? 14 : 19) + (side ? 0 : direction * stride * 2);
  const bootWidth = side ? (flipper ? 24 : 14) : (flipper ? 15 : 10.5);
  // Keep the sole solid through the edge-on view of the shaft.
  const shaftScale = cos * (1 - sole * 0.5 - swingLift * 0.12);
  ctx.save();
  ctx.translate(ankleX, ankleY);
  ctx.scale(1, shaftScale);
  if (boot) ctx.drawImage(boot.image, ...boot.source, side ? -5 : -bootWidth / 2, -bootHeight + 8, bootWidth, bootHeight);
  else ctx.drawImage(hero, 1017, 87, 192, 306, -5, -12, 14, 20);
  ctx.restore();
  if (sole > 0) {
    const tread = motionSprite(armor?.feet, 'sole');
    if (tread) {
      ctx.save();
      ctx.translate(ankleX, ankleY + cos * 4);
      ctx.scale(1, away ? 1 : -1);
      ctx.globalAlpha *= sole;
      const height = (flipper ? 22 : 15) * Math.abs(sin);
      ctx.drawImage(tread.image, ...tread.source, -bootWidth / 2, -height / 2, bootWidth, height);
      ctx.restore();
    }
  }
}
