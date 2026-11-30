use spacetimedb::{Identity, ReducerContext, Table, Timestamp};

use crate::faction_abilities::{
    allied, hidden_from_devices, hostile, living_player, near, position, seconds_after,
};
use crate::faction_grid::{self, faction_item};
use crate::items::{add_item_to_player_inventory, inventory_item, item_definition, CostIngredient};
use crate::models::ItemLocation;
use crate::{player, Player, WORLD_HEIGHT_PX, WORLD_WIDTH_PX};

#[spacetimedb::table(accessor = faction_deployable, public)]
#[derive(Clone, Debug)]
pub struct FactionDeployable {
    #[primary_key]
    #[auto_inc]
    pub id: u64,
    #[index(btree)]
    pub owner: Identity,
    pub name: String,
    pub pos_x: f32,
    pub pos_y: f32,
    #[index(btree)]
    pub chunk_index: u32,
    pub ready_at: Timestamp,
    pub offline_until: Timestamp,
    pub redirected_to: Option<Identity>,
    pub ammunition: u32,
}

#[spacetimedb::table(accessor = faction_report, public)]
pub struct FactionReport {
    #[primary_key]
    pub player_id: Identity,
    pub text: String,
    pub at: Timestamp,
}

fn report(ctx: &ReducerContext, text: String) {
    let table = ctx.db.faction_report();
    let row = FactionReport {
        player_id: ctx.sender(),
        text,
        at: ctx.timestamp,
    };
    if table.player_id().find(ctx.sender()).is_some() {
        table.player_id().update(row);
    } else {
        table.insert(row);
    }
}

const REACH: f32 = 152.0;
const FIELD_RADIUS: f32 = 220.0;

fn valid_point(x: f32, y: f32) -> bool {
    (0.0..WORLD_WIDTH_PX).contains(&x) && (0.0..WORLD_HEIGHT_PX).contains(&y)
}

fn protected(ctx: &ReducerContext, x: f32, y: f32) -> bool {
    crate::active_effects::is_player_in_safe_zone(ctx, x, y)
        || crate::active_effects::is_player_in_fishing_village_zone(ctx, x, y)
}

fn nearby(ctx: &ReducerContext, at: (f32, f32), radius: f32) -> Vec<FactionDeployable> {
    use crate::environment::{calculate_chunk_index, WORLD_WIDTH_CHUNKS};
    let chunks = ctx.db.faction_deployable();
    let start = calculate_chunk_index((at.0 - radius).max(0.0), (at.1 - radius).max(0.0));
    let end = calculate_chunk_index(
        (at.0 + radius).min(WORLD_WIDTH_PX - 1.0),
        (at.1 + radius).min(WORLD_HEIGHT_PX - 1.0),
    );
    let mut found = Vec::new();
    for cy in start / WORLD_WIDTH_CHUNKS..=end / WORLD_WIDTH_CHUNKS {
        for cx in start % WORLD_WIDTH_CHUNKS..=end % WORLD_WIDTH_CHUNKS {
            found.extend(
                chunks
                    .chunk_index()
                    .filter(cy * WORLD_WIDTH_CHUNKS + cx)
                    .filter(|device| near(at, (device.pos_x, device.pos_y), radius)),
            );
        }
    }
    found
}

fn operational(ctx: &ReducerContext, device: &FactionDeployable) -> bool {
    faction_grid::check_item_access(ctx, device.owner, &device.name).is_ok()
        && (device.offline_until <= ctx.timestamp || device.redirected_to.is_some())
}

