/******************************************************************************
 *                                                                            *
 * Shorebound Behavior - Night Stalker Enemy                                 *
 *                                                                            *
 * Fast, low-health night enemy that circles and pressures players.          *
 * Approaches cautiously, breaks off when player retreats, circles and       *
 * pressures before eventually charging to attack.                           *
 *                                                                            *
 * Key behaviors:                                                             *
 * - Spawns only at night in Ring B (19-34 tiles from player)               *
 * - Fast movement, low health                                               *
 * - Stalks by circling player at medium distance                           *
 * - Eventually decides to charge and attack                                 *
 * - Does NOT attack structures - patrols outside bases                     *
 * - Despawns at dawn                                                        *
 *                                                                            *
 ******************************************************************************/

use spacetimedb::{ReducerContext, Identity, Timestamp, Table};
use std::f32::consts::PI;
use rand::Rng;
use log;

use crate::Player;
use crate::grass::living_tall_grass_near;
use crate::utils::get_distance_squared;

// Table trait imports
use crate::player as PlayerTableTrait;
use super::core::{
    AnimalBehavior, AnimalStats, AnimalState, MovementPattern, WildAnimal,
    move_towards_target, can_attack, transition_to_state, emit_species_sound,
    is_player_in_chase_range, get_player_distance,
    execute_standard_patrol, wild_animal,
    set_flee_destination_away_from_threat,
    is_position_in_shelter,
    // Flashlight hesitation system - apparitions slow down and won't escalate when in beam
    is_in_player_flashlight_beam, FLASHLIGHT_HESITATION_SPEED_MULTIPLIER,
};

pub struct ShoreboundBehavior;

// Shorebound-specific constants - AGGRESSIVE: They attack quickly!
const STALK_MIN_DISTANCE: f32 = 80.0; // Minimum circling distance (closer!)
const STALK_MAX_DISTANCE: f32 = 150.0; // Maximum circling distance (closer!)
const SHELTER_STANDOFF_DISTANCE: f32 = 240.0; // Distance to maintain from sheltered players
const STALK_ORBIT_SPEED: f32 = 1.5; // Radians per second for circling (faster orbiting)
const STALK_APPROACH_RATE: f32 = 40.0; // How fast to approach while stalking (much faster)
const STALK_RETREAT_RATE: f32 = 25.0; // How fast to back off
const STALK_DURATION_MIN_MS: i64 = 1000; // Minimum stalking time before charge (1s - quick!)
const STALK_DURATION_MAX_MS: i64 = 4000; // Maximum stalking time before charge (4s max)
const CHARGE_DECISION_CHANCE: f32 = 0.50; // 50% chance per AI tick to decide to charge (very aggressive!)
const AMBUSH_SEARCH_RADIUS: f32 = 160.0;
const AMBUSH_MAX_PLAYER_DISTANCE: f32 = 540.0;
const AMBUSH_TRIGGER_DISTANCE: f32 = 126.0;
const AMBUSH_TIMEOUT_MS: i64 = 5500;

impl AnimalBehavior for ShoreboundBehavior {
    fn get_stats(&self) -> AnimalStats {
        AnimalStats {
            max_health: 80.0, // Low health - can be killed quickly
            attack_damage: 18.0, // Moderate damage
            attack_range: 86.0, // Increased from 75 to compensate for collision pushback preventing hits
            attack_speed_ms: 500, // Very fast attacks
            movement_speed: 130.0, // Moderate patrol - slower than player walk (200)
            sprint_speed: 220.0, // Slower than player sprint (400) - can be outrun
            perception_range: 700.0, // Extended detection range
            perception_angle_degrees: 300.0, // Very wide awareness
            patrol_radius: 400.0, // Large patrol area
            chase_trigger_range: 600.0, // Extended chase range
            flee_trigger_health_percent: 0.0, // Never flees - fights to death
            hide_duration_ms: 0, // Doesn't hide
        }
    }

    fn get_movement_pattern(&self) -> MovementPattern {
        MovementPattern::Wander
    }

    fn execute_attack_effects(
        &self,
        ctx: &ReducerContext,
        animal: &mut WildAnimal,
        target_player: &Player,
        stats: &AnimalStats,
        current_time: Timestamp,
        rng: &mut impl Rng,
    ) -> Result<f32, String> {
        let damage = stats.attack_damage;
        
        // Shorebound has a chance to cause a brief slow effect
        if rng.gen::<f32>() < 0.20 {
            // TODO: Apply slow effect when that system exists
            log::info!("Shorebound {} lands a slowing strike on player {}!", animal.id, target_player.identity);
        }
        
        log::info!("Shorebound {} attacks player {} for {} damage", animal.id, target_player.identity, damage);
        Ok(damage)
    }

