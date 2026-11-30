type Point = { x: number; y: number };

export const SCOPE_ZOOM = 1.5;

export function easeScopeZoom(zoom: number, target: number, elapsedMs: number): number {
  const next = target + (zoom - target) * Math.exp(-Math.max(0, elapsedMs) / 55);
  return Math.abs(next - target) < 0.001 ? target : next;
}

export function screenToScopedWorld(screen: Point, camera: Point, width: number, height: number, zoom: number): Point {
  return {
    x: (screen.x - width / 2) / zoom + width / 2 - camera.x,
    y: (screen.y - height / 2) / zoom + height / 2 - camera.y,
  };
}

export function applyScopeProjection(ctx: CanvasRenderingContext2D, width: number, height: number, zoom: number): void {
  if (zoom === 1) return;
  ctx.translate(width * (1 - zoom) / 2, height * (1 - zoom) / 2);
  ctx.scale(zoom, zoom);
}

export function drawScopeIndicator(ctx: CanvasRenderingContext2D, width: number, height: number, zoom: number): void {
  if (zoom < 1.02) return;
  ctx.save();
  const edge = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.26,
    width / 2, height / 2, Math.hypot(width, height) / 2);
  edge.addColorStop(0, 'transparent');
  edge.addColorStop(1, 'rgba(0, 10, 14, 0.45)');
  ctx.globalAlpha = Math.min(1, (zoom - 1) * 2.5);
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, width, height);
  ctx.font = 'bold 12px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#d1f6ef';
  ctx.shadowColor = '#020b11';
  ctx.shadowBlur = 5;
  ctx.fillText(`${zoom.toFixed(1)}×`, width / 2, 32);
  ctx.restore();
}
