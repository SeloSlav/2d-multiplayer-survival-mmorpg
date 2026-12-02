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

const inventoryUrls = new Map<string, string>();
export function factionItemIcon(assetName: string): string | undefined {
  const cached = inventoryUrls.get(assetName);
  if (cached) return cached;
  const gear = gearByIcon.get(assetName);
  if (!gear) return undefined;
  const slug = gear.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const url = new URL(`./world2d/art/faction-inventory/${slug}.webp`, import.meta.url).href;
  inventoryUrls.set(assetName, url);
  return url;
}
