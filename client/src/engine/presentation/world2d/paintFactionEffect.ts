import toxicBloom from './art/faction-effects/toxic-bloom.webp';
import tempest from './art/faction-effects/tempest-call.webp';
import flash from './art/faction-effects/flash-impact.webp';
import mortar from './art/faction-effects/mortar-impact.webp';
import sentry from './art/faction-effects/sentry-impact.webp';
import slash from './art/faction-effects/gunblade-slash.webp';

const sources = new Map([
  ['toxic-bloom', toxicBloom], ['tempest-call', tempest], ['flash-impact', flash],
  ['mortar-impact', mortar], ['sentry-impact', sentry], ['gunblade-slash', slash],
]);
const images = new Map<string, HTMLImageElement>();

function getImage(kind: string) {
  const cached = images.get(kind);
  if (cached) return cached;
  const url = sources.get(kind);
  if (!url) return;
  const image = new Image();
  image.src = url;
  images.set(kind, image);
  return image;
}

export async function preloadFactionEffectArt() {
  await Promise.all(Array.from(sources.keys(), kind => getImage(kind)!.decode()));
}

export function paintFactionEffect(
  ctx: CanvasRenderingContext2D, kind: string, radius: number, x: number, y: number,
  secondsLeft: number, facing?: string,
) {
  const image = getImage(kind);
  if (!image?.complete || !image.naturalWidth || secondsLeft <= 0) return;
  const field = kind === 'toxic-bloom' || kind === 'tempest-call';
  const storm = kind === 'tempest-call';
  const duration = kind === 'mortar-impact' ? 2 : 1;
  const progress = Math.max(0, 1 - secondsLeft / duration);
  const beat = Math.sin(secondsLeft * (storm ? 4 : 2.4));
  ctx.save();
  ctx.translate(x, y);
  if (kind === 'gunblade-slash' && facing) {
    ctx.translate(0, -22);
    if (facing.includes('left')) ctx.scale(-1, 1);
    if (facing.includes('up')) ctx.rotate(-0.88);
    if (facing.includes('down')) ctx.rotate(0.65);
    ctx.translate(radius * 0.53, 0);
  }
  if (field) {
    ctx.globalAlpha *= Math.min(1, secondsLeft * 2) * (storm ? 0.76 : 0.72);
    ctx.rotate(storm ? -secondsLeft * 0.65 : beat * 0.036);
    const r = radius * (0.975 + 0.025 * beat);
    // Both persistent fields occupy circular areas in world coordinates.
    ctx.drawImage(image, -r, -r, r * 2, r * 2);
  } else {
    const growth = 1 - (1 - progress) ** 3;
    const scale = kind === 'sentry-impact' ? 0.68 + growth * 0.32 : 0.45 + growth * 0.55;
    const width = radius * 2 * scale;
    const height = width * image.naturalHeight / image.naturalWidth;
    ctx.globalAlpha *= (1 - progress) ** (kind === 'mortar-impact' ? 0.9 : 1.6);
    if (kind === 'mortar-impact') ctx.translate(0, -radius * 0.24 * growth);
    if (kind === 'gunblade-slash') ctx.rotate(-0.52 + growth * 0.91);
    ctx.drawImage(image, -width / 2, -height / 2, width, height);
  }
  ctx.restore();
}
