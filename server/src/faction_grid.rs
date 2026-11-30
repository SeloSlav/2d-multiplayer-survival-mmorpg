use serde::Deserialize;
use spacetimedb::{Identity, ReducerContext, Table};
use std::sync::LazyLock;

use crate::items::{item_definition, ItemDefinition};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FactionGrid {
    pub faction_investment: u64,
    pub faction_reset: u64,
    pub paths: Vec<FactionPath>,
}

#[derive(Deserialize)]
pub struct FactionPath {
    pub faction: String,
    pub style: String,
    pub armor: Vec<String>,
    pub nodes: Vec<FactionNode>,
}

#[derive(Deserialize)]
pub struct FactionNode {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub description: String,
    pub cost: u64,
    pub items: Vec<String>,
    pub duration: Option<i64>,
    pub cooldown: Option<i64>,
}

pub static GRID: LazyLock<FactionGrid> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../shared/faction-grid.json"))
        .expect("valid shared faction grid")
});

pub fn node(id: &str) -> Option<&'static FactionNode> {
    GRID.paths
        .iter()
        .flat_map(|path| &path.nodes)
        .find(|node| node.id == id)
}

pub fn purchase_info(id: &str) -> Option<(u64, Vec<&'static str>)> {
    for path in &GRID.paths {
        if let Some(index) = path.nodes.iter().position(|node| node.id == id) {
            let prerequisite = if index == 0 {
                crate::memory_grid::FACTION_UNLOCK_NODES
                    .into_iter()
                    .find(|id| id.strip_prefix("unlock-") == Some(path.faction.as_str()))?
            } else {
                &path.nodes[index - 1].id
            };
            return Some((path.nodes[index].cost, vec![prerequisite]));
        }
    }
    None
}

pub fn item_node(name: &str) -> Option<&'static FactionNode> {
    GRID.paths
        .iter()
        .flat_map(|path| &path.nodes)
        .find(|node| node.items.iter().any(|item| item == name))
}

pub fn check_item_access(
    ctx: &ReducerContext,
    player_id: Identity,
    name: &str,
) -> Result<(), String> {
    if let Some(node) = item_node(name) {
        if !crate::memory_grid::player_has_node(ctx, player_id, &node.id) {
            return Err(format!(
                "Unlock {} in the Memory Grid to use {}.",
                node.name, name
            ));
        }
    }
    Ok(())
}

pub fn uses_firearm_ammo(name: &str) -> bool {
    matches!(
        name,
        "Makarov PM" | "PP-91 KEDR" | "Battalion SMG" | "Black Wolf Gunblade"
    )
}

pub fn required_round(name: &str) -> Option<&'static str> {
    match name {
        "Flash Hammer" => Some("Flash Round"),
        "Acid Sprayer" => Some("Acid Capsule"),
        "Net Cannon" => Some("Reef Net"),
        _ => None,
    }
}

pub fn is_amphibious_weapon(name: &str) -> bool {
    matches!(name, "Reed Harpoon Gun" | "Net Cannon")
}

pub fn compatible_bullet(weapon: &str, ammo: &str) -> bool {
    match required_round(weapon) {
        Some(round) => ammo == round,
        None => matches!(ammo, "9x18mm Round" | "Battalion Match Round"),
    }
}

pub fn is_faction_recipe(name: &str) -> bool {
    item_node(name)
        .is_some_and(|node| !(node.id == "ammo-press" && name == "Battalion Match Round"))
}

pub fn faction_item(ctx: &ReducerContext, name: &str) -> Option<ItemDefinition> {
    ctx.db.item_definition().iter().find(|def| def.name == name)
}

pub fn wearing(ctx: &ReducerContext, player: Identity, name: &str) -> bool {
    crate::armor::get_equipped_armor_pieces(ctx, player)
        .iter()
        .any(|item| item.name == name)
}
