use crate::quests::{award_quest_rewards, matches_objective, QuestObjectiveType};
use crate::{monument_part, player, MonumentPart, MonumentType, WORLD_HEIGHT_PX, WORLD_WIDTH_PX};
use spacetimedb::{Identity, ReducerContext, SpacetimeType, Table};

const TALK_RANGE: f32 = 112.0;

#[derive(Clone, Debug, SpacetimeType)]
pub struct MonumentJob {
    pub id: String,
    pub title: String,
    pub brief: String,
    pub requirement: String,
    pub objective: QuestObjectiveType,
    pub target: Option<String>,
    pub count: u32,
    pub xp: u64,
    pub shards: u64,
}

#[spacetimedb::table(accessor = neutral_npc, public)]
#[derive(Clone)]
pub struct NeutralNpc {
    #[primary_key]
    pub id: String,
    pub name: String,
    pub role: String,
    pub landmark: String,
    pub greeting: String,
    pub pos_x: f32,
    pub pos_y: f32,
    pub jobs: Vec<MonumentJob>,
}

#[spacetimedb::table(accessor = neutral_quest_progress, public)]
pub struct NeutralQuestProgress {
    #[primary_key]
    pub id: String,
    #[index(btree)]
    pub player_id: Identity,
    pub npc_id: String,
    pub job_id: String,
    pub count: u32,
    pub claimed: bool,
}

fn job(
    id: &str,
    title: &str,
    brief: &str,
    requirement: &str,
    objective: QuestObjectiveType,
    target: Option<&str>,
    count: u32,
    xp: u64,
    shards: u64,
) -> MonumentJob {
    MonumentJob {
        id: id.into(),
        title: title.into(),
        brief: brief.into(),
        requirement: requirement.into(),
        objective,
        target: target.map(str::to_owned),
        count,
        xp,
        shards,
    }
}

pub(crate) fn seed(ctx: &ReducerContext) {
    use QuestObjectiveType::*;

    let contacts = [
        (
            "dockmaster", MonumentType::FishingVillage, "Ada Rusalka", "Dockmaster", "Fishing Village",
            "Good to see somebody on the shore. If you're staying, I've got a couple of jobs.",
            vec![
                job("morning-catch", "Morning Catch", "The smokehouse has been cold all week. Show me the shoals are still coming in.",
                    "Catch 3 fish", CatchAnyFish, None, 3, 80, 10),
                job("dock-repairs", "Dock Repairs", "The winter surge took half the boards off the landing. I need fresh timber.",
                    "Gather 250 wood", GatherWood, None, 250, 100, 12),
            ],
        ),
        (
            "warden", MonumentType::HuntingVillage, "Miro Vuk", "Trail Warden", "Hunting Village",
            "I keep the old trails marked. The woods have been busy since the last storm.",
            vec![
                job("trail-markers", "Trail Markers", "Fallen trees have buried our trail markers. Help clear the timber.",
                    "Chop down 4 trees", ChopTree, None, 4, 115, 14),
                job("wolf-sign", "Wolf Sign", "A tundra wolf has been following the supply sleds. Make the trail passable again.",
                    "Defeat a tundra wolf", KillSpecificAnimal, Some("TundraWolf"), 1, 150, 20),
            ],
        ),
        (
            "keeper", MonumentType::AlpineVillage, "Anya Kovač", "Lodge Keeper", "Alpine Village",
            "Come out of the wind. We keep the lodge open for anyone who makes it up here.",
            vec![
                job("winter-dressings", "Winter Dressings", "There's a shortage of dressings up here. Help us get the first-aid shelf ready.",
                    "Craft 3 Bandages", CraftSpecificItem, Some("Bandage"), 3, 90, 12),
                job("hearthstones", "Hearthstones", "The lodge hearth is crumbling. The repair needs plain stone that can take the heat.",
                    "Gather 150 stone", GatherStone, None, 150, 110, 14),
            ],
        ),
    ];

    let parts: Vec<_> = ctx.db.monument_part().iter().collect();
    let settlements = [
        (MonumentType::FishingVillage, "Fishing Village"),
        (MonumentType::HuntingVillage, "Hunting Village"),
        (MonumentType::AlpineVillage, "Alpine Village"),
        (MonumentType::WeatherStation, "Weather Station"),
    ];
    let mut placed = Vec::new();
    for (id, kind, name, role, landmark, greeting, jobs) in contacts {
        // Some world seeds have no lodge or hunting village. The jobs still
        // belong to the same contact wherever they find a place to settle.
        let sites = std::iter::once((&kind, landmark)).chain(
            settlements
                .iter()
                .filter(|(other, _)| *other != kind)
                .map(|(other, name)| (other, *name)),
        );
        let location = sites.into_iter().find_map(|(site, site_name)| {
            let center = parts
                .iter()
                .filter(|part| part.is_center && &part.monument_type == site)
                .min_by_key(|part| part.id)?;
            contact_position(ctx, center, &parts, &placed).map(|position| (site_name, position))
        });
        let Some((actual_landmark, (pos_x, pos_y))) = location else {
            continue;
        };
        placed.push((pos_x, pos_y));
        let npc = NeutralNpc {
            id: id.into(),
            name: name.into(),
            role: role.into(),
            landmark: actual_landmark.into(),
            greeting: greeting.into(),
            pos_x,
            pos_y,
            jobs,
        };
        let primary = ctx.db.neutral_npc().id();
        match primary.find(&npc.id) {
            Some(existing)
                if existing.pos_x == pos_x
                    && existing.pos_y == pos_y
                    && existing.landmark == actual_landmark =>
            {
                ()
            }
            Some(_) => {
                primary.update(npc);
            }
            None => {
                ctx.db.neutral_npc().insert(npc);
            }
        }
    }
}

