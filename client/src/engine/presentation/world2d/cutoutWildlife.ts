import type { AnimalSpecies } from '../../../generated/types';
import { getCutoutPropsAtlas } from './cutoutPlayer';
import { paintHare } from './cutoutPuppets';
import predatorsUrl from './art/wildlife-predators.webp';
import herdAndShoreUrl from './art/wildlife-herd-and-shore.webp';
import birdsAndViperUrl from './art/wildlife-birds-and-viper.webp';
import marineUrl from './art/wildlife-marine.webp';
import apparitionsUrl from './art/wildlife-apparitions.webp';
import regions from './art/wildlife-regions.json';

const atlases = {
  predators: predatorsUrl,
  herdAndShore: herdAndShoreUrl,
  birdsAndViper: birdsAndViperUrl,
  marine: marineUrl,
  apparitions: apparitionsUrl,
};
type Atlas = keyof typeof atlases;
type IllustratedSpecies = keyof typeof regions;
type Rect = readonly [x: number, y: number, width: number, height: number];
type Point = readonly [x: number, y: number];
type Joint = { at: Point; size: Point };

interface Quadruped {
  kind: 'quadruped';
  atlas: Atlas;
  torso: Rect;
  head: Joint;
  fore: Joint;
  hind: Joint;
}

interface Bird {
  kind: 'bird';
  atlas: 'birdsAndViper';
  torso: Rect;
  head: Joint;
  wing: Point;
  tail: Point;
  feet: string;
  wingRate: number;
}

interface Apparition {
  kind: 'apparition';
  atlas: 'apparitions';
  torso: Rect;
  head: Joint;
  arm: Joint;
  leg: Joint;
  strikeSeconds: number;
}

type OtherRig = { kind: 'walrus' | 'crab' | 'viper' | 'shark' | 'jellyfish'; atlas: Atlas };
type WildlifeRig = Quadruped | Bird | Apparition | OtherRig;

// The ground is y=0 at the animal's feet. Each set of pieces uses the
// same 100-unit coordinate space and keeps its own proportions and pivots.
const rigs = {
  CinderFox: {
    kind: 'quadruped', atlas: 'predators', torso: [-49, -43, 72, 26],
    head: { at: [19, -33], size: [25, 29] },
    fore: { at: [15, -27], size: [13, 30] }, hind: { at: [-21, -25], size: [19, 28] },
  },
  TundraWolf: {
    kind: 'quadruped', atlas: 'predators', torso: [-48, -50, 75, 32],
    head: { at: [21, -40], size: [31, 35] },
    fore: { at: [17, -31], size: [15, 34] }, hind: { at: [-21, -30], size: [20, 33] },
  },
  Wolverine: {
    kind: 'quadruped', atlas: 'predators', torso: [-45, -40, 72, 32],
    head: { at: [22, -31], size: [28, 26] },
    fore: { at: [20, -22], size: [15, 24] }, hind: { at: [-20, -21], size: [23, 24] },
  },
  PolarBear: {
    kind: 'quadruped', atlas: 'predators', torso: [-46, -56, 76, 43],
    head: { at: [23, -40], size: [32, 30] },
    fore: { at: [22, -30], size: [17, 34] }, hind: { at: [-24, -26], size: [24, 29] },
  },
  Caribou: {
    kind: 'quadruped', atlas: 'herdAndShore', torso: [-36, -63, 65, 30],
    head: { at: [22, -57], size: [37, 49] },
    fore: { at: [19, -45], size: [15, 50] }, hind: { at: [-23, -45], size: [21, 50] },
  },
  Vole: {
    kind: 'quadruped', atlas: 'herdAndShore', torso: [-44, -46, 64, 41],
    head: { at: [19, -27], size: [41, 36] },
    fore: { at: [24, -15], size: [14, 18] }, hind: { at: [-13, -17], size: [19, 20] },
  },
  ArcticWalrus: { kind: 'walrus', atlas: 'herdAndShore' },
  BeachCrab: { kind: 'crab', atlas: 'herdAndShore' },
  Tern: {
    kind: 'bird', atlas: 'birdsAndViper', torso: [-24, -34, 53, 28],
    head: { at: [20, -26], size: [32, 25] }, wing: [56, 49], tail: [35, 17], feet: '#984a38', wingRate: 5.5,
  },
  Crow: {
    kind: 'bird', atlas: 'birdsAndViper', torso: [-26, -37, 55, 31],
    head: { at: [21, -32], size: [34, 25] }, wing: [54, 48], tail: [32, 21], feet: '#2a2528', wingRate: 4.5,
  },
  SnowyOwl: {
    kind: 'bird', atlas: 'birdsAndViper', torso: [-28, -45, 49, 39],
    head: { at: [10, -38], size: [38, 36] }, wing: [55, 56], tail: [25, 21], feet: '#655342', wingRate: 3.4,
  },
  CableViper: { kind: 'viper', atlas: 'birdsAndViper' },
  SalmonShark: { kind: 'shark', atlas: 'marine' },
  Jellyfish: { kind: 'jellyfish', atlas: 'marine' },
  Shardkin: {
    kind: 'apparition', atlas: 'apparitions', torso: [-20, -51, 39, 36],
    head: { at: [3, -48], size: [38, 37] }, arm: { at: [13, -43], size: [14, 34] },
    leg: { at: [9, -24], size: [15, 27] }, strikeSeconds: 0.45,
  },
  Shorebound: {
    kind: 'apparition', atlas: 'apparitions', torso: [-19, -58, 37, 46],
    head: { at: [4, -52], size: [32, 34] }, arm: { at: [12, -50], size: [13, 43] },
    leg: { at: [8, -31], size: [14, 34] }, strikeSeconds: 0.62,
  },
  DrownedWatch: {
    kind: 'apparition', atlas: 'apparitions', torso: [-30, -61, 59, 44],
    head: { at: [4, -54], size: [38, 37] }, arm: { at: [21, -53], size: [22, 47] },
    leg: { at: [13, -29], size: [22, 33] }, strikeSeconds: 1.05,
  },
} satisfies Record<Exclude<AnimalSpecies['tag'], 'Hare' | 'Bee'>, WildlifeRig>;

