import { gameConfig } from '../../../config/gameConfig';
import type { NeutralNpc } from '../../../generated/types';
import { drawMonumentContactLabel, monumentContactFacing } from '../monumentContacts';
import type { WornArmor } from '../wornArmor';
import { drawCutoutPlayerFrame } from './cutoutPlayer';
import { factionWardrobeSprite } from './factionWardrobeArt';
import { CUTOUT_PLAYER_GROUND_FRACTION, CUTOUT_PLAYER_GROUND_OFFSET } from './grassLayout';

const outfits = new Map<string, WornArmor>();
for (const id of ['dockmaster', 'warden', 'keeper']) {
  outfits.set(id, {
    head: id + ' head', chest: id + ' chest', legs: id + ' legs', hands: id + ' hands', feet: id + ' feet',
  });
}

export function paintedContactOutfit(id: string): WornArmor | undefined {
  return outfits.get(id);
}

export function paintMonumentContact(ctx: CanvasRenderingContext2D, npc: NeutralNpc, nowMs: number, player?: { x: number; y: number } | null): void {
  const { posX, posY } = npc;
  const armor = paintedContactOutfit(npc.id);
  // All five pieces share the contact's sheet and become drawable together.
  if (armor && !factionWardrobeSprite(armor.head, 'front')) return;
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
