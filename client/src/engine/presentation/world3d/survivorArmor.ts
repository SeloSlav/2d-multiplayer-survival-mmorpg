import { Group } from 'three/webgpu';
import { ModelKit } from './modelKit';
import type { SurvivorClothing } from './survivorAppearance';
import { ARMOR_SLOTS, type ArmorSlot, type WornArmor } from '../wornArmor';
import { factionArmorForSlot, factionGear } from '../factionAppearance';

export { ARMOR_SLOTS, resolveWornArmor, type ArmorSlot, type WornArmor } from '../wornArmor';

/** The current wearable definitions, also used by the animation preview. */
export const ARMOR_CATALOG: Record<ArmorSlot, readonly string[]> = {
  head: ['Cloth Hood', 'Bone Helmet', 'Wooden Helmet', 'Leather Helmet', 'Scale Helmet', 'Fox Fur Hood', 'Wolf Fur Hood', 'Headlamp', "Reed Diver's Helm"],
  chest: ['Cloth Shirt', 'Bone Chestplate', 'Wooden Chestplate', 'Leather Chestplate', 'Scale Chestplate', 'Fox Fur Coat', 'Wolf Fur Coat'],
  legs: ['Cloth Pants', 'Bone Leggings', 'Wooden Leggings', 'Leather Leggings', 'Scale Leggings', 'Fox Fur Leggings', 'Wolf Fur Leggings'],
  hands: ['Cloth Gloves', 'Bone Gauntlets', 'Wooden Gauntlets', 'Leather Gauntlets', 'Scale Gauntlets', 'Fox Fur Gloves', 'Wolf Fur Gloves'],
  feet: ['Cloth Boots', 'Bone Boots', 'Wooden Boots', 'Leather Boots', 'Scale Boots', 'Fox Fur Boots', 'Wolf Fur Boots', 'Reed Flippers', 'Shark Fin Flippers', "Babushka's Boots of Speed"],
  back: ['Cloth Cape', 'Leather Cape', 'Kayux Amulet', 'Sabaakax Totem', "Qax'aadax Totem", 'Tugix Totem', 'Tunux Charm', 'Qilax Totem', 'Tanuux Totem', 'Ulax Charm', 'Angunax Totem', 'Alax Totem', 'Tayngax Totem', 'Qaangax Totem'],
};
for (const slot of ARMOR_SLOTS) ARMOR_CATALOG[slot] = [...ARMOR_CATALOG[slot], ...factionArmorForSlot(slot)];

type Palette = { main: number; trim: number; accent: number; style: 'cloth' | 'leather' | 'bone' | 'wood' | 'scale' | 'fur' | 'special' };
function palette(name: string): Palette {
  const faction = factionGear(name);
  if (faction) return {
    main: Number.parseInt(faction.main.slice(1), 16),
    trim: 0x141820,
    accent: Number.parseInt(faction.accent.slice(1), 16),
    style: faction.style === 'field' || faction.style === 'stealth' ? 'cloth' : 'special',
  };
  if (name.startsWith('Fox Fur')) return { main: 0xa9572e, trim: 0xe1bf8b, accent: 0x633a29, style: 'fur' };
  if (name.startsWith('Wolf Fur')) return { main: 0x68665d, trim: 0xc4c0ad, accent: 0x3e403e, style: 'fur' };
  if (name.startsWith('Bone')) return { main: 0xd8c9a0, trim: 0x786047, accent: 0xf1e2bc, style: 'bone' };
  if (name.startsWith('Wooden')) return { main: 0x815b35, trim: 0x4d3828, accent: 0xba9360, style: 'wood' };
  if (name.startsWith('Scale')) return { main: 0x536751, trim: 0x344438, accent: 0x9aac77, style: 'scale' };
  if (name.startsWith('Leather') || name.startsWith("Babushka's")) return { main: 0x80563b, trim: 0x48392e, accent: 0xc29667, style: 'leather' };
  if (name.startsWith('Cloth')) return { main: 0xa69a7e, trim: 0x665d51, accent: 0xd5c9a9, style: 'cloth' };
  return { main: 0x8d7954, trim: 0x473f32, accent: 0xd2c196, style: 'special' };
}

