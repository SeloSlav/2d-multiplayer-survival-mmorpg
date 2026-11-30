import type { factionSnapshot } from '../../runtime/factionWorld';
import { factionGear, factionItemArt } from '../factionAppearance';
import { factionDeviceLight, factionFieldVisuals } from '../factionEffects';

type View = { minX: number; minY: number; maxX: number; maxY: number };
type World = ReturnType<typeof factionSnapshot>;
export function paintFactionWorld(ctx: CanvasRenderingContext2D, world: World, view: View, now: number) {
  const visible = (x: number, y: number, margin: number) =>
    x + margin >= view.minX && x - margin <= view.maxX && y + margin >= view.minY && y - margin <= view.maxY;
  for (const effect of world.effects.values()) {
    const design = factionFieldVisuals[effect.kind];
    if (!design || !visible(effect.posX, effect.posY, design.radius)) continue;
    const seconds = Number(effect.activeUntil.microsSinceUnixEpoch / 1000n) / 1000 - now / 1000;
    if (seconds <= 0) continue;
    const alpha = Math.min(1, seconds);
    ctx.save();
    ctx.translate(effect.posX, effect.posY);
    const radius = design.radius * (0.95 + 0.045 * Math.sin(now / 170));
    const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    fill.addColorStop(0, `${design.color}56`);
    fill.addColorStop(0.65, `${design.color}2c`);
    fill.addColorStop(1, `${design.color}00`);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fill;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    ctx.strokeStyle = `${design.color}90`;
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.89, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.restore();
  }
  for (const row of world.devices.values()) {
    if (!visible(row.posX, row.posY, 75)) continue;
    const gear = factionGear(row.name);
    const art = gear && factionItemArt(gear);
    if (!gear || !art) continue;
    const online = Number(row.offlineUntil.microsSinceUnixEpoch / 1000n) <= now;
    const size = row.name === 'Storm Sail Raft' ? 100 : 76;
    ctx.save();
    ctx.translate(row.posX, row.posY);
    ctx.fillStyle = '#171a2380';
    ctx.beginPath();
    ctx.ellipse(0, 4, size * 0.44, 13, 0, 0, 2 * Math.PI);
    ctx.fill();
    if (online && factionDeviceLight(row.name)) {
      const aura = ctx.createRadialGradient(0, -16, 5, 0, -16, 78);
      aura.addColorStop(0, `${gear.accent}59`);
      aura.addColorStop(1, `${gear.accent}00`);
      ctx.fillStyle = aura;
      ctx.fillRect(-78, -94, 156, 156);
    }
    if (!online) ctx.filter = 'saturate(30%) brightness(65%)';
    ctx.drawImage(art, -size / 2, -size * 0.86, size, size);
    ctx.restore();
  }
}
