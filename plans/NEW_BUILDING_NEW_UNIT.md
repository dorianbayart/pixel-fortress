# Adding a New Combat Building + Unit

Every step to add a combat building (like the Archery) with its unit (like the Archer).

Combat buildings are not in the build menu: players get them by specializing a Tent or a Barracks.

---

## Overview of files to touch

| File | What to do |
|------|------------|
| `assets/units/` | Add sprite PNG + mask PNG for the unit |
| `assets/buildings/` | Add icon PNG for the build menu |
| `assets/unitsSpritesDescription.json` | Describe sprite sheet frame layout |
| `js/unit.mjs` | Add unit class + export |
| `js/building.mjs` | Add building type + class + factory case + export, and its specialization |
| `js/players.mjs` | Import unit, add `addXxx()` method, update AI logic |
| `js/pauseMenu.mjs` | Add the unit to the army shown in the pause menu |
| `js/campaign.mjs` | Let the campaign scripts create the unit |
| `locales/en.json` + `fr/de/es` | Add translations for the new building and its unit |

---

## Step 1 — Sprite assets

Place the following files in `assets/units/`:

- **`UnitName-Green.png`** — the unit sprite sheet (cyan/green palette for player coloring)
- **`UnitName-Mask.png`** — black-and-white mask at the same dimensions (see mask format below)

Place in `assets/buildings/`:

- **`building-icon.png`** — the UI icon shown in the build menu (any small PNG)

### Mask PNG format

The mask must be a 2-bit indexed palette PNG:
- Index 0: `(0,0,0)` alpha=0 — transparent (background, not recolored)
- Index 1: `(0,0,0)` alpha=255 — opaque black (not player-colored)
- Index 2: `(255,255,255)` alpha=255 — white (player-colored zone)

`js/playerColors.mjs` gives the white pixels the hue of the player. The mask must have the same size as the image.

---

## Step 2 — `assets/unitsSpritesDescription.json`

Add an entry for the new unit. The key is the `spriteName` you will assign in the unit class (e.g. `"archer"`).

```json
"my-unit": {
    "sprite": "MyUnit-Green.png",
    "relativeToRoot": "./assets/units/MyUnit-Green.png",
    "static": {
        "_0": { "s": {"x":0,"y":0}, "se":{"x":0,"y":1}, "e":{"x":0,"y":2}, "ne":{"x":0,"y":3}, "n":{"x":0,"y":4}, "nw":{"x":0,"y":5}, "w":{"x":0,"y":6}, "sw":{"x":0,"y":7} },
        "_1": { "s": {"x":1,"y":0}, ... }
    },
    "walk": {
        "_0": { ... }, "_1": { ... }, "_2": { ... }, "_3": { ... }
    },
    "attack": {
        "_0": { ... }, "_1": { ... }, "_2": { ... }, "_3": { ... }
    },
    "mask": "./assets/units/MyUnit-Mask.png"
}
```

### Coordinate system

- `x` = column index in the sprite sheet (0-based, left to right)
- `y` = direction row (0=S, 1=SE, 2=E, 3=NE, 4=N, 5=NW, 6=W, 7=SW)
- Each frame is `UNIT_SPRITE_SIZE × UNIT_SPRITE_SIZE` pixels (32×32 by default). A higher unit, like the knight, gives the `"height"` of its frames: its feet stay at the same distance from the bottom

### Animation sections

| Section | Frames | Notes |
|---------|--------|-------|
| `static` | `_0`, `_1` | Idle/standing animation (2 frames) |
| `walk` | `_0`–`_3` | Walking animation (4 frames) |
| `attack` | `_0`–`_3` | Attack animation (4 frames) |
| `death` | `_0`–`_3` | A white shape, also shown when the unit is hit, then its fall. Required |
| `flee` | `_0`–`_3` | Only for a rider: its horse alone, which runs away once its rider is dead |

`"walkFrameDuration"` (ms) makes a fast unit move its legs faster.

The sprite sheet columns for each section depend on the source artwork. Inspect the actual PNG to map columns to frame indices. The `"archer"` entry uses attack frames at columns 8–11 because the bow-draw animation sits there in the Archer spritesheet.

---

## Step 3 — `js/unit.mjs`

### 3a. Add the unit class

Add your class **after** the most similar existing unit: near `Mage`/`Archer` for a ranged unit, near `Soldier`/`HeavyInfantry` for a melee one.

**Melee unit template:**
```js
class MyUnit extends MeleeUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'my-unit'
    this.life = 12
    this.maxLife = this.life
    applyGameModeModifiers(this)   // ← must come AFTER setting life/maxLife
    this.attack = 6
    this.speed = 1.0
    // this.range is inherited: 0.75 * getTileSize() for melee
  }
}
```

