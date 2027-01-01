# Pixel Fortress — Game Reference

Complete stats for all buildings and units. All timings in milliseconds (ms). All ranges in tiles (1 tile = 16px).

---

## Resources

The game has **5 distinct resources**:

| Resource | Icon | How to obtain |
|----------|------|---------------|
| Wood     | 🪵   | Lumberjack workers harvest from trees |
| Stone    | 🪨   | Quarry miners extract from rocks |
| Water    | 💧   | Well workers collect from water sources |
| Gold     | 🏅   | Gold Mine workers mine from gold deposits |
| Money    | 💰   | Market sells other resources for money, which buys the ones that are missing |

**Starting resources per player:** 15 Wood, 8 Stone, 8 Water, 5 Gold, 0 Money (+ enough to build the first Tent)

**Load of a worker:** 1 unit at each trip, for every resource. A Wood Hut, a Quarry, a Well or a Gold Mine can search a **Double Load**, in addition to its upgrades: all the workers of this resource then bring back 2 units, from their next trip. It takes 30 s, and the workers go on in the meantime. It is kept if the building is destroyed, but not the search in progress (`LOADS` in `js/constants.mjs`).

| Double Load of | Price |
|----------------|-------|
| Wood (Wood Hut) | 20 Wood, 10 Stone |
| Stone (Quarry) | 20 Wood, 10 Water |
| Water (Well) | 15 Wood, 15 Stone |
| Gold (Gold Mine) | 25 Wood, 20 Stone |

> The AI searches it once it has a combat building, before a third worker of the same resource (`AI_WORKERS_PER_LOAD` in `js/players.mjs`). Before its first combat building, its army comes a minute later.

---

## Buildings

TILE_SIZE = 16px. All buildings are 1×1 tile, except the Stable (2×1).

### Resource Buildings

#### ⛺ Tent
Produces Peon workers continuously. Can be specialized into a combat building (non-initial Tents only).

| Stat | Value |
|------|-------|
| HP | 200 |
| Cost | 12 Wood, 8 Water, 5 Stone |
| Produces | Peon (every 10s; AIs: ×0.75 as fast in easy, ×1 in medium, ×1.3 in hard) |
| Upgrade | +50 HP, −10% production time |
| Specializes into | Barracks, Archery, Arcana (non-initial, non-upgraded Tents only) |

> **Note:** The initial Tent (the one placed at game start) can never specialize — it is permanently the base Peon producer. It also defends itself: 3 damage per arrow, one arrow per second, 5 tiles of range. The next Tents do not. Additional Tents built by the player may be upgraded as-is **or** specialized into a combat building — but not both. Upgrading a Tent permanently removes its specialization options.

---

#### 🪓 Wood Hut (Lumberjack)
Converts a Peon into a LumberjackWorker. Must be placed next to trees.

| Stat | Value |
|------|-------|
| HP | 150 |
| Cost | 8 Wood |
| Max Workers | 1 (+1 per upgrade) |
| Upgrade | +25 HP, +1 max worker |

---

#### 🪨 Quarry
Converts a Peon into a QuarryMiner. Must be placed on rock.

| Stat | Value |
|------|-------|
| HP | 150 |
| Cost | 15 Wood |
| Max Workers | 1 |
| Upgrade | +25 HP, −20% mining time and peon conversion time |

---

#### 🧱 Well
Converts a Peon into a WaterCarrier. Must be placed next to water.

| Stat | Value |
|------|-------|
| HP | 150 |
| Cost | 8 Wood, 12 Stone |
| Max Workers | 1 (+1 per upgrade) |
| Upgrade | +25 HP, +1 max worker |

---

#### ⛏️ Gold Mine
Converts a Peon into a GoldMiner. Must be placed on gold ore.

| Stat | Value |
|------|-------|
| HP | 150 |
| Cost | 20 Wood, 15 Stone |
| Max Workers | 1 |
| Upgrade | +25 HP, −20% mining time and peon conversion time |

---

