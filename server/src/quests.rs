/******************************************************************************
 *                                                                            *
 * Quest System - Tutorial & Daily Quests                                      *
 *                                                                            *
 * Handles:                                                                   *
 * - Tutorial quests (sequential, one-time, teaches game basics)              *
 * - Daily quests (random pool, resets daily, rewards XP + shards)            *
 * - Quest progress tracking                                                  *
 * - SOVA announcements for quest events                                      *
 *                                                                            *
 ******************************************************************************/

use spacetimedb::{Identity, Timestamp, ReducerContext, Table, SpacetimeType};
use log;
use rand::Rng;

// Import table traits
use crate::quests::tutorial_quest_definition as TutorialQuestDefinitionTableTrait;
use crate::quests::daily_quest_definition as DailyQuestDefinitionTableTrait;
use crate::quests::player_tutorial_progress as PlayerTutorialProgressTableTrait;
use crate::quests::player_daily_quest as PlayerDailyQuestTableTrait;
use crate::quests::quest_completion_notification as QuestCompletionNotificationTableTrait;
use crate::quests::quest_progress_notification as QuestProgressNotificationTableTrait;
use crate::quests::sova_quest_message as SovaQuestMessageTableTrait;
use crate::player_progression::player_stats as PlayerStatsTableTrait;
use crate::player_progression::{award_xp, get_or_init_player_stats};
use crate::alk::player_shard_balance as PlayerShardBalanceTableTrait;
use crate::world_state::world_state as WorldStateTableTrait;
use crate::player as PlayerTableTrait;
use crate::items::{inventory_item as InventoryItemTableTrait, item_definition as ItemDefinitionTableTrait};
use crate::models::ItemLocation;

// ============================================================================
// CONSTANTS
// ============================================================================

/// Number of daily quests to assign to each player
pub const DAILY_QUESTS_PER_PLAYER: usize = 5;

/// XP multiplier for daily quests (base * difficulty)
pub const DAILY_QUEST_XP_BASE: u64 = 25;

/// Shard multiplier for daily quests (base * difficulty)
pub const DAILY_QUEST_SHARD_BASE: u64 = 15;

// ============================================================================
// ENUMS
// ============================================================================

/// Quest objective types - what action completes the quest
#[derive(SpacetimeType, Clone, Debug, PartialEq, Eq)]
pub enum QuestObjectiveType {
    // Resource gathering - AMOUNT collected
    GatherWood,           // Track actual wood amount gathered (e.g., "gather 400 wood")
    GatherStone,          // Track actual stone amount gathered (e.g., "mine 200 stone")
    GatherFiber,          // Pick fiber from ground
    HarvestPlant,         // Pick any harvestable plant
    HarvestSpecificPlant, // Pick a specific plant type (uses target_id)
    MineCoral,            // Mine coral underwater
    
    // Resource node destruction - NODE count
    ChopTree,             // Track trees destroyed (e.g., "chop down 10 trees")
    MineStoneNode,        // Track stone nodes destroyed (e.g., "deplete 5 stone nodes")
    
    // Crafting
    CraftAnyItem,         // Craft any item
    CraftSpecificItem,    // Craft a specific item (uses target_id = item_def_name)
    
    // Item Collection (from any source - looting, gathering, crafting output, etc.)
    CollectSpecificItem,  // Collect a specific item (uses target_id = item_def_name)
    
    // Building
    PlaceStructure,       // Place any structure
    PlaceSpecificStructure, // Place specific structure type (uses target_id)
    
    // Combat
    KillAnyAnimal,        // Kill any animal
    KillSpecificAnimal,   // Kill specific animal type (uses target_id)
    KillWithWeaponType,   // Kill with specific weapon category (uses target_id = "bow", "melee", etc.)
    
    // Fishing
    CatchAnyFish,         // Catch any fish
    CatchSpecificFish,    // Catch specific fish type (uses target_id)
    
    // Survival
    SurviveMinutes,       // Survive for X minutes
    EatFood,              // Consume food items
    DrinkWater,           // Consume drink items
    
    // Exploration
    DiscoverCairn,        // Discover a cairn
    TravelDistance,       // Travel X distance (in tiles/units)
    
    // Economy
    DeliverAlkContract,   // Complete an ALK contract
    EarnShards,           // Earn memory shards (from any source)
    
    // Farming
    PlantSeed,            // Plant any seed
    HarvestCrop,          // Harvest a planted crop
    
    // Brewing
    CompleteBrew,         // Complete any brew
    
    // Special tutorial objectives
    OpenInventory,        // Open inventory (client-side tracked)
    UseHotbar,            // Use an item from hotbar
    EquipArmor,           // Equip any armor piece
    EquipWeapon,          // Equip any weapon
    
    // Specific building placements (for tutorial)
    PlaceShelter,         // Place a shelter specifically
    PlaceCampfire,        // Place a campfire specifically
    PlaceSleepingBag,     // Place a sleeping bag specifically
    PlaceStorageBox,      // Place any storage box
    PlaceFurnace,         // Place a furnace specifically
}

/// Quest difficulty - affects rewards
#[derive(SpacetimeType, Clone, Debug, PartialEq, Eq)]
pub enum QuestDifficulty {
    Tutorial,   // No difficulty scaling (fixed rewards)
    Easy,       // 1x multiplier
    Medium,     // 1.5x multiplier
    Hard,       // 2x multiplier
    Expert,     // 3x multiplier
}

/// Quest status
#[derive(SpacetimeType, Clone, Debug, PartialEq, Eq)]
pub enum QuestStatus {
    Locked,       // Prerequisites not met (tutorial only)
    Available,    // Can be started
    InProgress,   // Currently tracking
    Completed,    // Finished, rewards claimed
    Expired,      // Daily quest expired without completion
}

/// How multiple objectives combine for quest completion
#[derive(SpacetimeType, Clone, Debug, PartialEq, Eq)]
pub enum ObjectiveLogic {
    And,         // All objectives must complete (primary + secondary + tertiary)
    Or,          // Any objective completes the quest
    PrimaryOnly, // Only primary objective required; secondary/tertiary are optional tracking
}

// ============================================================================
// TABLES - DEFINITIONS (Seeded at init)
// ============================================================================

/// Tutorial Quest Definition - sequential quests that teach gameplay
#[spacetimedb::table(accessor = tutorial_quest_definition, public)]
#[derive(Clone, Debug)]
pub struct TutorialQuestDefinition {
    #[primary_key]
    pub id: String,               // e.g., "tutorial_01_gather_sticks"
    pub order_index: u32,         // Sequential order (0, 1, 2, ...)
    pub name: String,             // Display name
    pub description: String,      // What to do
    
    // Primary objective
    pub objective_type: QuestObjectiveType,
    pub target_id: Option<String>, // For specific item/animal/etc.
    pub target_amount: u32,       // How many to complete
    
    // Secondary objective (optional)
    pub secondary_objective_type: Option<QuestObjectiveType>,
    pub secondary_target_id: Option<String>,
    pub secondary_target_amount: Option<u32>,
    
    // Tertiary objective (optional - for quests with 3 objectives)
    pub tertiary_objective_type: Option<QuestObjectiveType>,
    pub tertiary_target_id: Option<String>,
    pub tertiary_target_amount: Option<u32>,
    
    // Optional flags - when true, that objective is NOT required for completion (just tracking/guidance)
    pub secondary_optional: bool,  // If true, secondary objective is optional
    pub tertiary_optional: bool,   // If true, tertiary objective is optional
    
    pub objective_logic: ObjectiveLogic,  // And = all required (respects optional flags), Or = any completes quest
    
    pub xp_reward: u64,
    pub shard_reward: u64,
    pub unlock_recipe: Option<String>, // Recipe ID to unlock on completion
    
    // SOVA dialogue
    pub sova_start_message: String,    // Message when quest becomes available
    pub sova_complete_message: String, // Message when quest is completed
    pub sova_hint_message: String,     // Hint if player is stuck
}

/// Daily Quest Definition - pool of possible daily quests
#[spacetimedb::table(accessor = daily_quest_definition, public)]
#[derive(Clone, Debug)]
pub struct DailyQuestDefinition {
    #[primary_key]
    pub id: String,               // e.g., "daily_catch_5_fish"
    pub name: String,
    pub description: String,
    pub objective_type: QuestObjectiveType,
    pub target_id: Option<String>,
    pub target_amount: u32,
    pub difficulty: QuestDifficulty,
    pub base_xp_reward: u64,      // Multiplied by difficulty
    pub base_shard_reward: u64,   // Multiplied by difficulty
}

// ============================================================================
// TABLES - PLAYER PROGRESS
// ============================================================================

/// Player Tutorial Progress - tracks tutorial quest completion
#[spacetimedb::table(
    accessor = player_tutorial_progress,
    public,
    index(accessor = idx_tutorial_player, name = "idx_tutorial_player", btree(columns = [player_id]))
)]
#[derive(Clone, Debug)]
pub struct PlayerTutorialProgress {
    #[primary_key]
    pub player_id: Identity,
    pub current_quest_index: u32,      // Which tutorial quest they're on
    pub current_quest_progress: u32,   // Progress toward primary objective
    pub secondary_quest_progress: u32, // Progress toward secondary objective (if any)
    pub tertiary_quest_progress: u32,  // Progress toward tertiary objective (if any)
    pub completed_quest_ids: String,   // Comma-separated list of completed quest IDs
    pub tutorial_completed: bool,      // All tutorial quests done
    pub last_hint_shown: Option<Timestamp>, // Rate limit hints
    pub updated_at: Timestamp,
}

