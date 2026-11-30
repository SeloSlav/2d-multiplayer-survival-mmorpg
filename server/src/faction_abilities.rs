use spacetimedb::{Identity, ReducerContext, ScheduleAt, Table, TimeDuration, Timestamp};

use crate::faction_grid;
use crate::memory_grid::{get_player_faction, player_has_node};
use crate::{player, Player};

#[spacetimedb::table(accessor = faction_effect, public)]
#[derive(Clone, Debug)]
pub struct FactionEffect {
    #[primary_key]
    pub key: String,
    #[index(btree)]
    pub player_id: Identity,
    pub kind: String,
    pub active_until: Timestamp,
    pub ready_at: Timestamp,
    pub pos_x: f32,
    pub pos_y: f32,
}

#[spacetimedb::table(accessor = faction_tick, scheduled(process_faction_gameplay))]
pub struct FactionTick {
    #[primary_key]
    #[auto_inc]
    pub id: u64,
    pub scheduled_at: ScheduleAt,
}

pub fn init(ctx: &ReducerContext) -> Result<(), String> {
    if ctx.db.faction_tick().iter().next().is_none() {
        ctx.db
            .faction_tick()
            .try_insert(FactionTick {
                id: 0,
                scheduled_at: ScheduleAt::Interval(TimeDuration::from_micros(1_000_000)),
            })
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

pub fn seconds_after(now: Timestamp, seconds: i64) -> Timestamp {
    now + TimeDuration::from_micros(seconds * 1_000_000)
}

fn effect_key(id: Identity, kind: &str) -> String {
    format!("{id}:{kind}")
}

pub fn effect(ctx: &ReducerContext, id: Identity, kind: &str) -> Option<FactionEffect> {
    ctx.db.faction_effect().key().find(effect_key(id, kind))
}

pub fn active(ctx: &ReducerContext, id: Identity, kind: &str) -> bool {
    effect(ctx, id, kind).is_some_and(|effect| effect.active_until > ctx.timestamp)
}

pub fn remove_effect(ctx: &ReducerContext, id: Identity, kind: &str) {
    ctx.db.faction_effect().key().delete(effect_key(id, kind));
}

pub fn ready(ctx: &ReducerContext, id: Identity, kind: &str) -> Result<(), String> {
    if let Some(effect) = effect(ctx, id, kind).filter(|effect| effect.ready_at > ctx.timestamp) {
        let micros = effect.ready_at.to_micros_since_unix_epoch()
            - ctx.timestamp.to_micros_since_unix_epoch();
        return Err(format!(
            "Talent ready in {}s.",
            (micros + 999_999) / 1_000_000
        ));
    }
    Ok(())
}

pub fn set_effect(
    ctx: &ReducerContext,
    id: Identity,
    kind: &str,
    position: (f32, f32),
    duration: i64,
    cooldown: i64,
) {
    let key = effect_key(id, kind);
    let row = FactionEffect {
        key: key.clone(),
        player_id: id,
        kind: kind.into(),
        active_until: seconds_after(ctx.timestamp, duration),
        ready_at: seconds_after(ctx.timestamp, cooldown.max(duration)),
        pos_x: position.0,
        pos_y: position.1,
    };
    if ctx.db.faction_effect().key().find(&key).is_some() {
        ctx.db.faction_effect().key().update(row);
    } else {
        ctx.db.faction_effect().insert(row);
    }
}

pub fn consume_fabricator_burst(ctx: &ReducerContext, id: Identity) -> bool {
    let Some(mut burst) =
        effect(ctx, id, "fabricator-burst").filter(|row| row.active_until > ctx.timestamp)
    else {
        return false;
    };
    burst.active_until = ctx.timestamp;
    ctx.db.faction_effect().key().update(burst);
    true
}

pub fn clear_talents(ctx: &ReducerContext, id: Identity) {
    let keys: Vec<_> = ctx
        .db
        .faction_effect()
        .player_id()
        .filter(id)
        .filter(|row| faction_grid::node(&row.kind).is_some() || row.kind == "rally-buff")
        .map(|row| row.key)
        .collect();
    for key in keys {
        ctx.db.faction_effect().key().delete(key);
    }
}

pub fn expire_player_effects_on_death(ctx: &ReducerContext, id: Identity) {
    let rows: Vec<_> = ctx
        .db
        .faction_effect()
        .player_id()
        .filter(id)
        .filter(|row| row.active_until > ctx.timestamp)
        .collect();
    for mut row in rows {
        row.active_until = ctx.timestamp;
        ctx.db.faction_effect().key().update(row);
    }
}

pub fn reload_multiplier(ctx: &ReducerContext, id: Identity) -> f32 {
    if active(ctx, id, "rally-buff") {
        0.75
    } else {
        1.0
    }
}

pub fn living_player(ctx: &ReducerContext, id: Identity) -> Result<Player, String> {
    let player = ctx
        .db
        .player()
        .identity()
        .find(id)
        .ok_or("Player not found.")?;
    if player.is_dead || player.is_knocked_out || !player.is_online {
        return Err("You must be alive and standing.".into());
    }
    Ok(player)
}

pub fn allied(ctx: &ReducerContext, a: Identity, b: Identity) -> bool {
    use crate::matronage::matronage_member;
    a == b
        || ctx
            .db
            .matronage_member()
            .player_id()
            .find(a)
            .is_some_and(|team| {
                ctx.db
                    .matronage_member()
                    .player_id()
                    .find(b)
                    .is_some_and(|other| other.matronage_id == team.matronage_id)
            })
        || get_player_faction(ctx, a)
            .is_some_and(|faction| get_player_faction(ctx, b).as_ref() == Some(&faction))
}

pub fn hostile(ctx: &ReducerContext, source: &Player, target: &Player) -> bool {
    target.is_online
        && !source.is_dead
        && !target.is_dead
        && !target.is_knocked_out
        && !allied(ctx, source.identity, target.identity)
        && !crate::active_effects::is_player_in_safe_zone(ctx, target.position_x, target.position_y)
        && (crate::combat::is_pvp_active_for_player(target, ctx.timestamp)
            || crate::combat::is_pvp_active_for_player(source, ctx.timestamp))
}

pub fn near(a: (f32, f32), b: (f32, f32), radius: f32) -> bool {
    (a.0 - b.0).powi(2) + (a.1 - b.1).powi(2) <= radius * radius
}

pub fn position(player: &Player) -> (f32, f32) {
    (player.position_x, player.position_y)
}

pub fn hidden_from_devices(ctx: &ReducerContext, id: Identity) -> bool {
    active(ctx, id, "backdoor-cloak")
        || active(ctx, id, "overclock")
        || active(ctx, id, "signal-scrubber")
}

pub fn break_cloak(ctx: &ReducerContext, id: Identity) {
    if let Some(mut row) =
        effect(ctx, id, "backdoor-cloak").filter(|row| row.active_until > ctx.timestamp)
    {
        row.active_until = ctx.timestamp;
        ctx.db.faction_effect().key().update(row);
    }
}

pub fn max_health(ctx: &ReducerContext, id: Identity) -> f32 {
    if player_has_node(ctx, id, "max-hp") {
        120.0
    } else {
        crate::consumables::MAX_HEALTH_VALUE
    }
}

pub fn movement_multiplier(ctx: &ReducerContext, id: Identity) -> f32 {
    let on_water = ctx
        .db
        .player()
        .identity()
        .find(id)
        .is_some_and(|p| p.is_on_water);
    let passive = if on_water {
        if player_has_node(ctx, id, "naval-command") || active(ctx, id, "naval-buff") {
            1.24
        } else {
            1.0
        }
    } else if player_has_node(ctx, id, "movement-speed-da") {
        1.18
    } else if player_has_node(ctx, id, "combat-stims") {
        1.10
    } else {
        1.0
    };
    let surge = if active(ctx, id, "adrenal-surge") {
        1.25
    } else {
        1.0
    };
    let slow = if active(ctx, id, "entangled") {
        0.48
    } else if active(ctx, id, "shocked") {
        0.62
    } else if active(ctx, id, "toxic-mist") {
        0.70
    } else {
        1.0
    };
    passive * surge * slow
}

pub fn naval_command(ctx: &ReducerContext, id: Identity) -> bool {
    player_has_node(ctx, id, "naval-command") || active(ctx, id, "naval-buff")
}

pub fn weather_damage_multiplier(ctx: &ReducerContext, id: Identity, at: (f32, f32)) -> f32 {
    let training = if player_has_node(ctx, id, "weather-resistance") {
        0.85
    } else {
        1.0
    };
    let field = if crate::faction_deployables::protected_by_field(ctx, id, at) {
        0.7
    } else {
        1.0
    };
    training * field
}

pub fn tempest_at(ctx: &ReducerContext, at: (f32, f32)) -> bool {
    ctx.db.faction_effect().iter().any(|row| {
        row.kind == "tempest-call"
            && row.active_until > ctx.timestamp
            && near(at, (row.pos_x, row.pos_y), 200.0)
    })
}

pub fn hit_effect(
    ctx: &ReducerContext,
    source: Identity,
    target: Identity,
    weapon: &str,
    projectile: bool,
) {
    let Some(player) = ctx
        .db
        .player()
        .identity()
        .find(target)
        .filter(|p| !p.is_dead)
    else {
        return;
    };
    let at = position(&player);
    if weapon == "Shock Pike" {
        let _ = crate::active_effects::apply_stun_effect(ctx, target, 0.4, source, weapon);
        set_effect(ctx, target, "shocked", at, 2, 2);
    }
    if weapon == "Net Cannon" {
        set_effect(ctx, target, "entangled", at, 4, 4);
    }
    if matches!(weapon, "Venom Knife" | "Acid Sprayer")
        || (projectile && player_has_node(ctx, source, "toxic-coating"))
    {
        let damage = if weapon == "Acid Sprayer" { 15.0 } else { 10.0 };
        let _ = crate::active_effects::apply_venom_effect(ctx, target, 5.0, damage, 1.0);
    }
}

pub fn flash_impact(ctx: &ReducerContext, id: Identity, at: (f32, f32)) {
    let Some(source) = ctx.db.player().identity().find(id) else {
        return;
    };
    set_effect(ctx, id, "flash-impact", at, 1, 1);
    for target in ctx.db.player().iter() {
        if near(at, position(&target), 108.0)
            && hostile(ctx, &source, &target)
            && !crate::building::is_line_blocked_by_walls(
                ctx,
                at.0,
                at.1,
                target.position_x,
                target.position_y,
            )
        {
            set_effect(ctx, target.identity, "flashed", position(&target), 3, 3);
        }
    }
}

#[spacetimedb::reducer]
pub fn activate_faction_talent(ctx: &ReducerContext, node_id: String) -> Result<(), String> {
    let id = ctx.sender();
    let player = living_player(ctx, id)?;
    let talent = faction_grid::node(&node_id).ok_or("Unknown talent.")?;
    let duration = talent.duration.ok_or("This talent is passive.")?;
    let cooldown = talent.cooldown.ok_or("This talent is passive.")?;
    if !player_has_node(ctx, id, &node_id) {
        return Err("Unlock this talent in the Memory Grid first.".into());
    }
    if node_id == "backdoor-cloak" && !faction_grid::wearing(ctx, id, "Backdoor Cloak") {
        return Err("Equip the Backdoor Cloak first.".into());
    }
    if matches!(
        node_id.as_str(),
        "toxic-bloom" | "tempest-call" | "drone-hijack"
    ) && crate::active_effects::is_player_in_safe_zone(ctx, player.position_x, player.position_y)
    {
        return Err("This talent cannot be used in a protected area.".into());
    }
    ready(ctx, id, &node_id)?;
    let at = position(&player);
    let cooldown = match node_id.as_str() {
        "drone-hijack" => {
            crate::faction_deployables::override_nearest(ctx, &player, true, duration)?;
            if player_has_node(ctx, id, "hacking-speed") {
                (cooldown as f32 * 0.75) as i64
            } else {
                cooldown
            }
        }
        "rally-cry" => {
            for ally in ctx
                .db
                .player()
                .iter()
                .filter(|ally| ally.is_online && !ally.is_dead)
            {
                if near(at, position(&ally), 270.0) && allied(ctx, id, ally.identity) {
                    set_effect(
                        ctx,
                        ally.identity,
                        "rally-buff",
                        position(&ally),
                        duration,
                        duration,
                    );
                }
            }
            cooldown
        }
        _ => cooldown,
    };
    set_effect(ctx, id, &node_id, at, duration, cooldown);
    Ok(())
}

#[spacetimedb::reducer]
pub fn use_faction_tool(ctx: &ReducerContext, item_instance_id: u64) -> Result<(), String> {
    let id = ctx.sender();
    let player = living_player(ctx, id)?;
    let item = crate::player_inventory::get_player_item(ctx, item_instance_id)?;
    use crate::items::item_definition;
    let def = ctx
        .db
        .item_definition()
        .id()
        .find(item.item_def_id)
        .ok_or("Item not found.")?;
    faction_grid::check_item_access(ctx, id, &def.name)?;
    let at = position(&player);
    match def.name.as_str() {
        "Signal Scrubber" => {
            ready(ctx, id, "signal-scrubber")?;
            set_effect(ctx, id, "signal-scrubber", at, 12, 35);
        }
        "Neurochef Decryptor" => {
            ready(ctx, id, "neurochef-decryptor")?;
            if crate::active_effects::is_player_in_safe_zone(ctx, at.0, at.1) {
                return Err("The Decryptor cannot be used in a protected area.".into());
            }
            crate::faction_deployables::override_nearest(ctx, &player, false, 9)?;
            let cooldown = if player_has_node(ctx, id, "hacking-speed") {
                30
            } else {
                40
            };
            set_effect(ctx, id, "neurochef-decryptor", at, 1, cooldown);
        }
        _ => return Err("This is not a faction tool.".into()),
    }
    Ok(())
}

#[spacetimedb::reducer]
pub fn process_faction_gameplay(ctx: &ReducerContext, _tick: FactionTick) {
    if ctx.sender() != ctx.identity() {
        return;
    }
    for row in ctx.db.faction_effect().iter().collect::<Vec<_>>() {
        if row.ready_at <= ctx.timestamp {
            ctx.db.faction_effect().key().delete(row.key);
            continue;
        }
        if row.active_until <= ctx.timestamp
            || !matches!(row.kind.as_str(), "toxic-bloom" | "tempest-call")
        {
            continue;
        }
        let Ok(source) = living_player(ctx, row.player_id) else {
            continue;
        };
        let at = (row.pos_x, row.pos_y);
        for target in ctx.db.player().iter().collect::<Vec<_>>() {
            if !near(at, position(&target), 200.0) || !hostile(ctx, &source, &target) {
                continue;
            }
            if row.kind == "toxic-bloom" {
                set_effect(ctx, target.identity, "toxic-mist", position(&target), 2, 2);
                if !active(ctx, target.identity, "bloom-venom") {
                    let _ = crate::active_effects::apply_venom_effect(
                        ctx,
                        target.identity,
                        4.0,
                        10.0,
                        1.0,
                    );
                    set_effect(ctx, target.identity, "bloom-venom", position(&target), 4, 4);
                }
            } else if let Some(mut weapon) = faction_grid::faction_item(ctx, "Net Cannon") {
                weapon.name = "Tempest Call".into();
                if crate::combat::damage_player(
                    ctx,
                    source.identity,
                    target.identity,
                    7.0,
                    &weapon,
                    ctx.timestamp,
                )
                .is_ok_and(|result| result.hit)
                {
                    set_effect(ctx, target.identity, "shocked", position(&target), 2, 2);
                }
            }
        }
        if row.kind == "tempest-call" {
            use crate::planted_seeds::planted_seed;
            for mut seed in ctx
                .db
                .planted_seed()
                .iter()
                .filter(|seed| {
                    !allied(ctx, seed.planted_by, row.player_id)
                        && near(at, (seed.pos_x, seed.pos_y), 200.0)
                })
                .collect::<Vec<_>>()
            {
                seed.growth_progress = (seed.growth_progress - 0.035).max(0.0);
                ctx.db.planted_seed().id().update(seed);
            }
        }
    }
    let online: Vec<_> = ctx
        .db
        .player()
        .iter()
        .filter(|p| p.is_online && !p.is_dead && !p.is_knocked_out)
        .collect();
    for captain in online
        .iter()
        .filter(|p| player_has_node(ctx, p.identity, "naval-command"))
    {
        for ally in online.iter().filter(|ally| {
            ally.identity != captain.identity
                && ally.is_on_water
                && near(position(captain), position(ally), 270.0)
                && allied(ctx, captain.identity, ally.identity)
        }) {
            set_effect(ctx, ally.identity, "naval-buff", position(ally), 2, 2);
        }
    }
    crate::faction_deployables::tick(ctx);
}
