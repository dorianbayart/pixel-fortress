# Player Colours

**Done**, but not with a shader: `js/playerColors.mjs` recolours each image once per player. This file keeps the reasons.

## Why masks

The colours used to be in the images: one PNG per unit and per colour, so only two players were possible. Now each unit has one image and one mask, white where the colour of the player goes. The white pixels take the hue of the player and keep their saturation and lightness, so the shades remain. Any colour works, without a new image.

The format of a mask is in `NEW_BUILDING_NEW_UNIT.md`.

## Why not a shader

The first version put a PixiJS filter on each unit. It slowed the game down from about 100 to 200 units on the screen, because PixiJS cannot draw together sprites that have a filter. Recolouring each image once gives the same picture, and the sprites are drawn all together.

## Where the masks come from

They are the pixels that differ between two colours of the same unit:

| Mask | Compared images |
|------|-----------------|
| `Human-Soldier-Mask.png`, `Human-Worker-Mask.png`, `Mage-Mask.png`, `Orc-Peon-Mask.png`, `Orc-Soldier-Mask.png` | Cyan and red |
| `Soldier-Mask.png`, `Warrior-Mask.png` | Red and blue |
| `Archer-Mask.png` | Green and purple |
