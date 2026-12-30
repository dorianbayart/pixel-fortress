# Pixel Fortress Roadmap

## Core Gameplay

- [x] **Game Initialization:** Game window creation, initial resource loading.
- [x] **Map Generation:** A basic map is randomly generated.
- [x] **Load Sprites:** Load more sprites to display different kind of units and buildings.
- [x] **Define Classes:** Define classes for units, buildings, towers, with their type, characteristics, etc.
- [x] **Resource Gathering:** Implement resource gathering AI.  
Details: Worker units automatically locate and gather resources.
- [x] **Resource Management:** Implement a system for collecting and spending resources.
- [x] **Build Placement:** Allow players to strategically place buildings.  
Details: Buildings can produce different kind of units.
- [x] **Unit Production:** Implement automated unit production from buildings.  
Details: Buildings generate worker units (gather resources) and combat units (attack).
- [x] **Enemy Spawning:** Generate enemies that move towards the player's base.
- [x] **Combat:** Implement combat AI for units.  
Details: Combat units automatically engage and attack enemy units and buildings.
- [x] **Game Over Condition:** Handling game over scenarios (base health reaches zero).
- [x] **Win Condition:** Handling win scenarios (enemy base health reaches zero).
- [x] **AI Opponent:** Implement AI opponent with automated unit management.  
Details: The AI builds structures and manages units similarly to the player. It builds towers next to its Tents, a first one as soon as a group of enemy soldiers threatens its base, on the side they come from; it makes them evolve into different types, then levels them up. After some time (5, 8 or 12 min depending on the difficulty) it trains every advanced unit, and the medium and hard AIs prefer those that beat the enemies they have seen in the last 2 min. It never knows what is in the fog of war. It gathers first what it lacks the most.
- [x] **Multiple AI Opponents:** Play against 1, 2 or 3 AIs, every player for itself. *(Done)*  
Details: a custom map only takes as many AIs as it has starting positions. See `MULTIPLE_AI_PLAYERS.md`.
- [x] **AI towers:** The AI defends its base with towers of different types. *(Done)*
- [ ] **AI upgrades:** The AI upgrades its other buildings. *(Planned)*  
Details: today it only levels up its towers.
- [ ] **Balance with 2 or 3 AIs:** Test and tune the games against several AIs. *(Planned for 0.0.6)*
- [x] **Market:** Market sells ressources against Money.
- [x] **Tower Placement:** Allow players to strategically place towers.
- [x] **Tower Attacks:** Towers automatically attack enemies within their range.
- [x] **Explorer:** Add an explorer that will be able to move around the map.
- [x] **Archery:** Add Archery building to produce archer units.
- [x] **Mage:** Add Mage building to produce mage units.
- [ ] **Knight:** A fast mounted unit that goes for the workers first, with its own building. *(Planned)*  
Details: see `NEW_BUILDING_NEW_UNIT.md`. Its look is chosen (horse with a cloth in the player's colour, 8 directions); it is not in the repository yet. Its Stable is chosen too, on two tiles: buildings only take one today. Three other looks are kept aside: they could be unlocked with achievements.
- [ ] **Mage Tower:** A tower that fires fireballs. *(Idea)*  
Details: its image is chosen: a pointed roof on the wall of the Farstrike.
- [ ] **Chests:** Hidden in the fog, they give resources to the first unit that reaches them. *(Idea)*  
Details: the images are in the tileset (columns 2 and 3, row 29).
- [ ] **Bridges:** Units cross the water on them. *(Idea)*  
Details: the images are in the tileset (columns 10 to 13, rows 30 to 32).


## User Interface

- [x] **Tower/Building Selection UI:** Display available towers/buildings and allow players to select them.
- [x] **Game Menu:** Implement a main menu, pause menu, and options menu.  
Details: The menu presents what the User can do: Play on random map, Play a predefined map, Play a campaign, Manage options (details, SpecialFX, sound, etc.), etc.
- [x] **Health Display:** Visual representation of the unit's health.
- [x] **Resource Display:** Show the player's current resources.
- [x] **Mini-Map:** Overview of the game world.
- [x] **Attack Alert:** The minimap shows where the base is attacked, with a sound if the place is not on the screen.
- [x] **End of Game Summary:** Duration, kills, losses, buildings and resources gathered.


## Gameplay

- [x] **Fog of War:** Implement a fog of war mechanism.
- [x] **Building prices:** Prices of buildings are increasing with the amount of buildings already built.  
Details: The price of a building is based on the amount of buildings already built. Maybe 25% more expensive for each building.
- [ ] **Special Maps:** Add predefined maps. *(In progress)*  
Details: loader, map IDs, previews and map editor are done; only one hand-exported map and four named seeds exist so far.
- [ ] **Campaign Mode:** Add campaigns maps with scenarii. *(In progress)*  
Details: the engine (phases, goals, narrative, AI script) and the first Tutorial level are done; the map of a second level exists without its scenario.
- [x] **Unit Resistance:** Implement unit resistance to certain types of damage.
Details: heavy infantry resists arrows and fears fireballs, elite warriors resist fireballs. Nothing between melee units yet.


## Game Modes

- [x] **Classic Mode:** Standard gameplay with balanced combat and gathering.
Details: Default game mode with normal unit and building health, standard resource gathering rates.
- [x] **One Shot Mode:** Every unit and building has exactly one life point. Any damage is fatal.
Details: Extreme difficulty mode where any damage is fatal. Requires careful positioning and strategic planning.
- [x] **Turbo Gathering Mode:** All resource gatherers work at significantly increased speed.
Details: Accelerated resource gathering (5x faster) allows for rapid base expansion and army building. Focus on economic strategy.
- [ ] **Tower Defense:** Implement a tower defense mechanic. *(Not Planned)*


## Upgrades and Power-ups

- [x] **Tower Upgrades:** Allow players to upgrade towers to increase their effectiveness.
- [x] **Building Upgrades:** Allow players to upgrade buildings to increase their capacity.  
Details: Can affect more workers, can produce quicklyer units, etc.
- [x] **Building Specialization:** Upgrades open branching paths — buildings evolve into specialized variants (e.g. Tower → Bullet, Rapidfire or Farstrike).
- [ ] **Global Upgrades:** Implement upgrades that affect the entire game (e.g., increased resource gain). *(Planned)*  
Details: this will come with a new building: the University (its image is chosen: a book on the roof). It improves the whole side: faster workers, stronger arrows, sturdier buildings...



## Sound and Music

- [x] **Sound Effects:** Sounds for attacks, gathering, buildings and alerts.  
Details: `js/gameSounds.mjs`. Only what happens near the screen is heard. Walking sounds are in `assets/sounds/` but not used, and nothing plays when a unit dies.
- [ ] **Background Music:** Add background music to enhance the game's atmosphere. *(In Progress)*  
Details: one of the ten tracks in `assets/music/` plays in the menu; a forest ambience plays in game.


## Multiplayer (Very Low Priority)

- [x] **Fixed-tick simulation:** 30 ticks per second on every display, with movements drawn smoothly between two ticks.  
Details: `js/tick.mjs`, and "Simulation timing" in `CLAUDE.md`.
- [x] **Reproducible simulation:** Same map and same actions give the same game.  
Details: `js/simulation.mjs`, `js/actions.mjs`, and "Simulation timing" in `CLAUDE.md`. Useful for replays and reliable tests; prerequisite for multiplayer.
- [x] **Simulation separate from the display:** The game runs without a screen; the display listens to it.  
Details: "Simulation and display" in `CLAUDE.md`. Prerequisite for multiplayer.
- [ ] **Menu entries:** Add menu entries to choose Multiplayer. *(Not Planned)*  
Details: This should include: pseudo, host a map, join a map
- [ ] **Implementation:** 2 players can play on the same map


## Others

- [x] **Animated water:** Manage the different water sprites to animate.


## Future Features and Ideas

- [x] **New Tower Types:** Towers specialize into Bullet, Rapid, or Sniper variants via the branching upgrade system.
- [x] **Level Editor:** Map editor allowing players to create their own custom maps.
- [ ] **Endless Mode:** Hold out against stronger and stronger waves, and beat your record. *(Planned)*  
Details: the campaign engine already sends waves of enemies.
- [ ] **Achievements:** Goals to reach across games. *(Planned)*  
Details: `js/playerStats.mjs` already keeps stats between games; also useful for Steam, see `STEAM_DEPLOYMENT.md`.
- [ ] **Save a Game:** Save the game in progress and resume it later. *(Planned)*
- [x] **High Speed:** High speed mode: the time is 1x, 1.33x or 2x accelerated.
- [ ] **Neutral Monsters:** Camps of monsters that belong to no player and guard gold or a reward, some with special abilities or resistances. *(Planned)*  
Details: slime and orc sprites are already in `assets/units/`.
