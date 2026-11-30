import { Group } from 'three/webgpu';
import { factionDeviceForm, factionGear } from '../factionAppearance';
import { factionFieldVisuals } from '../factionEffects';
import type { ModelKit } from './modelKit';

export function createFactionModel(kit: ModelKit, name: string) {
  const root = new Group();
  const palette = factionGear(name);
  if (!palette) return root;
  const main = Number.parseInt(palette.main.slice(1), 16);
  const glow = Number.parseInt(palette.accent.slice(1), 16);
  const trim = 0x222932;
  const form = factionDeviceForm(name);
  if (form === 'Raft') {
    for (const x of [-.55,.55]) kit.part(root, 'box', main, [.38,.20,1.56], [x,.12,0]);
    kit.part(root, 'box', trim, [1.32,.08,1.27], [0,.24,0]);
    kit.part(root, 'cylinder', main, [.06,1.75,.06], [0,1.02,0]);
    kit.prism(root, glow, [[-.55,.46],[.55,.46],[-.06,1.8]], -.018, .018);
  } else {
    kit.part(root, 'box', trim, [.94,.14,.86], [0,.07,0]);
    if (form === 'Turret' || form === 'Mortar' || form === 'Dish') {
      kit.part(root, 'cylinder', main, [.44,.38,.44], [0,.32,0]);
      const assembly = new Group();
      root.add(assembly);
      assembly.position.set(0,.61,0);
      if (form === 'Dish') {
        const dish = kit.vessel(assembly, main, .18, .43, .14, .025, 12);
        dish.rotation.x = .55;
        kit.part(assembly, 'cylinder', glow, [.065,.31,.065], [0,.16,.12]);
      } else {
        assembly.rotation.x = form === 'Mortar' ? -1.06 : -.19;
        kit.part(assembly, 'box', main, [.57,.29,.49], [0,0,.03]);
        kit.part(assembly, 'cylinder', glow, [.12,.66,.12], [0,.02,.4]).rotation.x = Math.PI / 2;
      }
    } else if (['Tower','Field','Buoy'].includes(form)) {
      kit.part(root, 'cylinder', main, [.32,.83,.32], [0,.53,0]);
      kit.part(root, 'box', main, [.63,.27,.54], [0,1.05,0]);
      kit.part(root, 'rock', glow, [.32,.25,.31], [0,1.27,0], true);
    } else if (form === 'Vat') {
      kit.part(root, 'cylinder', main, [.69,.65,.69], [0,.44,0]);
      kit.part(root, 'cylinder', glow, [.58,.08,.58], [0,.74,0]);
      kit.part(root, 'box', trim, [.27,.26,.12], [0,.5,.37]);
    } else {
      kit.part(root, 'box', main, [.78,.56,.63], [0,.40,0]);
      kit.part(root, 'box', glow, [.76,.055,.61], [0,.68,0]);
      kit.part(root, 'box', trim, [.34,.19,.09], [0,.47,.32]);
    }
  }
  return kit.compileShared(root, `faction-device:${name}`);
}

export function createFactionField(kit: ModelKit, kind: string) {
  const root = new Group();
  const field = factionFieldVisuals[kind];
  if (!field) return root;
  const color = Number.parseInt(field.color.slice(1), 16);
  const radius = field.radius / 48;
  const count = field.radius < 25 ? 5 : 24;
  for (let index = 0; index < count; index++) {
    const angle = 2 * Math.PI * index / count;
    const x = Math.cos(angle) * radius * 0.91;
    const z = Math.sin(angle) * radius * 0.91;
    const spark = kit.part(root, 'rock', color, [.12,.24,.12], [x,.1 + (index % 4) * .10,z], true);
    spark.rotation.y = angle;
  }
  return kit.compileShared(root, `faction-field:${kind}`);
}