#[spacetimedb::reducer]
pub fn place_faction_deployable(
    ctx: &ReducerContext,
    item_instance_id: u64,
    world_x: f32,
    world_y: f32,
) -> Result<(), String> {
    let owner = ctx.sender();
    let player = living_player(ctx, owner)?;
    let at = (world_x, world_y);
    if !valid_point(world_x, world_y) || !near(position(&player), at, REACH) {
        return Err("Place the device within reach.".into());
    }
    crate::building::check_monument_zone_placement(ctx, world_x, world_y)?;
    if protected(ctx, world_x, world_y) {
        return Err("Faction devices cannot be placed in protected areas.".into());
    }
    let mut item = crate::player_inventory::get_player_item(ctx, item_instance_id)?;
    if !matches!(
        item.location,
        ItemLocation::Inventory(_) | ItemLocation::Hotbar(_)
    ) || item.quantity == 0
    {
        return Err("Use a deployable from your inventory or hotbar.".into());
    }
    let definition = ctx
        .db
        .item_definition()
        .id()
        .find(item.item_def_id)
        .ok_or("Device definition missing.")?;
    let node = faction_grid::item_node(&definition.name)
        .filter(|node| node.kind == "deployable")
        .ok_or("This item cannot be deployed here.")?;
    faction_grid::check_item_access(ctx, owner, &definition.name)?;
    let water = crate::environment::is_position_on_water(ctx, world_x, world_y);
    let shallow = water && !crate::environment::is_position_in_deep_sea(ctx, world_x, world_y, 2.0);
    match node.id.as_str() {
        "storm-sail-raft" | "luminous-buoy" if !shallow => {
            return Err("Place this device in shallow water.".into())
        }
        "storm-sail-raft" | "luminous-buoy" => {}
        "tide-beacon" | "saltwater-desal"
            if water || !crate::environment::is_position_on_beach_tile(ctx, world_x, world_y) =>
        {
            return Err("Place this device on a beach.".into());
        }
        _ if water => return Err("Place this device on dry ground.".into()),
        _ => {}
    }
    if nearby(ctx, at, 58.0).len() > 0 {
        return Err("Too close to another faction device.".into());
    }
    if ctx
        .db
        .faction_deployable()
        .owner()
        .filter(owner)
        .filter(|device| device.name == definition.name)
        .count()
        >= 3
    {
        return Err("Pick up an existing device of this type before placing another.".into());
    }
    if !water {
        crate::placeable_collision::check_placeable_overlap(
            ctx, world_x, world_y, 21.0, 20.0, true,
        )?;
    }
    if crate::building::is_line_blocked_by_walls(
        ctx,
        player.position_x,
        player.position_y,
        world_x,
        world_y,
    ) {
        return Err("There is a wall between you and the deployment point.".into());
    }
    ctx.db.faction_deployable().insert(FactionDeployable {
        id: 0,
        owner,
        name: definition.name,
        pos_x: world_x,
        pos_y: world_y,
        chunk_index: crate::environment::calculate_chunk_index(world_x, world_y),
        ready_at: ctx.timestamp,
        offline_until: ctx.timestamp,
        redirected_to: None,
        ammunition: 0,
    });
    if item.quantity == 1 {
        ctx.db
            .inventory_item()
            .instance_id()
            .delete(item_instance_id);
    } else {
        item.quantity -= 1;
        ctx.db.inventory_item().instance_id().update(item);
    }
    Ok(())
}

fn check_reach(ctx: &ReducerContext, id: u64) -> Result<(Player, FactionDeployable), String> {
    let player = living_player(ctx, ctx.sender())?;
    let device = ctx
        .db
        .faction_deployable()
        .id()
        .find(id)
        .ok_or("This device is gone.")?;
    if !near(position(&player), (device.pos_x, device.pos_y), REACH)
        || crate::building::is_line_blocked_by_walls(
            ctx,
            player.position_x,
            player.position_y,
            device.pos_x,
            device.pos_y,
        )
    {
        return Err("Move within reach of the device.".into());
    }
    if player.identity != device.owner {
        return Err("Only the owner can operate or pick up this device.".into());
    }
    Ok((player, device))
}

#[spacetimedb::reducer]
pub fn pickup_faction_deployable(ctx: &ReducerContext, device_id: u64) -> Result<(), String> {
    let (_, device) = check_reach(ctx, device_id)?;
    if device.offline_until > ctx.timestamp {
        return Err("Wait for the override to expire before picking up this device.".into());
    }
    grant(ctx, device.owner, &device.name, 1)?;
    if device.ammunition > 0 {
        grant(ctx, device.owner, "9x18mm Round", device.ammunition)?;
    }
    ctx.db.faction_deployable().id().delete(device_id);
    Ok(())
}

fn consume(ctx: &ReducerContext, id: Identity, raw: &[(&str, u32)]) -> Result<(), String> {
    let cost: Vec<_> = raw
        .iter()
        .map(|(name, quantity)| CostIngredient {
            item_name: (*name).into(),
            quantity: *quantity,
        })
        .collect();
    crate::durability::consume_repair_materials(ctx, id, &cost)
}

