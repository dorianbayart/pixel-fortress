# Custom Map JSON Format

This document describes the JSON format used for custom maps in Pixel Fortress.

## Overview

A custom map is a JSON file with its terrain and its starting positions. Create it with the map editor of the menu, or export the map of a game.

## JSON Structure

```json
{
  "id": "unique_map_identifier",
  "version": "1.0",
  "name": "Display Name",
  "description": "Brief description of the map",
  "category": "custom",
  "difficulty": "medium",
  "size": "medium",
  "mapSize": {
    "width": 60,
    "height": 120
  },
  "seed": 123456,
  "terrain": [
    ["GRASS", "GRASS", "WATER", ...],
    ["GRASS", "TREE", "WATER", ...],
    ...
  ],
  "startingPositions": [
    { "player": "human", "x": 10, "y": 70 },
    { "player": "ai_1", "x": 50, "y": 50 }
  ],
  "exportDate": "2026-01-23T10:30:00.000Z"
}
```

## Field Descriptions

### Main Fields

The game cannot load a map without `terrain`, `mapSize` and `startingPositions`. The others describe it.

- **`id`** (string): Unique identifier of the map: the name of its file in `maps/`, without `.json`.
  - Example: `"valley_crossing"`, `"custom_123456"`, `"campaigns/01_tutorial"`

- **`version`** (string): Map format version. Currently `"1.0"`.

- **`name`** (string): Human-readable display name for the map.
  - Example: `"Valley Crossing"`, `"Map Seed 123456"`

- **`description`** (string): Brief description of the map and its characteristics.
  - Example: `"A narrow valley forces tactical positioning"`

- **`category`** (string): Map category. Valid values:
  - `"custom"` - User-created custom map
  - `"skirmish"` - Official skirmish map
  - `"campaign"` - Campaign map

- **`difficulty`** (string): Suggested difficulty level. Valid values:
  - `"easy"`
  - `"medium"`
  - `"hard"`

- **`size`** (string): `"small"`, `"medium"`, `"large"` or `"huge"`, or the dimensions (`"40x75"`) for a map of the editor with its own size. It is only a label: `mapSize` gives the real dimensions.
  - The generated maps are squares of 60, 90, 120 and 150 tiles.

- **`mapSize`** (object): Exact map dimensions in tiles. The editor accepts 20 to 400 tiles on each side.
  - `width` (number): Map width in tiles
  - `height` (number): Map height in tiles

- **`terrain`** (2D array): The terrain layout as a 2D array of strings.
  - First dimension (x-axis): columns from left to right
  - Second dimension (y-axis): rows from top to bottom
  - Each element is a terrain type string (see Terrain Types below)

- **`startingPositions`** (array): Starting positions for players.
  - Each position object contains:
    - `player` (string): Player identifier (`"human"`, `"ai_1"`, `"ai_2"`, `"ai_3"`)
    - The map can be played with as many AIs as it has positions for them
    - In a skirmish, the players are placed at random among all these positions, the human player too. The names only count in the campaign
    - `x` (number): X coordinate (column)
    - `y` (number): Y coordinate (row)

### Optional Fields

- **`seed`** (number): Original seed used to generate this map (if applicable).
  - Range: 0 to 999,999,999

- **`exportDate`** (string): ISO 8601 timestamp of when the map was exported.

- **`buildings`** (array): Buildings that the players have from the start, in addition to their first Tent.
  - `type` (string): the `key` of the building in `Building.TYPES` (`"lumberjack"`, `"quarry"`, `"sniperTower"`...)
  - `owner` (string): as `player` in the starting positions. In a skirmish, the building belongs to whoever starts there. If nobody does, it is left out
  - `x`, `y` (numbers): its tile. A building outside the map or on another one is ignored
  - A Stable (`"stable"`) takes two tiles: its own, and the free one on its right, or else on its left. It is placed after the other buildings, and ignored without such a tile (`GRASS` or `SAND`)
  - They are free, and do not make the next ones more expensive
  - The game does not check the ground: put a Quarry on `ROCK`, a Gold Mine on `GOLD`, a Well next to `WATER`

## Terrain Types

Valid terrain type strings for the `terrain` array:

| Type | Description | Walkable | Resource |
|------|-------------|----------|----------|
| `GRASS` | Standard grass terrain | Yes | - |
| `TREE` | Forest | Yes, but units avoid it | Wood |
| `DEPLETED_TREE` | Tree stump (no resources) | Yes | - |
| `ROCK` | Stone deposits | No | Stone |
| `GOLD` | Gold deposits | No | Gold |
| `WATER` | Water | Units swim across it if there is no other way | Water |
| `SAND` | Sandy terrain (beach) | Yes | - |

**Note:** The terrain never contains buildings. The first Tent of each player comes from `startingPositions`.

## Creating Maps

- **With the map editor:** "Map Editor" in the menu. Paint the terrain or start from a random one, place the starting positions, then "Export".
- **From a game:** pause with `ESC`, then "Export map". Not available in the campaign. The ground under a building is saved as grass: the rock or the gold under a Quarry or a Gold Mine is lost.

## Playing a Map

- **From the editor:** "Play". The game opens the skirmish page with the map already chosen. The editor keeps the map: go back to it after the game to change it.
- **From a file:** choose the map on the skirmish page, then "Open a Map File", for your own maps or those somebody has sent you.

The map needs a start for the human player and for `ai_1`. These maps are forgotten when the page is closed: export those you want to keep.

A file may come from anyone: `addOwnMap()` in `js/maps.mjs` checks it, and only keeps the fields it knows.

## Adding a Map to the Game

1. Put the file in `maps/`, with its `id` as its name.
2. Add it to `predefined_maps` in `maps/seeds.json`, with `"type": "custom"`, its `data_file` and its number of `players`. `name` and `description` are translation keys, `maps.<id>.name` and `maps.<id>.description`: add them to the four files of `locales/`. The list goes from the smallest maps to the largest.
3. Add the file to the list of `sw.js`, to play it offline too.

`npm run test` checks all this, and that every player has wood, stone, water and gold near its start, can reach all the gold, and has a way to the others.

Leave `seed` empty (`null`): otherwise the pause menu shows it instead of the name of the map.

A map can also be only a seed and a size, without a file: `"type": "seed"`.

## Technical Notes

- The `terrain` array is indexed as `terrain[x][y]`
- Coordinate system origin (0,0) is at the top-left corner
- Maps must have at least one starting position for the human player
- Starting positions should be on `GRASS`, `SAND` or `DEPLETED_TREE`

---

*Format Version: 1.0*