    fn update_ai_state_logic(
        &self,
        ctx: &ReducerContext,
        animal: &mut WildAnimal,
        stats: &AnimalStats,
        detected_player: Option<&Player>,
        current_time: Timestamp,
        rng: &mut impl Rng,
    ) -> Result<(), String> {
        match animal.state {
            AnimalState::Idle | AnimalState::Patrolling => {
                if let Some(player) = detected_player {
                    // Transition to stalking instead of immediate chase
                    transition_to_state(animal, AnimalState::Stalking, current_time, Some(player.identity), "detected player - begin stalking");
                    
                    // Initialize stalking parameters
                    let dx = animal.pos_x - player.position_x;
                    let dy = animal.pos_y - player.position_y;
                    let distance_sq = dx * dx + dy * dy;
                    animal.stalk_angle = dy.atan2(dx);
                    animal.stalk_distance = distance_sq.sqrt().clamp(STALK_MIN_DISTANCE, STALK_MAX_DISTANCE);
                    
                    // Save a nearby stand on the approach to the player as the stalking destination.
                    let cover = if player.is_inside_building
                        || is_in_player_flashlight_beam(player, animal.pos_x, animal.pos_y)
                    {
                        None
                    } else {
                        living_tall_grass_near(ctx, animal.pos_x, animal.pos_y, AMBUSH_SEARCH_RADIUS)
                            .filter(|grass| {
                                let distance = get_distance_squared(grass.pos_x, grass.pos_y, player.position_x, player.position_y);
                                distance <= distance_sq.min(AMBUSH_MAX_PLAYER_DISTANCE.powi(2))
                                    && distance >= AMBUSH_TRIGGER_DISTANCE.powi(2)
                                    && !is_position_in_shelter(ctx, grass.pos_x, grass.pos_y)
                            })
                            .min_by(|a, b| {
                                get_distance_squared(animal.pos_x, animal.pos_y, a.pos_x, a.pos_y)
                                    .total_cmp(&get_distance_squared(animal.pos_x, animal.pos_y, b.pos_x, b.pos_y))
                            })
                    };
                    if let Some(grass) = cover {
                        animal.investigation_x = Some(grass.pos_x);
                        animal.investigation_y = Some(grass.pos_y);
                    } else {
                        animal.investigation_x = None;
                        animal.investigation_y = None;
                        emit_species_sound(ctx, animal, player.identity, "chase_start");
                    }
                    
                    log::debug!("Shorebound {} begins stalking player {}", animal.id, player.identity);
                }
            },
            
            AnimalState::Stalking => {
                if let Some(target_id) = animal.target_player_id {
                    if let Some(target_player) = ctx.db.player().identity().find(&target_id) {
                        let distance = get_player_distance(animal, &target_player);
                        
                        // Check if player is too far - return to patrol
                        if distance > stats.chase_trigger_range * 1.5 {
                            transition_to_state(animal, AnimalState::Patrolling, current_time, None, "player too far - lost interest");
                            return Ok(());
                        }
                        
                        // If player is sheltered, maintain standoff distance and just circle
                        // Shorebound doesn't attack structures, so just wait outside
                        if target_player.is_inside_building {
                            animal.investigation_x = None;
                            animal.investigation_y = None;
                            // Keep circling at standoff distance, don't charge
                            animal.stalk_distance = animal.stalk_distance.max(SHELTER_STANDOFF_DISTANCE);
                            return Ok(()); // Stay in stalking state, don't charge
                        }
                        
                        // FLASHLIGHT HESITATION: If in player's flashlight beam, don't escalate to charging
                        // The light keeps apparitions hesitant - they stay in stalking mode
                        let in_flashlight_beam = is_in_player_flashlight_beam(&target_player, animal.pos_x, animal.pos_y);
                        if in_flashlight_beam {
                            // Stay in stalking state, don't charge while blinded by light
                            log::debug!("Shorebound {} hesitates - caught in flashlight beam", animal.id);
                            return Ok(());
                        }

                        let stalk_duration_ms = (current_time.to_micros_since_unix_epoch() -
                            animal.state_change_time.to_micros_since_unix_epoch()) / 1000;

                        if let Some((x, y)) = animal.investigation_x.zip(animal.investigation_y) {
                            let cover_intact = living_tall_grass_near(ctx, x, y, 1.0).next().is_some();
                            let in_cover = get_distance_squared(animal.pos_x, animal.pos_y, x, y) <= 18.0 * 18.0;
                            if cover_intact && in_cover && distance <= AMBUSH_TRIGGER_DISTANCE {
                                animal.investigation_x = None;
                                animal.investigation_y = None;
                                transition_to_state(animal, AnimalState::Chasing, current_time, Some(target_id), "ambush from tall grass");
                                emit_species_sound(ctx, animal, target_id, "alert_to_chase");
                                return Ok(());
                            }
                            if cover_intact && distance > stats.attack_range * 1.2 && stalk_duration_ms < AMBUSH_TIMEOUT_MS {
                                return Ok(());
                            }
                            animal.investigation_x = None;
                            animal.investigation_y = None;
                        }
                        
                        // AGGRESSIVE: If already in attack range during stalking, immediately charge!
                        if distance <= stats.attack_range * 1.2 {
                            transition_to_state(animal, AnimalState::Chasing, current_time, Some(target_id), "in range - immediate charge!");
                            emit_species_sound(ctx, animal, target_id, "alert_to_chase");
                            log::debug!("Shorebound {} in attack range - charging!", animal.id);
                            return Ok(());
                        }
                        
                        // Decide whether to charge - AGGRESSIVE: Lower threshold, higher chance
                        let should_charge = stalk_duration_ms > STALK_DURATION_MIN_MS && 
                            (stalk_duration_ms > STALK_DURATION_MAX_MS || rng.gen::<f32>() < CHARGE_DECISION_CHANCE);
                        
                        if should_charge {
                            transition_to_state(animal, AnimalState::Chasing, current_time, Some(target_id), "charge decision - attacking!");
                            emit_species_sound(ctx, animal, target_id, "alert_to_chase");
                            log::debug!("Shorebound {} decides to charge player {}", animal.id, target_id);
                        }
                    } else {
                        transition_to_state(animal, AnimalState::Patrolling, current_time, None, "target lost");
                    }
                }
            },
            
            AnimalState::Chasing => {
                if let Some(target_id) = animal.target_player_id {
                    if let Some(target_player) = ctx.db.player().identity().find(&target_id) {
                        let distance = get_player_distance(animal, &target_player);
                        
                        // If player entered a shelter, go back to stalking at standoff distance
                        // Shorebound doesn't attack structures
                        if target_player.is_inside_building {
                            transition_to_state(animal, AnimalState::Stalking, current_time, Some(target_id), "player sheltered - circle outside");
                            // Set stalk distance to standoff distance
                            let dx = animal.pos_x - target_player.position_x;
                            let dy = animal.pos_y - target_player.position_y;
                            animal.stalk_angle = dy.atan2(dx);
                            animal.stalk_distance = SHELTER_STANDOFF_DISTANCE.max(distance);
                            return Ok(());
                        }
                        
                        if !is_player_in_chase_range(animal, &target_player, stats) {
                            if distance > stats.chase_trigger_range * 1.3 {
                                // Go back to stalking instead of patrol
                                transition_to_state(animal, AnimalState::Stalking, current_time, Some(target_id), "player retreated - resume stalking");
                            }
                        }
                    } else {
                        transition_to_state(animal, AnimalState::Patrolling, current_time, None, "target lost");
                    }
                }
            },
            
            AnimalState::Attacking => {
                // After attack, continue chasing
                if !can_attack(animal, current_time, stats) {
                    if let Some(target_id) = animal.target_player_id {
                        transition_to_state(animal, AnimalState::Chasing, current_time, Some(target_id), "post-attack chase");
                    }
                }
            },
            
            AnimalState::Despawning => {
                // Being removed at dawn - no AI processing
            },
            
            _ => {
                // Handle other states by returning to patrol
                transition_to_state(animal, AnimalState::Patrolling, current_time, None, "unknown state - reset");
            }
        }
        
        Ok(())
    }