fn grant(ctx: &ReducerContext, id: Identity, name: &str, quantity: u32) -> Result<(), String> {
    let item = faction_item(ctx, name).ok_or_else(|| format!("{name} is unavailable."))?;
    add_item_to_player_inventory(ctx, id, item.id, quantity)?;
    Ok(())
}

fn process_recipe(
    ctx: &ReducerContext,
    player: Identity,
    cost: &[(&str, u32)],
    outputs: &[(&str, u32)],
) -> Result<(), String> {
    consume(ctx, player, cost)?;
    for (name, quantity) in outputs {
        grant(ctx, player, name, *quantity)?;
    }
    report(
        ctx,
        outputs
            .iter()
            .map(|(name, count)| format!("{count} × {name}"))
            .collect::<Vec<_>>()
            .join(", "),
    );
    Ok(())
}

fn restock(ctx: &ReducerContext, device: &mut FactionDeployable) -> Result<(), String> {
    let amount = 40_u32.saturating_sub(device.ammunition).min(10);
    if amount == 0 {
        return Err("The sentry magazine is full.".into());
    }
    consume(ctx, ctx.sender(), &[("9x18mm Round", amount)])?;
    device.ammunition += amount;
    report(
        ctx,
        format!("Sentry loaded with {} rounds.", device.ammunition),
    );
    Ok(())
}

fn scan(ctx: &ReducerContext, at: (f32, f32)) {
    use crate::harvestable_resource::harvestable_resource;
    use crate::stone::stone;
    let distance = |x: f32, y: f32| (at.0 - x).hypot(at.1 - y);
    let stone = ctx
        .db
        .stone()
        .iter()
        .filter(|row| row.health > 0 && distance(row.pos_x, row.pos_y) < 720.0)
        .min_by(|a, b| distance(a.pos_x, a.pos_y).total_cmp(&distance(b.pos_x, b.pos_y)));
    let plant = ctx
        .db
        .harvestable_resource()
        .iter()
        .filter(|row| distance(row.pos_x, row.pos_y) < 720.0)
        .min_by(|a, b| distance(a.pos_x, a.pos_y).total_cmp(&distance(b.pos_x, b.pos_y)));
    let display = |x: f32, y: f32| {
        let east = (x - at.0).round() as i32;
        let south = (y - at.1).round() as i32;
        format!(
            "{} px {}, {} px {}",
            east.abs(),
            if east < 0 { "west" } else { "east" },
            south.abs(),
            if south < 0 { "north" } else { "south" }
        )
    };
    let ore = stone.map_or("no deposits in range".into(), |rock| {
        display(rock.pos_x, rock.pos_y)
    });
    let growth = plant.map_or("no plants in range".into(), |seed| {
        display(seed.pos_x, seed.pos_y)
    });
    report(ctx, format!("Ore {ore}. Plants {growth}."));
}

fn repair(ctx: &ReducerContext, device: &FactionDeployable) -> Result<(), String> {
    use crate::building::{foundation_cell, wall_cell, FOUNDATION_TILE_SIZE_PX};
    let in_range = |x: i32, y: i32| {
        let size = FOUNDATION_TILE_SIZE_PX as f32;
        near(
            (device.pos_x, device.pos_y),
            ((x as f32 + 0.5) * size, (y as f32 + 0.5) * size),
            FIELD_RADIUS,
        )
    };
    let walls: Vec<_> = ctx
        .db
        .wall_cell()
        .iter()
        .filter(|wall| {
            wall.owner == device.owner
                && !wall.is_destroyed
                && wall.health < wall.max_health
                && in_range(wall.cell_x, wall.cell_y)
        })
        .collect();
    let floors: Vec<_> = ctx
        .db
        .foundation_cell()
        .iter()
        .filter(|floor| {
            floor.owner == device.owner
                && !floor.is_destroyed
                && floor.health < floor.max_health
                && in_range(floor.cell_x, floor.cell_y)
        })
        .collect();
    if walls.is_empty() && floors.is_empty() {
        return Err("There are no damaged structures nearby.".into());
    }
    consume(ctx, device.owner, &[("Metal Fragments", 15)])?;
    let count = walls.len() + floors.len();
    for mut wall in walls {
        wall.health = (wall.health + 95.0).min(wall.max_health);
        ctx.db.wall_cell().id().update(wall);
    }
    for mut floor in floors {
        floor.health = (floor.health + 95.0).min(floor.max_health);
        ctx.db.foundation_cell().id().update(floor);
    }
    report(ctx, format!("Repaired {count} nearby structures."));
    Ok(())
}

