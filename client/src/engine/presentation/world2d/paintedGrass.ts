import type { InterpolatedGrassData } from '../../runtime/grassInterpolationRuntime';
import { imageManager } from '../../../utils/renderers/imageManager';
import { getPaintedScenerySource } from './paintedScenery';
import { grassRootY, isTallGrass, type GrassLayer } from './grassLayout';

type GrassArt = 'forest' | 'meadow' | 'sedge' | 'tundra' | 'dune' | 'lyme' | 'cover';
const sources = {
  forest: getPaintedScenerySource('ForestGrassTuft'),
  meadow: getPaintedScenerySource('MeadowGrassTuft'),
  sedge: getPaintedScenerySource('BogSedgeTuft'),
  tundra: getPaintedScenerySource('TundraGrassTuft'),
  dune: getPaintedScenerySource('BeachDuneTuft'),
  lyme: getPaintedScenerySource('BeachLymeGrass'),
  cover: getPaintedScenerySource('TallGrassCoverClump'),
} satisfies Record<GrassArt, string | undefined>;

// Trim the transparent padding so these sprites share a ground anchor.
const bounds: Partial<Record<GrassArt, readonly [number, number, number, number]>> = {
  forest: [45, 123, 134, 101],
  meadow: [44, 97, 137, 127],
  sedge: [37, 110, 151, 114],
  tundra: [35, 140, 153, 84],
  dune: [31, 85, 163, 139],
  lyme: [24, 42, 177, 182],
};

const grassArt: Partial<Record<string, GrassArt>> = {
  PatchA: 'forest', PatchB: 'meadow', PatchC: 'forest', PatchD: 'sedge', PatchE: 'meadow',
  TallGrassA: 'meadow', TallGrassB: 'sedge',
  TundraPatchA: 'tundra', TundraPatchB: 'sedge', TundraPatchC: 'tundra', TundraPatchD: 'sedge',
  TallGrassTundraA: 'sedge', TallGrassTundraB: 'meadow',
  AlpinePatchA: 'tundra', AlpinePatchB: 'sedge', AlpinePatchC: 'tundra', AlpinePatchD: 'sedge',
  TallGrassAlpineA: 'sedge', TallGrassAlpineB: 'tundra', BeachGrassA: 'lyme',
};

for (const source of Object.values(sources)) {
  if (source) imageManager.preloadImage(source);
}

export function paintedGrassSource(tag: string): string | undefined {
  const art = grassArt[tag];
  return art && sources[art];
}

export interface GrassContact {
  x: number;
  y: number;
  crouching?: boolean;
}

interface GrassMotion {
  lean: number;
  velocity: number;
  flatten: number;
  lastMs: number;
}

const motions = new Map<string, GrassMotion>();
let lastPruneMs = 0;
const CONTACT_RADIUS = 46;

export function pruneGrassMotion(nowMs: number): void {
  if (nowMs - lastPruneMs < 3000) return;
  lastPruneMs = nowMs;
  for (const [id, motion] of motions) {
    if (nowMs - motion.lastMs > 2000) motions.delete(id);
  }
}

function grassMotion(grass: InterpolatedGrassData, contacts: readonly GrassContact[], nowMs: number): GrassMotion | undefined {
  let motion = motions.get(grass.id);
  // The front and rear cutouts share the response of their cluster.
  if (motion?.lastMs === nowMs) return motion;

  let pressure = 0;
  let direction = 1;
  for (const contact of contacts) {
    const dx = grass.serverPosX - contact.x;
    const dy = grass.serverPosY - contact.y;
    const distanceSq = dx * dx + dy * dy;
    if (distanceSq >= CONTACT_RADIUS ** 2) continue;
    const force = (1 - Math.sqrt(distanceSq) / CONTACT_RADIUS) * (contact.crouching ? 0.65 : 1);
    if (force > pressure) {
      pressure = force;
      direction = Math.abs(dx) > 3 ? Math.sign(dx) : (grass.swayOffsetSeed % 2 ? 1 : -1);
    }
  }
  if (!motion) {
    if (pressure === 0) return undefined;
    motion = { lean: 0, velocity: 0, flatten: 0, lastMs: nowMs - 16 };
    motions.set(grass.id, motion);
  }
  const dt = Math.min(0.04, Math.max(0, (nowMs - motion.lastMs) / 1000));
  motion.velocity += ((direction * pressure * 20 - motion.lean) * 150 - motion.velocity * 18) * dt;
  motion.lean += motion.velocity * dt;
  motion.flatten += (pressure * 0.18 - motion.flatten) * (1 - Math.exp(-dt * 9));
  motion.lastMs = nowMs;
  if (pressure === 0 && Math.abs(motion.lean) < 0.04 && Math.abs(motion.velocity) < 0.08 && motion.flatten < 0.005) {
    motions.delete(grass.id);
    return undefined;
  }
  return motion;
}

function paintTuft(
  ctx: CanvasRenderingContext2D, art: GrassArt, x: number, y: number,
  width: number, height: number, tipShift = 0, mirrored = false, loadedImage?: HTMLImageElement,
): void {
  const source = sources[art];
  const img = loadedImage ?? (source && imageManager.getImage(source));
  if (!img) return;
  const [sx, sy, sw, sh] = bounds[art] ?? [0, 0, img.naturalWidth, img.naturalHeight];
  if (tipShift || mirrored) {
    ctx.save();
    // Shear around the root. The leaves move laterally while the soil contact stays put.
    ctx.transform(mirrored ? -1 : 1, 0, -tipShift / height, 1, x, y);
    ctx.drawImage(img, sx, sy, sw, sh, -width / 2, -height, width, height);
    ctx.restore();
  } else {
    ctx.drawImage(img, sx, sy, sw, sh, x - width / 2, y - height, width, height);
  }
}

