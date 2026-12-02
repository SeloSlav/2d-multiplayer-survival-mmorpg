import { paintBabushka, paintHare, paintHearth, type Facing, type HeldItem } from '../cutoutPuppets';
import { paintCutoutFlame } from '../cutoutFlame';
import { preloadCutoutWardrobe } from '../cutoutWardrobe';
import type { WornArmor } from '../../wornArmor';
import factionGrid from '../../../../../../shared/faction-grid.json';
import heroUrl from '../art/babushka.webp';
import propsUrl from '../art/hare-and-gear.webp';
import shoreUrl from './art/shoreline.webp';

function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}

const canvas = document.querySelector<HTMLCanvasElement>('#clearing')!;
const status = document.querySelector<HTMLParagraphElement>('#status')!;
const button = (id: string) => document.querySelector<HTMLButtonElement>(`#${id}`)!;
const width = canvas.width;
const height = canvas.height;
const fireX = 644;
const fireY = 368;
const hareY = 320;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const fract = (value: number) => value - Math.floor(value);
const variation = (index: number) => fract(Math.sin(index * 43.13 + 6) * 8712.38);

function sampleArmor(wardrobe: string): WornArmor | undefined {
  if (!wardrobe) return undefined;
  const specialization = factionGrid.paths.find(path => path.path === wardrobe);
  if (specialization) {
    const [head, chest, legs, hands, feet] = specialization.armor;
    return { head, chest, legs, hands, feet };
  }
  if (wardrobe === 'diver') return { head: "Reed Diver's Helm", feet: 'Shark Fin Flippers', back: 'Alax Totem' };
  if (wardrobe === 'traveler') {
    return { head: 'Headlamp', chest: 'Cloth Shirt', hands: 'Leather Gauntlets', feet: "Babushka's Boots of Speed", back: 'Kayux Amulet' };
  }
  const cloth = wardrobe === 'Cloth';
  const fur = wardrobe.endsWith(' Fur');
  return {
    head: wardrobe + (cloth || fur ? ' Hood' : ' Helmet'),
    chest: wardrobe + (cloth ? ' Shirt' : fur ? ' Coat' : ' Chestplate'),
    legs: wardrobe + (cloth ? ' Pants' : ' Leggings'),
    hands: wardrobe + (cloth || fur ? ' Gloves' : ' Gauntlets'),
    feet: wardrobe + ' Boots',
    back: cloth || wardrobe === 'Leather' ? wardrobe + ' Cape' : undefined,
  };
}

// The painted shore bends across the image. Keep the lab's walk against
// the land side of its visible boundary and place ripples on the water side.
const bank = [[0, 19], [87, 91], [148, 99], [203, 144], [253, 137], [330, 186],
  [393, 149], [458, 224], [507, 225], [553, 266], [590, 240], [640, 176]];

function bankX(y: number) {
  for (let index = 1; index < bank.length; index++) {
    const [y1, x1] = bank[index];
    if (y <= y1) {
      const [y0, x0] = bank[index - 1];
      return x0 + (x1 - x0) * (y - y0) / (y1 - y0);
    }
  }
  return bank[bank.length - 1][1];
}

const ripples = Array.from({ length: 39 }, (_, index) => {
  const y = 49 + variation(index + 30) * 560;
  const length = 7 + variation(index + 60) * 20;
  return { x: 7 + variation(index + 90) * (bankX(y) - length - 23), y, length };
});

function paintWater(ctx: CanvasRenderingContext2D, time: number) {
  ctx.strokeStyle = '#bbb791';
  ctx.lineWidth = 1.4;
  ripples.forEach(({ x, y, length }, index) => {
    const phase = fract(time * (0.17 + variation(index) * 0.14) + index * 0.62);
    const offsetX = x + phase * 8;
    ctx.globalAlpha = Math.sin(phase * Math.PI) * 0.2;
    ctx.beginPath();
    ctx.moveTo(offsetX, y + phase * 3);
    ctx.lineTo(offsetX + length * 0.63, y + phase * 3 - 2);
    ctx.lineTo(offsetX + length, y + phase * 3 - 1);
    ctx.stroke();
  });
  ctx.globalAlpha = 1;
}

function paintFire(ctx: CanvasRenderingContext2D, props: HTMLImageElement, time: number, burning: boolean) {
  paintHearth(ctx, props, fireX, fireY);
  if (burning) paintCutoutFlame(ctx, fireX, fireY - 20, time, 1, true);
}

