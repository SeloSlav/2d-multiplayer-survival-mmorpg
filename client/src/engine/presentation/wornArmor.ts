export const ARMOR_SLOTS = ['head', 'chest', 'legs', 'hands', 'feet', 'back'] as const;
export type ArmorSlot = typeof ARMOR_SLOTS[number];
export type WornArmor = Partial<Record<ArmorSlot, string>>;

type Equipment = Partial<Record<`${ArmorSlot}ItemInstanceId`, bigint | number | null>>;
type Inventory = { itemDefId?: bigint | number };
type Definition = { name?: string };

export function resolveWornArmor(
  equipment: Equipment | null | undefined,
  inventory: ReadonlyMap<string, Inventory> | undefined,
  definitions: ReadonlyMap<string, Definition> | undefined,
): WornArmor {
  const armor: WornArmor = {};
  for (const slot of ARMOR_SLOTS) {
    const instanceId = equipment?.[`${slot}ItemInstanceId`];
    if (instanceId == null) continue;
    const item = inventory?.get(String(instanceId));
    const name = item?.itemDefId == null ? undefined : definitions?.get(String(item.itemDefId))?.name;
    if (name) armor[slot] = name;
  }
  return armor;
}