fn contact_position(
    ctx: &ReducerContext,
    center: &MonumentPart,
    parts: &[MonumentPart],
    placed: &[(f32, f32)],
) -> Option<(f32, f32)> {
    // Prefer a spot just south of the entrance, then look for clear ground around it.
    for distance in [128.0, 192.0, 256.0, 320.0, 400.0] {
        for angle in [90.0_f32, 45.0, 135.0, 0.0, 180.0, 315.0, 225.0, 270.0] {
            let (sin, cos) = angle.to_radians().sin_cos();
            let x = center.world_x + cos * distance;
            let y = center.world_y + sin * distance;
            if !(32.0..WORLD_WIDTH_PX - 32.0).contains(&x)
                || !(32.0..WORLD_HEIGHT_PX - 32.0).contains(&y)
                || crate::environment::is_position_on_water(ctx, x, y)
                || crate::indoors::blocks_world_spawn(ctx, x, y)
                || placed.iter().any(|(px, py)| (x - px).hypot(y - py) < 160.0)
            {
                continue;
            }
            if parts.iter().all(|part| {
                part.collision_radius <= 0.0
                    || (part.world_x - x).powi(2) + (part.world_y - y).powi(2)
                        >= (part.collision_radius + 28.0).powi(2)
            }) {
                return Some((x, y));
            }
        }
    }
    None
}

fn contact_job(ctx: &ReducerContext, npc_id: &str, job_id: &str) -> Result<MonumentJob, String> {
    let npc = ctx
        .db
        .neutral_npc()
        .id()
        .find(npc_id.to_owned())
        .ok_or("This contact is unavailable.")?;
    let player = ctx
        .db
        .player()
        .identity()
        .find(ctx.sender())
        .ok_or("Survivor not found.")?;
    let distance = (npc.pos_x - player.position_x).hypot(npc.pos_y - player.position_y);
    if !player.is_online
        || player.is_dead
        || player.is_knocked_out
        || player.is_snorkeling
        || !distance.is_finite()
        || distance > TALK_RANGE
    {
        return Err("Move closer to the contact to talk.".into());
    }
    npc.jobs
        .into_iter()
        .find(|job| job.id == job_id)
        .ok_or_else(|| "Job not found.".into())
}

fn progress_id(player: Identity, job_id: &str) -> String {
    format!("{player}:{job_id}")
}

#[spacetimedb::reducer]
pub fn accept_monument_job(
    ctx: &ReducerContext,
    npc_id: String,
    job_id: String,
) -> Result<(), String> {
    contact_job(ctx, &npc_id, &job_id)?;
    let player_id = ctx.sender();
    let id = progress_id(player_id, &job_id);
    if ctx.db.neutral_quest_progress().id().find(&id).is_some() {
        return Ok(());
    }
    ctx.db
        .neutral_quest_progress()
        .insert(NeutralQuestProgress {
            id,
            player_id,
            npc_id,
            job_id,
            count: 0,
            claimed: false,
        });
    Ok(())
}

#[spacetimedb::reducer]
pub fn claim_monument_job(
    ctx: &ReducerContext,
    npc_id: String,
    job_id: String,
) -> Result<(), String> {
    let job = contact_job(ctx, &npc_id, &job_id)?;
    let table = ctx.db.neutral_quest_progress();
    let mut progress = table
        .id()
        .find(progress_id(ctx.sender(), &job_id))
        .ok_or("Accept the job first.")?;
    if progress.claimed {
        return Ok(());
    }
    if progress.count < job.count {
        return Err("Finish the work before collecting the reward.".into());
    }
    award_quest_rewards(ctx, ctx.sender(), job.xp, job.shards)?;
    progress.claimed = true;
    table.id().update(progress);
    Ok(())
}

pub(crate) fn track(
    ctx: &ReducerContext,
    player_id: Identity,
    objective: &QuestObjectiveType,
    target: Option<&str>,
    amount: u32,
) {
    let progress = ctx.db.neutral_quest_progress();
    for mut row in progress.player_id().filter(player_id) {
        if row.claimed {
            continue;
        }
        let Some(npc) = ctx.db.neutral_npc().id().find(&row.npc_id) else {
            continue;
        };
        let Some(job) = npc.jobs.iter().find(|job| job.id == row.job_id) else {
            continue;
        };
        if row.count < job.count
            && *objective == job.objective
            && matches_objective(objective, target, &job.objective, job.target.as_deref())
        {
            row.count = row.count.saturating_add(amount).min(job.count);
            progress.id().update(row);
        }
    }
}