export type WildlifeCutout =
  | { kind: 'hare'; image: HTMLImageElement }
  | { kind: 'rig'; image: HTMLImageElement; species: IllustratedSpecies; rig: WildlifeRig };

const images = new Map<Atlas, HTMLImageElement>();

function getAtlasImage(atlas: Atlas): HTMLImageElement {
  let image = images.get(atlas);
  if (!image) {
    image = new Image();
    image.src = atlases[atlas];
    images.set(atlas, image);
  }
  return image;
}

export function preloadWildlifeCutouts(): void {
  getCutoutPropsAtlas();
  (Object.keys(atlases) as Atlas[]).forEach(getAtlasImage);
}

export function getWildlifeCutout(species: AnimalSpecies['tag']): WildlifeCutout | null {
  if (species === 'Hare') {
    const image = getCutoutPropsAtlas();
    return image ? { kind: 'hare', image } : null;
  }
  if (!Object.prototype.hasOwnProperty.call(rigs, species)) return null;
  const key = species as IllustratedSpecies;
  const rig = rigs[key];
  const image = getAtlasImage(rig.atlas);
  return image.complete && image.naturalWidth > 0 ? { kind: 'rig', image, species: key, rig } : null;
}

interface WildlifePose {
  x: number;
  y: number;
  size: number;
  facing: string;
  time: number;
  gait: number;
  moving: boolean;
  flying?: boolean;
  swimming?: boolean;
  fallen?: boolean;
  secondsSinceAttack?: number;
}

type Parts = (index: number, x: number, y: number, width: number, height: number) => void;

function pivot(
  ctx: CanvasRenderingContext2D, part: Parts, index: number, at: Point, size: Point,
  anchor: Point, angle: number, squeeze = 1,
) {
  const [width, height] = size;
  ctx.save();
  ctx.translate(...at);
  ctx.rotate(angle);
  ctx.scale(1, squeeze);
  part(index, -width * anchor[0], -height * anchor[1], width, height);
  ctx.restore();
}

function paintQuadruped(ctx: CanvasRenderingContext2D, part: Parts, rig: Quadruped, pose: WildlifePose) {
  const pace = pose.moving ? Math.sin(pose.gait) : 0;
  const phase = pose.moving ? Math.cos(pose.gait) : 0;
  const fore = rig.fore;
  const hind = rig.hind;
  const foreAngle = pose.fallen ? -0.85 : pace * 0.53;
  const hindAngle = pose.fallen ? 0.75 : phase * -0.47;
  const pivotRoot: Point = [0.45, 0.12];
  ctx.save();
  ctx.globalAlpha *= 0.75;
  pivot(ctx, part, 2, [fore.at[0] - 9, fore.at[1] - 3], fore.size, pivotRoot, -foreAngle + 0.04);
  pivot(ctx, part, 3, [hind.at[0] + 7, hind.at[1] - 3], hind.size, pivotRoot, -hindAngle - 0.08);
  ctx.restore();
  pivot(ctx, part, 2, fore.at, fore.size, pivotRoot, foreAngle);
  pivot(ctx, part, 3, hind.at, hind.size, pivotRoot, hindAngle);
  ctx.translate(0, pose.moving ? Math.abs(pace) * -2.8 : Math.sin(pose.time * 2.3) * 0.7);
  part(0, ...rig.torso);
  pivot(ctx, part, 1, rig.head.at, rig.head.size, [0.20, 0.72],
    pose.fallen ? 0.22 : pace * 0.08 + Math.sin(pose.time * 2) * 0.045);
}

