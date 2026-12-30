# Pathfinding: Choices Made

**Done.** This file keeps the reasons, to avoid trying again what did not work. How to use the pathfinding today is in "Simulation timing" in `CLAUDE.md`.

## What works

- **All the paths of a choice at once:** a unit that compares several places asks for all the paths together (`Promise.all`), instead of waiting for each one. Exploring went from 2–5 s to 0.5–1 s, and placing a building of the AI from 3 s to 0.3 s.
- **Spreading the requests:** when a fight ends, many units want to explore at the same moment: 50 units asked for 500 paths at once. Each unit now waits for a random time first, and only looks at a few places.
- **Same request, one search:** two requests for the same path share one answer.

## What did not work

- **Limiting the number of requests per second:** every unit waited, even when nothing else was running. It is better to avoid the spike where it starts.
- **Priorities:** the requests of low priority, like exploring, were never answered while there were others. The queues are first come, first served.
