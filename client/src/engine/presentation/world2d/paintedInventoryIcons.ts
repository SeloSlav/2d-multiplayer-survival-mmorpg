import aliases from './art/inventory-aliases.json';

const files = import.meta.glob<string>('./art/inventory/*.webp', {
  eager: true,
  import: 'default',
  query: '?url',
});

const icons: Record<string, string> = {};
for (const [path, url] of Object.entries(files)) {
  icons[`${path.slice('./art/inventory/'.length, -'.webp'.length)}.png`] = url;
}
for (const [icon, source] of Object.entries(aliases)) {
  const url = icons[`${source}.png`];
  if (url) icons[`${icon}.png`] = url;
}

export const paintedInventoryIcons: Readonly<Record<string, string>> = icons;
