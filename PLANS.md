# Plans

The next steps in order. Current state is in [STATUS.md](STATUS.md).

## Rules for every step

- **Lean first:** reuse what exists before adding files, libraries or assets. Generate textures and sounds in code. No per-frame allocations, and heavy work goes in workers or spread over frames.
- **Detail near the player:** keep far things coarse and fogged. One combined draw beats many small ones.
- **Test as a player:** the player bot plays each new feature with real input, as well as the unit checks. Fix what it finds before moving on.
- **Measure:** check draw calls, triangles, JS time per frame and load time against the last version, and report real FPS from a real device when one is available.
- **Ship each step playable:** update STATUS.md, commit and push.

## Next

0. **Car handling to Forza level (asked 2026-12-02; first pass done).** Tyre-force model is in. Left: tune by feel on a real device, tyre squeal sound (`S.sound.skid` hook exists, no sound yet), skid marks, a gear and RPM engine note, and a check that AI traffic cornering is smooth.

1. **Finish the play-test pass.** Take-off, circuit and landing are done (`tools/flight.cjs`). Left: boat crossings and a ferry ride; the lighthouse; the condemned tower; and each side-job type including the choices. Fix what it finds.
2. **Fights with consequences.** Following CIVILIANBOI: people who get hit sometimes swing back (same punches), add the switch kick, add knockdowns, and make crowds react.
3. **Player health.** Damage from hits, falls, crashes and blasts. On death you wake at the nearest clinic, losing some money. Add a health bar to the HUD.
4. **Police.** Crime raises a wanted level. Patrol cars respond and give chase, and you lose them by hiding or changing vehicles. Police stations get interiors.
5. **Flying aids.** Approach guidance to the runway (a glide-slope marker), auto-flaps, and AI planes that take off and land at the airport.
6. **Night streets.** Headlight cones and street-light pools as cheap additive decals, plus lit shop signs.
7. **More to do inside.** Shops that sell things (vehicles, the launcher, clothes), a garage to keep a car, and elevators in tall buildings leading to a roof view.
8. **Saves.** Keep the active job and owned vehicles. Add export and import of a save as a file so it can move between browsers.
9. **Performance pass on real hardware.** GPU timestamp queries for real GPU time, distance culling of dynamic instances, and a tree LOD. Keep 60 fps on integrated graphics at Medium.
10. **Sound.** Car radio stations (generated music), city ambience, and footsteps by surface.

## Later

- A third island or realm reachable only by sea or air.
- Day-specific events: a market day, a race on the highway, a storm warning that clears the beaches.
- Online co-op, peer to peer as in maneuvertest.