fn desalinate(ctx: &ReducerContext, id: Identity) -> Result<(), String> {
    for mut item in ctx
        .db
        .inventory_item()
        .iter()
        .filter(|item| {
            matches!(&item.location, ItemLocation::Inventory(loc) if loc.owner_id == id)
                || matches!(&item.location, ItemLocation::Hotbar(loc) if loc.owner_id == id)
        })
        .collect::<Vec<_>>()
    {
        let Some(def) = ctx.db.item_definition().id().find(item.item_def_id) else {
            continue;
        };
        let Some(capacity) = crate::items::get_water_container_capacity(&def, Some(&item)) else {
            continue;
        };
        if crate::items::get_water_content(&item).unwrap_or(0.0) >= capacity
            && !crate::items::is_salt_water(&item)
        {
            continue;
        }
        crate::items::set_water_content_with_salt(&mut item, capacity, false)?;
        ctx.db.inventory_item().instance_id().update(item);
        report(ctx, format!("Filled {} with fresh water.", def.name));
        return Ok(());
    }
    Err("Bring a water container with room for fresh water.".into())
}

#[spacetimedb::reducer]
pub fn operate_faction_deployable(
    ctx: &ReducerContext,
    device_id: u64,
    target_x: f32,
    target_y: f32,
) -> Result<(), String> {
    let (mut player, mut device) = check_reach(ctx, device_id)?;
    let id = player.identity;
    faction_grid::check_item_access(ctx, id, &device.name)?;
    if device.ready_at > ctx.timestamp || device.offline_until > ctx.timestamp {
        return Err("The device is cycling or temporarily offline.".into());
    }
    let at = (device.pos_x, device.pos_y);
    let delay = match device.name.as_str() {
        "Field Interrogator" => {
            process_recipe(
                ctx,
                id,
                &[("Plant Fiber", 45), ("Metal Fragments", 15)],
                &[("Memory Shard", 8)],
            )?;
            25
        }
        "Spore Grain Vat" => {
            process_recipe(ctx, id, &[("Plant Fiber", 20)], &[("Cloth", 6)])?;
            9
        }
        "Slime Furnace" => {
            process_recipe(ctx, id, &[("Animal Fat", 8)], &[("Tallow", 5)])?;
            12
        }
        "Mealworm Factory" => {
            process_recipe(
                ctx,
                id,
                &[("Plant Fiber", 28)],
                &[("Hive Protein Ration", 2)],
            )?;
            16
        }
        "Logic Furnace" => {
            process_recipe(
                ctx,
                id,
                &[("Metal Ore", 24), ("Charcoal", 4)],
                &[("Metal Fragments", 28)],
            )?;
            14
        }
        "Bioprinter Table" => {
            process_recipe(
                ctx,
                id,
                &[("Plant Fiber", 24), ("Cooked Wolf Meat", 1)],
                &[("Hive Protein Ration", 4)],
            )?;
            14
        }
        "GeneForge Vat" => {
            process_recipe(
                ctx,
                id,
                &[("Cloth", 7), ("Plant Fiber", 45), ("Tallow", 2)],
                &[("Med Kit", 1)],
            )?;
            25
        }
        "Military Ammo Press" => {
            process_recipe(
                ctx,
                id,
                &[("Metal Fragments", 18), ("Gunpowder", 12)],
                &[("Battalion Match Round", 10)],
            )?;
            15
        }
        "Supply Cache" => {
            process_recipe(
                ctx,
                id,
                &[("Metal Fragments", 12), ("Gunpowder", 8), ("Cloth", 4)],
                &[("9x18mm Round", 8), ("Bandage", 2)],
            )?;
            16
        }
        "Scanner Drone" => {
            scan(ctx, at);
            8
        }
        "Repair Swarm" => {
            repair(ctx, &device)?;
            15
        }
        "Auto-Turret" => {
            restock(ctx, &mut device)?;
            2
        }
        "Ghost Uplink" => {
            let mut turret = nearby(ctx, at, 650.0)
                .into_iter()
                .filter(|d| {
                    d.name == "Auto-Turret"
                        && allied(ctx, d.owner, id)
                        && d.offline_until <= ctx.timestamp
                        && operational(ctx, d)
                })
                .min_by(|a, b| {
                    (a.pos_x - at.0)
                        .hypot(a.pos_y - at.1)
                        .total_cmp(&(b.pos_x - at.0).hypot(b.pos_y - at.1))
                })
                .ok_or("There is no allied sentry within relay range.")?;
            restock(ctx, &mut turret)?;
            ctx.db.faction_deployable().id().update(turret);
            8
        }
        "Saltwater Desal" => {
            desalinate(ctx, id)?;
            5
        }
        "Mortar Nest" => {
            if !valid_point(target_x, target_y)
                || !near(at, (target_x, target_y), 630.0)
                || near(at, (target_x, target_y), 135.0)
                || protected(ctx, target_x, target_y)
            {
                return Err("Aim 135–630 px from the nest, outside protected areas.".into());
            }
            consume(ctx, id, &[("Mortar Shell", 1)])?;
            crate::faction_abilities::set_effect(
                ctx,
                id,
                "mortar-impact",
                (target_x, target_y),
                2,
                2,
            );
            crate::explosive::apply_explosion_damage_at_position(
                ctx, id, target_x, target_y, 91.0, 84.0, 32.0,
            );
            12
        }
        "Storm Sail Raft" => {
            if !valid_point(target_x, target_y)
                || !near(at, (target_x, target_y), 290.0)
                || protected(ctx, target_x, target_y)
                || (0..=14).any(|step| {
                    let t = step as f32 / 14.0;
                    let (x, y) = (at.0 + (target_x - at.0) * t, at.1 + (target_y - at.1) * t);
                    !crate::environment::is_position_on_water(ctx, x, y)
                })
                || crate::building::is_line_blocked_by_walls(ctx, at.0, at.1, target_x, target_y)
                || !near(position(&player), at, 68.0)
            {
                return Err(
                    "Board within 68 px and choose a clear water route within 290 px.".into(),
                );
            }
            let end = (target_x, target_y);
            if nearby(ctx, end, 45.0)
                .iter()
                .any(|other| other.id != device.id)
            {
                return Err("Another device occupies that mooring.".into());
            }
            device.pos_x = target_x;
            device.pos_y = target_y;
            device.chunk_index = crate::environment::calculate_chunk_index(target_x, target_y);
            player.position_x = target_x;
            player.position_y = target_y;
            player.is_on_water = true;
            player.client_movement_sequence = 0;
            player.last_update = ctx.timestamp;
            ctx.db.player().identity().update(player);
            3
        }
        "Stabilizer Field" | "Jammer Tower" | "Weathercock Tower" | "Tide Gauge"
        | "Luminous Buoy" => {
            report(ctx, format!("{} is online.", device.name));
            2
        }
        "Tide Beacon" => {
            report(
                ctx,
                "Tide Beacon is available from the respawn screen.".into(),
            );
            2
        }
        _ => return Err("This device cannot be operated.".into()),
    };
    device.ready_at = seconds_after(ctx.timestamp, delay);
    ctx.db.faction_deployable().id().update(device);
    Ok(())
}

