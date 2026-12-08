import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import sharp from 'sharp';

const art = new URL('../client/src/engine/presentation/world2d/art/', import.meta.url);
const paths = JSON.parse(await readFile(new URL('../shared/faction-grid.json', import.meta.url))).paths;
const parts = JSON.parse(await readFile(new URL('faction-wardrobe-regions.json', art)));
const views = ['front', 'side', 'back'];

test('every faction outfit and village contact has directional heads, complete jackets and articulated limbs', async () => {
  const outfits = paths.map(path => path.armor);
  for (const id of ['dockmaster', 'warden', 'keeper']) {
    outfits.push(['head', 'chest', 'legs', 'hands', 'feet'].map(slot => id + ' ' + slot));
  }
  for (const [head, chest, legs, hands, feet] of outfits) {
    for (const view of views) {
      assert.ok(parts[head]?.[view], head + ' ' + view);
      assert.ok(parts[chest]?.[view], chest + ' ' + view);
    }
    assert.ok(parts[chest].sleeve, chest + ' sleeve');
    for (const name of [legs, hands, feet]) assert.ok(parts[name]?.single, name);
  }
  for (const name of ['Riot Vest', 'Fragment Armor']) {
    for (const view of [...views, 'sleeve']) assert.ok(parts[name]?.[view], name + ' ' + view);
  }
  for (const name of ['Slab Shield', 'Suppressor Rig', 'Chameleon Harness', 'Backdoor Cloak']) {
    for (const view of views) assert.ok(parts[name]?.[view], name + ' ' + view);
  }
  assert.ok(parts['Grav Boots']?.single);
  const sheets = new Map();
  for (const [name, { atlas, ...regions }] of Object.entries(parts)) {
    if (!sheets.has(atlas)) {
      const file = await readFile(new URL('faction-wardrobe/' + atlas + '.webp', art));
      sheets.set(atlas, await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
    }
    const { data, info } = sheets.get(atlas);
    for (const [view, [x, y, w, h]] of Object.entries(regions)) {
      const label = name + ' ' + view;
      assert.ok(w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= info.width && y + h <= info.height, label);
      let opaque = 0;
      for (let row = y; row < y + h; row++) {
        for (let col = x; col < x + w; col++) {
          if (data[(row * info.width + col) * 4 + 3] > 128) opaque++;
        }
      }
      assert.ok(opaque > w * h * 0.1, label + ' has no usable painted cutout');
    }
  }
});

test('every faction item has a square inventory painting with transparency', async () => {
  const names = new Set(['Hive Protein Ration', ...paths.flatMap(path =>
    [...path.armor, ...path.nodes.flatMap(node => node.items)])]);
  await Promise.all([...names].map(async name => {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const image = sharp(await readFile(new URL('faction-inventory/' + slug + '.webp', art)));
    const { width, height, hasAlpha } = await image.metadata();
    assert.ok(hasAlpha && width === height && width >= 96, name);
  }));
});

test('worn hats preserve Babushka’s facial features with clear Archive lenses and an opaque Hive Venom mask', async () => {
  const wardrobe = JSON.parse(await readFile(new URL('wardrobe-regions.json', art)));
  const motion = JSON.parse(await readFile(new URL('babushka-motion-regions.json', art)));
  // Eyes, nose, mouth and cheeks in the original head painting.
  const landmarks = {
    front: [[.39, .40], [.69, .40], [.53, .53], [.535, .64], [.68, .56], [.34, .57]],
    side: [[.71, .395], [.91, .38], [.91, .52], [.862, .62], [.70, .57], [.63, .53]],
  };
  // The bridge and both lens rims in the same head coordinates as the pupils.
  const archiveFrames = {
    front: [[.54, .395], [.30, .42], [.79, .42]],
    side: [[.85, .36], [.64, .42], [.96, .42]],
  };
  const headgear = [...paths.map(path => path.armor[0]), 'dockmaster head', 'keeper head', 'warden head',
    ...Object.keys(wardrobe).filter(name => motion[name]?.crown)];
  const sheets = new Map();
  for (const name of headgear) {
    assert.ok(motion[name]?.crown, name + ' needs a roll crown');
    for (const [view, points] of Object.entries(landmarks)) {
      const standard = wardrobe[name]?.[view];
      const sheet = standard ? 'wardrobe/' + standard.atlas : 'faction-wardrobe/' + parts[name].atlas;
      if (!sheets.has(sheet)) {
        const file = await readFile(new URL(sheet + '.webp', art));
        sheets.set(sheet, await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
      }
      const { data, info } = sheets.get(sheet);
      const [x, y, w, h] = standard?.source ?? parts[name][view];
      const [left, top, width, height] = standard?.placement ?? [-21, -42, 42, 54];
      function alphaAt(u, v) {
        const col = Math.floor((-15 + u * 30 - left) * w / width);
        const row = Math.floor((-33 + v * 38 - top) * h / height);
        const inside = col >= 0 && col < w && row >= 0 && row < h;
        return inside ? data[((y + row) * info.width + x + col) * 4 + 3] : 0;
      }
      if (name === 'University Archive Field Cap') {
        for (const [u, v] of archiveFrames[view]) {
          assert.ok(alphaAt(u, v) > 100, `missing Archive glasses frame in ${view} at ${u}, ${v}`);
        }
      }
      for (const [u, v] of points) {
        const alpha = alphaAt(u, v);
        if (name === 'Hive Venom Helm') {
          assert.ok(alpha > 230, `gas mask ${view} leaves the face exposed at ${u}, ${v}`);
        } else {
          assert.ok(alpha < 24, `${name} ${view} paints over the face at ${u}, ${v}`);
        }
      }
    }
  }
});

test('both Archive glasses rims peek out below the brim in overhead rolls', async () => {
  const motion = JSON.parse(await readFile(new URL('babushka-motion-regions.json', art)));
  const [left, top, width, height] = motion['University Archive Field Cap'].crown;
  const file = await readFile(new URL('babushka-motion.webp', art));
  const edge = await sharp(file).extract({ left, top: top + height - 1, width, height: 1 })
    .extractChannel('alpha').raw().toBuffer();
  assert.ok(edge[Math.floor(width * .36)] > 100, 'missing left rim');
  assert.ok(edge[Math.floor(width * .64)] > 100, 'missing right rim');
  assert.ok(edge[Math.floor(width * .50)] < 24, 'expected space between the rims');
});