#### 🏦 Market
Every 15 seconds, sells one unit of a resource for Money. At the same time, with its own timer of 15 seconds, buys one unit of another one.
A timer waits, full, when there is nothing left to sell or not enough Money to buy.
The player chooses both resources, and clicks again on a chosen one to stop. A new Market sells Wood and buys nothing.

| Stat | Value |
|------|-------|
| HP | 100 |
| Cost | 10 Wood, 10 Stone, 5 Water, 5 Gold |
| Sells | 1 unit of chosen resource → 1 Money (every 15s) |
| Sellable resources | Wood, Water, Stone, Gold |
| Buys | 1 unit of chosen resource (every 15s): 2 Money for Wood, Water or Stone, 3 Money for Gold (`buyingPrices` in `Building.TYPES`) |
| Upgrade | +50 HP, +1 selling price per unit |

> To sell or buy faster, build more Markets. A new one earns 4 Money per minute, so 1.3 Gold: less than a Gold Mine, but it needs no gold ore. From level 3 it earns enough to buy 4 Gold per minute.
>
> The Markets of the AI buy what its next unit lacks. Easy: 1 Market. Medium: 2. Hard: as many as it needs, sooner (`firstMarketFrom`, `maxMarkets` and `AI_SURPLUS` in `js/players.mjs`).

---

#### 📖 University
Researches what improves the whole side of its player, one topic at a time. Several Universities can work on different topics.
What is found is kept even if the University is destroyed. The research in progress is lost.

| Stat | Value |
|------|-------|
| HP | 150 |
| Cost | 30 Wood, 30 Stone, 10 Water, 10 Gold |
| Upgrade | — |

| Topic | Effect of each level | Price of the first level |
|-------|----------------------|--------------------------|
| Tools | Workers and repairers walk and work 10% faster | 15 Wood, 10 Water, 5 Gold |
| Blades | +10% melee damage | 10 Wood, 15 Stone, 8 Gold |
| Projectiles | +10% damage of the arrows and fireballs, towers included | 20 Wood, 5 Water, 8 Gold |
| Walls | Buildings can take 10% more damage | 10 Wood, 25 Stone, 5 Gold |

Three levels per topic. The price and the duration (30 s for the first level) are multiplied by the level (`RESEARCH` in `js/constants.mjs`).

> The AI wants a University, then each research, once it has enough combat buildings: 3 for each in Easy, 2 in Medium and Hard (`armyPerResearch` in `js/players.mjs`). With 1 only, its army comes too late and it loses more games.

---

### Combat Buildings

Combat buildings are **not built directly** from the build menu. They are obtained by specializing a Tent or Barracks into a more advanced structure. Only the initial Tent cannot specialize.

#### Combat Building Tree

```
⛺ Tent  (buildable — non-initial Tents can upgrade OR specialize, not both)
 │
 ├─ [upgrade] ⛺ Tent (Lv2+): +50 HP, −10% production time
 │               ⚠ Permanently removes specialization options
 │
 ├─ [specialize] ⚔️  Barracks    (only if not yet upgraded)
 │    │
 │    ├─ [upgrade] ⚔️  Barracks (Lv2+): +50 HP, −10% production time
 │    │               ⚠ Permanently removes specialization options
 │    │
 │    ├─ [specialize] 🛡️  Armory    (only if not yet upgraded)
 │    │               └─ upgrade only: +HP, faster production
 │    │
 │    ├─ [specialize] 🏰  Citadel   (only if not yet upgraded)
 │    │               └─ upgrade only: +HP, faster production
 │    │
 │    └─ [specialize] 🐴  Stable    (only if not yet upgraded, and with a free tile beside it)
 │                    └─ upgrade only: +HP, faster production
 │
 ├─ [specialize] 🏹  Archery    (only if not yet upgraded)
 │               └─ upgrade only: +HP, faster production
 │
 └─ [specialize] 🔮  Arcana     (only if not yet upgraded)
                 └─ upgrade only: +HP, faster production
```