function paintBird(ctx: CanvasRenderingContext2D, part: Parts, rig: Bird, pose: WildlifePose) {
  const flight = Boolean(pose.flying);
  const flap = flight ? Math.sin(pose.time * Math.PI * 2 * rig.wingRate) : 0;
  const step = pose.moving ? Math.sin(pose.gait) : 0;
  const tucked = pose.fallen || flight;
  if (flight) ctx.translate(0, -9 + flap * 2);
  const shoulder: Point = [2, -25];
  const wingRoot: Point = [0.87, 0.87];
  if (flight) {
    ctx.save();
    ctx.globalAlpha *= 0.72;
    pivot(ctx, part, 2, [4, -28], rig.wing, wingRoot, -0.16 + flap * 0.65, 0.84);
    ctx.restore();
  }
  ctx.strokeStyle = rig.feet;
  ctx.lineWidth = 2.35;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const leg of [-1, 1]) {
    const x = leg * 4;
    const footX = x + (tucked ? -9 : step * leg * 8);
    const footY = tucked ? -9 : 0;
    ctx.moveTo(x, -11);
    ctx.lineTo(footX, footY);
    ctx.lineTo(footX + 4, footY);
  }
  ctx.stroke();
  pivot(ctx, part, 3, [-19, -16], rig.tail, [0.86, 0.50], -0.12 + step * 0.09 - flap * 0.14);
  part(0, ...rig.torso);
  const foldedWing: Point = [rig.wing[0] * 0.89, rig.wing[1] * 0.60];
  pivot(ctx, part, 2, shoulder, flight ? rig.wing : foldedWing, wingRoot,
    flight ? -0.33 + flap * 1.35 : -0.67 + step * 0.08, flight ? 0.85 + Math.abs(flap) * 0.15 : 0.66);
  pivot(ctx, part, 1, rig.head.at, rig.head.size, [0.22, 0.61], step * 0.10 - flap * 0.06);
}

function paintWalrus(ctx: CanvasRenderingContext2D, part: Parts, pose: WildlifePose) {
  const stroke = pose.swimming ? Math.sin(pose.time * 5.5) : pose.moving ? Math.sin(pose.gait) : 0;
  pivot(ctx, part, 3, [-29, -14], [32, 16], [0.88, 0.41], stroke * 0.35);
  ctx.save();
  ctx.globalAlpha *= 0.74;
  pivot(ctx, part, 2, [8, -16], [20, 29], [0.53, 0.15], -stroke * 0.57 - 0.20);
  ctx.restore();
  part(0, -38, -34, 70, 32);
  pivot(ctx, part, 1, [21, -22], [41, 40], [0.22, 0.63], stroke * 0.09);
  pivot(ctx, part, 2, [13, -19], [23, 27], [0.52, 0.12], stroke * 0.54 + 0.46);
}

function paintCrab(ctx: CanvasRenderingContext2D, part: Parts, pose: WildlifePose) {
  const scuttle = pose.moving ? Math.sin(pose.gait) : 0;
  const arcing = pose.fallen ? 0 : Math.sin(pose.time * 3.2) * 0.12;
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(1, side);
    ctx.translate(0, side < 0 ? 31 : -22);
    for (let i = 0; i < 4; ++i) {
      const step = scuttle * (i % 2 === 0 ? 0.31 : -0.31);
      pivot(ctx, part, 3, [-24 + i * 13, 1], [24, 19], [0.68, 0.20],
        step * side + (i - 1.5) * 0.16);
    }
    ctx.restore();
  }
  pivot(ctx, part, 2, [23, -29], [38, 23], [0.14, 0.58], -0.71 + arcing);
  part(0, -38, -37, 69, 36);
  part(1, 9, -31, 22, 8.5);
  pivot(ctx, part, 2, [19, -12], [38, 24], [0.15, 0.45], 0.26 - arcing);
}

function paintViper(ctx: CanvasRenderingContext2D, part: Parts, pose: WildlifePose) {
  const gait = pose.moving ? pose.gait : pose.time * 0.8;
  const wave = pose.fallen ? 1 : Math.sin(gait);
  const backWave = pose.fallen ? -0.6 : Math.sin(gait - 1.3);
  pivot(ctx, part, 3, [-22, -12 + backWave * 2], [32, 8], [0.08, 0.50], Math.PI + backWave * 0.30);
  pivot(ctx, part, 0, [-13, -13], [40, 20], [0.5, 0.5], backWave * 0.19);
  pivot(ctx, part, 2, [1, -12], [38, 14], [0.12, 0.61], wave * 0.25 - 0.23);
  pivot(ctx, part, 1, [25, -17 + wave * 3], [27, 14], [0.15, 0.60], wave * 0.11 - 0.10);
}

