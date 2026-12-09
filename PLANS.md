# test2 (Godot) plans

- Next for the Godot version: try mouse look and feel on a real machine; tune slide, air strafe and climb numbers by hand; more of the town (interiors, people); sound; a gamepad.

# Plans

The next steps in order. Current state is in [STATUS.md](STATUS.md).

## Rules for every step

- **Lean first:** reuse what exists before adding files, libraries or assets. Generate textures and sounds in code. No per-frame allocations, and heavy work goes in workers or spread over frames.
- **Detail near the player:** keep far things coarse and fogged. One combined draw beats many small ones.
- **Test as a player:** the player bot plays each new feature with real input, as well as the unit checks. Fix what it finds before moving on.
- **Measure:** check draw calls, triangles, JS time per frame and load time against the last version, and report real FPS from a real device when one is available.
- **Ship each step playable:** update STATUS.md, commit and push.

## Done since the last plan (2026-12-03)

Tutorials as quests; colour grade and road wear; character clothes, hands and animation (torso twist, head look, breathing, blinking, pose blending); shop opening hours; rain behaviour; 90/190/330 population with rush hour and drunk night walkers; `?bench` benchmark.

## Done 2026-12-03b

Arrest by tackle or stopped-car pull-out, cops at civilian height, braver civilians, weapons held in the hand, gangs first pass. See STATUS.md.

## Done 2026-12-03 to 2026-12-04

Smooth skinned bodies with a real clothing layer (hems, cuffs, seams, fabric-coloured trousers); keyed get-up and ragdoll; NPC behaviour (bystanders watch fights, only the person you hit fights back, people dodge cars and wait at kerbs, cars brake for people and walls and give way to sirens); traffic signals and stop signs; arrest by tackle; police fixes (NaN officers, blocked officers, stuck cars); a real-Chrome playtest and its fixes (solid interior people, weapon restored after a building, camera, save and load in place, played time); the fountain out of the road crossing; story steps finished by talking to named people in their buildings. See STATUS.md.

## Next

K. **Finish the World Expansion workbook** (nine towns, turf, shops and save versioning are in). Next: events (market day, blasts, high water, night boats, shift horn), per-gang reputation, the job kinds ferry, salvage, tow, haul and smuggle, charters and the other shop stock, B03 to B05 and B08 to B15. Sites that failed the terrain check (Saltmarsh, Sheerwater, Hartfell, Tier B) need new land or a different spot.
H. **More people with places:** side-job givers who live somewhere (a shop, an office) and keep hours, instead of standing on corners; recurring characters (Nora again later, the recruiter with new parcel jobs); a reason to go back. Reuse `questNpcFor` and the interior stand-up spot.
I. **Playtest leftovers:** a hint for the tutorial Run step, smoke that does not look like net balls, the camera in tight spaces on a real device, boats and the ferry in real Chrome (the headless page crashes), the SMG, bat and launcher by hand, gang fights by hand.
J. **Heads and faces:** build the head and neck into the smooth mesh with a nose and jaw; wrinkles and folds in the cloth; collars, pockets and zips.
F. **Gangs, rest of it:** gang-versus-gang turf fights, gang quests, visible weapons while idle, reputation per gang that can be repaired, drive-bys, police reacting to gang fights.
G. **Person models:** DONE for bodies, clothing and the police uniform (see J for faces and folds).

A. **Run `?bench` on a real GPU** (local session with the Chrome extension, or the user pastes the report) and act on the numbers: GPU time, round-shape cost, resolution scale.
B. **Sound first** (item 10, promoted): engine note tied to speed, tyre squeal, sirens, gunshots, footsteps by surface, city and rain ambience, all generated in code.
C. **Night life, rest of it:** closed-shop signs, sleepers on benches, emptier streets with a few night spots, more lit shop signs (item 6).
D. **Police depth:** roadblocks, officers shooting back at 4+ stars, a helicopter at 5.
E. **Car feel on a real device** (item 0), then skid marks and tyre smoke.

0. **Car handling to Forza level (asked 2026-12-02; first pass done).** Tyre-force model is in. Left: tune by feel on a real device, tyre squeal sound (`S.sound.skid` hook exists, no sound yet), skid marks, a gear and RPM engine note, and a check that AI traffic cornering is smooth.

1. **Play-test pass (done 2026-12-02).** `tools/flight.cjs`, `sea.cjs`, `story.cjs` and `twist.cjs` cover take-off to landing, the boat, the ferry, the lighthouse, the tower and every side-job kind with its choices. Re-run them after big changes.
2. **Fights with consequences.** Hit points, knockdowns, fight-back and indoor fights are in (see STATUS.md). Left: the switch kick, crowds that react together, and weapons for civilians.
3. **Player health.** Punches, bar, regeneration and knock-out are in. Left: damage from falls, crashes and blasts, and waking at a clinic.
4. **Police.** DONE (first pass, `src/police.js`): crimes add heat (punch 5, knock-out 9, car-jack 22, police car-jack 45, run over 18, rocket 14), heat sets 1-5 stars, patrol cars spawn 100-190 m out and chase along the road graph, officers step out and arrest ($ fine of 20%, released at the nearest station), lose them by staying out of sight 10 s (faster in another vehicle, fastest indoors). Each town has one Police Station with an interior. Crimes only count when witnessed (a civilian or driver with a clear line within 34 m, someone in the room, or police already on you). Still open: sirens sound, roadblocks at 4-5 stars, tuning by hand on a real device.
5. **Flying aids.** Part done: the gauge shows a landing guide within 7 km of the runway (runway number, distance, height above or below the 3 degree slope, offset from the centreline, speed and flare hints). Still open: a 3D glide-slope marker, auto-flaps, and AI planes. Original goal: approach guidance to the runway (a glide-slope marker), auto-flaps, and AI planes that take off and land at the airport.
6. **Night streets.** Headlight cones and street-light pools as cheap additive decals, plus lit shop signs.
7. **More to do inside.** Shops that sell things (vehicles, the launcher, clothes), a garage to keep a car, and elevators in tall buildings leading to a roof view.
8. **Saves.** Keep the active job and owned vehicles. Add export and import of a save as a file so it can move between browsers.
9. **Performance pass on real hardware.** GPU timestamp queries for real GPU time, distance culling of dynamic instances, and a tree LOD. Keep 60 fps on integrated graphics at Medium.
10. **Sound.** Car radio stations (generated music), city ambience, and footsteps by surface.

## Later

- A third island or realm reachable only by sea or air.
- Day-specific events: a market day, a race on the highway, a storm warning that clears the beaches.
- Online co-op, peer to peer as in maneuvertest.