/// Player Daily Quest - assigned daily quests for a player
#[spacetimedb::table(
    accessor = player_daily_quest,
    public,
    index(accessor = idx_daily_player, name = "idx_daily_player", btree(columns = [player_id])),
    index(accessor = idx_daily_day, name = "idx_daily_day", btree(columns = [assigned_day]))
)]
#[derive(Clone, Debug)]
pub struct PlayerDailyQuest {
    #[primary_key]
    #[auto_inc]
    pub id: u64,
    pub player_id: Identity,
    pub quest_def_id: String,         // Reference to DailyQuestDefinition
    pub assigned_day: u32,            // World day when assigned
    pub current_progress: u32,        // Progress toward completion
    pub target_amount: u32,           // Copied from definition
    pub status: QuestStatus,
    pub xp_reward: u64,               // Calculated reward
    pub shard_reward: u64,            // Calculated reward
    pub completed_at: Option<Timestamp>,
}

// ============================================================================
// TABLES - NOTIFICATIONS
// ============================================================================

/// Quest Completion Notification - sent to client for celebration UI
#[spacetimedb::table(accessor = quest_completion_notification, public)]
#[derive(Clone, Debug)]
pub struct QuestCompletionNotification {
    #[primary_key]
    #[auto_inc]
    pub id: u64,
    pub player_id: Identity,
    pub quest_name: String,
    pub quest_type: String,           // "tutorial" or "daily"
    pub xp_awarded: u64,
    pub shards_awarded: u64,
    pub unlocked_recipe: Option<String>,
    pub completed_at: Timestamp,
}

/// Quest Progress Notification - milestone updates
#[spacetimedb::table(accessor = quest_progress_notification, public)]
#[derive(Clone, Debug)]
pub struct QuestProgressNotification {
    #[primary_key]
    #[auto_inc]
    pub id: u64,
    pub player_id: Identity,
    pub quest_name: String,
    pub current_progress: u32,
    pub target_amount: u32,
    pub milestone_percent: u32,       // 25, 50, 75, etc.
    pub notified_at: Timestamp,
}

