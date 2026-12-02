import type { ItemDefinition, Projectile as SpacetimeDBProjectile } from '../../generated/types';
import type { YSortedEntityType } from '../../engine/runtime/entityFilteringRuntime';
import {
  NPC_PROJECTILE_SPECTRAL_BOLT,
  NPC_PROJECTILE_SPECTRAL_SHARD,
  NPC_PROJECTILE_VENOM_SPITTLE,
  PROJECTILE_GRAVITY,
  PROJECTILE_SOURCE_MONUMENT_TURRET,
  PROJECTILE_SOURCE_NPC,
  PROJECTILE_SOURCE_PLAYER,
  PROJECTILE_SOURCE_TURRET,
} from '../../config/projectileConstants';
import { sampleProjectileState } from '../projectileSampling';
import { getPaintedGear, paintGearInBox, type GearSprite } from '../../engine/presentation/world2d/cutoutHeldGear';

// Client-side projectile lifetime limits for cleanup (in case server is slow)
const MAX_PROJECTILE_LIFETIME_MS = 12000; // 12 seconds max
const MAX_PROJECTILE_DISTANCE = 1200; // Max distance before client cleanup
const PROJECTILE_TRACKING_DELETE_GRACE_MS = 100; // Minimal grace for subscription churn; normal hit/delete is immediate
const PROJECTILE_INITIAL_CATCHUP_WINDOW_MS = 120;

// --- Client-side animation tracking for projectiles ---
const clientProjectileStartTimes = new Map<string, number>(); // projectileId -> first-seen performance.now timestamp
const clientProjectileInitialElapsedMs = new Map<string, number>(); // projectileId -> clamped estimated elapsed at first sight
const projectileMissingSince = new Map<string, number>(); // projectileId -> first timestamp seen missing from current set
const projectileDrawnKeysThisPass = new Set<string>();
let activeProjectileRenderPassToken = -1;

/** Collision circle for client-side projectile hit prediction (matches server radii) */
export interface ProjectileCollisionCircle {
  cx: number;
  cy: number;
  radius: number;
  /** When set, projectiles from this owner skip this circle (exclude shooter) */
  ownerIdentity?: string;
}

// Server radii (must match projectile.rs) for client-side collision prediction
const TREE_R = 30; const TREE_Y = 10;
const STONE_R = 25; const STONE_Y = 5;
const ANIMAL_R = 32;
const BARREL_R = 28; const BARREL_Y = 10;
const PLAYER_R = 48;
const BOX_R = 28; const BOX_Y = 5;
const BOX_TYPE_BACKPACK = 4;
const CAMPFIRE_R = 32; const CAMPFIRE_Y = -5;
const STASH_R = 25;
const SLEEPING_BAG_R = 28;
const FURNACE_R = 40; const FURNACE_Y = 5;
const LANTERN_R = 25; const LANTERN_Y = 0;
const RUNE_STONE_R = 80; const RUNE_STONE_Y = 100;
const BASALT_R = 35; const BASALT_Y = 40;
const ANIMAL_CORPSE_R = 20; const ANIMAL_CORPSE_Y = 5;
const PLAYER_CORPSE_R = 25; const PLAYER_CORPSE_Y = 5;
const RAIN_COLLECTOR_R = 35; const RAIN_COLLECTOR_Y = 5;
const BARBECUE_R = 40; const BARBECUE_Y = 5;
const HEARTH_R = 60; const HEARTH_Y = 5;
const LIVING_CORAL_R = 25;

/** Returns first impact point (x, y, t) where segment hits circle, or null. t in [0,1]. */
export function lineCircleFirstImpactPoint(
  x1: number, y1: number, x2: number, y2: number,
  cx: number, cy: number, radius: number
): { x: number; y: number; t: number } | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const fx = x1 - cx;
  const fy = y1 - cy;
  const a = dx * dx + dy * dy;
  if (a < 1e-8) return null;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return null;
  const sqrtD = Math.sqrt(discriminant);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);
  const t = (t1 >= 0 && t1 <= 1) ? t1 : (t2 >= 0 && t2 <= 1) ? t2 : null;
  if (t == null) return null;
  return { x: x1 + t * dx, y: y1 + t * dy, t };
}

