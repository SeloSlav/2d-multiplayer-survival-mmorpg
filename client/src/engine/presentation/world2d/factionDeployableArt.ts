import factionGrid from '../../../../../shared/faction-grid.json';

const files = import.meta.glob<string>('./art/faction-deployables/*.webp', {
  eager: true, import: 'default', query: '?url',
});

const sources = new Map<string, string>();
const images = new Map<string, HTMLImageElement>();
for (const path of factionGrid.paths) {
  for (const node of path.nodes) {
    if (node.kind === 'deployable') {
      const source = files[`./art/faction-deployables/${node.id}.webp`];
      if (source) sources.set(node.items[0], source);
    }
  }
}

export function factionDeployableUrl(name: string) {
  return sources.get(name);
}

function loadImage(url: string) {
  let image = images.get(url);
  if (!image) {
    image = new Image();
    image.src = url;
    images.set(url, image);
  }
  return image;
}

export function preloadFactionDeployables() {
  return Promise.all(Array.from(sources.values(), url => loadImage(url).decode()));
}

export function factionDeployableArt(name: string): HTMLImageElement | null {
  const url = factionDeployableUrl(name);
  if (!url) return null;
  const image = loadImage(url);
  return image.complete && image.naturalWidth > 0 ? image : null;
}

// Longest painted edge in world pixels. A handheld field kit, tower and raft
// have different footprints even though the inventory frames them alike.
const span: Record<string, number> = {
  'Field Interrogator': 57, 'Spore Grain Vat': 73, 'Slime Furnace': 92, 'Mealworm Factory': 80,
  'Auto-Turret': 82, 'Scanner Drone': 67, 'Repair Swarm': 64, 'Stabilizer Field': 86,
  'Logic Furnace': 97, 'Bioprinter Table': 97, 'GeneForge Vat': 100, 'Jammer Tower': 122,
  'Ghost Uplink': 88, 'Mortar Nest': 89, 'Military Ammo Press': 88, 'Supply Cache': 75,
  'Tide Beacon': 104, 'Storm Sail Raft': 132, 'Luminous Buoy': 74, 'Saltwater Desal': 92,
  'Weathercock Tower': 127, 'Tide Gauge': 86,
};

export function factionDeployableBounds(name: string, image: HTMLImageElement, x: number, y: number) {
  const scale = (span[name] ?? 76) / Math.max(image.naturalWidth, image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  const clearance = name === 'Scanner Drone' ? 8 : 0;
  return { x: x - width / 2, y: y + 4 - height - clearance, width, height };
}