/** Armor lives under anatomical joints, so equipment follows every existing pose. */
export class SurvivorArmor {
  private readonly anchors: Record<ArmorSlot, Group[]>;
  private readonly current: WornArmor = {};
  private readonly cache = new Map<string, Group[]>();
  constructor(private readonly kit: ModelKit, parts: { head: Group; torso: Group; arms: Group[]; hands: Group[]; legs: Group[]; knees: Group[] }, private readonly skirt: Group, private readonly clothing: SurvivorClothing) {
    this.anchors = { head: [parts.head], chest: [parts.torso, ...parts.arms], legs: [...parts.legs, ...parts.knees], hands: parts.hands, feet: parts.knees, back: [parts.torso] };
  }

  update(worn: WornArmor = {}): void {
    for (const slot of ARMOR_SLOTS) {
      const name = worn[slot] ?? '';
      if ((this.current[slot] ?? '') === name) continue;
      const previous = this.cache.get(`${slot}:${this.current[slot] ?? ''}`);
      previous?.forEach(group => group.removeFromParent());
      this.current[slot] = name;
      if (!name) continue;
      const key = `${slot}:${name}`;
      let pieces = this.cache.get(key);
      if (!pieces) { pieces = this.create(slot, name); this.cache.set(key, pieces); }
      pieces.forEach((group, index) => this.anchors[slot][index].add(group));
    }
    this.skirt.visible = !worn.legs;
    // The headlamp is an accessory over the kerchief. Full helmets/hoods
    // replace it; chest and back gear take precedence over loose cloth/bags.
    this.clothing.headwear.visible = !worn.head || worn.head === 'Headlamp';
    this.clothing.scarfTie.visible = this.clothing.headwear.visible && !worn.chest;
    this.clothing.face.visible = worn.head !== "Reed Diver's Helm";
    this.clothing.collar.visible = this.clothing.headwear.visible && !worn.chest;
    this.clothing.apron.visible = !worn.chest;
    this.clothing.satchel.visible = !worn.back;
    this.clothing.vest.visible = !worn.chest;
    this.clothing.belt.visible = !worn.chest;
    this.clothing.boots.forEach(boot => { boot.visible = !worn.feet; });
    this.clothing.hands.forEach(hand => { hand.visible = !worn.hands; });
  }

