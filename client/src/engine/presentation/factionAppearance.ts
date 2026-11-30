import factionGrid from '../../../../shared/faction-grid.json';

type Path = typeof factionGrid.paths[number];
export type FactionArmorSlot = 'head' | 'chest' | 'legs' | 'hands' | 'feet' | 'back';
export type FactionAppearance = Pick<Path, 'main' | 'accent' | 'style'>;
type Gear = FactionAppearance & { slot?: FactionArmorSlot; icon: string; kind: string; name: string; path: string };
const armorSlots = ['head', 'chest', 'legs', 'hands', 'feet'] as const;
const gearByName = new Map<string, Gear>();
const gearByIcon = new Map<string, Gear>();

function register(path: Path, name: string, icon: string, kind: string, slot?: FactionArmorSlot) {
  const gear = { main: path.main, accent: path.accent, style: path.style, path: path.path,
    name, icon: `faction-${icon}.png`, kind, slot };
  gearByName.set(name, gear);
  gearByIcon.set(gear.icon, gear);
}

for (const path of factionGrid.paths) {
  path.armor.forEach((name, index) => register(path, name, `${path.nodes[0].id}-${index}`, 'armor', armorSlots[index]));
  for (const node of path.nodes) {
    const name = node.items[0];
    if (!name || path.armor.includes(name)) continue;
    const slot = node.kind === 'armor'
      ? name === 'Riot Vest' || name === 'Fragment Armor' ? 'chest' : name === 'Grav Boots' ? 'feet' : 'back'
      : undefined;
    register(path, name, node.id, node.kind, slot);
  }
}
const wolves = factionGrid.paths[0];
register(wolves, 'Black Wolf Gunblade', 'gunblade', 'gun');
for (const [name, icon, path] of [
  ['Flash Round', 'flash', 0], ['Acid Capsule', 'acid', 3], ['Reef Net', 'net', 10],
  ['Mortar Shell', 'mortar', 8], ['Battalion Match Round', 'match', 8],
] as const) {
  register(factionGrid.paths[path], name, `round-${icon}`, 'ammo');
}
register(factionGrid.paths[2], 'Hive Protein Ration', 'protein', 'food');

export const factionGear = (name: string | undefined) => name ? gearByName.get(name) : undefined;
export const isFactionDeployable = (name: string) => factionGear(name)?.kind === 'deployable';
export const factionArmorForSlot = (slot: FactionArmorSlot) =>
  Array.from(gearByName.values()).filter(item => item.slot === slot).map(item => item.name);

export type DeviceForm = 'Turret' | 'Dish' | 'Tower' | 'Vat' | 'Workshop' | 'Crate' | 'Buoy' | 'Raft' | 'Mortar' | 'Field';
export function factionDeviceForm(name: string): DeviceForm {
  if (name === 'Auto-Turret') return 'Turret';
  if (name === 'Mortar Nest') return 'Mortar';
  if (name.includes('Raft')) return 'Raft';
  if (name.includes('Buoy')) return 'Buoy';
  if (name === 'Scanner Drone' || name === 'Ghost Uplink') return 'Dish';
  if (name.includes('Tower') || name.includes('Beacon') || name.includes('Gauge')) return 'Tower';
  if (name.includes('Vat') || name.includes('Furnace') || name.includes('Desal')) return 'Vat';
  if (name.includes('Field') && name !== 'Field Interrogator') return 'Field';
  if (name === 'Supply Cache') return 'Crate';
  return 'Workshop';
}