**Specialization rules:**
- Specialization transforms the building in place. Its max HP becomes the higher of its current max HP and the base HP of the new type, and its HP rise as much: an intact building stays intact, a wounded one only misses what it had lost.
- Costs for specialization use the target building's resource cost (to be balanced post-implementation).
- Barracks can be further specialized into Armory, Citadel or Stable (all are dead-ends: upgrade only).
- Archery, Arcana, Armory, Citadel, and Stable can only be upgraded, not specialized further.
- **Upgrading locks specialization:** If a Tent or Barracks has been upgraded at least once (`level > 1`), it can no longer specialize. Players must choose: upgrade for better stats, or specialize for access to higher-tier units. This is a one-way decision.

---

#### ⚔️ Barracks
Trains Soldiers. Obtained by specializing a non-initial Tent.

| Stat | Value |
|------|-------|
| Base HP | 50 (or the max HP of the Tent if higher) |
| Specialization Cost | 15 Wood, 10 Water, 5 Gold *(placeholder — to be balanced)* |
| Produces | Soldier (every 12s) |
| Upgrade | +50 HP, −10% production time |
| Specializes into | Armory, Citadel, Stable (only if not yet upgraded) |

---

#### 🏹 Archery
Trains Archers. Obtained by specializing a non-initial Tent.

| Stat | Value |
|------|-------|
| Base HP | 100 (or the max HP of the Tent if higher) |
| Specialization Cost | 20 Wood, 10 Stone, 15 Water, 10 Gold *(placeholder)* |
| Produces | Archer (every 16s) |
| Upgrade | +50 HP, −10% production time |

---

#### 🔮 Arcana
Trains Mages. Obtained by specializing a non-initial Tent.

| Stat | Value |
|------|-------|
| Base HP | 120 (or the max HP of the Tent if higher) |
| Specialization Cost | 20 Wood, 15 Stone, 10 Water, 25 Gold *(placeholder)* |
| Produces | Mage (every 20s) |
| Upgrade | +50 HP, −10% production time |

---

#### 🛡️ Armory
Trains Heavy Infantry. Obtained by specializing a Barracks.

| Stat | Value |
|------|-------|
| Base HP | 150 (or the max HP of the Barracks if higher) |
| Specialization Cost | 25 Wood, 20 Water, 10 Money, 20 Gold *(placeholder)* |
| Produces | Heavy Infantry (every 20s) |
| Upgrade | +75 HP, −10% production time |

---

#### 🏰 Citadel
Trains Elite Warriors. Obtained by specializing a Barracks.

| Stat | Value |
|------|-------|
| Base HP | 250 (or the max HP of the Barracks if higher) |
| Specialization Cost | 40 Wood, 40 Water, 20 Money, 50 Gold *(placeholder)* |
| Produces | Elite Warrior (every 25s) |
| Upgrade | +100 HP, −10% production time |

---

#### 🐴 Stable
Trains Knights. Obtained by specializing a Barracks. It takes two tiles: the one of the Barracks, and the free one (grass or sand) on its right, or else on its left. Without any, it cannot be chosen.

| Stat | Value |
|------|-------|
| Base HP | 120 (or the max HP of the Barracks if higher) |
| Specialization Cost | 30 Wood, 25 Water, 15 Gold |
| Produces | Knight (every 18s) |
| Upgrade | +60 HP, −10% production time |

---

### Defense Buildings

#### 🗼 Tower (Base)
Automatically attacks nearby enemies. Can be upgraded into one of four specializations.

| Stat | Value |
|------|-------|
| HP | 200 |
| Cost | 15 Wood, 25 Stone |
| Attack Damage | 5 |
| Attack Range | 5 tiles |
| Attack Cooldown | 2000 ms (0.5 atk/s) |
| Visibility | 7 tiles |
| Branches | Volley, Rapidfire, Farstrike, Fireblast |

---

#### 🗼 Volley
Balanced — all-around stats. Upgraded from Tower.

| Stat | Base | Per Upgrade |
|------|------|-------------|
| HP | 230 | +50 |
| Attack Damage | 8 | +4 |
| Attack Range | 6 tiles | +1 tile |
| Attack Cooldown | 1200 ms (0.83 atk/s) | −10% |
| **Upgrade Cost** | 50 Wood, 60 Stone, 20 Gold → then 30 Wood, 40 Stone, 20 Gold × level reached | |

