use super::builders::ItemBuilder;
use crate::faction_grid::GRID;
use crate::items::{CostIngredient, ItemCategory, ItemDefinition};
use crate::models::{AmmoType, ArmorResistances, DamageType, EquipmentSlotType};
use crate::ranged_weapon_stats::RangedWeaponStats;

fn cost(ingredients: &[(&str, u32)]) -> Vec<CostIngredient> {
    ingredients
        .iter()
        .map(|(name, quantity)| CostIngredient {
            item_name: (*name).into(),
            quantity: *quantity,
        })
        .collect()
}

fn resistances(melee: f32, projectile: f32, fire: f32, cold: f32) -> ArmorResistances {
    ArmorResistances {
        melee_resistance: melee,
        projectile_resistance: projectile,
        fire_resistance: fire,
        blunt_resistance: melee,
        slash_resistance: melee,
        pierce_resistance: melee,
        cold_resistance: cold,
    }
}

pub fn definitions() -> Vec<ItemDefinition> {
    use EquipmentSlotType::{Back, Chest, Feet, Hands, Head, Legs};
    use ItemCategory::{Armor, Consumable, Placeable, RangedWeapon, Tool, Weapon};
    let mut items = Vec::new();
    for path in &GRID.paths {
        let (melee, projectile, fire, cold, speed, warmth) = match path.style.as_str() {
            "carbon" => (0.055, 0.075, 0.025, 0.025, 0.012, 0.22),
            "industrial" => (0.060, 0.055, 0.100, 0.020, 0.000, 0.23),
            "hazmat" => (0.040, 0.055, 0.100, 0.030, 0.006, 0.21),
            "tech" => (0.050, 0.080, 0.050, 0.030, 0.004, 0.24),
            "field" => (0.035, 0.055, 0.040, 0.050, 0.016, 0.28),
            "stealth" => (0.035, 0.055, 0.025, 0.025, 0.020, 0.22),
            "heavy" => (0.075, 0.108, 0.045, 0.040, -0.015, 0.27),
            "naval" => (0.048, 0.060, 0.025, 0.093, 0.006, 0.46),
            _ => (0.046, 0.060, 0.030, 0.120, 0.002, 0.52),
        };
        for (index, (name, slot)) in path
            .armor
            .iter()
            .zip([Head, Chest, Legs, Hands, Feet])
            .enumerate()
        {
            let weight = [0.85, 1.4, 1.1, 0.65, 0.8][index];
            let (metal, cloth) = [(26, 10), (100, 24), (65, 16), (18, 8), (32, 12)][index];
            let description = match name.as_str() {
                "Red Silk Wolf Headscarf" => {
                    "Red silk with a silver wolf crest. Worn by Black Wolves Berserkers."
                }
                "Blue Silk Wolf Headscarf" => {
                    "Deep blue silk with a silver wolf crest. Worn by Black Wolves Assassins."
                }
                _ => match path.style.as_str() {
                    "carbon" => {
                        "Woven black carbon fiber with silk insignia and low-profile hardware."
                    }
                    "industrial" => "Heat-resistant Hive foundry workwear.",
                    "hazmat" => "Sealed Hive field gear for work around volatile reagents.",
                    "tech" => "Reinforced field hardware with integrated instruments.",
                    "field" => "Lightweight field clothing with utility webbing.",
                    "stealth" => "Matte, quiet clothing with padded joints.",
                    "heavy" => "Layered fragmentation plating over military webbing.",
                    "naval" => "Quick-drying deck gear with hardware that grips in water.",
                    _ => "Insulated and sealed against bitter sea winds.",
                },
            };
            let mut item = ItemBuilder::new(name, description, Armor)
                .icon(&format!("faction-{}-{index}.png", path.nodes[0].id))
                .equippable(Some(slot))
                .armor_resistances(resistances(
                    melee * weight,
                    projectile * weight,
                    fire * weight,
                    cold * weight,
                ))
                .warmth_bonus(warmth * weight)
                .movement_speed_modifier(speed * weight)
                .crafting_cost(cost(&[
                    ("Metal Fragments", metal),
                    ("Cloth", cloth),
                    ("Animal Leather", 4 + index as u32),
                ]))
                .crafting_output(1, 18);
            if index == 4 && path.style == "stealth" {
                item = item.silences_movement(true);
            }
            if index == 4 && (path.style == "naval" || path.style == "weather") {
                item = item.water_speed_bonus(0.30);
            }
            items.push(item.build());
        }

        for node in &path.nodes {
            let Some(name) = node.items.first().filter(|name| !path.armor.contains(name)) else {
                continue;
            };
            let icon = format!("faction-{}.png", node.id);
            let builder = match node.id.as_str() {
                "riot-vest" => ItemBuilder::new(name, &node.description, Armor)
                    .equippable(Some(Chest))
                    .armor_resistances(resistances(0.09, 0.16, 0.03, 0.03))
                    .movement_speed_modifier(0.04),
                "slab-shield" => ItemBuilder::new(name, &node.description, Armor)
                    .equippable(Some(Back))
                    .armor_resistances(resistances(0.05, 0.23, 0.02, 0.0))
                    .movement_speed_modifier(-0.15),
                "suppressor-rig" => ItemBuilder::new(name, &node.description, Armor)
                    .equippable(Some(Back))
                    .silences_movement(true),
                "grav-boots" => ItemBuilder::new(name, &node.description, Armor)
                    .equippable(Some(Feet))
                    .armor_resistances(resistances(0.04, 0.05, 0.02, 0.02)),
                "chameleon-harness" => ItemBuilder::new(name, &node.description, Armor)
                    .equippable(Some(Back))
                    .reduces_animal_detection(0.35)
                    .silences_movement(true),
                "backdoor-cloak" => ItemBuilder::new(name, &node.description, Armor)
                    .equippable(Some(Back))
                    .reduces_animal_detection(0.18)
                    .warmth_bonus(0.35),
                "fragment-armor" => ItemBuilder::new(name, &node.description, Armor)
                    .equippable(Some(Chest))
                    .armor_resistances(resistances(0.21, 0.18, 0.13, 0.04))
                    .movement_speed_modifier(-0.09),
                "shock-pike" => ItemBuilder::new(name, &node.description, Weapon)
                    .weapon(36, 44, 0.75)
                    .damage_type(DamageType::Pierce)
                    .attack_arc_degrees(48.0),
                "venom-knife" => ItemBuilder::new(name, &node.description, Weapon)
                    .weapon(21, 26, 0.42)
                    .damage_type(DamageType::Slash),
                "flash-hammer" => ItemBuilder::new(name, &node.description, RangedWeapon)
                    .weapon(17, 20, 0.0)
                    .equippable(None)
                    .damage_type(DamageType::Projectile),
                "acid-sprayer" => ItemBuilder::new(name, &node.description, RangedWeapon)
                    .weapon(22, 27, 0.0)
                    .equippable(None)
                    .damage_type(DamageType::Projectile),
                "battalion-smg" => ItemBuilder::new(name, &node.description, RangedWeapon)
                    .weapon(24, 28, 0.0)
                    .equippable(None)
                    .damage_type(DamageType::Projectile),
                "net-cannon" => ItemBuilder::new(name, &node.description, RangedWeapon)
                    .weapon(12, 16, 0.0)
                    .equippable(None)
                    .damage_type(DamageType::Projectile),
                "field-ration-kit" => ItemBuilder::new(name, &node.description, Consumable)
                    .icon(&icon)
                    .stackable(10)
                    .consumable(7.0, 42.0, 22.0)
                    .preserved()
                    .crafting_cost(cost(&[("Cooked Wolf Meat", 1), ("Plant Fiber", 16)]))
                    .crafting_output(2, 10),
                _ if node.kind == "deployable" => {
                    ItemBuilder::new(name, &node.description, Placeable)
                }
                _ if node.kind == "tool" => ItemBuilder::new(name, &node.description, Tool),
                _ => continue,
            };
            let builder = builder.icon(&icon);
            items.push(if node.id == "field-ration-kit" {
                builder.build()
            } else {
                let metal = 90 + (node.cost / 80) as u32;
                let ingredients = match node.kind.as_str() {
                    "armor" => vec![
                        ("Metal Fragments", metal),
                        ("Cloth", 25),
                        ("Animal Leather", 12),
                    ],
                    "deployable" => vec![("Metal Fragments", metal), ("Wood", 250), ("Rope", 3)],
                    _ => vec![("Metal Fragments", metal), ("Cloth", 10), ("Wood", 55)],
                };
                builder
                    .crafting_cost(cost(&ingredients))
                    .crafting_output(1, 25)
                    .build()
            });
        }
    }

    items.push(ItemBuilder::new("Black Wolf Gunblade", "Black carbon-fiber firearm with a silver blade. Fire 9x18mm rounds or use the blade with the alternate attack.", RangedWeapon)
        .icon("faction-gunblade.png").weapon(38, 45, 0.65).equippable(None)
        .damage_type(DamageType::Projectile).attack_arc_degrees(88.0)
        .crafting_cost(cost(&[("Metal Fragments", 230), ("Animal Leather", 18), ("Cloth", 22)]))
        .crafting_output(1, 32).build());
    items.push(
        ItemBuilder::new(
            "Hive Protein Ration",
            "Shelf-stable protein manufactured in faction processing stations.",
            Consumable,
        )
        .icon("faction-protein.png")
        .stackable(10)
        .consumable(3.0, 32.0, 8.0)
        .preserved()
        .build(),
    );
    for (name, icon, description, damage, ingredients) in [
        (
            "Flash Round",
            "flash",
            "Flash Hammer ammunition. Disorients survivors at impact.",
            0,
            &[("Metal Fragments", 10), ("Charcoal", 4)][..],
        ),
        (
            "Acid Capsule",
            "acid",
            "Sealed ammunition for the Hive Acid Sprayer.",
            0,
            &[("Metal Fragments", 6), ("Sulfur", 4)][..],
        ),
        (
            "Reef Net",
            "net",
            "Weighted Net Cannon ammunition for coastal fishing and entangling.",
            0,
            &[("Plant Fiber", 20), ("Rope", 1)][..],
        ),
        (
            "Mortar Shell",
            "mortar",
            "Field ammunition used at a Battalion Mortar Nest.",
            0,
            &[("Metal Fragments", 24), ("Gunpowder", 12)][..],
        ),
        (
            "Battalion Match Round",
            "match",
            "Precision ammunition produced at the Military Ammo Press.",
            7,
            &[][..],
        ),
    ] {
        let mut ammo = ItemBuilder::new(name, description, ItemCategory::Ammunition)
            .icon(&format!("faction-round-{icon}.png"))
            .stackable(128)
            .ammo_type(AmmoType::Bullet)
            .pvp_damage(damage, damage);
        if !ingredients.is_empty() {
            ammo = ammo
                .crafting_cost(cost(ingredients))
                .crafting_output(if icon == "mortar" { 1 } else { 6 }, 8);
        }
        items.push(ammo.build());
    }
    items
}

pub fn ranged_stats() -> Vec<RangedWeaponStats> {
    [
        (
            "Black Wolf Gunblade",
            640.0,
            2400.0,
            0.91,
            0.55,
            6,
            false,
            1.4,
        ),
        ("Flash Hammer", 525.0, 850.0, 0.96, 0.9, 1, false, 1.6),
        ("Acid Sprayer", 370.0, 700.0, 0.83, 0.24, 8, true, 1.3),
        ("Battalion SMG", 775.0, 3000.0, 0.84, 0.105, 24, true, 1.38),
        ("Net Cannon", 525.0, 725.0, 0.95, 0.55, 2, false, 1.2),
    ]
    .into_iter()
    .map(
        |(
            name,
            weapon_range,
            projectile_speed,
            accuracy,
            reload_time_secs,
            magazine_capacity,
            is_automatic,
            magazine_reload_time_secs,
        )| {
            RangedWeaponStats {
                item_name: name.into(),
                weapon_range,
                projectile_speed,
                accuracy,
                reload_time_secs,
                magazine_capacity,
                is_automatic,
                magazine_reload_time_secs,
            }
        },
    )
    .collect()
}