  private create(slot: ArmorSlot, name: string): Group[] {
    const p = palette(name), groups = this.anchors[slot].map(() => new Group());
    const gear = factionGear(name);
    groups.forEach((group, index) => { group.name = `armor-${slot}-${index}`; group.userData.armorName = name; });
    const part = this.kit.part.bind(this.kit);
    const plate = (g: Group, size: [number, number, number], pos: [number, number, number]) => {
      part(g, p.style === 'fur' ? 'rock' : 'box', p.main, size, pos);
    };
    if (slot === 'head') {
      const g = groups[0];
      if (name.includes('Wolf Headscarf')) {
        part(g, 'rock', p.accent, [.64,.33,.6], [0,.34,-.03]);
        part(g, 'box', p.accent, [.56,.071,.11], [0,.28,.242]);
        part(g, 'rock', p.accent, [.14,.18,.13], [.20,.17,-.22]);
        const tail = part(g, 'box', p.accent, [.085,.29,.052], [.21,.04,-.24]);
        tail.rotation.z = .26;
        const crest: [number, number][] = [[-.068,.345],[-.036,.333],[.036,.333],[.068,.345],[.059,.282],[0,.252],[-.059,.282]];
        this.kit.prism(g, 0xd8dee2, [...crest].reverse(), .274, .281);
        for (const x of [-.023,.023]) part(g, 'box', 0x232633, [.017,.012,.008], [x,.298,.283]);
      } else if (gear && gear.path === 'Captain') {
        part(g, 'rock', p.main, [.61,.22,.59], [0,.376,-.01]);
        part(g, 'box', p.accent, [.56,.045,.08], [0,.305,.25]);
        part(g, 'box', p.accent, [.06,.09,.024], [0,.370,.264]);
      } else if (gear && ['Scholar','Tactician'].includes(gear.path)) {
        part(g, 'rock', p.main, [.60,.21,.56], [0,.37,0]);
        part(g, 'box', p.accent, [.53,.035,gear.path === 'Tactician' ? .26 : .16], [0,.305,.236]);
        if (gear.path === 'Scholar') {
          part(g, 'box', p.trim, [.13,.16,.13], [.24,.252,-.015]);
          part(g, 'cylinder', p.trim, [.035,.125,.035], [.24,.265,.073]).rotation.x = Math.PI / 2;
        }
      } else if (gear && gear.style === 'hazmat') {
        part(g, 'rock', p.main, [.63,.51,.61], [0,.25,-.025]);
        part(g, 'box', p.accent, [.43,.155,.08], [0,.218,.268]);
        part(g, 'box', 0x232d32, [.35,.106,.1], [0,.224,.299]);
        for (const x of [-.13,.13]) part(g, 'cylinder', p.trim, [.11,.09,.11], [x,.09,.3]).rotation.x = Math.PI / 2;
      } else if (gear && gear.path === 'Industrialist') {
        part(g, 'rock', p.main, [.64,.49,.59], [0,.26,-.04]);
        part(g, 'box', p.main, [.53,.32,.13], [0,.207,.25]);
        part(g, 'box', p.trim, [.42,.105,.05], [0,.257,.325]);
        part(g, 'box', p.accent, [.32,.032,.016], [0,.261,.356]);
      } else if (gear && gear.path === 'Netrunner') {
        part(g, 'rock', p.main, [.56,.44,.60], [0,.275,-.03]);
        part(g, 'box', p.trim, [.49,.134,.08], [0,.236,.25]);
        part(g, 'box', p.accent, [.39,.032,.028], [0,.259,.303], true);
        part(g, 'cylinder', p.trim, [.035,.28,.035], [.23,.43,-.10]).rotation.z = -.18;
      } else if (gear && gear.path === 'Engineer') {
        part(g, 'rock', p.main, [.65,.28,.56], [0,.366,0]);
        part(g, 'box', p.trim, [.50,.05,.18], [0,.295,.25]);
        part(g, 'box', p.accent, [.15,.107,.095], [-.17,.292,.293], true);
        part(g, 'box', p.trim, [.112,.20,.14], [.26,.222,0]);
      } else if (gear && ['Phantom','Storm Caller'].includes(gear.path)) {
        part(g, 'rock', p.main, [.66,.45,.64], [0,.31,-.02]);
        for (const x of [-.223,.223]) part(g, 'rock', p.main, [.19,.33,.41], [x,.162,0]);
        part(g, 'box', p.accent, [.40,.04,.074], [0,.264,.255]);
        if (gear.path === 'Storm Caller') part(g, 'rock', p.trim, [.42,.16,.11], [0,.091,.263]);
      } else if (gear && gear.path === 'Colonel') {
        part(g, 'rock', p.main, [.65,.37,.60], [0,.33,-.04]);
        part(g, 'box', p.trim, [.49,.10,.08], [0,.255,.273]);
        for (const x of [-.24,.24]) part(g, 'box', p.main, [.115,.23,.22], [x,.14,.12]);
      } else if (name === 'Headlamp') {
        part(g, 'box', p.trim, [.5,.07,.48], [0,.22,0]);
        part(g, 'cylinder', 0xbca468, [.18,.11,.18], [0,.24,.26]).rotation.x = Math.PI / 2;
        part(g, 'rock', 0xe6b961, [.11,.11,.06], [0,.24,.33]);
      } else if (name === "Reed Diver's Helm") {
        part(g, 'rock', p.main, [.57,.56,.53], [0,.14,-.04]);
        part(g, 'box', 0x557b77, [.32,.15,.07], [0,.14,.24]);
        part(g, 'cylinder', p.accent, [.07,.47,.07], [.21,.46,-.04]);
      } else {
        if (p.style === 'wood') plate(g, [.55,.22,.53], [0,.33,-.02]);
        else part(g, 'rock', p.main, [.68,.37,.65], [0,.31,-.02]);
        plate(g, [.52,.35,.21], [0,.10,-.19]);
        for (const sign of [-1, 1]) plate(g, [.09,.30,.36], [sign*.245,.12,-.03]);
        part(g, 'box', p.trim, [.55,.045,.08], [0,.265,.235]);
        if (p.style === 'fur') for (const sign of [-1,1]) part(g, 'rock', p.trim, [.13,.35,.16], [sign*.22,.11,.18]);
        if (p.style === 'bone') part(g, 'box', p.accent, [.075,.07,.39], [0,.47,-.02]);
      }
    } else if (slot === 'chest') {
      const g = groups[0];
      plate(g, [.69,.58,.45], [0,1.04,0]);
      part(g, 'box', p.trim, [.60,.07,.48], [0,.84,0]);
      if (gear) {
        const armored = ['tech','carbon','industrial','heavy','hazmat'].includes(gear.style);
        for (const x of [-.23,.23]) {
          part(g, 'box', p.accent, [.17,.048,.045], [x,1.235,.251]);
          part(g, 'box', p.trim, [.16,.17,.075], [x,.925,.256]);
        }
        if (armored) {
          for (let layer = 0; layer < 4; layer++) {
            part(g, 'box', layer % 2 ? p.trim : p.main, [.43,.064,.053], [0,.86 + layer * .083,.259]);
          }
        } else {
          part(g, 'box', p.accent, [.04,.39,.033], [0,1.017,.25]);
        }
      } else if (p.style === 'bone' || p.style === 'wood' || p.style === 'scale') {
        for (let i=0;i<3;i++) part(g, 'box', i===1?p.accent:p.main, [.53,.11,.045], [0,.92+i*.13,.245]);
      } else part(g, 'box', p.accent, [.07,.47,.045], [0,1.04,.24]);
      for (let i=1;i<groups.length;i++) {
        plate(groups[i], [.27,.29,.28], [0,-.13,0]);
        if (p.style === 'fur') part(groups[i], 'rock', p.trim, [.29,.08,.29], [0,-.24,0]);
      }
    } else if (slot === 'legs') {
      for (let i=0;i<groups.length;i++) {
        plate(groups[i], i<2?[.24,.37,.25]:[.24,.25,.25], [0,i<2?-.18:-.11,0]);
        part(groups[i], 'box', p.trim, [.25,.045,.26], [0,i<2?-.29:-.17,.01]);
      }
    } else if (slot === 'hands') {
      for (const g of groups) {
        plate(g, [.16,.18,.16], [0,0,-.015]);
        part(g, 'box', p.trim, [.15,.04,.17], [0,.055,0]);
      }
    } else if (slot === 'feet') {
      for (const g of groups) {
        const flipper = name.includes('Flippers');
        plate(g, [.26,.20,flipper ? .62 : .39], [0,-.25,flipper ? .17 : .06]);
        part(g, 'box', p.trim, [.26,.05,flipper ? .62 : .39], [0,-.34,flipper ? .17 : .06]);
        if (gear) {
          part(g, 'box', p.main, [.25,.19,.24], [0,-.12,-.025]);
          for (const y of [-.15,-.20,-.25]) part(g, 'box', p.accent, [.13,.014,.028], [0,y,.131]);
          for (const z of [-.10,.01,.12,.23]) part(g, 'box', p.trim, [.255,.025,.038], [0,-.37,z]);
        }
      }
    } else {
      const g=groups[0];
      if (name.includes('Totem') || name.includes('Amulet') || name.includes('Charm')) {
        part(g, 'box', p.trim, [.10,.48,.05], [0,1.08,-.24]);
        part(g, 'rock', 0xe0d5b6, [.27,.27,.14], [0,.98,-.30]);
        for (const x of [-.06,.06]) part(g, 'box', 0x413a31, [.045,.045,.025], [x,1.02,-.38]);
      } else {
        plate(g, [.56,.63,.09], [0,.99,-.27]);
        part(g, 'box', p.trim, [.57,.08,.11], [0,1.25,-.27]);
      }
    }
    return groups.map((group, index) => {
      const compiled = this.kit.compileShared(group, `armor:${slot}:${name}:${index}`);
      compiled.name = group.name; compiled.userData.armorName = name;
      if (slot === 'head' && name === 'Headlamp') {
        // Keep the flame separate from the compiled armor so toggling it never
        // changes shared material state or leaves an always-on glow.
        const flame = new Group(); flame.name = 'headlamp-flame'; flame.position.set(0,.25,.36); flame.visible = false;
        part(flame, 'cone', 0xffbb60, [.075,.15,.075], [0,.035,0], true);
        part(flame, 'cone', 0xffe0a0, [.038,.085,.04], [0,.025,.015], true);
        compiled.add(flame);
      }
      return compiled;
    });
  }
}