export function renderPaintedGrass(
  ctx: CanvasRenderingContext2D, img: HTMLImageElement, grass: InterpolatedGrassData, nowMs: number,
  sway: number, layer?: GrassLayer, contacts: readonly GrassContact[] = [],
): void {
  const tag = grass.appearanceType.tag;
  const art = grassArt[tag];
  if (!art) return;
  const seed = grass.swayOffsetSeed;
  const size = 0.90 + ((seed >>> 8) % 19) / 100;
  const drift = (seed % 9) - 4;
  const x = grass.serverPosX + drift;
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = true;

  if (isTallGrass(tag)) {
    const motion = grassMotion(grass, contacts, nowMs);
    const height = (1 - (motion?.flatten ?? 0)) * size;
    const lean = (motion?.lean ?? 0) + sway;
    const companion = art === 'lyme' ? 'dune' : tag.includes('Tundra') || tag.includes('Alpine') ? 'tundra' : 'forest';
    const mirrored = seed % 2 === 0;
    // The dense leaves retain their canopy even when a player brushes the tips aside.
    const coverHeight = (0.98 + ((seed >>> 11) % 10) / 100) * (1 - (motion?.flatten ?? 0) * 0.28);
    if (!layer || layer === 'rear') {
      const y = grassRootY(grass.serverPosY, 'rear');
      paintTuft(ctx, 'cover', x - 5, y, 129, 146 * coverHeight, lean * 0.51, !mirrored);
      paintTuft(ctx, art, x - 27, y, 51, 64 * height, lean * 0.68, mirrored, img);
      paintTuft(ctx, art, x + 29, y, 49, 76 * height, lean * 0.88, !mirrored, img);
      paintTuft(ctx, companion, x + 40, y, 34, 21 * size);
    }
    if (!layer || layer === 'middle') {
      const y = grassRootY(grass.serverPosY, 'middle');
      paintTuft(ctx, art, x - 44, y - 4, 45, 71 * height, lean - 3, true, img);
      paintTuft(ctx, 'cover', x, y, 145, 131 * coverHeight, lean * 0.6, mirrored);
      paintTuft(ctx, art, x + 45, y, 38, 80 * height, lean + 4, false, img);
    }
    if (!layer || layer === 'front') {
      const y = grassRootY(grass.serverPosY, 'front');
      paintTuft(ctx, 'cover', x + (mirrored ? 5 : -5), y - 2, 137, 145 * coverHeight, lean * 0.44, !mirrored);
      paintTuft(ctx, companion, x - 46, y - 6, 52, 37 * size, lean * 0.3, mirrored);
      paintTuft(ctx, companion, x + drift * 3, y + 2, 46, 17 * size, lean * 0.22, !mirrored);
      paintTuft(ctx, art, x + 42, y, 42, 67 * height, lean * 0.73, !mirrored, img);
    }
  } else {
    const y = grassRootY(grass.serverPosY);
    const medium = tag.endsWith('B') || tag.endsWith('D');
    paintTuft(ctx, art, x - 18, y - 5, 29 * size, (medium ? 18 : 10) * size);
    paintTuft(ctx, art, x + 5, y, (medium ? 52 : 43) * size, (medium ? 36 : 22) * size,
      sway * 0.3, seed % 2 === 0, img);
  }

  ctx.imageSmoothingEnabled = smooth;
}

export function renderTreeUndergrowth(
  ctx: CanvasRenderingContext2D, x: number, y: number, treeTag: string, treeWidth: number, id: bigint,
): void {
  const seed = Math.imul(Number(id & 0xffffffffn), 0x9e3779b1) >>> 0;
  const coastal = treeTag === 'SitkaAlder' || treeTag === 'SitkaAlder2';
  const alpine = treeTag === 'ArcticWillow' || treeTag === 'DwarfPine'
    || treeTag === 'MountainHemlockSnow' || treeTag === 'KrummholzSpruce';
  const art = coastal ? 'dune' : alpine ? 'tundra' : 'forest';
  const side = seed % 2 === 0 ? -1 : 1;
  // These painted trunks have asymmetric root flares within their original sprite frames.
  const baseX = x + (treeTag === 'SitkaSpruce' ? -0.06 : treeTag === 'KrummholzSpruce' ? 0.04 : 0) * treeWidth;
  const baseY = y - treeWidth * 0.014 + 1;
  const spread = (seed % 17) + (treeTag === 'ArcticWillow' ? 28 : 15);
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = true;
  paintTuft(ctx, art, baseX + side * spread, baseY, 39, 15 + ((seed >>> 7) % 8));
  if ((seed >>> 3) % 4 !== 0) {
    paintTuft(ctx, alpine ? art : 'sedge', baseX - side * (spread + 8), baseY - 4, 30, 12 + seed % 9, 0, true);
  }
  if ((seed >>> 12) % 3 === 0) {
    paintTuft(ctx, art, baseX - side * 4, baseY + 4, 24, 9);
  }
  ctx.imageSmoothingEnabled = smooth;
}