function paintShark(ctx: CanvasRenderingContext2D, part: Parts, pose: WildlifePose) {
  const beat = pose.fallen ? 0 : Math.sin(pose.time * (pose.moving ? 8.2 : 4.2));
  pivot(ctx, part, 3, [-28, -15], [24, 38], [0.91, 0.52], beat * 0.34, 1 - Math.abs(beat) * 0.18);
  pivot(ctx, part, 1, [-6, -22], [29, 23], [0.51, 0.87], beat * 0.09);
  part(0, -34, -30, 82, 27);
  pivot(ctx, part, 2, [19, -15], [33, 19], [0.89, 0.13], -0.22 + beat * 0.17);
}

function paintJellyfish(ctx: CanvasRenderingContext2D, part: Parts, pose: WildlifePose) {
  const pulse = pose.fallen ? 0 : Math.sin(pose.time * 5);
  ctx.translate(0, pulse * 4);
  for (let i = 0; i < 6; ++i) {
    const sway = pose.fallen ? Math.sin(i) : Math.sin(pose.time * 3 + i * 1.37);
    pivot(ctx, part, i % 2 === 0 ? 2 : 3, [-18 + i * 7, -42], [9 + i % 3, 41 + i % 3 * 3],
      [0.53, 0.04], sway * 0.22);
  }
  pivot(ctx, part, 1, [2, -41], [24, 28], [0.48, 0.12], pulse * 0.14);
  pivot(ctx, part, 0, [0, -35], [62 - pulse * 6, 42 + pulse * 4], [0.50, 0.86], 0);
}

function paintApparition(ctx: CanvasRenderingContext2D, part: Parts, rig: Apparition, pose: WildlifePose) {
  const step = pose.moving ? Math.sin(pose.gait) : 0;
  const age = pose.secondsSinceAttack ?? Infinity;
  const strike = age >= 0 && age < rig.strikeSeconds ? Math.sin(age * Math.PI / rig.strikeSeconds) : 0;
  const { arm, leg } = rig;
  const root: Point = [0.47, 0.11];
  ctx.save();
  ctx.globalAlpha *= 0.72;
  pivot(ctx, part, 3, [-leg.at[0] * 0.75, leg.at[1] - 2], leg.size, root, -step * 0.48 + 0.11);
  ctx.restore();
  pivot(ctx, part, 3, leg.at, leg.size, root, step * 0.48 - 0.11);
  ctx.translate(0, -Math.abs(step) * 2);
  ctx.rotate(strike * 0.17 + step * 0.035);
  ctx.save();
  ctx.globalAlpha *= 0.76;
  pivot(ctx, part, 2, [-arm.at[0], arm.at[1] - 2], arm.size, root, step * 0.36 - strike * 0.54);
  ctx.restore();
  part(0, ...rig.torso);
  pivot(ctx, part, 1, rig.head.at, rig.head.size, [0.48, 0.77], step * -0.1 + strike * 0.13);
  pivot(ctx, part, 2, arm.at, arm.size, root, -step * 0.38 - strike * 1.43);
}

export function paintWildlifeCutout(ctx: CanvasRenderingContext2D, art: WildlifeCutout, pose: WildlifePose) {
  ctx.save();
  ctx.translate(pose.x, pose.y);
  ctx.imageSmoothingEnabled = true;
  if (pose.fallen) {
    ctx.rotate(0.15);
    ctx.scale(1, 0.59);
  }

  if (art.kind === 'hare') {
    paintHare(ctx, art.image, { ...pose, x: 0, y: 0, scale: pose.size / 65, shadow: false });
    ctx.restore();
    return;
  }

  const isEndOn = pose.facing === 'up' || pose.facing === 'down';
  const mirror = pose.facing.includes('left') || pose.facing === 'up' ? -1 : 1;
  const scale = pose.size / 100;
  ctx.scale(scale * (isEndOn && art.rig.kind !== 'jellyfish' ? 0.83 : 1) * mirror, scale);
  const sources = regions[art.species];
  const part: Parts = (i, x, y, w, h) => {
    const [sx, sy, sw, sh] = sources[i];
    ctx.drawImage(art.image, sx, sy, sw, sh, x, y, w, h);
  };
  switch (art.rig.kind) {
    case 'quadruped': paintQuadruped(ctx, part, art.rig, pose); break;
    case 'bird': paintBird(ctx, part, art.rig, pose); break;
    case 'walrus': paintWalrus(ctx, part, pose); break;
    case 'crab': paintCrab(ctx, part, pose); break;
    case 'viper': paintViper(ctx, part, pose); break;
    case 'shark': paintShark(ctx, part, pose); break;
    case 'jellyfish': paintJellyfish(ctx, part, pose); break;
    case 'apparition': paintApparition(ctx, part, art.rig, pose); break;
  }
  ctx.restore();
}