/// SOVA Quest Message - special messages from SOVA about quests
/// These get routed to the SOVA chat tab on the client
#[spacetimedb::table(accessor = sova_quest_message, public)]
#[derive(Clone, Debug)]
pub struct SovaQuestMessage {
    #[primary_key]
    #[auto_inc]
    pub id: u64,
    pub player_id: Identity,
    pub message: String,
    pub message_type: String,         // "quest_start", "quest_complete", "quest_hint", "quest_unlock"
    pub audio_file: Option<String>,   // Path to SOVA voice file (e.g., "sova_mission_complete.mp3")
    pub sent_at: Timestamp,
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/// Calculate reward multiplier based on difficulty
fn get_difficulty_multiplier(difficulty: &QuestDifficulty) -> f32 {
    match difficulty {
        QuestDifficulty::Tutorial => 1.0,
        QuestDifficulty::Easy => 1.0,
        QuestDifficulty::Medium => 1.5,
        QuestDifficulty::Hard => 2.0,
        QuestDifficulty::Expert => 3.0,
    }
}

/// Count how many of a specific item (by name) the player has in their actual inventory (inventory slots, hotbar, equipped).
/// Does NOT include items in containers (campfires, furnaces, storage boxes, etc.).
fn count_player_item_by_name(ctx: &ReducerContext, player_id: Identity, item_name: &str) -> u32 {
    let item_defs = ctx.db.item_definition();
    let item_def = match item_defs.iter().find(|d| d.name == item_name) {
        Some(d) => d,
        None => return 0,
    };
    let item_def_id = item_def.id;
    let inventory_table = ctx.db.inventory_item();
    inventory_table.iter()
        .filter(|item| {
            let owner = match &item.location {
                ItemLocation::Inventory(data) => data.owner_id,
                ItemLocation::Hotbar(data) => data.owner_id,
                ItemLocation::Equipped(data) => data.owner_id,
                ItemLocation::Container(_) | ItemLocation::Dropped(_) | ItemLocation::Unknown => return false,
            };
            owner == player_id && item.item_def_id == item_def_id
        })
        .map(|item| item.quantity)
        .sum()
}

/// Reconcile tutorial quest progress with player's current inventory.
/// If the current quest requires items (Wood, Stone, specific items, crafted items),
/// count what the player already has and update progress so they get credit without re-gathering.
/// Called on client connect so returning players with existing inventory progress immediately.
/// Uses a loop (not recursion) to handle players who have items for multiple quests - avoids Wasm stack overflow.
pub fn reconcile_tutorial_quest_progress(ctx: &ReducerContext, player_id: Identity) -> Result<(), String> {
    let progress_table = ctx.db.player_tutorial_progress();
    let quest_defs: Vec<TutorialQuestDefinition> = ctx.db.tutorial_quest_definition().iter().collect();
    loop {
        let mut progress = get_or_init_tutorial_progress(ctx, player_id);
        if progress.tutorial_completed {
            return Ok(());
        }
        let current_quest = match quest_defs.iter().find(|q| q.order_index == progress.current_quest_index) {
            Some(q) => q,
            None => return Ok(()),
        };
        let mut updated = false;
        // Primary: GatherWood, GatherStone, CollectSpecificItem, CraftSpecificItem, HarvestSpecificPlant
        // ChopTree/MineStoneNode: credit from wood/stone as heuristic (having resources implies prior gathering)
        // HarvestSpecificPlant "Beach Lyme Grass": credit from Plant Fiber count (45 fiber ≈ 3 harvests @ 15 each)
        let (primary_item_name, primary_credit_from_count, primary_credit_divisor) = match &current_quest.objective_type {
            QuestObjectiveType::GatherWood => (Some("Wood"), true, 1u32),
            QuestObjectiveType::GatherStone => (Some("Stone"), true, 1u32),
            QuestObjectiveType::ChopTree => (Some("Wood"), true, 40u32),  // Heuristic: ~40 wood/tree
            QuestObjectiveType::MineStoneNode => (Some("Stone"), true, 50u32),  // Heuristic: ~50 stone/node
            QuestObjectiveType::CollectSpecificItem | QuestObjectiveType::CraftSpecificItem => (current_quest.target_id.as_deref(), true, 1u32),
            QuestObjectiveType::HarvestSpecificPlant if current_quest.target_id.as_deref() == Some("Beach Lyme Grass") => {
                // 3 Beach Lyme Grass ≈ 45 Plant Fiber (15 per harvest); credit primary from fiber count
                (Some("Plant Fiber"), true, 15u32)
            }
            _ => (None, false, 1u32),
        };
        if let (Some(name), true, divisor) = (primary_item_name, primary_credit_from_count, primary_credit_divisor) {
            let count = count_player_item_by_name(ctx, player_id, name);
            // ChopTree/MineStoneNode: heuristic - divisor credits per unit; any amount credits at least 1
            // HarvestSpecificPlant "Beach Lyme Grass": 45 fiber / 15 = 3 harvests
            let credit = if divisor > 1 {
                (count / divisor).max(if count > 0 { 1 } else { 0 }).min(current_quest.target_amount)
            } else {
                count.min(current_quest.target_amount)
            };
            if credit > progress.current_quest_progress {
                progress.current_quest_progress = credit;
                updated = true;
            }
        }
        // Secondary - GatherWood/GatherStone use implicit target; Collect/Craft use secondary_target_id
        if let Some(ref obj_type) = &current_quest.secondary_objective_type {
            let sec_item_name = match obj_type {
                QuestObjectiveType::GatherWood => Some("Wood"),
                QuestObjectiveType::GatherStone => Some("Stone"),
                QuestObjectiveType::CollectSpecificItem | QuestObjectiveType::CraftSpecificItem => current_quest.secondary_target_id.as_deref(),
                _ => None,
            };
            if let (Some(name), Some(sec_target)) = (sec_item_name, current_quest.secondary_target_amount) {
                let count = count_player_item_by_name(ctx, player_id, name);
                let credit = count.min(sec_target);
                if credit > progress.secondary_quest_progress {
                    progress.secondary_quest_progress = credit;
                    updated = true;
                }
            }
        }
        // Tertiary - same pattern
        if let Some(ref obj_type) = &current_quest.tertiary_objective_type {
            let tert_item_name = match obj_type {
                QuestObjectiveType::GatherWood => Some("Wood"),
                QuestObjectiveType::GatherStone => Some("Stone"),
                QuestObjectiveType::CollectSpecificItem | QuestObjectiveType::CraftSpecificItem => current_quest.tertiary_target_id.as_deref(),
                _ => None,
            };
            if let (Some(name), Some(tert_target)) = (tert_item_name, current_quest.tertiary_target_amount) {
                let count = count_player_item_by_name(ctx, player_id, name);
                let credit = count.min(tert_target);
                if credit > progress.tertiary_quest_progress {
                    progress.tertiary_quest_progress = credit;
                    updated = true;
                }
            }
        }
        if updated {
            progress.updated_at = ctx.timestamp;
        }
        // Check completion (Or logic: only consider objectives that exist - same fix as track_tutorial_progress)
        let primary_complete = progress.current_quest_progress >= current_quest.target_amount;
        let secondary_complete = match current_quest.secondary_target_amount {
            Some(t) => progress.secondary_quest_progress >= t,
            None => true,
        };
        let tertiary_complete = match current_quest.tertiary_target_amount {
            Some(t) => progress.tertiary_quest_progress >= t,
            None => true,
        };
        let secondary_satisfied = current_quest.secondary_optional || secondary_complete;
        let tertiary_satisfied = current_quest.tertiary_optional || tertiary_complete;
        let quest_complete = match current_quest.objective_logic {
            ObjectiveLogic::And => primary_complete && secondary_satisfied && tertiary_satisfied,
            ObjectiveLogic::Or => {
                let sec = current_quest.secondary_target_amount.map_or(false, |t| progress.secondary_quest_progress >= t);
                let tert = current_quest.tertiary_target_amount.map_or(false, |t| progress.tertiary_quest_progress >= t);
                primary_complete || sec || tert
            }
            ObjectiveLogic::PrimaryOnly => primary_complete,
        };
        if quest_complete {
            complete_tutorial_quest(ctx, player_id, &mut progress, current_quest)?;
            // Loop to check next quest - player may have items for it too (no recursion)
        } else {
            if updated {
                progress_table.player_id().update(progress);
            }
            return Ok(());
        }
    }
}

/// Get or initialize player tutorial progress
pub fn get_or_init_tutorial_progress(ctx: &ReducerContext, player_id: Identity) -> PlayerTutorialProgress {
    let table = ctx.db.player_tutorial_progress();
    
    if let Some(progress) = table.player_id().find(&player_id) {
        return progress;
    }
    
    // Initialize new progress
    let new_progress = PlayerTutorialProgress {
        player_id,
        current_quest_index: 0,
        current_quest_progress: 0,
        secondary_quest_progress: 0,
        tertiary_quest_progress: 0,
        completed_quest_ids: String::new(),
        tutorial_completed: false,
        last_hint_shown: None,
        updated_at: ctx.timestamp,
    };
    
    table.insert(new_progress.clone());
    log::info!("[Quests] Initialized tutorial progress for player {:?}", player_id);
    
    new_progress
}

/// Send a SOVA quest message to a player
pub fn send_sova_quest_message(
    ctx: &ReducerContext,
    player_id: Identity,
    message: &str,
    message_type: &str,
    audio_file: Option<&str>,
) {
    let msg = SovaQuestMessage {
        id: 0,
        player_id,
        message: message.to_string(),
        message_type: message_type.to_string(),
        audio_file: audio_file.map(|s| s.to_string()),
        sent_at: ctx.timestamp,
    };
    ctx.db.sova_quest_message().insert(msg);
    log::info!("[SOVA Quest] Sent '{}' message to {:?}: {}", message_type, player_id, message);
}

/// Award quest rewards (XP + shards)
pub(crate) fn award_quest_rewards(
    ctx: &ReducerContext,
    player_id: Identity,
    xp: u64,
    shards: u64,
) -> Result<(), String> {
    // Award XP
    if xp > 0 {
        award_xp(ctx, player_id, xp)?;
    }
    
    // Award shards
    if shards > 0 {
        let shard_table = ctx.db.player_shard_balance();
        if let Some(mut balance) = shard_table.player_id().find(&player_id) {
            balance.balance += shards;
            balance.total_earned += shards;
            balance.last_transaction = ctx.timestamp;
            shard_table.player_id().update(balance);
        } else {
            // Create new balance
            let new_balance = crate::alk::PlayerShardBalance {
                player_id,
                balance: shards,
                total_earned: shards,
                total_spent: 0,
                last_transaction: ctx.timestamp,
            };
            shard_table.insert(new_balance);
        }
    }
    
    Ok(())
}

// ============================================================================
// QUEST TRACKING FUNCTIONS (Called from other modules)
// ============================================================================

/// Track progress for a quest objective
/// This is the main entry point called from other modules (crafting, combat, etc.)
pub fn track_quest_progress(
    ctx: &ReducerContext,
    player_id: Identity,
    objective_type: QuestObjectiveType,
    target_id: Option<&str>,
    amount: u32,
) -> Result<(), String> {
    // Track tutorial quest progress
    track_tutorial_progress(ctx, player_id, &objective_type, target_id, amount)?;
    
    // Track daily quest progress
    track_daily_progress(ctx, player_id, &objective_type, target_id, amount)?;
    crate::neutral_quests::track(ctx, player_id, &objective_type, target_id, amount);
    
    Ok(())
}

/// Track tutorial quest progress
fn track_tutorial_progress(
    ctx: &ReducerContext,
    player_id: Identity,
    objective_type: &QuestObjectiveType,
    target_id: Option<&str>,
    amount: u32,
) -> Result<(), String> {
    let progress_table = ctx.db.player_tutorial_progress();
    let mut progress = get_or_init_tutorial_progress(ctx, player_id);
    
    // Already completed tutorial?
    if progress.tutorial_completed {
        return Ok(());
    }
    
    // Get current tutorial quest
    let quest_defs: Vec<TutorialQuestDefinition> = ctx.db.tutorial_quest_definition().iter().collect();
    let current_quest = quest_defs.iter()
        .find(|q| q.order_index == progress.current_quest_index);
    
    let quest = match current_quest {
        Some(q) => q,
        None => {
            // No more quests - tutorial complete!
            progress.tutorial_completed = true;
            progress.updated_at = ctx.timestamp;
            progress_table.player_id().update(progress);
            
            send_sova_quest_message(
                ctx,
                player_id,
                "Tutorial complete, agent. You're ready for the real challenges ahead. Good luck out there.",
                "tutorial_complete",
                Some("sova_mission_complete.mp3"),
            );
            // Unlock daily training - assign quests immediately
            if let Err(e) = assign_daily_quests(ctx, player_id) {
                log::warn!("[Quests] Failed to assign daily quests after calibration: {}", e);
            }
            return Ok(());
        }
    };
    
    // Check if this action matches the PRIMARY objective
    let matches_primary = matches_objective(
        objective_type,
        target_id,
        &quest.objective_type,
        quest.target_id.as_deref(),
    );
    
    // Check if this action matches the SECONDARY objective (if any)
    let matches_secondary = if let Some(ref secondary_obj) = quest.secondary_objective_type {
        matches_objective(
            objective_type,
            target_id,
            secondary_obj,
            quest.secondary_target_id.as_deref(),
        )
    } else {
        false
    };
    
    // Check if this action matches the TERTIARY objective (if any)
    let matches_tertiary = if let Some(ref tertiary_obj) = quest.tertiary_objective_type {
        matches_objective(
            objective_type,
            target_id,
            tertiary_obj,
            quest.tertiary_target_id.as_deref(),
        )
    } else {
        false
    };
    
    // If action doesn't match any objective, skip
    if !matches_primary && !matches_secondary && !matches_tertiary {
        return Ok(());
    }
    
    let mut updated = false;
    
    // Update primary progress if applicable
    if matches_primary && progress.current_quest_progress < quest.target_amount {
        progress.current_quest_progress += amount;
        updated = true;
        
        // Check for milestone notifications (50%) on primary
        let prev_percent = ((progress.current_quest_progress.saturating_sub(amount)) as f32 / quest.target_amount as f32 * 100.0) as u32;
        let curr_percent = (progress.current_quest_progress as f32 / quest.target_amount as f32 * 100.0) as u32;
        
        if prev_percent < 50 && curr_percent >= 50 && curr_percent < 100 {
            let notif = QuestProgressNotification {
                id: 0,
                player_id,
                quest_name: format!("{} (Primary)", quest.name),
                current_progress: progress.current_quest_progress,
                target_amount: quest.target_amount,
                milestone_percent: 50,
                notified_at: ctx.timestamp,
            };
            ctx.db.quest_progress_notification().insert(notif);
        }
    }
    
    // Update secondary progress if applicable
    if matches_secondary {
        if let Some(secondary_target) = quest.secondary_target_amount {
            if progress.secondary_quest_progress < secondary_target {
                progress.secondary_quest_progress += amount;
                updated = true;
                
                // Check for milestone notifications (50%) on secondary
                let prev_percent = ((progress.secondary_quest_progress.saturating_sub(amount)) as f32 / secondary_target as f32 * 100.0) as u32;
                let curr_percent = (progress.secondary_quest_progress as f32 / secondary_target as f32 * 100.0) as u32;
                
                if prev_percent < 50 && curr_percent >= 50 && curr_percent < 100 {
                    let notif = QuestProgressNotification {
                        id: 0,
                        player_id,
                        quest_name: format!("{} (Secondary)", quest.name),
                        current_progress: progress.secondary_quest_progress,
                        target_amount: secondary_target,
                        milestone_percent: 50,
                        notified_at: ctx.timestamp,
                    };
                    ctx.db.quest_progress_notification().insert(notif);
                }
            }
        }
    }
    
    // Update tertiary progress if applicable
    if matches_tertiary {
        if let Some(tertiary_target) = quest.tertiary_target_amount {
            if progress.tertiary_quest_progress < tertiary_target {
                progress.tertiary_quest_progress += amount;
                updated = true;
                
                // Check for milestone notifications (50%) on tertiary
                let prev_percent = ((progress.tertiary_quest_progress.saturating_sub(amount)) as f32 / tertiary_target as f32 * 100.0) as u32;
                let curr_percent = (progress.tertiary_quest_progress as f32 / tertiary_target as f32 * 100.0) as u32;
                
                if prev_percent < 50 && curr_percent >= 50 && curr_percent < 100 {
                    let notif = QuestProgressNotification {
                        id: 0,
                        player_id,
                        quest_name: format!("{} (Tertiary)", quest.name),
                        current_progress: progress.tertiary_quest_progress,
                        target_amount: tertiary_target,
                        milestone_percent: 50,
                        notified_at: ctx.timestamp,
                    };
                    ctx.db.quest_progress_notification().insert(notif);
                }
            }
        }
    }
    
    if !updated {
        return Ok(());
    }
    
    progress.updated_at = ctx.timestamp;
    
    // Check for completion based on objective_logic
    let primary_complete = progress.current_quest_progress >= quest.target_amount;
    let secondary_complete = match quest.secondary_target_amount {
        Some(target) => progress.secondary_quest_progress >= target,
        None => true, // No secondary objective = doesn't block And; for Or, we exclude it
    };
    let tertiary_complete = match quest.tertiary_target_amount {
        Some(target) => progress.tertiary_quest_progress >= target,
        None => true, // No tertiary objective = doesn't block And; for Or, we exclude it
    };
    
    // For And logic, respect optional flags - optional objectives don't block completion
    let secondary_satisfied = quest.secondary_optional || secondary_complete;
    let tertiary_satisfied = quest.tertiary_optional || tertiary_complete;
    
    // Or logic: only consider objectives that EXIST. "None => true" above would incorrectly
    // make quests with no tertiary complete instantly (e.g. Coastal Foraging).
    let quest_complete = match quest.objective_logic {
        ObjectiveLogic::And => primary_complete && secondary_satisfied && tertiary_satisfied,  // Required objectives must complete
        ObjectiveLogic::Or => {
            let sec = quest.secondary_target_amount.map_or(false, |t| progress.secondary_quest_progress >= t);
            let tert = quest.tertiary_target_amount.map_or(false, |t| progress.tertiary_quest_progress >= t);
            primary_complete || sec || tert
        }
        ObjectiveLogic::PrimaryOnly => primary_complete,  // Only primary required (legacy, prefer using optional flags)
    };
    
    if quest_complete {
        complete_tutorial_quest(ctx, player_id, &mut progress, quest)?;
        // Reconcile the NEW quest so existing inventory (Rope, hatchets, pickaxes, etc.) gets credited
        reconcile_tutorial_quest_progress(ctx, player_id)?;
    } else {
        progress_table.player_id().update(progress);
    }
    
    Ok(())
}

/// Helper function to check if an action matches an objective
pub(crate) fn matches_objective(
    action_type: &QuestObjectiveType,
    action_target: Option<&str>,
    objective_type: &QuestObjectiveType,
    objective_target: Option<&str>,
) -> bool {
    // CollectSpecificItem (pickup/find) also satisfies CraftSpecificItem - having the item counts
    // e.g. Rope from barrel, Stone Hatchet from loot, etc.
    if *action_type == QuestObjectiveType::CollectSpecificItem
        && *objective_type == QuestObjectiveType::CraftSpecificItem
    {
        if let (Some(at), Some(ot)) = (action_target, objective_target) {
            return at == ot;
        }
    }
    // Must match objective type
    if action_type != objective_type {
        return false;
    }
    
    // GatherStone and GatherWood have IMPLICIT targets - only "Stone" and "Wood" count
    // (Metal Ore, Sulfur Ore, Memory Shard, etc. must NOT credit GatherStone)
    match objective_type {
        QuestObjectiveType::GatherStone => {
            return matches!(action_target, Some("Stone"));
        }
        QuestObjectiveType::GatherWood => {
            return matches!(action_target, Some("Wood"));
        }
        _ => {}
    }
    
    // If objective requires a specific target, check it
    if let Some(quest_target) = objective_target {
        match action_target {
            Some(target) if target == quest_target => true,
            _ => false,
        }
    } else {
        // No specific target required
        true
    }
}

/// Complete a tutorial quest and move to next
fn complete_tutorial_quest(
    ctx: &ReducerContext,
    player_id: Identity,
    progress: &mut PlayerTutorialProgress,
    quest: &TutorialQuestDefinition,
) -> Result<(), String> {
    let progress_table = ctx.db.player_tutorial_progress();
    
    // Award rewards
    award_quest_rewards(ctx, player_id, quest.xp_reward, quest.shard_reward)?;
    
    // Record completion
    if !progress.completed_quest_ids.is_empty() {
        progress.completed_quest_ids.push(',');
    }
    progress.completed_quest_ids.push_str(&quest.id);
    
    // Send completion notification
    let completion_notif = QuestCompletionNotification {
        id: 0,
        player_id,
        quest_name: quest.name.clone(),
        quest_type: "tutorial".to_string(),
        xp_awarded: quest.xp_reward,
        shards_awarded: quest.shard_reward,
        unlocked_recipe: quest.unlock_recipe.clone(),
        completed_at: ctx.timestamp,
    };
    ctx.db.quest_completion_notification().insert(completion_notif);
    
    // Send SOVA completion message
    send_sova_quest_message(
        ctx,
        player_id,
        &quest.sova_complete_message,
        "quest_complete",
        Some("sova_mission_complete.mp3"),
    );
    
    // Move to next quest
    progress.current_quest_index += 1;
    progress.current_quest_progress = 0;
    progress.secondary_quest_progress = 0;  // Reset secondary progress for next quest
    progress.tertiary_quest_progress = 0;   // Reset tertiary progress for next quest
    progress.updated_at = ctx.timestamp;
    
    // Check if there's a next quest and announce it (text only - quest_complete sound already played)
    let quest_defs: Vec<TutorialQuestDefinition> = ctx.db.tutorial_quest_definition().iter().collect();
    if let Some(next_quest) = quest_defs.iter().find(|q| q.order_index == progress.current_quest_index) {
        send_sova_quest_message(
            ctx,
            player_id,
            &next_quest.sova_start_message,
            "quest_start",
            None, // No audio - quest_complete sound already played, text is sufficient
        );
        // NOTE: Do NOT call reconcile from here - causes recursion/stack overflow when player
        // has items for multiple quests. Reconcile runs on client_connect instead.
    } else {
        // Tutorial complete!
        progress.tutorial_completed = true;
        send_sova_quest_message(
            ctx,
            player_id,
            "Outstanding work, agent. Tutorial complete. You're ready for the real challenges ahead.",
            "tutorial_complete",
            None, // No audio - quest_complete sound already played
        );
        // Unlock daily training - assign quests immediately
        if let Err(e) = assign_daily_quests(ctx, player_id) {
            log::warn!("[Quests] Failed to assign daily quests after calibration: {}", e);
        }
    }
    
    progress_table.player_id().update(progress.clone());
    
    log::info!("[Quests] Player {:?} completed tutorial quest: {}", player_id, quest.name);
    
    Ok(())
}

/// Track daily quest progress
fn track_daily_progress(
    ctx: &ReducerContext,
    player_id: Identity,
    objective_type: &QuestObjectiveType,
    target_id: Option<&str>,
    amount: u32,
) -> Result<(), String> {
    let daily_table = ctx.db.player_daily_quest();
    
    // Get current world day (cycle_count = number of full day cycles)
    let world_day = ctx.db.world_state().iter().next()
        .map(|ws| ws.cycle_count)
        .unwrap_or(0);
    
    // Find matching active daily quests for this player
    let daily_quests: Vec<PlayerDailyQuest> = daily_table.iter()
        .filter(|q| q.player_id == player_id)
        .collect();
    
    for mut quest in daily_quests {
        // Skip if not today's quest or already completed/expired
        if quest.assigned_day != world_day {
            continue;
        }
        if quest.status != QuestStatus::InProgress && quest.status != QuestStatus::Available {
            continue;
        }
        
        // Get the quest definition
        let quest_def = ctx.db.daily_quest_definition().id().find(&quest.quest_def_id);
        let def = match quest_def {
            Some(d) => d,
            None => continue,
        };
        
        // Check if this action matches the quest objective
        if def.objective_type != *objective_type {
            continue;
        }
        
        // Check target_id if required
        if let Some(quest_target) = &def.target_id {
            if let Some(action_target) = target_id {
                if quest_target != action_target {
                    continue;
                }
            } else {
                continue;
            }
        }
        
        // Update status to in progress if just starting
        if quest.status == QuestStatus::Available {
            quest.status = QuestStatus::InProgress;
        }
        
        // Update progress
        quest.current_progress += amount;
        
        // Check for completion
        if quest.current_progress >= quest.target_amount {
            quest.status = QuestStatus::Completed;
            quest.completed_at = Some(ctx.timestamp);
            
            // Award rewards
            award_quest_rewards(ctx, player_id, quest.xp_reward, quest.shard_reward)?;
            
            // Send completion notification
            let completion_notif = QuestCompletionNotification {
                id: 0,
                player_id,
                quest_name: def.name.clone(),
                quest_type: "daily".to_string(),
                xp_awarded: quest.xp_reward,
                shards_awarded: quest.shard_reward,
                unlocked_recipe: None,
                completed_at: ctx.timestamp,
            };
            ctx.db.quest_completion_notification().insert(completion_notif);
            
            log::info!("[Quests] Player {:?} completed daily quest: {}", player_id, def.name);
        }
        
        // Update the quest record
        daily_table.id().update(quest);
    }
    
    Ok(())
}

// ============================================================================
// DAILY QUEST ASSIGNMENT
// ============================================================================

/// Assign daily quests to a player (called on login or day change)
/// Daily training is only available after completing all primary missions (calibration).
pub fn assign_daily_quests(ctx: &ReducerContext, player_id: Identity) -> Result<(), String> {
    // Require calibration (all primary/tutorial quests) complete before assigning daily quests
    let progress = get_or_init_tutorial_progress(ctx, player_id);
    if !progress.tutorial_completed {
        log::info!("[Quests] Skipping daily quest assignment for {:?} - calibration not complete", player_id);
        return Ok(());
    }
    
    let daily_table = ctx.db.player_daily_quest();
    let def_table = ctx.db.daily_quest_definition();
    
    // Get current world day (cycle_count = number of full day cycles)
    let world_day = ctx.db.world_state().iter().next()
        .map(|ws| ws.cycle_count)
        .unwrap_or(0);
    
    // Check if player already has quests for today
    let existing_today: Vec<PlayerDailyQuest> = daily_table.iter()
        .filter(|q| q.player_id == player_id && q.assigned_day == world_day)
        .collect();
    
    if !existing_today.is_empty() {
        return Ok(()); // Already has today's quests
    }
    
    // Delete ALL old quests from previous days (clean slate for new day)
    // This prevents quest accumulation across multiple days
    let old_quests: Vec<PlayerDailyQuest> = daily_table.iter()
        .filter(|q| q.player_id == player_id && q.assigned_day < world_day)
        .collect();
    
    let old_quest_count = old_quests.len();
    for old_quest in old_quests {
        daily_table.id().delete(old_quest.id);
    }
    
    if old_quest_count > 0 {
        log::info!("[Quests] Deleted {} old daily quests for player {:?}", old_quest_count, player_id);
    }
    
    // Get all available daily quest definitions
    let all_defs: Vec<DailyQuestDefinition> = def_table.iter().collect();
    
    if all_defs.is_empty() {
        log::warn!("[Quests] No daily quest definitions found!");
        return Ok(());
    }
    
    // Randomly select quests (without replacement)
    let mut selected_indices: Vec<usize> = Vec::new();
    let count = std::cmp::min(DAILY_QUESTS_PER_PLAYER, all_defs.len());
    
    while selected_indices.len() < count {
        let idx = ctx.rng().gen_range(0..all_defs.len());
        if !selected_indices.contains(&idx) {
            selected_indices.push(idx);
        }
    }
    
    // Create player daily quests
    for idx in selected_indices {
        let def = &all_defs[idx];
        let multiplier = get_difficulty_multiplier(&def.difficulty);
        
        let quest = PlayerDailyQuest {
            id: 0,
            player_id,
            quest_def_id: def.id.clone(),
            assigned_day: world_day,
            current_progress: 0,
            target_amount: def.target_amount,
            status: QuestStatus::Available,
            xp_reward: (def.base_xp_reward as f32 * multiplier) as u64,
            shard_reward: (def.base_shard_reward as f32 * multiplier) as u64,
            completed_at: None,
        };
        
        daily_table.insert(quest);
    }
    
    log::info!("[Quests] Assigned {} daily quests to player {:?}", count, player_id);
    
    // Send SOVA message about new daily quests
    send_sova_quest_message(
        ctx,
        player_id,
        "New daily objectives available. Check your quest log for today's challenges.",
        "daily_quests_assigned",
        Some("sova_daily_quests_available.mp3"),
    );
    
    Ok(())
}

// ============================================================================
// REDUCERS
// ============================================================================

/// Initialize quest system - call from init_module
#[spacetimedb::reducer]
pub fn init_quest_system(ctx: &ReducerContext) -> Result<(), String> {
    // Note: This is called from init_module during first publish/republish
    // During init, ctx.sender() == ctx.identity() (the module itself)
    
    seed_tutorial_quests(ctx)?;
    seed_daily_quests(ctx)?;
    
    log::info!("[Quests] Quest system initialized");
    Ok(())
}

/// Request a hint for current tutorial quest
#[spacetimedb::reducer]
pub fn request_tutorial_hint(ctx: &ReducerContext) -> Result<(), String> {
    let player_id = ctx.sender();
    let progress_table = ctx.db.player_tutorial_progress();
    let mut progress = get_or_init_tutorial_progress(ctx, player_id);
    
    if progress.tutorial_completed {
        return Err("Tutorial already completed".to_string());
    }
    
    // Rate limit hints (1 per minute)
    if let Some(last_hint) = progress.last_hint_shown {
        let elapsed = ctx.timestamp.to_micros_since_unix_epoch() - last_hint.to_micros_since_unix_epoch();
        if elapsed < 60_000_000 { // 60 seconds in microseconds
            return Err("Please wait before requesting another hint".to_string());
        }
    }
    
    // Get current quest
    let quest = ctx.db.tutorial_quest_definition().iter()
        .find(|q| q.order_index == progress.current_quest_index);
    
    match quest {
        Some(q) => {
            progress.last_hint_shown = Some(ctx.timestamp);
            progress.updated_at = ctx.timestamp;
            progress_table.player_id().update(progress);
            
            send_sova_quest_message(
                ctx,
                player_id,
                &q.sova_hint_message,
                "quest_hint",
                Some("sova_achievement_unlocked.mp3"),
            );
            
            Ok(())
        }
        None => Err("No active tutorial quest".to_string()),
    }
}

/// Manually refresh daily quests (admin/debug)
/// This will delete ALL daily quests for the player and assign fresh ones
#[spacetimedb::reducer]
pub fn refresh_my_daily_quests(ctx: &ReducerContext) -> Result<(), String> {
    let player_id = ctx.sender();
    let daily_table = ctx.db.player_daily_quest();
    
    // Delete ALL daily quests for this player (clears any accumulated quests)
    let all_quests: Vec<PlayerDailyQuest> = daily_table.iter()
        .filter(|q| q.player_id == player_id)
        .collect();
    
    let deleted_count = all_quests.len();
    for quest in all_quests {
        daily_table.id().delete(quest.id);
    }
    
    log::info!("[Quests] Player {:?} refreshed daily quests - deleted {} old quests", player_id, deleted_count);
    
    // Reassign fresh quests for today
    assign_daily_quests(ctx, player_id)?;
    
    Ok(())
}

/// Initialize/repair quest data for the calling player
/// Call this if quests are not showing up properly
#[spacetimedb::reducer]
pub fn initialize_my_quests(ctx: &ReducerContext) -> Result<(), String> {
    let player_id = ctx.sender();
    
    // Verify player exists
    if ctx.db.player().identity().find(&player_id).is_none() {
        return Err("Player not found. You need to register first.".to_string());
    }
    
    // Initialize tutorial progress (idempotent - won't overwrite if exists)
    let progress = get_or_init_tutorial_progress(ctx, player_id);
    log::info!("[InitMyQuests] Tutorial progress for {:?}: index={}, completed={}", 
               player_id, progress.current_quest_index, progress.tutorial_completed);
    
    // Check if daily quests exist for today
    let world_day = ctx.db.world_state().iter().next()
        .map(|ws| ws.cycle_count)
        .unwrap_or(0);
    
    let existing_daily = ctx.db.player_daily_quest().iter()
        .filter(|q| q.player_id == player_id && q.assigned_day == world_day)
        .count();
    
    if existing_daily == 0 {
        // Assign daily quests
        assign_daily_quests(ctx, player_id)?;
        log::info!("[InitMyQuests] Assigned daily quests for {:?} (day {})", player_id, world_day);
    } else {
        log::info!("[InitMyQuests] Player {:?} already has {} daily quests for day {}", 
                   player_id, existing_daily, world_day);
    }
    
    // Send welcome message for new quest system users
    if progress.current_quest_index == 0 && !progress.tutorial_completed {
        // First, send system message
        send_sova_quest_message(
            ctx,
            player_id,
            "Quest system initialized. Press J to view your missions. I have directives for you, agent.",
            "system",
            Some("sova_directives_intro.mp3"),
        );
        
        // Then, send the FIRST quest's start message so player knows what to do
        if let Some(first_quest) = ctx.db.tutorial_quest_definition().iter()
            .find(|q| q.order_index == 0) 
        {
            send_sova_quest_message(
                ctx,
                player_id,
                &first_quest.sova_start_message,
                "quest_start",
                Some("sova_mission_complete.mp3"),
            );
        }
    }
    
    Ok(())
}

// ============================================================================
// SEEDING FUNCTIONS
// ============================================================================

/// Seed tutorial quests
fn seed_tutorial_quests(ctx: &ReducerContext) -> Result<(), String> {
    let table = ctx.db.tutorial_quest_definition();
    
    // Skip if already seeded
    if table.iter().count() > 0 {
        log::info!("[Quests] Tutorial quests already seeded");
        return Ok(());
    }
    
    let quests = vec![
        // ===========================================
        // PHASE 1: GETTING TO SHELTER FAST
        // ===========================================
        
        // Quest 1: Harvest 3 Beach Lyme Grass OR collect 45 Plant Fiber (from any source: grass, chopping, etc.)
        TutorialQuestDefinition {
            id: "tutorial_01_harvest_plants".to_string(),
            order_index: 0,
            name: "Coastal Foraging".to_string(),
            description: "Harvest 3 Beach Lyme Grass from the shore, OR collect 45 Plant Fiber from any source (grass, chopping, etc.).".to_string(),
            objective_type: QuestObjectiveType::HarvestSpecificPlant,
            target_id: Some("Beach Lyme Grass".to_string()),
            target_amount: 3,
            secondary_objective_type: Some(QuestObjectiveType::CollectSpecificItem),
            secondary_target_id: Some("Plant Fiber".to_string()),
            secondary_target_amount: Some(45),
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::Or,  // Either 3 Beach Lyme Grass OR 45 Plant Fiber completes the quest
            xp_reward: 15,
            shard_reward: 5,
            unlock_recipe: None,
            sova_start_message: "Agent, welcome to the island. First, gather plant fiber. Harvest 3 Beach Lyme Grass from the shore, or collect 45 Plant Fiber from any source - chopping grass, harvesting plants, or unraveling rope.".to_string(),
            sova_complete_message: "Good instincts. Plant fiber is essential for rope and cloth. You'll have enough for what's next.".to_string(),
            sova_hint_message: "Beach Lyme Grass grows along the shore - press E to harvest. Or chop grass, harvest other plants, or unravel rope for Plant Fiber.".to_string(),
        },
        
        // Quest 2: Craft Rope (needed for shelter)
        TutorialQuestDefinition {
            id: "tutorial_02_craft_rope".to_string(),
            order_index: 1,
            name: "Rope Making".to_string(),
            description: "Craft 2 Rope from Cloth in the crafting menu.".to_string(),
            objective_type: QuestObjectiveType::CraftSpecificItem,
            target_id: Some("Rope".to_string()),
            target_amount: 2,
            secondary_objective_type: None,
            secondary_target_id: None,
            secondary_target_amount: None,
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,
            xp_reward: 20,
            shard_reward: 5,
            unlock_recipe: None,
            sova_start_message: "Press B to open crafting. Rope is crafted directly from Plant Fiber — you'll need 20 Plant Fiber per rope, and 2 rope total for your shelter.".to_string(),
            sova_complete_message: "Rope secured. Essential for building structures.".to_string(),
            sova_hint_message: "Press B to craft. Gather Plant Fiber and craft Rope directly from it (20 Plant Fiber per Rope).".to_string(),
        },
        
        // Quest 3: Chop 1 Tree (get wood for shelter - use combat ladle)
        TutorialQuestDefinition {
            id: "tutorial_03_chop_tree".to_string(),
            order_index: 2,
            name: "Timber!".to_string(),
            description: "Chop down 1 tree for wood using your combat ladle.".to_string(),
            objective_type: QuestObjectiveType::ChopTree,  // Track trees destroyed, not wood amount
            target_id: None,
            target_amount: 1,
            secondary_objective_type: None,
            secondary_target_id: None,
            secondary_target_amount: None,
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,
            xp_reward: 20,
            shard_reward: 5,
            unlock_recipe: None,
            sova_start_message: "You need wood for your shelter. Equip your combat ladle (press 1 or select it in your hotbar), then left-click to chop a tree.".to_string(),
            sova_complete_message: "Wood acquired. Now you have everything for your first shelter.".to_string(),
            sova_hint_message: "Equip your combat ladle (press 1 or select it in your hotbar) and left-click on a tree to chop it down.".to_string(),
        },
        
        // Quest 4: Build Shelter (THE GOAL - get shelter ASAP)
        TutorialQuestDefinition {
            id: "tutorial_04_build_shelter".to_string(),
            order_index: 3,
            name: "Home Base".to_string(),
            description: "Craft and place a Shelter to establish your base.".to_string(),
            objective_type: QuestObjectiveType::PlaceShelter,
            target_id: None,
            target_amount: 1,
            secondary_objective_type: None,
            secondary_target_id: None,
            secondary_target_amount: None,
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,
            xp_reward: 50,
            shard_reward: 20,
            unlock_recipe: None,
            sova_start_message: "Shelter is survival. Press B to craft a Shelter - it needs 100 wood and 2 rope. Place it somewhere safe with right-click.".to_string(),
            sova_complete_message: "Your base is established. Well done, agent. Now let's expand your capabilities.".to_string(),
            sova_hint_message: "Press B to open crafting. Find Shelter - needs 100 wood and 2 rope. Right-click to place it.".to_string(),
        },
        
        // ===========================================
        // PHASE 2: RESOURCE GATHERING & TOOLS
        // ===========================================
        
        // Quest 5: Mine Stone + Chop Wood (dual objective)
        TutorialQuestDefinition {
            id: "tutorial_05_mine_stone".to_string(),
            order_index: 4,
            name: "Breaking Ground".to_string(),
            description: "Mine 200 stone from rock formations and chop 400 wood.".to_string(),
            objective_type: QuestObjectiveType::GatherStone,
            target_id: None,
            target_amount: 200,
            secondary_objective_type: Some(QuestObjectiveType::GatherWood),
            secondary_target_id: None,
            secondary_target_amount: Some(400),
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,  // Must complete BOTH stone and wood gathering
            xp_reward: 35,
            shard_reward: 15,
            unlock_recipe: None,
            sova_start_message: "Stone and wood are essential for better tools. Mine 200 stone from gray rock formations and chop 400 wood from trees.".to_string(),
            sova_complete_message: "Resources secured. Now you can craft proper tools.".to_string(),
            sova_hint_message: "Look for large gray rocks to mine stone. Chop trees for wood. Both objectives must be completed.".to_string(),
        },
        
        // Quest 6: Craft Stone Hatchet (better wood gathering)
        TutorialQuestDefinition {
            id: "tutorial_06_craft_hatchet".to_string(),
            order_index: 5,
            name: "Better Tools".to_string(),
            description: "Craft a Stone Hatchet for faster wood gathering.".to_string(),
            objective_type: QuestObjectiveType::CraftSpecificItem,
            target_id: Some("Stone Hatchet".to_string()),
            target_amount: 1,
            secondary_objective_type: None,
            secondary_target_id: None,
            secondary_target_amount: None,
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,
            xp_reward: 25,
            shard_reward: 10,
            unlock_recipe: None,
            sova_start_message: "A proper hatchet will make gathering wood much faster. Press B and craft a Stone Hatchet.".to_string(),
            sova_complete_message: "Excellent. The hatchet is your best friend for gathering wood. Equip it to your hotbar.".to_string(),
            sova_hint_message: "Press B to open crafting. Stone Hatchet needs wood and stone.".to_string(),
        },
        
        // Quest 7: Craft Stone Pickaxe (enables efficient stone/ore gathering)
        TutorialQuestDefinition {
            id: "tutorial_07_craft_pickaxe".to_string(),
            order_index: 6,
            name: "Mining Equipment".to_string(),
            description: "Craft a Stone Pickaxe for efficient mining.".to_string(),
            objective_type: QuestObjectiveType::CraftSpecificItem,
            target_id: Some("Stone Pickaxe".to_string()),
            target_amount: 1,
            secondary_objective_type: None,
            secondary_target_id: None,
            secondary_target_amount: None,
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,
            xp_reward: 25,
            shard_reward: 10,
            unlock_recipe: None,
            sova_start_message: "A pickaxe will let you mine stone and ore much faster. Craft one now.".to_string(),
            sova_complete_message: "Now you can mine efficiently. Stone formations and ore veins are yours for the taking.".to_string(),
            sova_hint_message: "Press B to open crafting. Stone Pickaxe needs wood and stone.".to_string(),
        },
        
        // ===========================================
        // PHASE 3: BASE EXPANSION
        // ===========================================
        
        // Quest 8: Build Campfire (introduces fire/cooking)
        TutorialQuestDefinition {
            id: "tutorial_08_build_campfire".to_string(),
            order_index: 7,
            name: "Light in the Dark".to_string(),
            description: "Craft and place a Camp Fire near your shelter.".to_string(),
            objective_type: QuestObjectiveType::PlaceCampfire,
            target_id: None,
            target_amount: 1,
            secondary_objective_type: None,
            secondary_target_id: None,
            secondary_target_amount: None,
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,
            xp_reward: 35,
            shard_reward: 15,
            unlock_recipe: None,
            sova_start_message: "Fire means warmth, light, and cooked food. Craft a Camp Fire and place it near your shelter.".to_string(),
            sova_complete_message: "Fire established. Cook raw meat to avoid food poisoning, and stay warm through cold nights.".to_string(),
            sova_hint_message: "Open crafting with C, find Camp Fire. Place it near your shelter.".to_string(),
        },
        
        // Quest 9: Build Storage Box (introduces storage)
        TutorialQuestDefinition {
            id: "tutorial_09_storage_box".to_string(),
            order_index: 8,
            name: "Secure Your Loot".to_string(),
            description: "Craft and place a Wooden Storage Box.".to_string(),
            objective_type: QuestObjectiveType::PlaceStorageBox,
            target_id: None,
            target_amount: 1,
            secondary_objective_type: None,
            secondary_target_id: None,
            secondary_target_amount: None,
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,
            xp_reward: 25,
            shard_reward: 10,
            unlock_recipe: None,
            sova_start_message: "You can't carry everything. Craft a Wooden Storage Box to stash your surplus materials safely.".to_string(),
            sova_complete_message: "Storage secured. Your base is taking shape.".to_string(),
            sova_hint_message: "Craft the Wooden Storage Box and place it. Press E to open it and transfer items.".to_string(),
        },
        
        // Quest 10: Craft Cloth (prepares for sleeping bag - teaches cloth crafting)
        TutorialQuestDefinition {
            id: "tutorial_10_craft_cloth".to_string(),
            order_index: 9,
            name: "Textile Production".to_string(),
            description: "Craft 15 Cloth from Plant Fiber.".to_string(),
            objective_type: QuestObjectiveType::CraftSpecificItem,
            target_id: Some("Cloth".to_string()),
            target_amount: 15,
            secondary_objective_type: None,
            secondary_target_id: None,
            secondary_target_amount: None,
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,
            xp_reward: 30,
            shard_reward: 10,
            unlock_recipe: None,
            sova_start_message: "Cloth is essential for many advanced items. Press B to open crafting and make Cloth from Plant Fiber. You'll need 15 pieces - this will prepare you for what's next.".to_string(),
            sova_complete_message: "Excellent textile work. Cloth is versatile - you'll need it for sleeping bags, bandages, and more advanced equipment.".to_string(),
            sova_hint_message: "Press B to open crafting. Find Cloth in the crafting menu - it requires Plant Fiber. Craft 15 pieces total.".to_string(),
        },
        
        // Quest 11: Build Sleeping Bag (introduces respawn)
        TutorialQuestDefinition {
            id: "tutorial_11_sleeping_bag".to_string(),
            order_index: 10,
            name: "Rest Point".to_string(),
            description: "Craft and place a Sleeping Bag for respawning.".to_string(),
            objective_type: QuestObjectiveType::PlaceSleepingBag,
            target_id: None,
            target_amount: 1,
            secondary_objective_type: None,
            secondary_target_id: None,
            secondary_target_amount: None,
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,
            xp_reward: 30,
            shard_reward: 15,
            unlock_recipe: None,
            sova_start_message: "Death comes for all, but you choose where to return. Place a Sleeping Bag - it sets your respawn point. You should already have the cloth from your previous work.".to_string(),
            sova_complete_message: "Respawn point set. Now death is just a minor setback.".to_string(),
            sova_hint_message: "Craft the Sleeping Bag (needs Cloth) and place it inside your shelter.".to_string(),
        },
        
        // ===========================================
        // PHASE 4: SURVIVAL SKILLS
        // ===========================================
        
        // Quest 12: Craft Hunting Bow and Arrows (prepares for hunting)
        TutorialQuestDefinition {
            id: "tutorial_12_craft_bow_arrows".to_string(),
            order_index: 11,
            name: "Archery Preparation".to_string(),
            description: "Craft a Hunting Bow and craft Wooden Arrows 5 times.".to_string(),
            objective_type: QuestObjectiveType::CraftSpecificItem,
            target_id: Some("Hunting Bow".to_string()),
            target_amount: 1,
            secondary_objective_type: Some(QuestObjectiveType::CraftSpecificItem),
            secondary_target_id: Some("Wooden Arrow".to_string()),
            secondary_target_amount: Some(5),
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,  // Must complete BOTH bow and arrows
            xp_reward: 35,
            shard_reward: 15,
            unlock_recipe: None,
            sova_start_message: "Before you hunt, you need proper weapons. Craft a Hunting Bow and make 5 batches of Wooden Arrows. The bow is essential for ranged combat - safer than getting up close with dangerous animals.".to_string(),
            sova_complete_message: "Archery equipment ready. Now you can hunt from a distance. Equip the bow and arrows to your hotbar before engaging animals.".to_string(),
            sova_hint_message: "Press B to open crafting. Craft the Hunting Bow first, then craft Wooden Arrows 5 times. Both objectives must be completed.".to_string(),
        },
        
        // Quest 13: Obtain Tallow (prepares for furnace)
        // PRIMARY: Obtain 25 Tallow (REQUIRED) - can craft it OR find in barrels
        // No secondary/tertiary - only 25 Tallow required
        TutorialQuestDefinition {
            id: "tutorial_13_tallow_prep".to_string(),
            order_index: 12,
            name: "Fuel Production".to_string(),
            description: "Obtain 25 Tallow for furnace fuel. Craft it from Animal Fat + Cloth, or find it in roadside barrels.".to_string(),
            // PRIMARY: Obtain Tallow (CollectSpecificItem fires on both crafting and pickup)
            objective_type: QuestObjectiveType::CollectSpecificItem,
            target_id: Some("Tallow".to_string()),
            target_amount: 25,
            secondary_objective_type: None,
            secondary_target_id: None,
            secondary_target_amount: None,
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,
            xp_reward: 50,
            shard_reward: 20,
            unlock_recipe: None,
            sova_start_message: "The furnace requires Tallow as fuel. You need 25 Tallow. You can craft it from Animal Fat and Cloth, or search roadside barrels where travelers sometimes store it.".to_string(),
            sova_complete_message: "Excellent. Tallow secured. This fuel is essential for the furnace and other advanced equipment. You're ready for metalworking.".to_string(),
            sova_hint_message: "Two paths: CRAFT it (hunt animals for fat, combine 3 Animal Fat + 2 Cloth = 5 Tallow) or LOOT it from roadside barrels. Tip: Bone Club or Bone Knife harvest corpses faster than basic tools.".to_string(),
        },
        
        // ===========================================
        // PHASE 5: METAL PROGRESSION
        // ===========================================
        
        // Quest 14: Build Furnace (enables metal smelting - requires 50 Animal Fat!)
        TutorialQuestDefinition {
            id: "tutorial_14_build_furnace".to_string(),
            order_index: 13,
            name: "Industrial Revolution".to_string(),
            description: "Craft and place a Furnace for smelting metal.".to_string(),
            objective_type: QuestObjectiveType::PlaceFurnace,
            target_id: None,
            target_amount: 1,
            secondary_objective_type: None,
            secondary_target_id: None,
            secondary_target_amount: None,
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,
            xp_reward: 60,
            shard_reward: 25,
            unlock_recipe: None,
            sova_start_message: "Metal tools are stronger. To make them, you need a Furnace. It requires 100 stone, 50 wood, and 50 animal fat. Time to put that fat to use.".to_string(),
            sova_complete_message: "Furnace placed. Put metal ore and wood inside, light it, and watch the fragments pour out.".to_string(),
            sova_hint_message: "Make sure you have 50 Animal Fat. Craft the Furnace and place it. It needs fuel (wood) to smelt ore.".to_string(),
        },
        
        // Quest 15: Craft Metal Tool (introduces metal progression)
        TutorialQuestDefinition {
            id: "tutorial_15_craft_metal_tool".to_string(),
            order_index: 14,
            name: "Forged in Fire".to_string(),
            description: "Craft a Metal Hatchet or Metal Pickaxe.".to_string(),
            objective_type: QuestObjectiveType::CraftSpecificItem,
            target_id: Some("Metal Hatchet".to_string()),  // Option 1: Metal Hatchet
            target_amount: 1,
            secondary_objective_type: Some(QuestObjectiveType::CraftSpecificItem),
            secondary_target_id: Some("Metal Pickaxe".to_string()),  // Option 2: Metal Pickaxe
            secondary_target_amount: Some(1),
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::Or,  // EITHER Metal Hatchet OR Metal Pickaxe completes this quest
            xp_reward: 50,
            shard_reward: 20,
            unlock_recipe: None,
            sova_start_message: "Mine metal ore from rock formations - look for darker rocks with orange veins. Put the ore in your furnace with wood and light it. Then craft a Metal Hatchet or Metal Pickaxe.".to_string(),
            sova_complete_message: "Metal tool acquired. Now you can gather resources much faster. The island is yours to conquer.".to_string(),
            sova_hint_message: "Find metal ore nodes (darker rocks). Mine them, smelt them in the furnace, then craft a Metal Hatchet or Metal Pickaxe.".to_string(),
        },
        
        // ===========================================
        // PHASE 6: ECONOMY & MEMORY SYSTEM
        // ===========================================
        
        // Quest 16: Deliver ALK Contract (introduces the economy)
        TutorialQuestDefinition {
            id: "tutorial_16_alk_contract".to_string(),
            order_index: 15,
            name: "Enter the Economy".to_string(),
            description: "Accept an ALK contract and deliver resources for Memory Shards.".to_string(),
            objective_type: QuestObjectiveType::DeliverAlkContract,
            target_id: None,
            target_amount: 1,
            secondary_objective_type: None,
            secondary_target_id: None,
            secondary_target_amount: None,
            tertiary_objective_type: None,
            tertiary_target_id: None,
            tertiary_target_amount: None,
            secondary_optional: false,
            tertiary_optional: false,
            objective_logic: ObjectiveLogic::And,
            xp_reward: 100,
            shard_reward: 50,
            unlock_recipe: None,
            sova_start_message: "Time to enter the economy. Press G to open your map, then select the ALK BOARD tab. Go to Materials and pick a contract - Wood or Stone are good choices since you've stockpiled some. Deliver to any ALK station - there are 5 across the island.".to_string(),
            sova_complete_message: "Contract delivered. Memory Shards earned. You can trade almost anything for shards - use them on the Memory Grid to upgrade skills and unlock blueprints. This is how you progress, agent.".to_string(),
            sova_hint_message: "Press G for map, click ALK BOARD tab, select Materials, choose a contract you can fulfill. Travel to an ALK station (1 central, 4 on periphery) to deliver.".to_string(),
        },
    ];
    
    for quest in quests {
        table.insert(quest);
    }
    
    let quest_count = 16; // 16 tutorial quests (order_index 0-15)
    log::info!("[Quests] Seeded {} tutorial quests", quest_count);
    Ok(())
}

/// Seed daily quest pool
fn seed_daily_quests(ctx: &ReducerContext) -> Result<(), String> {
    let table = ctx.db.daily_quest_definition();
    
    // Skip if already seeded
    if table.iter().count() > 0 {
        log::info!("[Quests] Daily quests already seeded");
        return Ok(());
    }
    
    let quests = vec![
        // ===== GATHERING QUESTS =====
        // Tree destruction quests (count trees chopped)
        DailyQuestDefinition {
            id: "daily_chop_trees_easy".to_string(),
            name: "Lumber Run".to_string(),
            description: "Chop down 10 trees.".to_string(),
            objective_type: QuestObjectiveType::ChopTree,  // Count trees destroyed
            target_id: None,
            target_amount: 10,
            difficulty: QuestDifficulty::Easy,
            base_xp_reward: 30,
            base_shard_reward: 15,
        },
        DailyQuestDefinition {
            id: "daily_chop_trees_medium".to_string(),
            name: "Deforestation".to_string(),
            description: "Chop down 30 trees.".to_string(),
            objective_type: QuestObjectiveType::ChopTree,  // Count trees destroyed
            target_id: None,
            target_amount: 30,
            difficulty: QuestDifficulty::Medium,
            base_xp_reward: 40,
            base_shard_reward: 25,
        },
        // Wood amount quest (count actual wood gathered)
        DailyQuestDefinition {
            id: "daily_gather_wood".to_string(),
            name: "Wood Stockpile".to_string(),
            description: "Gather 500 wood from trees.".to_string(),
            objective_type: QuestObjectiveType::GatherWood,  // Count actual wood amount
            target_id: None,
            target_amount: 500,
            difficulty: QuestDifficulty::Medium,
            base_xp_reward: 35,
            base_shard_reward: 20,
        },
        // Stone node destruction quest
        DailyQuestDefinition {
            id: "daily_mine_nodes_easy".to_string(),
            name: "Rock Breaker".to_string(),
            description: "Deplete 3 stone formations.".to_string(),
            objective_type: QuestObjectiveType::MineStoneNode,  // Count stone nodes destroyed
            target_id: None,
            target_amount: 3,
            difficulty: QuestDifficulty::Easy,
            base_xp_reward: 30,
            base_shard_reward: 15,
        },
        // Stone amount quests (count actual stone gathered)
        DailyQuestDefinition {
            id: "daily_gather_stone".to_string(),
            name: "Stone Collector".to_string(),
            description: "Gather 300 stone from rock formations.".to_string(),
            objective_type: QuestObjectiveType::GatherStone,  // Count actual stone amount
            target_id: None,
            target_amount: 300,
            difficulty: QuestDifficulty::Medium,
            base_xp_reward: 35,
            base_shard_reward: 20,
        },
        DailyQuestDefinition {
            id: "daily_gather_stone_hard".to_string(),
            name: "Quarry Master".to_string(),
            description: "Gather 800 stone from rock formations.".to_string(),
            objective_type: QuestObjectiveType::GatherStone,  // Count actual stone amount
            target_id: None,
            target_amount: 800,
            difficulty: QuestDifficulty::Hard,
            base_xp_reward: 50,
            base_shard_reward: 40,
        },
        DailyQuestDefinition {
            id: "daily_harvest_plants".to_string(),
            name: "Forager".to_string(),
            description: "Harvest 15 wild plants.".to_string(),
            objective_type: QuestObjectiveType::HarvestPlant,
            target_id: None,
            target_amount: 15,
            difficulty: QuestDifficulty::Easy,
            base_xp_reward: 25,
            base_shard_reward: 12,
        },
        DailyQuestDefinition {
            id: "daily_harvest_plants_hard".to_string(),
            name: "Master Forager".to_string(),
            description: "Harvest 50 wild plants.".to_string(),
            objective_type: QuestObjectiveType::HarvestPlant,
            target_id: None,
            target_amount: 50,
            difficulty: QuestDifficulty::Hard,
            base_xp_reward: 45,
            base_shard_reward: 35,
        },
        
        // ===== FISHING QUESTS =====
        DailyQuestDefinition {
            id: "daily_catch_fish_easy".to_string(),
            name: "Gone Fishing".to_string(),
            description: "Catch 5 fish.".to_string(),
            objective_type: QuestObjectiveType::CatchAnyFish,
            target_id: None,
            target_amount: 5,
            difficulty: QuestDifficulty::Easy,
            base_xp_reward: 35,
            base_shard_reward: 20,
        },
        DailyQuestDefinition {
            id: "daily_catch_fish_medium".to_string(),
            name: "Fisher's Bounty".to_string(),
            description: "Catch 15 fish.".to_string(),
            objective_type: QuestObjectiveType::CatchAnyFish,
            target_id: None,
            target_amount: 15,
            difficulty: QuestDifficulty::Medium,
            base_xp_reward: 50,
            base_shard_reward: 35,
        },
        DailyQuestDefinition {
            id: "daily_catch_fish_hard".to_string(),
            name: "Master Angler".to_string(),
            description: "Catch 30 fish.".to_string(),
            objective_type: QuestObjectiveType::CatchAnyFish,
            target_id: None,
            target_amount: 30,
            difficulty: QuestDifficulty::Hard,
            base_xp_reward: 75,
            base_shard_reward: 60,
        },
        
        // ===== COMBAT QUESTS =====
        DailyQuestDefinition {
            id: "daily_kill_animals_easy".to_string(),
            name: "Hunter".to_string(),
            description: "Kill 3 wild animals.".to_string(),
            objective_type: QuestObjectiveType::KillAnyAnimal,
            target_id: None,
            target_amount: 3,
            difficulty: QuestDifficulty::Easy,
            base_xp_reward: 40,
            base_shard_reward: 25,
        },
        DailyQuestDefinition {
            id: "daily_kill_animals_medium".to_string(),
            name: "Big Game Hunter".to_string(),
            description: "Kill 10 wild animals.".to_string(),
            objective_type: QuestObjectiveType::KillAnyAnimal,
            target_id: None,
            target_amount: 10,
            difficulty: QuestDifficulty::Medium,
            base_xp_reward: 60,
            base_shard_reward: 45,
        },
        DailyQuestDefinition {
            id: "daily_kill_wolves".to_string(),
            name: "Wolf Slayer".to_string(),
            description: "Kill 5 wolves.".to_string(),
            objective_type: QuestObjectiveType::KillSpecificAnimal,
            target_id: Some("Wolf".to_string()),
            target_amount: 5,
            difficulty: QuestDifficulty::Hard,
            base_xp_reward: 80,
            base_shard_reward: 60,
        },
        DailyQuestDefinition {
            id: "daily_kill_wolverines".to_string(),
            name: "Wolverwine Slayer".to_string(),
            description: "Kill 3 wolverines.".to_string(),
            objective_type: QuestObjectiveType::KillSpecificAnimal,
            target_id: Some("Wolverine".to_string()),
            target_amount: 3,
            difficulty: QuestDifficulty::Expert,
            base_xp_reward: 100,
            base_shard_reward: 80,
        },
        
        // ===== CRAFTING QUESTS =====
        DailyQuestDefinition {
            id: "daily_craft_items_easy".to_string(),
            name: "Busy Hands".to_string(),
            description: "Craft 5 items.".to_string(),
            objective_type: QuestObjectiveType::CraftAnyItem,
            target_id: None,
            target_amount: 5,
            difficulty: QuestDifficulty::Easy,
            base_xp_reward: 25,
            base_shard_reward: 15,
        },
        DailyQuestDefinition {
            id: "daily_craft_items_medium".to_string(),
            name: "Workshop".to_string(),
            description: "Craft 15 items.".to_string(),
            objective_type: QuestObjectiveType::CraftAnyItem,
            target_id: None,
            target_amount: 15,
            difficulty: QuestDifficulty::Medium,
            base_xp_reward: 45,
            base_shard_reward: 30,
        },
        
        // ===== BREWING QUESTS =====
        DailyQuestDefinition {
            id: "daily_brew".to_string(),
            name: "Brewmaster".to_string(),
            description: "Complete 2 brews.".to_string(),
            objective_type: QuestObjectiveType::CompleteBrew,
            target_id: None,
            target_amount: 2,
            difficulty: QuestDifficulty::Medium,
            base_xp_reward: 50,
            base_shard_reward: 35,
        },
        DailyQuestDefinition {
            id: "daily_brew_hard".to_string(),
            name: "Master Brewer".to_string(),
            description: "Complete 5 brews.".to_string(),
            objective_type: QuestObjectiveType::CompleteBrew,
            target_id: None,
            target_amount: 5,
            difficulty: QuestDifficulty::Hard,
            base_xp_reward: 75,
            base_shard_reward: 55,
        },
        
        // ===== FARMING QUESTS =====
        DailyQuestDefinition {
            id: "daily_plant_seeds".to_string(),
            name: "Farmer".to_string(),
            description: "Plant 10 seeds.".to_string(),
            objective_type: QuestObjectiveType::PlantSeed,
            target_id: None,
            target_amount: 10,
            difficulty: QuestDifficulty::Easy,
            base_xp_reward: 30,
            base_shard_reward: 18,
        },
        DailyQuestDefinition {
            id: "daily_harvest_crops".to_string(),
            name: "Harvest Time".to_string(),
            description: "Harvest 10 planted crops.".to_string(),
            objective_type: QuestObjectiveType::HarvestCrop,
            target_id: None,
            target_amount: 10,
            difficulty: QuestDifficulty::Medium,
            base_xp_reward: 40,
            base_shard_reward: 28,
        },
        
        // ===== ECONOMY QUESTS =====
        DailyQuestDefinition {
            id: "daily_alk_contract".to_string(),
            name: "Contractor".to_string(),
            description: "Complete 1 ALK contract.".to_string(),
            objective_type: QuestObjectiveType::DeliverAlkContract,
            target_id: None,
            target_amount: 1,
            difficulty: QuestDifficulty::Medium,
            base_xp_reward: 50,
            base_shard_reward: 30,
        },
        DailyQuestDefinition {
            id: "daily_alk_contracts_hard".to_string(),
            name: "Delivery Expert".to_string(),
            description: "Complete 3 ALK contracts.".to_string(),
            objective_type: QuestObjectiveType::DeliverAlkContract,
            target_id: None,
            target_amount: 3,
            difficulty: QuestDifficulty::Hard,
            base_xp_reward: 80,
            base_shard_reward: 60,
        },
        
        // ===== EXPLORATION QUESTS =====
        DailyQuestDefinition {
            id: "daily_discover_cairn".to_string(),
            name: "Cairn Seeker".to_string(),
            description: "Discover a cairn.".to_string(),
            objective_type: QuestObjectiveType::DiscoverCairn,
            target_id: None,
            target_amount: 1,
            difficulty: QuestDifficulty::Medium,
            base_xp_reward: 60,
            base_shard_reward: 40,
        },
        
        // ===== SURVIVAL QUESTS =====
        DailyQuestDefinition {
            id: "daily_survive_30min".to_string(),
            name: "Survivor".to_string(),
            description: "Survive for 30 minutes.".to_string(),
            objective_type: QuestObjectiveType::SurviveMinutes,
            target_id: None,
            target_amount: 30,
            difficulty: QuestDifficulty::Medium,
            base_xp_reward: 45,
            base_shard_reward: 30,
        },
        DailyQuestDefinition {
            id: "daily_eat_food".to_string(),
            name: "Well Fed".to_string(),
            description: "Eat 10 food items.".to_string(),
            objective_type: QuestObjectiveType::EatFood,
            target_id: None,
            target_amount: 10,
            difficulty: QuestDifficulty::Easy,
            base_xp_reward: 25,
            base_shard_reward: 12,
        },
        
        // ===== UNDERWATER QUESTS =====
        DailyQuestDefinition {
            id: "daily_mine_coral".to_string(),
            name: "Reef Raider".to_string(),
            description: "Mine 20 coral.".to_string(),
            objective_type: QuestObjectiveType::MineCoral,
            target_id: None,
            target_amount: 20,
            difficulty: QuestDifficulty::Medium,
            base_xp_reward: 45,
            base_shard_reward: 30,
        },
    ];
    
    let quest_count = quests.len();
    for quest in quests {
        table.insert(quest);
    }
    
    log::info!("[Quests] Seeded {} daily quests", quest_count);
    Ok(())
}
