export const factionFieldVisuals: Record<string, { color: string; radius: number }> = {
  'toxic-bloom': { color: '#91d956', radius: 200 },
  'tempest-call': { color: '#83c7fa', radius: 200 },
  'flash-impact': { color: '#fff3d4', radius: 108 },
  'mortar-impact': { color: '#ffb36b', radius: 91 },
  'sentry-impact': { color: '#fac98d', radius: 17 },
  'gunblade-slash': { color: '#dce4ef', radius: 40 },
};

export function factionDeviceLight(name: string) {
  return name === 'Luminous Buoy' || name === 'Tide Beacon' || name === 'Stabilizer Field';
}
