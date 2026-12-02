import type { factionSnapshot } from '../../runtime/factionWorld';
import type { FactionDeployable } from '../../../generated/types';
import { factionDeployableArt, factionDeployableBounds } from './factionDeployableArt';
import { factionGear } from '../factionAppearance';
import { factionDeviceLight, factionFieldVisuals } from '../factionEffects';
import { paintFactionEffect } from './paintFactionEffect';

type View = { minX: number; minY: number; maxX: number; maxY: number };
type World = ReturnType<typeof factionSnapshot>;
export function paintFactionWorld(ctx: CanvasRenderingContext2D, world: World, view: View, now: number,
  players?: ReadonlyMap<string, { direction: string }>) {
  const visible = (x: number, y: number, margin: number) =>
    x + margin >= view.minX && x - margin <= view.maxX && y + margin >= view.minY && y - margin <= view.maxY;
  for (const effect of world.effects.values()) {
    const design = factionFieldVisuals[effect.kind];
    if (!design || !visible(effect.posX, effect.posY, design.radius)) continue;
    const seconds = Number(effect.activeUntil.microsSinceUnixEpoch / 1000n) / 1000 - now / 1000;
    if (seconds <= 0) continue;
    const facing = effect.kind === 'gunblade-slash' ? players?.get(effect.playerId.toHexString())?.direction : undefined;
    paintFactionEffect(ctx, effect.kind, design.radius, effect.posX, effect.posY, seconds, facing);
  }
}

export function paintFactionDevice(ctx: CanvasRenderingContext2D, row: FactionDeployable, now: number) {
  const art = factionDeployableArt(row.name);
  if (!art) return;
  const box = factionDeployableBounds(row.name, art, 0, 0);
  const online = Number(row.offlineUntil.microsSinceUnixEpoch / 1000n) <= now;
  ctx.save();
  ctx.translate(row.posX, row.posY);
  ctx.fillStyle = '#171a235e';
  ctx.beginPath();
  ctx.ellipse(0, 0, box.width * 0.39, box.width * 0.085, 0, 0, 2 * Math.PI);
  ctx.fill();
  const gear = factionGear(row.name);
  if (online && gear && factionDeviceLight(row.name)) {
    const aura = ctx.createRadialGradient(0, -16, 5, 0, -16, 78);
    aura.addColorStop(0, `${gear.accent}59`);
    aura.addColorStop(1, `${gear.accent}00`);
    ctx.fillStyle = aura;
    ctx.fillRect(-78, -94, 156, 156);
  }
  if (!online) ctx.filter = 'saturate(30%) brightness(65%)';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(art, box.x, box.y, box.width, box.height);
  ctx.restore();
}