**Ranged unit template:**
```js
class MyUnit extends RangedUnit {
  constructor(x, y, owner) {
    super(x, y, owner)
    this.spriteName = 'my-unit'
    this.life = 10
    this.maxLife = this.life
    applyGameModeModifiers(this)   // ← must come AFTER setting life/maxLife
    this.attack = 8
    this.speed = 1.0
    this.range = 5 * getTileSize()             // 4 tiles by default
    this.attackCooldown = 1500                 // ms between two shots
    this.ProjectileType = FireballProjectile   // arrows by default
  }
}
```

Do not write `attackEnemy()` again: `MeleeUnit` strikes and `RangedUnit` shoots at each cooldown, and both count the kills and the experience.

> Never use `performance.now()`, `setTimeout()` or `Math.random()` for what changes the game: see "Simulation timing" in `CLAUDE.md`.
>
> Never create particles, sounds or messages here either: emit an event, and display it in `js/effects.mjs`. See "Simulation and display" in `CLAUDE.md`.

> **Resistances:** `this.damageFactors = { arrow: 0.5, fireball: 2 }` halves the damage of arrows and doubles that of fireballs. Leave it out if the unit has none. If it has a strong and a weak point, add `matchup` to its building too (step 4a): the building panel shows it.

> **`applyGameModeModifiers` placement**: always call it after `this.life = X` / `this.maxLife = X`, and before any post-modifier stat overrides (like `this.attack`, `this.speed`). The modifier may override `life` to 1 in One Shot mode.

### 3b. Export the class

Add the class name to the export list at the top of the file (kept alphabetical):

```js
export {
  Archer, CombatUnit, EliteWarrior, ..., MyUnit, ...
}
```

---

## Step 4 — `js/building.mjs`

### 4a. Add to `Building.TYPES`

Add your entry to the static `TYPES` object, next to the other combat buildings.

```js
MY_BUILDING: {
  key: 'myBuilding',          // matches locale key in buildings.myBuilding
  name: 'My Building',        // fallback display name
  icon: '🗡️',                 // emoji shown in build menu slot
  costs: { wood: 20, stone: 10, water: 15, gold: 10 },
  UPGRADES: {
    benefits: { life: 50, productionSpeed: 10 }
  },
  matchup: { strongAgainst: 'archers', weakAgainst: 'mages' }, // optional, keys of `units` in the locale files
  description: 'Trains XYZ',
  details: 'Short tooltip detail.',
  // canSpecializeInto: ['OTHER_BUILDING'], only if it can be specialized in turn
  sprite_coords: {
    cyan: { x: 6, y: 34 },   // tile coords in the buildings tileset PNG
    red:  { x: 6, y: 34 },
  },
  sprite: './assets/buildings/my-icon.png'  // build menu icon
},
```

`sprite_coords` references the overworld tileset (`punyworld-overworld-tileset.png`). `x` is the column, `y` is the row of the tile to render in-world. Rows 40 and 41 hold the images made for the game. An image taller than 16 pixels also needs its `height`: `y` is then its bottom row, and it goes over the tile behind. A building on two tiles needs a `width` of 32, `isWide: true` in its type, and `mirrored`: the same image reversed, for when it takes the tile on its left (see the Stable). `cyan` and `red` can point to different tiles if different colors are available; otherwise they can be the same.

### 4b. Let a Tent or a Barracks become this building

- Add its key (`'MY_BUILDING'`) to `canSpecializeInto` of the parent type.
- Add it to `baseMaxLifeMap`, `cooldownMap` and `unitMethodMap` in `specializeInPlace()`.

### 4c. Add the building class

A building obtained by specialization keeps the class of its parent: this one is only used when the building is created directly, with `Building.create()`.

Add after the closest sibling (e.g., after `Barracks`):

```js
class MyBuilding extends CombatBuilding {
  constructor(x, y, color, owner) {
    super(x, y, color, owner)
    this.type = Building.TYPES.MY_BUILDING
    this.life = 100
    this.maxLife = 100
    applyGameModeModifiers(this)
    this.productionCooldown = 16000  // ms to produce one unit
  }

  async produceWarrior() {
    if (this.owner) {
      const enemy = this.owner.getEnemies()[0]
      if (!enemy) {
        console.warn('No enemy tent found to target for combat unit spawn.')
        return
      }
      const target = enemy.currentNode ? enemy.currentNode : enemy
      const spawnLocation = await findBestSpawnLocation(this.x, this.y, target.x, target.y)
      if (spawnLocation) {
        this.owner.addMyUnit(spawnLocation.x, spawnLocation.y)
      } else {
        console.warn(`No valid spawn location found for my-unit from ${this.type.name} at (${this.x}, ${this.y})`)
      }
    }
  }
}
```