interface RenderProjectileProps {
  ctx: CanvasRenderingContext2D;
  projectile: SpacetimeDBProjectile;
  thrownImage?: HTMLImageElement | null;
  thrownSprite?: GearSprite | null;
  currentTimeMs: number;
  itemDefinitions?: Map<string, ItemDefinition>;
  applyUnderwaterTint?: boolean; // Apply teal underwater tint when projectile is underwater
  /** Client-side collision prediction: clamp render position at first hit */
  collisionCircles?: ProjectileCollisionCircle[];
}

export function getProjectileTrackingKey(projectile: SpacetimeDBProjectile): string {
  const clientShotId = projectile.clientShotId?.trim?.() ?? '';
  return clientShotId.length > 0 ? clientShotId : projectile.id.toString();
}

export function getProjectileVisualDedupKey(projectile: SpacetimeDBProjectile): string {
  const clientShotId = projectile.clientShotId?.trim?.() ?? '';
  if (clientShotId.length > 0) {
    return clientShotId;
  }
  return projectile.id.toString();
}

export function beginProjectileRenderPass(passToken: number): void {
  if (activeProjectileRenderPassToken === passToken) return;
  activeProjectileRenderPassToken = passToken;
  projectileDrawnKeysThisPass.clear();
}

function getClientShotTimestampMs(projectile: SpacetimeDBProjectile): number | null {
  const clientShotId = projectile.clientShotId?.trim?.() ?? '';
  if (!clientShotId) return null;

  const parts = clientShotId.split(':');
  if (parts.length < 3) return null;

  const timestampMs = Number(parts[parts.length - 2]);
  return Number.isFinite(timestampMs) ? timestampMs : null;
}

const factionMissiles: Record<string, { size: number; angle: number } | undefined> = {
  'Flash Round': { size: 15, angle: Math.PI / 2 },
  'Acid Capsule': { size: 18, angle: Math.PI / 4 },
  'Reef Net': { size: 36, angle: 0 },
  'Battalion Match Round': { size: 9, angle: Math.PI * 0.44 },
};

function paintFlightMark(ctx: CanvasRenderingContext2D, isBullet: boolean, elapsed: number, ammoName = '') {
  const flight = factionMissiles[ammoName];
  const missile = flight && getPaintedGear(ammoName);
  if (flight && missile) {
    let size = flight.size;
    let sprite = missile;
    ctx.save();
    ctx.rotate(flight.angle);
    if (ammoName === 'Reef Net') size *= Math.min(1, 0.44 + elapsed * 3);
    if (ammoName === 'Battalion Match Round') {
      // Only the copper projectile leaves the clip shown in the inventory painting.
      const [, , w, h] = missile.source;
      sprite = { image: missile.image, source: [w * 0.73, 2, w * 0.26, h * 0.21] };
    }
    paintGearInBox(ctx, sprite, -size / 2, -size / 2, size, size);
    ctx.restore();
    return;
  }
  const length = isBullet ? 15 : 23;
  const width = isBullet ? 1.6 : 2.9;
  const [body, highlight] = ammoName === 'Acid Capsule' ? ['#568346', '#bbff7a']
    : ammoName === 'Flash Round' ? ['#dec6a1', '#fff8db']
    : ammoName === 'Reef Net' ? ['#437f89', '#a7e4dc']
    : ammoName === 'Battalion Match Round' ? ['#ad823e', '#e3ed97']
    : ammoName.includes('Venom') ? ['#638e70', '#c2e3a5']
    : ammoName.startsWith('Fire') || isBullet ? ['#b16e3f', '#ffd593']
    : ammoName.includes('Reed') ? ['#719998', '#d4e6c2']
    : ['#7b644b', '#ffe3ad'];
  ctx.fillStyle = '#33271eda';
  ctx.beginPath();
  ctx.moveTo(-length * 0.67, width * 0.15);
  ctx.quadraticCurveTo(-length * 0.2, -width * 1.2, length * 0.18, -width * 0.63);
  ctx.lineTo(length * 0.42, -width);
  ctx.lineTo(length * 0.61, 0);
  ctx.lineTo(length * 0.36, width);
  ctx.quadraticCurveTo(-length * 0.26, width * 0.99, -length * 0.67, width * 0.15);
  ctx.fill();
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-length * 0.51, width * 0.05);
  ctx.quadraticCurveTo(-length * 0.1, -width * 0.72, length * 0.46, -width * 0.24);
  ctx.quadraticCurveTo(length * 0.12, width * 0.66, -length * 0.51, width * 0.05);
  ctx.fill();
  ctx.fillStyle = highlight;
  ctx.beginPath();
  ctx.moveTo(length * 0.02, -width * 0.17);
  ctx.lineTo(length * 0.42, -width * 0.61);
  ctx.lineTo(length * 0.55, -width * 0.04);
  ctx.quadraticCurveTo(length * 0.26, width * 0.57, length * 0.02, -width * 0.17);
  ctx.fill();
}