    fn execute_flee_logic(
        &self,
        ctx: &ReducerContext,
        animal: &mut WildAnimal,
        stats: &AnimalStats,
        dt: f32,
        current_time: Timestamp,
        rng: &mut impl Rng,
    ) {
        // Shorebound doesn't flee - instead goes back to stalking
        if let Some(target_id) = animal.target_player_id {
            transition_to_state(animal, AnimalState::Stalking, current_time, Some(target_id), "not fleeing - resume stalking");
        } else {
            transition_to_state(animal, AnimalState::Patrolling, current_time, None, "no target - patrol");
        }
    }

    fn execute_patrol_logic(
        &self,
        ctx: &ReducerContext,
        animal: &mut WildAnimal,
        stats: &AnimalStats,
        dt: f32,
        rng: &mut impl Rng,
    ) {
        // If stalking, execute special circling behavior
        if animal.state == AnimalState::Stalking {
            if let Some(target_id) = animal.target_player_id {
                if let Some(target_player) = ctx.db.player().identity().find(&target_id) {
                    // FLASHLIGHT HESITATION: Check if in flashlight beam for speed reduction
                    let in_flashlight_beam = is_in_player_flashlight_beam(&target_player, animal.pos_x, animal.pos_y);
                    let speed_multiplier = if in_flashlight_beam { FLASHLIGHT_HESITATION_SPEED_MULTIPLIER } else { 1.0 };

                    if !target_player.is_inside_building && !in_flashlight_beam {
                        if let Some((x, y)) = animal.investigation_x.zip(animal.investigation_y) {
                            move_towards_target(ctx, animal, x, y, stats.movement_speed, dt);
                            return;
                        }
                    }
                    
                    // Update orbit angle (slower when hesitating in beam)
                    animal.stalk_angle += STALK_ORBIT_SPEED * dt * speed_multiplier;
                    if animal.stalk_angle > 2.0 * PI {
                        animal.stalk_angle -= 2.0 * PI;
                    }
                    
                    // Determine minimum distance based on whether player is sheltered
                    let min_distance = if target_player.is_inside_building {
                        SHELTER_STANDOFF_DISTANCE // Keep distance from shelter
                    } else {
                        STALK_MIN_DISTANCE + 20.0
                    };
                    
                    // Gradually approach, but respect minimum distance (slower in beam)
                    if animal.stalk_distance > min_distance {
                        animal.stalk_distance -= STALK_APPROACH_RATE * dt * speed_multiplier;
                        animal.stalk_distance = animal.stalk_distance.max(min_distance);
                    }
                    
                    // Calculate target position on circle around player
                    let target_x = target_player.position_x + animal.stalk_distance * animal.stalk_angle.cos();
                    let target_y = target_player.position_y + animal.stalk_distance * animal.stalk_angle.sin();
                    
                    // Move towards that position (slower when in flashlight beam)
                    let effective_speed = stats.movement_speed * speed_multiplier;
                    move_towards_target(ctx, animal, target_x, target_y, effective_speed, dt);
                    
                    // COLLISION ENFORCEMENT: Ensure we don't end up inside the player/shelter
                    let dx = animal.pos_x - target_player.position_x;
                    let dy = animal.pos_y - target_player.position_y;
                    let distance = (dx * dx + dy * dy).sqrt();
                    
                    // Use larger minimum distance if player is sheltered
                    let enforce_min_dist = if target_player.is_inside_building {
                        SHELTER_STANDOFF_DISTANCE
                    } else {
                        60.0 // Normal minimum distance during stalking
                    };
                    
                    if distance < enforce_min_dist && distance > 1.0 {
                        // Push away from player/shelter
                        let push_distance = enforce_min_dist - distance + 10.0;
                        let push_x = (dx / distance) * push_distance;
                        let push_y = (dy / distance) * push_distance;
                        super::core::update_animal_position(animal, animal.pos_x + push_x, animal.pos_y + push_y);
                    }
                    return;
                }
            }
        }
        
        // Standard patrol for non-stalking states
        execute_standard_patrol(ctx, animal, stats, dt, rng);
    }

    fn should_chase_player(&self, ctx: &ReducerContext, animal: &WildAnimal, stats: &AnimalStats, player: &Player) -> bool {
        // Always willing to chase if player is detected and alive
        !player.is_dead && is_player_in_chase_range(animal, player, stats)
    }

    fn handle_damage_response(
        &self,
        ctx: &ReducerContext,
        animal: &mut WildAnimal,
        attacker: &Player,
        stats: &AnimalStats,
        current_time: Timestamp,
        rng: &mut impl Rng,
    ) -> Result<(), String> {
        // When damaged, immediately switch to chasing the attacker
        transition_to_state(animal, AnimalState::Chasing, current_time, Some(attacker.identity), "damaged - retaliate");
        emit_species_sound(ctx, animal, attacker.identity, "chase_start");
        log::debug!("Shorebound {} retaliates against attacker {}", animal.id, attacker.identity);
        Ok(())
    }

    fn can_be_tamed(&self) -> bool {
        false // Night enemies cannot be tamed
    }

    fn get_taming_foods(&self) -> Vec<&'static str> {
        vec![]
    }

    fn get_chase_abandonment_multiplier(&self) -> f32 {
        4.0 // Very persistent - maintains ranged combat at 400-600px without giving up
    }
}