function showClearing(ctx: CanvasRenderingContext2D, hero: HTMLImageElement, props: HTMLImageElement, shore: HTMLImageElement) {
  const keys = new Set<string>();
  const movementKeys = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright']);
  const player = { x: 557, y: 422, facing: 'front' as Facing, gait: 0, stride: 0 };
  let target: { x: number; y: number } | null = null;
  let vested = true;
  let armor: WornArmor | undefined;
  let item: HeldItem = 'hatchet';
  let burning = true;
  let inspect = false;
  let actionStart = Number.NEGATIVE_INFINITY;
  let lastFrame = performance.now();
  const started = lastFrame;
  const useItem = () => { actionStart = performance.now(); };

  function toggle(id: string, update: (value: boolean) => void) {
    const element = button(id);
    element.addEventListener('click', () => {
      const enabled = element.getAttribute('aria-pressed') !== 'true';
      element.setAttribute('aria-pressed', String(enabled));
      update(enabled);
    });
  }

  toggle('vest', (enabled) => { vested = enabled; });
  const armorSelector = document.querySelector<HTMLSelectElement>('#armor-set')!;
  const specializations = document.createElement('optgroup');
  specializations.label = 'Specializations';
  for (const { path } of factionGrid.paths) specializations.append(new Option(path, path));
  armorSelector.append(specializations);
  armorSelector.addEventListener('change', () => {
    armor = sampleArmor(armorSelector.value);
    button('vest').disabled = Boolean(armor?.chest);
  });
  toggle('fire', (enabled) => { burning = enabled; });
  toggle('inspect', (enabled) => { inspect = enabled; });
  for (const option of ['hatchet', 'lantern'] as const) {
    button(option).addEventListener('click', () => {
      item = option;
      button('hatchet').setAttribute('aria-pressed', String(item === 'hatchet'));
      button('lantern').setAttribute('aria-pressed', String(item === 'lantern'));
      button('use').textContent = item === 'hatchet' ? 'Swing hatchet' : 'Raise lantern';
      actionStart = Number.NEGATIVE_INFINITY;
    });
  }
  button('use').addEventListener('click', useItem);

  window.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target instanceof HTMLSelectElement) return;
    const key = event.key.toLowerCase();
    if (movementKeys.has(key)) {
      event.preventDefault();
      keys.add(key);
      target = null;
    } else if (key === ' ' && !event.repeat && !(event.target instanceof HTMLButtonElement)) {
      event.preventDefault();
      useItem();
    }
  });
  window.addEventListener('keyup', (event) => keys.delete(event.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());
  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(rect.width / width, rect.height / height);
    const x = (event.clientX - rect.left - (rect.width - width * scale) * 0.5) / scale;
    const y = clamp((event.clientY - rect.top - (rect.height - height * scale) * 0.5) / scale, 170, height - 37);
    target = { x: clamp(x, bankX(y) + 26, width - 29), y };
    canvas.focus({ preventScroll: true });
  });

  function frame(now: number) {
    const dt = clamp((now - lastFrame) / 1000, 0, 0.05);
    lastFrame = now;
    const time = (now - started) / 1000;
    const isDown = (first: string, second: string) => Number(keys.has(first) || keys.has(second));
    const dx = target ? target.x - player.x : isDown('d', 'arrowright') - isDown('a', 'arrowleft');
    const dy = target ? target.y - player.y : isDown('s', 'arrowdown') - isDown('w', 'arrowup');
    const distance = Math.hypot(dx, dy);
    const oldX = player.x;
    const oldY = player.y;
    if (distance > 0) {
      const step = target ? Math.min(distance, dt * 138) : dt * 138;
      player.y = clamp(player.y + dy / distance * step, 170, height - 37);
      player.x = clamp(player.x + dx / distance * step, bankX(player.y) + 26, width - 29);
      player.facing = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'back' : 'front');
      if (target && distance < 1) target = null;
    }
    const traveled = Math.hypot(player.x - oldX, player.y - oldY);
    const walking = traveled > 0.01;
    player.gait += traveled * 0.09;
    player.stride += (Number(walking) - player.stride) * Math.min(1, dt * 14);

    ctx.drawImage(shore, 0, 0, width, height);
    paintWater(ctx, time);
    const paintHero = () => paintBabushka(ctx, hero, props, {
      ...player, scale: inspect ? 1.95 : 1.12, time, vested, armor, item,
      use: clamp((now - actionStart) / (item === 'hatchet' ? 520 : 740), 0, 1),
    });
    const harePhase = time % 7;
    const hareLegTime = harePhase % 3.5;
    const outbound = harePhase < 3.5;
    const hareDistance = Math.min(hareLegTime / 2, 1) * 85;
    const paintRabbit = () => paintHare(ctx, props, {
      x: 424 + (outbound ? hareDistance : 85 - hareDistance), y: hareY, time,
      scale: inspect ? 1.65 : 1.1, facing: outbound ? 'right' : 'left',
      gait: hareLegTime * 13, moving: hareLegTime < 2,
    });
    if (player.y <= hareY) paintHero();
    paintRabbit();
    if (player.y > hareY && player.y <= fireY) paintHero();
    paintFire(ctx, props, time, burning);
    if (player.y > fireY) paintHero();
    requestAnimationFrame(frame);
  }

  status.hidden = true;
  requestAnimationFrame(frame);
}

const ctx = canvas.getContext('2d', { alpha: false });
if (ctx) {
  Promise.all([loadImage(heroUrl), loadImage(propsUrl), loadImage(shoreUrl), preloadCutoutWardrobe()])
    .then(([hero, props, shore]) => showClearing(ctx, hero, props, shore))
    .catch(() => { status.textContent = 'The clearing art could not load. Reload to try again.'; });
} else {
  status.textContent = 'This browser cannot open the 2D canvas.';
}
