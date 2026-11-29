const sprites = import.meta.glob<string>(['./art/scenery/*.webp', './art/structures/*.webp', './art/landmarks/*.webp'], {
    eager: true,
    query: '?url',
    import: 'default',
});

export function getPaintedScenerySource(name: string): string | undefined {
    const stem = name.endsWith('.png') ? name.slice(0, -4) : name;
    return sprites[`./art/scenery/${stem}.webp`]
        ?? sprites[`./art/structures/${stem}.webp`]
        ?? sprites[`./art/landmarks/${stem}.webp`];
}
