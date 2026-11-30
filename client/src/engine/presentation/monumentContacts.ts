import type { WornArmor } from './wornArmor';

const outfits: Record<string, WornArmor> = {
  dockmaster: { head: 'Cloth Hood', chest: 'Cloth Shirt', legs: 'Leather Leggings', feet: 'Leather Boots' },
  warden: { chest: 'Leather Chestplate', legs: 'Leather Leggings', feet: 'Leather Boots', back: 'Leather Cape' },
  keeper: { head: 'Fox Fur Hood', chest: 'Fox Fur Coat', legs: 'Fox Fur Leggings', feet: 'Fox Fur Boots' },
};

export function monumentContactOutfit(id: string): WornArmor | undefined {
  return outfits[id];
}

export function monumentContactFacing(x: number, y: number, player?: { x: number; y: number } | null): string {
  if (!player) return 'down';
  const dx = player.x - x;
  const dy = player.y - y;
  if (Math.hypot(dx, dy) > 160) return 'down';
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy < 0 ? 'up' : 'down';
}

export function drawMonumentContactLabel(ctx: CanvasRenderingContext2D, name: string, x: number, y: number): void {
  ctx.save();
  ctx.font = 'bold 12px monospace';
  ctx.textAlign = 'center';
  ctx.strokeStyle = '#111b1d';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#a4e1cb';
  ctx.strokeText(name, x, y);
  ctx.fillText(name, x, y);
  ctx.restore();
}