> DPS = 8 / 1.2s ≈ **6.7 damage/s**

---

#### 🗼 Rapidfire
Fast attacks, short range, lower damage. Upgraded from Tower.

| Stat | Base | Per Upgrade |
|------|------|-------------|
| HP | 170 | +30 |
| Attack Damage | 3 | +2 |
| Attack Range | 3 tiles | +0.5 tile |
| Attack Cooldown | 500 ms (2 atk/s) | −15% |
| **Upgrade Cost** | 40 Wood, 30 Stone, 20 Gold → then 20 Wood, 20 Stone, 15 Gold × level reached | |

> DPS = 3 / 0.5s = **6.0 damage/s**

---

#### 🎯 Farstrike
Slow but hits hard at extreme range. Upgraded from Tower.

| Stat | Base | Per Upgrade |
|------|------|-------------|
| HP | 250 | +75 |
| Attack Damage | 25 | +10 |
| Attack Range | 10 tiles | +2 tiles |
| Attack Cooldown | 4000 ms (0.25 atk/s) | −5% |
| **Upgrade Cost** | 30 Wood, 80 Stone, 40 Gold → then 20 Wood, 60 Stone, 30 Gold × level reached | |

> DPS = 25 / 4s = **6.25 damage/s**

---

#### 🔮 Fireblast
Fires fireballs: strong against Heavy Infantry (×2), weak against Elite Warriors (×1/5). Upgraded from Tower.

| Stat | Base | Per Upgrade |
|------|------|-------------|
| HP | 200 | +40 |
| Attack Damage | 14 | +6 |
| Attack Range | 6 tiles | +1 tile |
| Attack Cooldown | 2400 ms (0.42 atk/s) | −8% |
| **Upgrade Cost** | 40 Wood, 50 Stone, 20 Water, 35 Gold → then 20 Wood, 40 Stone, 10 Water, 25 Gold × level reached | |

> DPS = 14 / 2.4s ≈ **5.8 damage/s**

---

## Units

All speeds are in tiles/second. Ranges are in tiles (1 tile = 16px).
The real speed also depends on the ground: speed × 1.8 on sand and paths, × 0.9 on grass (`speedModulation` divided by the weight of the tile).
Melee units strike once per second while in range; ranged damage is per projectile.

### Worker Units

All workers share the same base stats. Their specialist role determines what they gather.

| Stat | Value |
|------|-------|
| HP | 5 |
| Speed | 1 tile/s |
| Attack | 1 (melee, range 1 tile) |
| Carry capacity | 2 units of stone, water or gold, 1 unit of wood |
| Gather rate | 5 seconds to fill |

| Class | Role | Gathers | Produced by |
|-------|------|---------|-------------|
| Peon | Base worker | Nothing (manual tasks) | Tent (10s) |
| LumberjackWorker | Woodcutter | Wood | Wood Hut (instant conversion) |
| QuarryMiner | Stone miner | Stone | Quarry (instant conversion) |
| WaterCarrier | Water collector | Water | Well (instant conversion) |
| GoldMiner | Gold miner | Gold | Gold Mine (instant conversion) |
| Repairer | Repairs a damaged building, then becomes a PeonSoldier | Nothing | Any Peon no building needs, if there is something to repair |

> Worker buildings convert an existing Peon into a specialist almost instantly (1s production cooldown).

**Repairs** (`REPAIRS` in `js/constants.mjs`), the same for the player and the AIs:
- A Peon that no building calls repairs the most damaged building, from beside it. One Repairer per building.
- Only a building not hit for 10 seconds. If it is hit again, the Repairer waits.
- Speed: 1% of the max HP per second.
- Price: half of the cost of the building (gold and money included, without the increase due to the number built) for 100% of its HP, in proportion for less. It is paid little by little.
- If a resource is missing, the repair is partial: the Repairer stops there, and what is already repaired is kept. The next Peon goes on as soon as the player has this resource again; nobody goes there for nothing in the meantime.
- Once it has finished, cannot go on or has no way to the building, the Repairer becomes a PeonSoldier.

---

### Combat Units

#### PeonSoldier
A Peon pressed into combat service. Weakest fighter.

