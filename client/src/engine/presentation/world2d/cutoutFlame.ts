const fract = (value: number) => value - Math.floor(value);
const variation = (index: number) => fract(Math.sin(index * 43.13 + 6) * 8712.38);
const sparks = Array.from({ length: 12 }, (_, index) => ({
    phase: variation(index + 31),
    drift: variation(index + 42),
    size: 1 + variation(index + 53),
}));
const flameColors = ['#c9522d', '#ee913c', '#ffd78b'];

export function paintCutoutFlame(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    time: number,
    scale = 1,
    withGlow = false,
): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    const flicker = 1 + Math.sin(time * 13) * 0.11 + Math.sin(time * 31) * 0.04;
    if (withGlow) {
        const glow = ctx.createRadialGradient(0, 0, 3, 0, 0, 92 * flicker);
        glow.addColorStop(0, '#ffd47872');
        glow.addColorStop(0.36, '#e79b3938');
        glow.addColorStop(1, '#e79b3900');
        ctx.fillStyle = glow;
        ctx.fillRect(-110, -105, 220, 210);
    }

    for (const [layer, color] of flameColors.entries()) {
        const rise = (44 - layer * 12) * flicker;
        const sway = Math.sin(time * 6 + layer * 1.2) * (9 - layer);
        const span = 15 - layer * 4;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(-span, 1);
        ctx.lineTo(-span - 3, -rise * 0.4);
        ctx.lineTo(-span * 0.45 + sway, -rise * 0.72);
        ctx.lineTo(sway, -rise);
        ctx.lineTo(span * 0.64 + sway * 0.2, -rise * 0.56);
        ctx.lineTo(span + 1, -rise * 0.23);
        ctx.lineTo(span * 0.6, 2);
        ctx.closePath();
        ctx.fill();
    }

    const opacity = ctx.globalAlpha;
    ctx.fillStyle = '#ffc665';
    for (const { phase, drift, size } of sparks) {
        const progress = fract(phase + time * (0.55 + drift * 0.36));
        const sparkX = (drift - 0.5) * 21 + progress * progress * (7 + drift * 27);
        ctx.globalAlpha = opacity * Math.sin(progress * Math.PI) * 0.75;
        ctx.fillRect(sparkX, -16 - progress * 65, size, size * 1.3);
    }
    ctx.restore();
}