export const renderProjectile = ({
  ctx,
  projectile,
  thrownImage,
  thrownSprite,
  currentTimeMs,
  itemDefinitions,
  applyUnderwaterTint = false, // Apply teal underwater tint when projectile is underwater
  collisionCircles,
}: RenderProjectileProps) => {
  const projectileId = getProjectileVisualDedupKey(projectile);
  if (projectileDrawnKeysThisPass.has(projectileId)) {
    return;
  }
  projectileDrawnKeysThisPass.add(projectileId);

  // Anchor to authoritative timing, but ease late arrivals in from spawn instead
  // of popping them halfway through the arc on first render.
  const serverStartMs = Number(projectile.startTime.microsSinceUnixEpoch / 1000n);
  let firstSeenPerfMs = clientProjectileStartTimes.get(projectileId);
  let catchUpTargetMs = clientProjectileInitialElapsedMs.get(projectileId);
  if (firstSeenPerfMs === undefined || catchUpTargetMs === undefined) {
    firstSeenPerfMs = currentTimeMs;
    clientProjectileStartTimes.set(projectileId, firstSeenPerfMs);
    const shotTimestampMs = getClientShotTimestampMs(projectile);
    const elapsedOriginMs = shotTimestampMs ?? serverStartMs;
    const estimatedElapsedMs = Date.now() - elapsedOriginMs;
    // Keep total reconciliation modest so long-latency shots do not overtake far ahead,
    // but still allow the projectile to converge to the server timeline quickly.
    catchUpTargetMs = Math.min(180, Math.max(0, estimatedElapsedMs));
    clientProjectileInitialElapsedMs.set(projectileId, catchUpTargetMs);
  }
  const elapsedSinceFirstSeenMs = Math.max(0, currentTimeMs - firstSeenPerfMs);
  const catchUpProgress = Math.min(1, elapsedSinceFirstSeenMs / PROJECTILE_INITIAL_CATCHUP_WINDOW_MS);
  const easedCatchUpMs = catchUpTargetMs * catchUpProgress;
  const elapsedTimeSeconds = (elapsedSinceFirstSeenMs + easedCatchUpMs) / 1000;
  projectileMissingSince.delete(projectileId);
  void collisionCircles;
  
  // Client-side safety checks to prevent projectiles from lingering indefinitely
  const distanceTraveled = Math.sqrt(
    Math.pow(projectile.startPosX - (projectile.startPosX + projectile.velocityX * elapsedTimeSeconds), 2) +
    Math.pow(projectile.startPosY - (projectile.startPosY + projectile.velocityY * elapsedTimeSeconds), 2)
  );
  
  const maxRenderableDistance = Math.min(
    MAX_PROJECTILE_DISTANCE,
    Math.max(32, projectile.maxRange + 16) // small tolerance for sprite size/sub-frame drift
  );
  // Don't render if projectile has exceeded reasonable limits (client-side cleanup)
  if (elapsedTimeSeconds > 15 || distanceTraveled > maxRenderableDistance) {
    // Clean up tracking for this projectile
    clientProjectileStartTimes.delete(projectileId);
    clientProjectileInitialElapsedMs.delete(projectileId);
    projectileMissingSince.delete(projectileId);
    return;
  }
  
  const sampledState = sampleProjectileState(projectile, elapsedTimeSeconds, itemDefinitions);
  let currentX = sampledState.x;
  let currentY = sampledState.y;
  const isThrown = sampledState.isThrown;
  const isBullet = sampledState.isBullet;

  if (projectile.sourceType === PROJECTILE_SOURCE_PLAYER && collisionCircles && collisionCircles.length > 0) {
    const ownerId = projectile.ownerId?.toHexString?.();
    let closestHit: { x: number; y: number; t: number } | null = null;
    for (const { cx, cy, radius, ownerIdentity } of collisionCircles) {
      if (ownerIdentity && ownerId && ownerIdentity === ownerId) continue;
      const hit = lineCircleFirstImpactPoint(
        projectile.startPosX,
        projectile.startPosY,
        currentX,
        currentY,
        cx,
        cy,
        radius,
      );
      if (hit && (!closestHit || hit.t < closestHit.t)) {
        closestHit = hit;
      }
    }
    if (closestHit) {
      currentX = closestHit.x;
      currentY = closestHit.y;
    }
  }

  // Calculate rotation based on velocity vector
  const thrownItem = isThrown ? itemDefinitions?.get(String(projectile.itemDefId)) : undefined;
  const thrownName = thrownItem?.name;
  const staysAligned = thrownName === 'Wooden Spear' || thrownName === 'Stone Spear' || thrownName === 'Reed Harpoon';
  let angle = Math.atan2(sampledState.instantaneousVelocityY, projectile.velocityX);
  if (isThrown && !staysAligned) angle += 16 * Math.PI * elapsedTimeSeconds;

  ctx.save();
  
  // Check if this is an NPC projectile (source_type = 2)
  const isNpcProjectile = projectile.sourceType === PROJECTILE_SOURCE_NPC;
  
  if (isNpcProjectile) {
    // NPC projectile rendering (debug log removed for performance)
    
    // NPC projectiles use no gravity - they travel in straight lines
    // Render based on npc_projectile_type
    const npcType = projectile.npcProjectileType;
    
    if (npcType === NPC_PROJECTILE_SPECTRAL_SHARD) {
      // === SHARDKIN SPECTRAL SHARD ===
      // Blue/purple ice shard with crystalline trail
      const shardLength = 12;
      const shardWidth = 4;
      const rotation = Math.atan2(projectile.velocityY, projectile.velocityX);
      
      // Draw trailing particles
      const trailLength = 6;
      for (let i = 1; i < trailLength; i++) {
        const trailTime = elapsedTimeSeconds - (i * 0.03);
        if (trailTime < 0) continue;
        
        const trailX = projectile.startPosX + (projectile.velocityX * trailTime);
        const trailY = projectile.startPosY + (projectile.velocityY * trailTime);
        const alpha = 0.5 * (1 - i / trailLength);
        
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = `rgba(100, 180, 255, ${alpha})`;
        ctx.beginPath();
        ctx.arc(trailX, trailY, shardWidth * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      
      // Draw main shard (diamond shape)
      ctx.save();
      ctx.translate(currentX, currentY);
      ctx.rotate(rotation);
      
      // Outer glow
      const glowGradient = ctx.createRadialGradient(0, 0, 0, 0, 0, shardLength);
      glowGradient.addColorStop(0, 'rgba(150, 200, 255, 0.8)');
      glowGradient.addColorStop(0.5, 'rgba(100, 150, 255, 0.4)');
      glowGradient.addColorStop(1, 'rgba(80, 100, 200, 0)');
      ctx.fillStyle = glowGradient;
      ctx.beginPath();
      ctx.arc(0, 0, shardLength, 0, Math.PI * 2);
      ctx.fill();
      
      // Main shard body (elongated diamond)
      ctx.fillStyle = 'rgba(180, 220, 255, 0.9)';
      ctx.beginPath();
      ctx.moveTo(shardLength, 0);
      ctx.lineTo(0, shardWidth);
      ctx.lineTo(-shardLength * 0.4, 0);
      ctx.lineTo(0, -shardWidth);
      ctx.closePath();
      ctx.fill();
      
      // Inner bright core
      ctx.fillStyle = 'rgba(220, 240, 255, 1)';
      ctx.beginPath();
      ctx.moveTo(shardLength * 0.6, 0);
      ctx.lineTo(0, shardWidth * 0.5);
      ctx.lineTo(-shardLength * 0.2, 0);
      ctx.lineTo(0, -shardWidth * 0.5);
      ctx.closePath();
      ctx.fill();
      
      ctx.restore();
      
    } else if (npcType === NPC_PROJECTILE_SPECTRAL_BOLT) {
      // === SHOREBOUND SPECTRAL BOLT ===
      // Ghostly white/cyan ethereal projectile with wispy trail
      const boltLength = 16;
      const boltWidth = 6;
      const rotation = Math.atan2(projectile.velocityY, projectile.velocityX);
      
      // Draw wispy trailing particles
      const trailLength = 8;
      for (let i = 1; i < trailLength; i++) {
        const trailTime = elapsedTimeSeconds - (i * 0.04);
        if (trailTime < 0) continue;
        
        const trailX = projectile.startPosX + (projectile.velocityX * trailTime);
        const trailY = projectile.startPosY + (projectile.velocityY * trailTime);
        const alpha = 0.6 * (1 - i / trailLength);
        
        // Wispy effect with slight random offset
        const wobble = Math.sin(trailTime * 20 + i) * 3;
        
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = `rgba(200, 230, 255, ${alpha})`;
        ctx.beginPath();
        ctx.arc(trailX, trailY + wobble, boltWidth * 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      
      // Draw main bolt
      ctx.save();
      ctx.translate(currentX, currentY);
      ctx.rotate(rotation);
      
      // Outer ghostly glow
      const ghostGlow = ctx.createRadialGradient(0, 0, 0, 0, 0, boltLength * 1.2);
      ghostGlow.addColorStop(0, 'rgba(220, 240, 255, 0.7)');
      ghostGlow.addColorStop(0.4, 'rgba(180, 220, 255, 0.3)');
      ghostGlow.addColorStop(1, 'rgba(150, 200, 255, 0)');
      ctx.fillStyle = ghostGlow;
      ctx.beginPath();
      ctx.arc(0, 0, boltLength * 1.2, 0, Math.PI * 2);
      ctx.fill();
      
      // Main spectral body (elongated oval)
      ctx.fillStyle = 'rgba(230, 245, 255, 0.8)';
      ctx.beginPath();
      ctx.ellipse(0, 0, boltLength, boltWidth, 0, 0, Math.PI * 2);
      ctx.fill();
      
      // Inner bright core
      ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.beginPath();
      ctx.ellipse(boltLength * 0.2, 0, boltLength * 0.5, boltWidth * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      
      ctx.restore();
      
    } else if (npcType === NPC_PROJECTILE_VENOM_SPITTLE) {
      // === VIPER VENOM SPITTLE ===
      // Green toxic glob with dripping trail
      const globRadius = 7;
      
      // Draw dripping trail
      const trailLength = 7;
      for (let i = 1; i < trailLength; i++) {
        const trailTime = elapsedTimeSeconds - (i * 0.045);
        if (trailTime < 0) continue;
        
        const trailX = projectile.startPosX + (projectile.velocityX * trailTime);
        const trailY = projectile.startPosY + (projectile.velocityY * trailTime);
        const alpha = 0.5 * (1 - i / trailLength);
        
        // Dripping effect - trail particles fall slightly
        const drip = i * 2;
        
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = `rgba(100, 200, 50, ${alpha})`;
        ctx.beginPath();
        ctx.arc(trailX, trailY + drip, globRadius * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      
      // Draw outer toxic glow
      const toxicGlow = ctx.createRadialGradient(
        currentX, currentY, globRadius * 0.5,
        currentX, currentY, globRadius * 2
      );
      toxicGlow.addColorStop(0, 'rgba(150, 255, 50, 0.6)');
      toxicGlow.addColorStop(0.5, 'rgba(100, 200, 30, 0.3)');
      toxicGlow.addColorStop(1, 'rgba(50, 150, 20, 0)');
      ctx.fillStyle = toxicGlow;
      ctx.beginPath();
      ctx.arc(currentX, currentY, globRadius * 2, 0, Math.PI * 2);
      ctx.fill();
      
      // Draw main venom glob
      const venomGradient = ctx.createRadialGradient(
        currentX, currentY, 0,
        currentX, currentY, globRadius
      );
      venomGradient.addColorStop(0, '#90EE90'); // Light green center
      venomGradient.addColorStop(0.5, '#32CD32'); // Lime green
      venomGradient.addColorStop(0.8, '#228B22'); // Forest green
      venomGradient.addColorStop(1, '#006400'); // Dark green edge
      
      ctx.fillStyle = venomGradient;
      ctx.beginPath();
      ctx.arc(currentX, currentY, globRadius, 0, Math.PI * 2);
      ctx.fill();
      
      // Add bubble/highlight for liquid effect
      ctx.fillStyle = 'rgba(200, 255, 150, 0.7)';
      ctx.beginPath();
      ctx.arc(currentX - globRadius * 0.3, currentY - globRadius * 0.3, globRadius * 0.35, 0, Math.PI * 2);
      ctx.fill();
      
      // Small secondary bubble
      ctx.fillStyle = 'rgba(180, 255, 130, 0.5)';
      ctx.beginPath();
      ctx.arc(currentX + globRadius * 0.4, currentY - globRadius * 0.1, globRadius * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    
    ctx.restore();
    return; // NPC projectile rendered, exit early
  }
  
  // Check if this is a turret tallow projectile (source_type = 1 or 3 for monument turret)
  const isTurretTallow = projectile.sourceType === PROJECTILE_SOURCE_TURRET || projectile.sourceType === PROJECTILE_SOURCE_MONUMENT_TURRET;
  
  if (isTurretTallow) {
    // Regular turret tallow has full gravity (molten globs arc), monument turrets fire straight
    const tallowGravityMultiplier = projectile.sourceType === PROJECTILE_SOURCE_MONUMENT_TURRET ? 0.0 : 1.0;
    const tallowGravityEffect = 0.5 * PROJECTILE_GRAVITY * tallowGravityMultiplier * elapsedTimeSeconds * elapsedTimeSeconds;
    const tallowCurrentY = projectile.startPosY + (projectile.velocityY * elapsedTimeSeconds) + tallowGravityEffect;
    
    // Render tallow glob as a glowing orange circle with particle trail
    const globRadius = 8; // Base radius for the tallow glob
    const glowRadius = globRadius + 4; // Outer glow radius
    
    // Calculate trail positions (last few positions for particle effect)
    const trailLength = 5;
    const trailPositions: Array<{ x: number; y: number; alpha: number }> = [];
    for (let i = 0; i < trailLength; i++) {
      const trailTime = elapsedTimeSeconds - (i * 0.05); // 50ms between trail points
      if (trailTime < 0) continue;
      
      const trailX = projectile.startPosX + (projectile.velocityX * trailTime);
      const trailGravityEffect = 0.5 * PROJECTILE_GRAVITY * tallowGravityMultiplier * trailTime * trailTime;
      const trailY = projectile.startPosY + (projectile.velocityY * trailTime) + trailGravityEffect;
      
      trailPositions.push({
        x: trailX,
        y: trailY,
        alpha: 0.3 * (1 - i / trailLength) // Fade out along trail
      });
    }
    
    // Draw particle trail (behind the glob)
    trailPositions.forEach((pos, index) => {
      if (index === 0) return; // Skip first (same as glob position)
      
      ctx.save();
      ctx.globalAlpha = pos.alpha;
      ctx.fillStyle = `rgba(255, 140, 0, ${pos.alpha})`; // Orange with alpha
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, globRadius * 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    
    // Draw outer glow
    const glowGradient = ctx.createRadialGradient(
      currentX, tallowCurrentY, globRadius,
      currentX, tallowCurrentY, glowRadius
    );
    glowGradient.addColorStop(0, 'rgba(255, 200, 100, 0.8)'); // Bright orange center
    glowGradient.addColorStop(0.5, 'rgba(255, 140, 0, 0.4)'); // Orange middle
    glowGradient.addColorStop(1, 'rgba(255, 100, 0, 0)'); // Fade to transparent
    
    ctx.fillStyle = glowGradient;
    ctx.beginPath();
    ctx.arc(currentX, tallowCurrentY, glowRadius, 0, Math.PI * 2);
    ctx.fill();
    
    // Draw main glob
    const globGradient = ctx.createRadialGradient(
      currentX, tallowCurrentY, 0,
      currentX, tallowCurrentY, globRadius
    );
    globGradient.addColorStop(0, '#FFD700'); // Bright yellow center
    globGradient.addColorStop(0.7, '#FF8C00'); // Orange
    globGradient.addColorStop(1, '#FF4500'); // Dark orange edge
    
    ctx.fillStyle = globGradient;
    ctx.beginPath();
    ctx.arc(currentX, tallowCurrentY, globRadius, 0, Math.PI * 2);
    ctx.fill();
    
    // Add small highlight for 3D effect
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.beginPath();
    ctx.arc(currentX - globRadius * 0.3, tallowCurrentY - globRadius * 0.3, globRadius * 0.4, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Regular projectile rendering (arrows, bullets, thrown items)
    // Apply teal underwater tint when projectile is underwater (consistent with other underwater entities)
    if (applyUnderwaterTint) {
      ctx.filter = 'sepia(20%) hue-rotate(140deg) saturate(120%)';
    }
    
    ctx.translate(Math.round(currentX * 10) / 10, Math.round(currentY * 10) / 10);
    ctx.rotate(angle);
    const size = thrownItem?.category?.tag === 'Weapon' ? 64 : 44.8;
    if (isThrown && thrownSprite) {
      ctx.imageSmoothingEnabled = true;
      if (staysAligned) ctx.rotate(Math.PI / 2);
      paintGearInBox(ctx, thrownSprite, -size / 2, -size / 2, size, size);
    } else if (isThrown && thrownImage?.complete && thrownImage.naturalWidth > 0) {
      const scale = size / 64;
      const width = thrownImage.naturalWidth * scale;
      const height = thrownImage.naturalHeight * scale;
      ctx.rotate(Math.PI / 4);
      ctx.scale(-1, 1);
      ctx.drawImage(thrownImage, -width / 2, -height / 2, width, height);
    } else {
      paintFlightMark(ctx, isBullet, elapsedTimeSeconds, itemDefinitions?.get(String(projectile.ammoDefId))?.name);
    }
  }
  
  ctx.restore();
};

/** Build collision circles from Y-sorted entities for client-side projectile hit prediction */
export function buildProjectileCollisionCircles(entities: readonly YSortedEntityType[]): ProjectileCollisionCircle[] {
  const circles: ProjectileCollisionCircle[] = [];
  for (const { type, entity } of entities) {
    if (!entity) continue;
    switch (type) {
      case 'tree':
        circles.push({ cx: entity.posX, cy: entity.posY + TREE_Y, radius: TREE_R });
        break;
      case 'stone':
        circles.push({ cx: entity.posX, cy: entity.posY + STONE_Y, radius: STONE_R });
        break;
      case 'rune_stone':
        circles.push({ cx: entity.posX, cy: entity.posY - RUNE_STONE_Y, radius: RUNE_STONE_R });
        break;
      case 'basalt_column':
        circles.push({ cx: entity.posX, cy: entity.posY - BASALT_Y, radius: BASALT_R });
        break;
      case 'wild_animal':
        circles.push({ cx: entity.posX, cy: entity.posY, radius: ANIMAL_R });
        break;
      case 'barrel':
        circles.push({ cx: entity.posX, cy: entity.posY + BARREL_Y, radius: BARREL_R });
        break;
      case 'player':
        circles.push({
          cx: entity.positionX, cy: entity.positionY, radius: PLAYER_R,
          ownerIdentity: entity.identity?.toHexString?.(),
        });
        break;
      case 'wooden_storage_box':
        if (entity.boxType !== BOX_TYPE_BACKPACK) {
          circles.push({ cx: entity.posX, cy: entity.posY + BOX_Y, radius: BOX_R });
        }
        break;
      case 'campfire':
        circles.push({ cx: entity.posX, cy: entity.posY + CAMPFIRE_Y, radius: CAMPFIRE_R });
        break;
      case 'stash':
        circles.push({ cx: entity.posX, cy: entity.posY, radius: STASH_R });
        break;
      case 'sleeping_bag':
        circles.push({ cx: entity.posX, cy: entity.posY, radius: SLEEPING_BAG_R });
        break;
      case 'furnace':
        circles.push({ cx: entity.posX, cy: entity.posY - FURNACE_Y, radius: FURNACE_R });
        break;
      case 'barbecue':
        circles.push({ cx: entity.posX, cy: entity.posY - BARBECUE_Y, radius: BARBECUE_R });
        break;
      case 'lantern':
        circles.push({ cx: entity.posX, cy: entity.posY + LANTERN_Y, radius: LANTERN_R });
        break;
      case 'homestead_hearth':
        circles.push({ cx: entity.posX, cy: entity.posY - HEARTH_Y, radius: HEARTH_R });
        break;
      case 'animal_corpse':
        circles.push({ cx: entity.posX, cy: entity.posY - ANIMAL_CORPSE_Y, radius: ANIMAL_CORPSE_R });
        break;
      case 'player_corpse':
        circles.push({ cx: entity.posX, cy: entity.posY - PLAYER_CORPSE_Y, radius: PLAYER_CORPSE_R });
        break;
      case 'rain_collector':
        circles.push({ cx: entity.posX, cy: entity.posY - RAIN_COLLECTOR_Y, radius: RAIN_COLLECTOR_R });
        break;
      case 'living_coral':
        circles.push({ cx: entity.posX, cy: entity.posY, radius: LIVING_CORAL_R });
        break;
      case 'harvestable_resource':
        circles.push({ cx: entity.posX, cy: entity.posY, radius: STONE_R });
        break;
      default:
        break;
    }
  }
  return circles;
}

// Cleanup entries for projectiles that no longer exist (hit something, max range, etc.)
// Call with current projectile IDs from useSpacetimeTables - prevents unbounded growth during combat
export const cleanupProjectileTrackingForDeleted = (currentProjectileIds: Set<string>) => {
  const now = performance.now();
  let removed = 0;

  for (const projectileId of Array.from(clientProjectileStartTimes.keys())) {
    if (currentProjectileIds.has(projectileId)) {
      projectileMissingSince.delete(projectileId);
      continue;
    }

    const missingSince = projectileMissingSince.get(projectileId);
    if (missingSince === undefined) {
      projectileMissingSince.set(projectileId, now);
      continue;
    }

    if (now - missingSince >= PROJECTILE_TRACKING_DELETE_GRACE_MS) {
      clientProjectileStartTimes.delete(projectileId);
      clientProjectileInitialElapsedMs.delete(projectileId);
      projectileMissingSince.delete(projectileId);
      removed += 1;
    }
  }
  if (removed > 0) console.log(`🏹 [CLIENT CLEANUP] Removed ${removed} stale projectile tracking entries`);
};

// Fallback: Remove entries older than max lifetime (in case cleanupProjectileTrackingForDeleted isn't called)
export const cleanupOldProjectileTracking = () => {
  const currentTime = performance.now();
  const toDelete: string[] = [];
  
  for (const [projectileId, startTime] of clientProjectileStartTimes.entries()) {
    if (currentTime - startTime > MAX_PROJECTILE_LIFETIME_MS) {
      toDelete.push(projectileId);
    }
  }
  
  for (const projectileId of toDelete) {
    clientProjectileStartTimes.delete(projectileId);
    clientProjectileInitialElapsedMs.delete(projectileId);
    projectileMissingSince.delete(projectileId);
  }
  
  if (toDelete.length > 0) {
    console.log(`🏹 [CLIENT CLEANUP] Removed ${toDelete.length} old projectile tracking entries (time-based)`);
  }
};