type Drawing = CanvasRenderingContext2D;
type Point = [number, number];
function polygon(ctx: Drawing, fill: string, points: Point[], outline = '#151820') {
  ctx.beginPath();
  points.forEach(([x, y], index) => index ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.closePath();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'round';
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.stroke();
}

function metal(ctx: Drawing, color: string) {
  const fill = ctx.createLinearGradient(10, 4, 76, 91);
  fill.addColorStop(0, color);
  fill.addColorStop(0.52, color);
  fill.addColorStop(1, '#16181e');
  return fill;
}

function plate(ctx: Drawing, gear: FactionAppearance, points: Point[]) {
  polygon(ctx, gear.main, points);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = metal(ctx, gear.main);
  ctx.fillRect(0, 0, 96, 96);
  ctx.strokeStyle = '#ffffff18';
  ctx.lineWidth = 1.4;
  for (let i = -72; i < 96; i += (gear.style === 'carbon' ? 5 : 12)) {
    ctx.beginPath();
    ctx.moveTo(i, 2);
    ctx.lineTo(i + 80, 95);
    ctx.stroke();
  }
  ctx.strokeStyle = '#ffffff40';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(points[0][0] + 2, points[0][1] + 3);
  ctx.lineTo(points[1][0] + 1, points[1][1] + 4);
  ctx.lineTo(points[2][0] - 2, points[2][1] + 3);
  ctx.stroke();
  ctx.restore();
}

function wolfCrest(ctx: Drawing, x: number, y: number, scale: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  polygon(ctx, '#e1e2d9', [[-12,-12],[-4,-8],[4,-8],[12,-12],[10,4],[0,14],[-10,4]], '#202530');
  polygon(ctx, '#242932', [[-8,-2],[-2,1],[0,9],[2,1],[8,-2],[4,6],[0,10],[-4,6]], '#242932');
  ctx.restore();
}

const helmetOutlines: Record<string, Point[]> = {
  Industrialist: [[11,38],[10,22],[22,13],[71,13],[86,27],[85,63],[76,72],[62,84],[31,84],[12,64]],
  Toxicologist: [[10,45],[19,20],[35,8],[60,8],[79,21],[88,46],[79,68],[63,88],[31,88],[15,66]],
  Engineer: [[10,31],[25,13],[62,12],[77,21],[83,35],[74,55],[79,75],[63,79],[59,51],[13,50]],
  Scholar: [[8,38],[22,18],[61,12],[76,22],[81,37],[68,47],[40,48],[18,46]],
  Netrunner: [[9,36],[23,19],[38,12],[48,4],[76,15],[90,37],[81,66],[60,72],[35,71],[16,57]],
  Phantom: [[7,64],[11,35],[22,13],[47,7],[66,12],[80,31],[91,68],[71,81],[55,68],[38,66],[22,85]],
  Colonel: [[4,38],[15,18],[34,6],[65,7],[83,20],[91,38],[87,78],[65,88],[60,59],[35,59],[29,84],[10,80]],
  Tactician: [[7,39],[17,20],[48,12],[73,18],[81,34],[92,43],[85,52],[52,51],[37,47],[14,50]],
  Captain: [[7,32],[17,18],[34,12],[64,12],[82,21],[88,36],[74,46],[58,52],[29,49],[11,42]],
  'Storm Caller': [[8,57],[13,31],[21,12],[44,6],[65,9],[79,24],[86,46],[83,69],[80,88],[61,78],[36,78],[16,88]],
};

function factionHelmet(ctx: Drawing, gear: Gear, back: boolean) {
  const outline = helmetOutlines[gear.path];
  if (!outline) return;
  plate(ctx, gear, outline);
  if (back) {
    polygon(ctx, gear.accent, [[35,27],[60,25],[62,31],[35,35]]);
    return;
  }
  switch (gear.path) {
    case 'Industrialist':
      polygon(ctx, '#a97d3c', [[18,24],[74,23],[76,62],[62,76],[33,76],[18,60]]);
      polygon(ctx, '#332925', [[24,34],[70,32],[71,53],[60,59],[28,55]]);
      polygon(ctx, gear.accent, [[27,38],[67,37],[66,42],[29,46]]);
      break;
    case 'Toxicologist':
      polygon(ctx, '#2e3e32', [[17,36],[75,30],[79,50],[55,61],[29,58],[17,52]]);
      polygon(ctx, gear.accent, [[23,36],[68,33],[67,40],[26,47]]);
      for (const x of [30, 65]) polygon(ctx, '#829857', [[x-9,65],[x,59],[x+9,66],[x+7,80],[x-8,80]]);
      break;
    case 'Engineer':
      polygon(ctx, gear.accent, [[16,31],[67,28],[69,43],[15,47]]);
      polygon(ctx, '#d3ebcd', [[20,33],[35,33],[37,44],[19,46]]);
      polygon(ctx, '#263541', [[61,35],[74,32],[79,44],[75,60],[64,55]]);
      break;
    case 'Scholar':
      polygon(ctx, gear.accent, [[20,30],[65,27],[80,36],[67,40],[27,42]]);
      polygon(ctx, '#131c27', [[13,37],[26,37],[29,58],[16,61],[11,52]]);
      break;
    case 'Netrunner':
      polygon(ctx, '#211c37', [[17,33],[76,29],[78,42],[61,58],[32,56],[17,47]]);
      polygon(ctx, gear.accent, [[23,37],[72,33],[68,39],[53,48],[31,45]]);
      polygon(ctx, '#d1b3ee', [[68,14],[70,4],[73,6],[75,21]]);
      break;
    case 'Phantom':
      polygon(ctx, '#101725', [[18,42],[46,27],[75,40],[73,64],[50,68],[34,63],[20,70]]);
      polygon(ctx, gear.accent, [[28,45],[60,42],[66,45],[60,50],[31,52]]);
      break;
    case 'Colonel':
      polygon(ctx, '#26312d', [[17,34],[76,33],[73,52],[19,52]]);
      polygon(ctx, gear.accent, [[27,35],[66,35],[65,41],[27,42]]);
      for (const x of [17, 72]) polygon(ctx, '#697364', [[x-5,56],[x+6,53],[x+5,73],[x-4,78]]);
      break;
    case 'Tactician':
      polygon(ctx, gear.accent, [[17,35],[82,33],[92,43],[80,47],[38,43],[16,47]]);
      polygon(ctx, '#2d342b', [[43,48],[59,46],[66,51],[57,57],[44,56]]);
      break;
    case 'Captain':
      polygon(ctx, gear.accent, [[12,32],[82,28],[86,36],[75,41],[17,39]]);
      polygon(ctx, '#d1dcd3', [[43,17],[53,17],[52,28],[45,28]]);
      break;
    case 'Storm Caller':
      polygon(ctx, '#222c3d', [[19,37],[38,25],[61,25],[76,38],[74,56],[65,65],[38,64],[25,57]]);
      polygon(ctx, gear.accent, [[23,37],[40,28],[61,27],[72,35],[70,42],[47,39],[28,45]]);
      polygon(ctx, '#7896a8', [[29,59],[66,56],[73,67],[66,77],[29,77],[24,67]]);
      break;
  }
}

function armorArt(ctx: Drawing, gear: Gear, view: string) {
  const side = view === 'side';
  const back = view === 'back';
  const glow = gear.accent;
  switch (gear.slot) {
    case 'head':
      if (gear.name.includes('Wolf Headscarf')) {
        polygon(ctx, glow, [[13,38],[13,24],[28,10],[60,8],[79,22],[85,40],[74,47],[66,67],[83,89],[58,85],[47,51],[26,49]]);
        polygon(ctx, '#ffffff35', [[15,29],[30,15],[61,12],[79,24],[64,17],[36,19],[15,33]], '#ffffff12');
        polygon(ctx, '#10172565', [[17,42],[45,38],[76,43],[66,53],[51,50],[30,49]], '#17182328');
        wolfCrest(ctx, side ? 31 : back ? 55 : 49, 29, 0.62);
      } else factionHelmet(ctx, gear, back);
      break;
    case 'chest':
      plate(ctx, gear, gear.style === 'heavy'
        ? [[3,21],[25,8],[39,13],[49,23],[61,13],[76,7],[93,21],[92,46],[79,54],[77,89],[19,88],[15,54],[3,47]]
        : gear.style === 'weather' || gear.style === 'naval'
          ? [[9,27],[25,17],[33,7],[61,7],[72,17],[88,27],[80,66],[76,91],[19,91],[16,66]]
          : [[4,28],[25,10],[38,13],[48,24],[58,13],[71,10],[92,28],[82,61],[75,85],[24,85],[15,63]]);
      polygon(ctx, glow, [[16,31],[29,22],[41,27],[38,33],[24,31],[20,42]]);
      polygon(ctx, glow, [[80,31],[67,22],[55,27],[58,33],[72,31],[76,42]]);
      for (let layer = 0; layer < (gear.style === 'heavy' || gear.style === 'carbon' ? 4 : 2); layer++) {
        const y = 40 + layer * 9;
        polygon(ctx, gear.main, [[25,y],[72,y],[69,y+8],[28,y+8]]);
      }
      if (gear.style === 'carbon') wolfCrest(ctx, side ? 37 : 48, 47, 0.63);
      else if (gear.path === 'Netrunner') {
        polygon(ctx, glow, [[32,40],[41,38],[46,53],[60,52],[70,62],[64,65],[58,59],[42,60]]);
      } else if (gear.path === 'Scholar' || gear.path === 'Tactician') {
        polygon(ctx, '#232d31', [[27,35],[32,34],[62,75],[56,78]]);
        const x = gear.path === 'Scholar' ? 45 : 30;
        polygon(ctx, glow, [[x,54],[x+16,53],[x+17,67],[x,68]]);
      } else if (['tech', 'weather', 'naval'].includes(gear.style)) polygon(ctx, glow, [[44,43],[54,43],[55,53],[44,56]]);
      break;
    case 'legs':
      plate(ctx, gear, [[25,5],[70,6],[72,30],[63,87],[34,89],[22,36]]);
      polygon(ctx, '#131b25', [[28,34],[64,29],[60,69],[35,75],[26,54]]);
      polygon(ctx, glow, [[32,29],[61,26],[63,34],[30,37]]);
      break;
    case 'hands':
      plate(ctx, gear, [[24,10],[61,10],[67,26],[79,35],[76,49],[68,53],[66,81],[32,86],[23,61],[17,38]]);
      polygon(ctx, glow, [[25,30],[66,28],[65,40],[25,42]]);
      break;
    case 'feet':
      plate(ctx, gear, [[17,10],[56,10],[61,48],[80,57],[90,69],[89,83],[13,84],[11,69]]);
      polygon(ctx, '#11171d', [[12,73],[89,72],[89,86],[80,90],[20,90],[11,84]]);
      for (let y = 27; y < 59; y += 11) polygon(ctx, glow, [[27,y],[53,y],[55,y+4],[28,y+5]], '#1a1e29');
      break;
    case 'back':
      plate(ctx, gear, [[15,17],[46,7],[80,16],[86,39],[71,78],[47,89],[19,76],[9,42]]);
      polygon(ctx, glow, [[36,26],[59,26],[59,47],[48,58],[36,48]]);
      if (gear.name === 'Slab Shield') {
        polygon(ctx, '#202733', [[14,22],[77,20],[79,39],[17,41]]);
        polygon(ctx, '#b8ced7', [[26,29],[68,28],[66,34],[27,36]]);
      }
      break;
  }
}

function deviceArt(ctx: Drawing, gear: Gear) {
  const form = factionDeviceForm(gear.name);
  const accent = gear.accent;
  polygon(ctx, '#34343b', [[6,74],[43,61],[91,74],[86,86],[47,94],[10,84]]);
  if (form === 'Raft') {
    polygon(ctx, gear.main, [[3,69],[50,66],[91,76],[72,88],[27,88]]);
    polygon(ctx, accent, [[47,8],[72,62],[24,59]]);
    polygon(ctx, '#494759', [[44,16],[49,16],[49,81],[44,81]]);
  } else if (form === 'Tower' || form === 'Buoy' || form === 'Field') {
    plate(ctx, gear, [[31,77],[36,34],[44,22],[58,23],[64,36],[69,78],[48,87]]);
    polygon(ctx, accent, [[35,24],[46,11],[59,12],[67,24],[59,39],[43,39]]);
    polygon(ctx, '#e2e8d2', [[47,18],[55,18],[57,26],[50,30],[45,25]]);
    if (form === 'Buoy') polygon(ctx, gear.main, [[13,73],[37,62],[70,65],[85,73],[78,88],[26,88]]);
  } else if (form === 'Dish') {
    plate(ctx, gear, [[30,73],[40,51],[52,49],[65,73],[49,86]]);
    polygon(ctx, accent, [[12,16],[69,38],[64,51],[50,61],[35,60],[18,49],[11,31]]);
    polygon(ctx, gear.main, [[32,42],[63,17],[66,24],[39,51]]);
  } else if (form === 'Turret' || form === 'Mortar') {
    plate(ctx, gear, [[12,76],[34,63],[61,65],[80,76],[70,87],[24,87]]);
    plate(ctx, gear, [[24,54],[46,39],[66,46],[62,66],[36,72]]);
    polygon(ctx, accent, [[44,49],[form === 'Turret' ? 89 : 69,form === 'Turret' ? 30 : 10],[88,43],[54,60]]);
  } else {
    plate(ctx, gear, [[12,40],[44,23],[85,34],[84,71],[50,88],[14,75]]);
    polygon(ctx, accent, [[14,41],[43,27],[80,37],[52,55],[14,49]]);
    if (form === 'Vat') {
      polygon(ctx, '#252f31', [[22,45],[39,41],[56,44],[58,66],[42,73],[23,66]]);
      polygon(ctx, accent, [[29,49],[38,47],[46,49],[46,64],[30,61]]);
    } else {
      polygon(ctx, '#28343c', [[57,54],[76,46],[76,62],[57,73]]);
    }
  }
}

function weaponArt(ctx: Drawing, gear: Gear) {
  const accent = gear.accent;
  if (gear.kind === 'melee') {
    const spear = gear.name === 'Shock Pike';
    polygon(ctx, '#283038', [[40,39],[51,41],[54,89],[42,89]]);
    polygon(ctx, accent, spear ? [[46,6],[62,32],[54,54],[41,53],[32,32]] : [[45,10],[61,28],[54,52],[38,56],[39,28]]);
    polygon(ctx, '#cdd3c8', [[47,11],[54,31],[49,47],[44,41]]);
    polygon(ctx, gear.main, [[31,57],[64,57],[64,63],[32,64]]);
    return;
  }
  const blade = gear.name === 'Black Wolf Gunblade';
  plate(ctx, gear, [[8,38],[22,29],[52,28],[59,33],[79,32],[80,45],[59,54],[53,67],[37,64],[35,50],[11,55]]);
  polygon(ctx, '#69747a', [[47,34],[91,33],[92,41],[48,44]]);
  polygon(ctx, accent, [[15,38],[49,33],[52,38],[17,44]]);
  if (blade) {
    polygon(ctx, '#aebfc2', [[45,47],[94,45],[76,65],[44,65]]);
    polygon(ctx, '#e1e8e4', [[52,59],[83,54],[76,64],[45,65]]);
    wolfCrest(ctx, 32, 45, 0.58);
  } else if (gear.name === 'Acid Sprayer' || gear.name === 'Net Cannon') {
    polygon(ctx, accent, [[25,52],[56,52],[58,65],[49,75],[31,74],[23,66]]);
    polygon(ctx, '#ced6b5', [[32,55],[45,55],[45,70],[32,69]]);
  } else {
    polygon(ctx, gear.main, [[32,53],[49,54],[48,74],[39,85],[30,76]]);
  }
}

const canvasCache = new Map<string, HTMLCanvasElement>();
export function factionItemArt(gear: Gear, view = 'front') {
  const key = `${gear.name}/${view}`;
  const cached = canvasCache.get(key);
  if (cached) return cached;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (gear.slot) armorArt(ctx, gear, view);
  else if (gear.kind === 'deployable') deviceArt(ctx, gear);
  else if (gear.kind === 'gun' || gear.kind === 'melee') weaponArt(ctx, gear);
  else {
    plate(ctx, gear, [[26,21],[59,12],[76,31],[72,74],[39,84],[23,67]]);
    polygon(ctx, gear.accent, [[26,30],[67,23],[71,34],[29,44]]);
    polygon(ctx, '#cfd6cb', [[38,49],[58,44],[58,58],[38,64]]);
  }
  canvasCache.set(key, canvas);
  return canvas;
}

const iconCache = new Map<string, string>();
export function factionItemIcon(assetName: string) {
  const gear = gearByIcon.get(assetName);
  if (!gear) return undefined;
  const existing = iconCache.get(assetName);
  if (existing) return existing;
  const url = factionItemArt(gear)?.toDataURL();
  if (url) iconCache.set(assetName, url);
  return url;
}
