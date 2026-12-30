# Pixel Fortress Roadmap

What remains comes first, what is done is at the end. Bugs, performance and graphics are in [`TODO.md`](../TODO.md).

## In progress

- [ ] **Campaign:** More levels.  
Details: the engine (phases, goals, narrative, AI script) and the first Tutorial level are done; the map of a second level exists without its scenario.
- [ ] **Predefined maps:** More maps made by hand.  
Details: only one exported map and four named seeds exist so far. See `PREDEFINED_MAPS.md`.
- [ ] **Background music:** More music in the game.  
Details: one of the ten tracks in `assets/music/` plays in the menu; a forest ambience plays in game.

## Planned

- [ ] **AI upgrades:** The AI upgrades its other buildings.  
Details: today it only levels up its towers.
- [ ] **Knight:** A fast mounted unit that goes for the workers first, with its own building.  
Details: see `NEW_BUILDING_NEW_UNIT.md`. Its look is chosen (horse with a cloth in the player's colour, 8 directions); it is not in the repository yet. Its Stable is chosen too, on two tiles: buildings only take one today. Three other looks are kept aside: they could be unlocked with achievements.
- [ ] **Global upgrades:** Improve the whole side: faster workers, stronger arrows, sturdier buildings...  
Details: this will come with a new building: the University (its image is chosen: a book on the roof).
- [ ] **Balance with 2 or 3 AIs:** Test and tune the games against several AIs again.  
Details: already well balanced; to do once the Knight or the University is in the game.
- [ ] **Endless mode:** Hold out against stronger and stronger waves, and beat your record.  
Details: the campaign engine already sends waves of enemies.
- [ ] **Achievements:** Goals to reach across games.  
Details: `js/playerStats.mjs` already keeps stats between games; also useful for Steam, see `STEAM_DEPLOYMENT.md`.
- [ ] **Save a game:** Save the game in progress and resume it later.
- [ ] **Neutral monsters:** Camps of monsters that belong to no player and guard gold or a reward, some with special abilities or resistances.  
Details: slime and orc sprites are already in `assets/units/`.

## Ideas

- [ ] **Mage Tower:** A tower that fires fireballs.  
Details: its image is chosen: a pointed roof on the wall of the Farstrike.
- [ ] **Chests:** Hidden in the fog, they give resources to the first unit that reaches them.  
Details: the images are in the tileset (columns 2 and 3, row 29).
- [ ] **Bridges:** Units cross the water on them.  
Details: the images are in the tileset (columns 10 to 13, rows 30 to 32).
- [ ] **More sounds:** Footsteps, and the death of a unit.  
Details: walking sounds are in `assets/sounds/` but not used.
- [ ] **Resistances between melee units:** Today, units only resist or fear projectiles.

## Not planned for now

- [ ] **Multiplayer:** 2 players on the same map, with a name, a map to host and a map to join.  
Details: the groundwork is done: fixed ticks, reproducible simulation, separate from the display. See "Simulation timing" and "Simulation and display" in `CLAUDE.md`.
- [ ] **Tower defense mode**

## Done

**The base of the game**
- [x] Generated maps, with animated water
- [x] Automatic gathering, production and combat
- [x] Placement of the buildings, whose price rises with the number already built
- [x] Victory and defeat, with a summary at the end of the game
- [x] Fog of war, and explorers
- [x] Speed of the game: 1x, 1.33x or 2x

**Buildings and units**
- [x] Archery and archers, Arcana and mages
- [x] Towers, and their three specializations: Bullet, Rapidfire and Farstrike
- [x] Upgrades and specializations of the buildings
- [x] Market: sells and buys resources
- [x] Resistances: each advanced unit has a strong and a weak point
- [x] Repairs: peons without a job repair the damaged buildings, for the player and the AIs

All the numbers are in `GAME_REFERENCE.md`.

**AI**
- [x] 1 to 3 AIs, every player for itself. See `MULTIPLE_AI_PLAYERS.md`
- [x] It gathers first what it lacks the most, and never knows what is in the fog of war
- [x] It builds towers next to its Tents, a first one as soon as a group of enemy soldiers threatens its base, on the side they come from. It makes them evolve into different types, then levels them up
- [x] After some time (5, 8 or 12 min depending on the difficulty) it trains every advanced unit. The medium and hard AIs prefer those that beat the enemies they have seen in the last 2 min

**Game modes**
- [x] Classic
- [x] One Shot: every unit and building has a single life point
- [x] Turbo Gathering: workers gather 5 times faster

**Interface**
- [x] Main menu, pause menu and options
- [x] Building list, resources, health bars
- [x] Minimap, which also shows where the base is attacked
- [x] Map editor, whose maps can be played at once, or opened from their file
- [x] Sounds of attacks, gathering, buildings and alerts: only what happens near the screen is heard (`js/gameSounds.mjs`)