#[spacetimedb::reducer]
pub fn respawn_at_tide_beacon(ctx: &ReducerContext, device_id: u64) -> Result<(), String> {
    let device = ctx
        .db
        .faction_deployable()
        .id()
        .find(device_id)
        .ok_or("Tide Beacon not found.")?;
    if device.name != "Tide Beacon" || device.owner != ctx.sender() || !operational(ctx, &device) {
        return Err("This Tide Beacon is unavailable.".into());
    }
    crate::sleeping_bag::respawn_at_position(ctx, device.pos_x, device.pos_y)
}

pub fn override_nearest(
    ctx: &ReducerContext,
    player: &Player,
    redirect: bool,
    duration: i64,
) -> Result<(), String> {
    let at = position(player);
    let mut device = nearby(ctx, at, if redirect { 390.0 } else { 180.0 })
        .into_iter()
        .filter(|device| {
            (!redirect || device.name == "Auto-Turret")
                && !allied(ctx, player.identity, device.owner)
                && device.offline_until <= ctx.timestamp
                && !crate::building::is_line_blocked_by_walls(
                    ctx,
                    at.0,
                    at.1,
                    device.pos_x,
                    device.pos_y,
                )
        })
        .min_by(|a, b| {
            (a.pos_x - at.0)
                .hypot(a.pos_y - at.1)
                .total_cmp(&(b.pos_x - at.0).hypot(b.pos_y - at.1))
        })
        .ok_or("No hostile device within range.")?;
    device.offline_until = seconds_after(ctx.timestamp, duration);
    device.redirected_to = redirect.then_some(player.identity);
    ctx.db.faction_deployable().id().update(device);
    Ok(())
}