| Stat | Value |
|------|-------|
| HP | 5 |
| Attack | 1 (melee) |
| Attack Range | 0.75 tiles |
| Speed | 1 tile/s |
| Produced by | Any Peon no building needs (idle for more than 75 ms) and with nothing to repair, or a Repairer that has finished |

---

#### ⚔️ Soldier
Standard melee fighter. Good balance of cost and effectiveness.

| Stat | Value |
|------|-------|
| HP | 12 |
| Attack | 5 (melee, one strike per second) |
| Attack Range | 0.75 tiles |
| Speed | 0.925 tile/s |
| Produced by | Barracks (12s) |

---

#### 🛡️ Heavy Infantry
High durability tank. Slow but very hard to kill.

| Stat | Value |
|------|-------|
| HP | 40 |
| Attack | 5 (melee, one strike per second) |
| Attack Range | 0.7 tiles (shorter than other melee; below 0.65 it cannot strike the next tile) |
| Speed | 0.8 tile/s |
| Produced by | Armory (20s) |

---

#### 🗡️ Elite Warrior
High attack power. Best melee damage output.

| Stat | Value |
|------|-------|
| HP | 25 |
| Attack | 12 (melee, one strike per second) |
| Attack Range | 0.75 tiles |
| Speed | 0.85 tile/s |
| Produced by | Citadel (25s) |

---

#### 🐴 Knight
Fast rider, who goes first for the workers up to 12 tiles away, even if other enemies are closer. When there is none, or when it cannot reach them, it attacks the nearest enemy, like the other units.

| Stat | Value |
|------|-------|
| HP | 20 |
| Attack | 6 (melee, one strike per second) |
| Attack Range | 0.75 tiles |
| Speed | 1.6 tile/s |
| Produced by | Stable (18s) |

> Trained for the same time, knights beat soldiers, archers and mages, and lose to heavy infantry and elite warriors.

---

#### 🔮 Mage
Ranged attacker firing animated fireballs. Burst damage with cooldown.

| Stat | Value |
|------|-------|
| HP | 8 |
| Attack | 12 per fireball |
| Attack Range | 5 tiles |
| Attack Cooldown | 2000 ms (0.5 fireball/s) |
| Speed | 0.8 tile/s |
| Produced by | Arcana (20s) |

> DPS ≈ 12 / 2s = **6.0 damage/s**. Fragile — low HP.

---

#### 🏹 Archer
Ranged attacker firing arrows. Good balance of speed, range, and survivability.

| Stat | Value |
|------|-------|
| HP | 10 |
| Attack | 4 per arrow (a PeonSoldier needs two) |
| Attack Range | 5 tiles |
| Attack Cooldown | 1500 ms (0.67 arrow/s) |
| Speed | 1.0 tile/s |
| Produced by | Archery (16s) |

> DPS ≈ 4 / 1.5s = **2.67 damage/s**

---

## Resistances

Each advanced unit has a strong and a weak point: **Archer > Elite Warrior > Mage > Heavy Infantry > Archer**. The panel of its building shows them (`matchup` in `Building.TYPES`). The Knight is outside this circle: strong against the workers, weak against Heavy Infantry.

| Unit | Damage from arrows | Damage from fireballs |
|------|--------------------|-----------------------|
| Heavy Infantry | ×0.5 | ×2 |
| Elite Warrior | ×1 | ×1/5 |
| All others, and buildings | ×1 | ×1 |

> Towers and the starting Tent shoot arrows: Heavy Infantry resists them too. The Fireblast fires fireballs.

---

## Chests

In a skirmish with the fog of war, chests are hidden on the map, out of sight of the starting places. The first unit that comes on one of them, or right beside it, gives what is inside to its player.

- **One near each player**, at the same walking distance and with the same contents: 20 Wood + 10 Stone, 15 Stone + 15 Water, or 10 Water + 5 Gold. None if the map has no fair spot for everyone.
- **The others halfway between the players**, one for every 2000 tiles: 15 Gold, 20 Water + 10 Gold, 40 Wood + 30 Stone, or 30 Money.
- The soldiers that see no enemy go to the chests their player has seen, one soldier for each, then explore. The same for the player and the AIs.
- Nothing can be built on a chest.