`produceWarrior()` is called automatically by `CombatBuilding.update()` when `productionCooldown` elapses.

### 4d. Add factory case

In `Building.create()` (the static factory method), add a case alongside the others:

```js
case Building.TYPES.MY_BUILDING:
  building = new MyBuilding(x, y, color, owner)
  break
```

### 4e. Export the class

Add `MyBuilding` to the export at the top of the file:

```js
export { ..., MyBuilding, ... }
```

---

## Step 5 — `js/players.mjs`

### 5a. Import the new unit

```js
import { ..., MyUnit, ... } from 'unit'
```

### 5b. Add `addMyUnit()` method

Next to the other `addXxx()` methods:

```js
addMyUnit(x, y) {
  const unit = new MyUnit(x, y, this)
  this.units.push(unit)
  gameState.events.emit('unit-produced', { unit, player: this })
  return unit
}
```

### 5c. Update AI build logic

The AI does not build combat buildings: it builds Tents, then specializes them.

- `ADVANCED_UNITS`: add your unit and the building that trains it. The AI then builds it like the others, after some time (`advancedUnitsFrom` in `AI_LEVELS`), and more of it when it has seen the enemies it beats (`matchup`, step 4a: required here).
- `getCombatBuildings()`: add your building, otherwise the AI believes that it has no army and never stops building Tents.

---

## Step 6 — `js/pauseMenu.mjs` and `js/campaign.mjs`

- `ARMY` in `js/pauseMenu.mjs`: add the class of the unit (`'MyUnit'`), to show it in the pause menu.
- The list of `addXxx()` methods in `js/campaign.mjs`: add `'MyUnit': 'addMyUnit'`, for the scripts of the levels.

Only if the building can also be placed directly: add its type to `getBuildingList()` in `js/ui.mjs`.

---

## Step 7 — Locale files

In all four files (`locales/en.json`, `fr.json`, `de.json`, `es.json`), add:

- the building to `buildings`;
- the unit to `gameMenu.units`, with its class as the key (`"MyUnit"`), in the singular and the plural;
- the unit to `units` too, if a `matchup` names it.

The key of the building **must match** `Building.TYPES.MY_BUILDING.key` (e.g. `"myBuilding"`).

```json
"myBuilding": {
  "name": "My Building",
  "description": "Trains XYZ",
  "details": "Short tooltip description."
}
```

Place it alphabetically or alongside peer buildings (e.g., near `barracks`).

---

## Checklist

Before considering the implementation complete:

- [ ] Sprite PNG and mask PNG exist in `assets/units/`
- [ ] Building icon PNG exists in `assets/buildings/`
- [ ] `unitsSpritesDescription.json` — entry added with correct column/row coords
- [ ] `js/unit.mjs` — class added, `applyGameModeModifiers` called after `life`/`maxLife`, exported
- [ ] `js/building.mjs` — type added to `Building.TYPES`
- [ ] `js/building.mjs` — `canSpecializeInto` of the parent, and the three tables of `specializeInPlace()`
- [ ] `js/building.mjs` — class added with `produceWarrior()` calling `owner.addMyUnit()`
- [ ] `js/building.mjs` — factory case added in `Building.create()`
- [ ] `js/building.mjs` — class exported
- [ ] `js/players.mjs` — unit imported
- [ ] `js/players.mjs` — `addMyUnit()` method added
- [ ] `js/players.mjs` — AI: `ADVANCED_UNITS` and `getCombatBuildings()` updated
- [ ] `js/pauseMenu.mjs` — unit added to `ARMY`
- [ ] `js/campaign.mjs` — unit added to the list of `addXxx()` methods
- [ ] All 4 locale files updated (building and unit)
- [ ] `plans/GAME_REFERENCE.md` updated
- [ ] `npm run test` passes

---

## Reference implementations

The **Archery + Archer** pair is the example to follow:

| Concept | Location |
|---------|----------|
| Projectile-based ranged unit | `js/unit.mjs` — `class Archer` |
| Melee unit (one strike per second) | `js/unit.mjs` — `class Soldier` |
| Combat building pattern | `js/building.mjs` — `class Archery` / `class Barracks` |
| AI: Tents and army | `js/players.mjs` — `decideNextBuildingType()` |
| AI: choice of the specialization | `js/players.mjs` — `chooseSpecialization()` |
| Sprite frame layout (archer) | `assets/unitsSpritesDescription.json` — `"archer"` entry |