pub fn protected_by_field(ctx: &ReducerContext, id: Identity, at: (f32, f32)) -> bool {
    nearby(ctx, at, FIELD_RADIUS).iter().any(|device| {
        device.name == "Stabilizer Field"
            && allied(ctx, id, device.owner)
            && operational(ctx, device)
    })
}

pub fn wet_weather(ctx: &ReducerContext, at: (f32, f32)) -> bool {
    nearby(ctx, at, FIELD_RADIUS)
        .iter()
        .any(|device| device.name == "Weathercock Tower" && operational(ctx, device))
}

pub fn turret_jammed(ctx: &ReducerContext, owner: Identity, at: (f32, f32)) -> bool {
    nearby(ctx, at, 330.0).iter().any(|device| {
        device.name == "Jammer Tower"
            && !allied(ctx, owner, device.owner)
            && operational(ctx, device)
    })
}

pub fn tide_gauge(ctx: &ReducerContext, at: (f32, f32)) -> bool {
    nearby(ctx, at, FIELD_RADIUS)
        .iter()
        .any(|device| device.name == "Tide Gauge" && operational(ctx, device))
}

pub fn tick(ctx: &ReducerContext) {
    use crate::wild_animal_npc::wild_animal;
    let players: Vec<_> = ctx
        .db
        .player()
        .iter()
        .filter(|p| p.is_online && !p.is_dead)
        .collect();
    let Some(weapon) = faction_item(ctx, "Battalion SMG") else {
        return;
    };
    for mut device in ctx
        .db
        .faction_deployable()
        .iter()
        .filter(|device| device.name == "Auto-Turret")
        .collect::<Vec<_>>()
    {
        if device.redirected_to.is_some() && device.offline_until <= ctx.timestamp {
            device.redirected_to = None;
            ctx.db.faction_deployable().id().update(device.clone());
        }
        if device.ammunition == 0 || device.ready_at > ctx.timestamp || !operational(ctx, &device) {
            continue;
        }
        let at = (device.pos_x, device.pos_y);
        let operator_id = device.redirected_to.unwrap_or(device.owner);
        let Some(operator) = players.iter().find(|p| p.identity == operator_id) else {
            continue;
        };
        if turret_jammed(ctx, operator_id, at) {
            continue;
        }
        let line = |x, y| {
            near(at, (x, y), 340.0)
                && !crate::building::is_line_blocked_by_walls(ctx, at.0, at.1, x, y)
        };
        let distance = |x: f32, y: f32| (at.0 - x).hypot(at.1 - y);
        let target_pos;
        if let Some(target) = players
            .iter()
            .filter(|p| {
                line(p.position_x, p.position_y)
                    && hostile(ctx, operator, p)
                    && !hidden_from_devices(ctx, p.identity)
            })
            .min_by(|a, b| {
                distance(a.position_x, a.position_y)
                    .total_cmp(&distance(b.position_x, b.position_y))
            })
        {
            let Ok(result) = crate::combat::damage_player(
                ctx,
                operator_id,
                target.identity,
                21.0,
                &weapon,
                ctx.timestamp,
            ) else {
                continue;
            };
            if !result.hit {
                continue;
            }
            target_pos = position(target);
        } else if let Some(animal) = ctx
            .db
            .wild_animal()
            .chunk_index()
            .filter(device.chunk_index)
            .filter(|animal| {
                animal.health > 0.0
                    && animal.species.is_hostile_npc()
                    && line(animal.pos_x, animal.pos_y)
            })
            .min_by(|a, b| distance(a.pos_x, a.pos_y).total_cmp(&distance(b.pos_x, b.pos_y)))
        {
            if crate::wild_animal_npc::damage_wild_animal(ctx, animal.id, 21.0, operator_id)
                .is_err()
            {
                continue;
            }
            target_pos = (animal.pos_x, animal.pos_y);
        } else {
            continue;
        }
        crate::faction_abilities::set_effect(ctx, device.owner, "sentry-impact", target_pos, 1, 1);
        crate::sound_events::emit_shoot_turret_sound(ctx, at.0, at.1);
        device.ammunition -= 1;
        device.ready_at = seconds_after(ctx.timestamp, 2);
        ctx.db.faction_deployable().id().update(device);
    }
}