See `js/chests.mjs`. The campaign has none.

---

## Unit Progression (XP System)

Combat units gain experience from kills and can level up:

- **Kills** grant +5 XP per kill
- **Level up** at `level × 10` XP
- **Per level:** +20% attack, +10% current HP, +10% max HP, XP resets to 0

---

## Game Mode Modifiers

| Mode | Effect |
|------|--------|
| **One Shot** | All units and buildings start with 1 HP |
| **Turbo Gathering** | Worker gather rates multiplied by 5× |

---

## Quick Comparison Tables

### Buildings — Cost Summary

> **Cost scaling:** Every building from the build menu, Tent included, costs +25% of its base price per copy already built (the starting Tent is not counted). Specialization costs never change.
>
> **Upgrade cost:** base cost of the building's current type × the level reached (×2 for level 2, ×3 for level 3…). Upgrades have no level limit.

> Combat buildings marked with *(spec.)* are not built directly; they are obtained via specialization.

| Building | Wood | Stone | Water | Gold | Money | HP | Access |
|----------|------|-------|-------|------|-------|----|--------|
| Tent | 12 | 5 | 8 | — | — | 200 | Build menu |
| Wood Hut | 8 | — | — | — | — | 150 | Build menu |
| Quarry | 15 | — | — | — | — | 150 | Build menu |
| Well | 8 | 12 | — | — | — | 150 | Build menu |
| Gold Mine | 20 | 15 | — | — | — | 150 | Build menu |
| Market | 10 | 10 | 5 | 5 | — | 100 | Build menu |
| Tower | 15 | 25 | — | — | — | 200 | Build menu |
| University | 30 | 30 | 10 | 10 | — | 150 | Build menu |
| Barracks | 15 | — | 10 | 5 | — | 50 | *(spec.)* from Tent |
| Archery | 20 | 10 | 15 | 10 | — | 100 | *(spec.)* from Tent |
| Arcana | 20 | 15 | 10 | 25 | — | 120 | *(spec.)* from Tent |
| Armory | 25 | — | 20 | 20 | 10 | 150 | *(spec.)* from Barracks |
| Citadel | 40 | — | 40 | 50 | 20 | 250 | *(spec.)* from Barracks |
| Stable | 30 | — | 25 | 15 | — | 120 | *(spec.)* from Barracks, 2 tiles |

### Units — Combat Summary

| Unit | HP | Attack | Range | Speed | Atk Cooldown | DPS |
|------|-----|--------|-------|-------|--------------|-----|
| Peon | 5 | — | — | 1.0 | never attacks | — |
| PeonSoldier | 5 | 1 | 0.75 tile | 1.0 | 1000 ms | 1.0 |
| Soldier | 12 | 5 | 0.75 tile | 0.925 | 1000 ms | 5.0 |
| Heavy Infantry | 40 | 5 | 0.7 tile | 0.8 | 1000 ms | 5.0 |
| Elite Warrior | 25 | 12 | 0.75 tile | 0.85 | 1000 ms | 12.0 |
| Knight | 20 | 6 | 0.75 tile | 1.6 | 1000 ms | 6.0 |
| Mage | 8 | 12/shot | 5 tiles | 0.8 | 2000 ms | 6.0 |
| Archer | 10 | 4/shot | 5 tiles | 1.0 | 1500 ms | 2.7 |

### Towers — Combat Summary

| Tower | HP | Attack | Range | Cooldown | DPS |
|-------|-----|--------|-------|----------|-----|
| Starting Tent | 200 | 3 | 5 tiles | 1000 ms | 3.0 |
| Tower (base) | 200 | 5 | 5 tiles | 2000 ms | 2.5 |
| Volley | 230 | 8 | 6 tiles | 1200 ms | 6.7 |
| Rapidfire | 170 | 3 | 3 tiles | 500 ms | 6.0 |
| Farstrike | 250 | 25 | 10 tiles | 4000 ms | 6.25 |
| Fireblast | 200 | 14 | 6 tiles | 2400 ms | 5.8 |
