# Several AI Players

**Done:** 1 to 3 AIs, every player for itself. The rules to follow in the code are in "Players" in `CLAUDE.md`. This file keeps the choices made, and what was left out.

## Choices

- **Starting positions:** the first plan was a circle around the center of the map. The game uses the corners instead: `STARTING_ZONES` in `js/mapGeneration.mjs` lists the possible spots for 2, 3 and 4 players. Each player must have a path to all the others, and the game takes the spots where the two closest players are the farthest from each other.
- **Custom maps:** they have fixed starting positions, so they only take as many AIs as they have positions for.
- **Colours:** no fixed list. The hues are spread evenly around the wheel, from the one the player has chosen.
- **Fog of war:** each AI has its own, and never knows what is hidden in it.
- **Elimination:** a player without a tent loses everything it owns. The game goes on until the human player or all the AIs are eliminated.

## Not done

- More than 3 AIs: the four corners are taken, so other starting positions are needed
- Alliances and teams (2 against 2...)
- One difficulty per AI
- Watching a game between AIs
- Balance with 2 or 3 AIs: see `ROADMAP.md`
