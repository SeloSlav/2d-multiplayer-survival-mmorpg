import { gameConfig } from '../../../config/gameConfig';
import type { NeutralNpc } from '../../../generated/types';
import { drawMonumentContactLabel, monumentContactFacing, monumentContactOutfit } from '../monumentContacts';
import { drawCutoutPlayerFrame } from './cutoutPlayer';
import { CUTOUT_PLAYER_GROUND_FRACTION, CUTOUT_PLAYER_GROUND_OFFSET } from './grassLayout';

export function paintMonumentContact(ctx: CanvasRenderingContext2D, npc: NeutralNpc, nowMs: number, player?: { x: number; y: number } | null): void {
  const { posX, posY } = npc;
  const armor = monumentContactOutfit(npc.id);
  const sprite = drawCutoutPlayerFrame({
    direction: monumentContactFacing(posX, posY, player), nowMs, moving: false, motion: 'stand',
    loadout: armor ? { armor } : undefined,
  });
  if (!sprite) return;
  const width = gameConfig.playerSpriteWidth;
  const height = gameConfig.playerSpriteHeight;
  const feetY = posY + CUTOUT_PLAYER_GROUND_OFFSET;
  ctx.save();
  ctx.fillStyle = '#101b1e55';
  ctx.beginPath();
  ctx.ellipse(posX, feetY, width * 0.19, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.drawImage(sprite, posX - width / 2, feetY - height * CUTOUT_PLAYER_GROUND_FRACTION, width, height);
  ctx.restore();
  drawMonumentContactLabel(ctx, npc.name, posX, posY - height * 0.58);
}
