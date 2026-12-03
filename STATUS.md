# Status

Last updated 2026-12-03. What works, what play-testing found, and what is known to be rough. The plan for what comes next is in [PLANS.md](PLANS.md).

## What is in the game

| Area | State |
|---|---|
| **World** | Two islands and a lighthouse islet, generated in a worker in about 0.2 s. Port Calder (harbour downtown) and Northfield (with the airport) share the main island and a highway. Mesa Ridge is across the strait. |
| **Rendering** | WebGPU on the high-performance GPU, with an automatic WebGL2 fallback (`?gl` forces it). Instanced boxes plus ray-traced round shapes (ellipsoids, capsules, cylinders), bevelled edges, terrain, Gerstner water with shallows, sky with clouds and stars, blob shadows. 5 to 10 draw calls per frame. |
| **Time and weather** | A 24-minute day and night cycle. Random weather spells (clear, cloudy, rain, storm with lightning, fog) that blend over about 35 s. The player can't change them. Weather drives the waves, wet roads, car grip, plane turbulence and umbrellas. |
| **On foot** | Walk, run, jump, swim, climb out of the water, parachute on bail-out. Starts **bare-handed**: a jab, cross, hook and uppercut chain plus a muay thai kick (poses keyed after maneuvertest's CIVILIANBOI). The rocket launcher is earned from the lighthouse keeper. People and vehicles are solid; a moving vehicle knocks you over. |
| **Vehicles** | Cars use a tyre-force model: per-axle slip angles and a friction circle, weight transfer, front/rear/all-wheel drive, ABS-limited brakes (about 1 g), speed-sensitive steering with a light counter-steer assist, a handbrake that breaks the rear loose, and less grip on grass and in the wet. Measured in a scripted test: sedan 0–100 km/h in 6.5 s and 100–0 in 2.9 s, sport 2.3 s, no spin at full lock at 120 km/h; bikes keep the older model. 19 road vehicles (cars, SUV, pickup, van, ambulance, police, taxi, limo, box truck, city bus, double-decker, coach, motorbike, scooter), 5 boat types (speedboat, fishing boat, sailboat, ferry, cargo ship) and 3 planes. Taking an occupied car means pulling the driver out first. Bikes lean and throw their rider. Your car collides with traffic and trades momentum. |
| **Life** | Civilians walk the pavement lattice, chat, sit on benches, walk dogs, wait at bus stops and board buses, carry umbrellas, and flee or get knocked over. Traffic follows the road graph and gives way. Buses serve stops. The ferry runs between Port Calder and Mesa Ridge, and you can ride it standing on deck. Planes circle overhead. |
| **Buildings** | Every building can be entered, with an interior built from its type: café, diner, shop, bookstore, office, apartments, bank, gym, terminal, hangar, lighthouse. Every building is destructible voxel by voxel and collapses when undermined. A damaged building can't be entered. |
| **Quests** | A 12-step story, opening with two control tutorials (First Steps, Street Wise) and closing with the Gun Shop (see Story below). Earlier: an 8-step story (Port Calder café, highway north, airport interview, first flight, Mesa Ridge, lighthouse, condemned tower). Side jobs come from **!** givers: courier, taxi, demolition and timed run, some with choices. There's money, reputation per city, a journal (J), a compass, light beacons and a GPS route on the minimap. |
| **Menus and saves** | A title screen over a fly-by, a pause menu, and three save slots (position, story, money, standing, weapons, clock, weather, destroyed buildings). Options cover quality, mouse sensitivity and key rebinding. |

## Story
Main quest has 12 steps: First Steps (walk, run, jump), Street Wise (punch, kick), Coffee with Nora, Borrow a Car, Highway North, The Interview, First Flight, Landing Practice, Across the Water, The Keeper, Condemned, Gun Shop (buy a weapon). Saves are v3 and older saves are shifted. Details of the landing step: land and stop on the runway using the gauge's landing guide ($200).

## Police
Wanted stars top right. Tests: `tools/police.cjs` (response, arrest, escape, station interior), `tools/police_chase.cjs` (getaway at 150 km/h, cops follow at about 85 km/h), `tools/police_stop.cjs` (arrest while sitting in a car). All three pass; no page errors.

## Weapons
Keys 1 fists, 2 launcher, 3 bat, 4 pistol, 5 shotgun, 6 SMG (rebindable). Bought at each town's Gun Shop (stand at the counter, E): bat $70, pistol $220, shotgun $480, SMG $850, ammo packs $40-90. Guns are hitscan from the crosshair (`src/weapons.js`); bat is melee at 2.4x fist damage. Test: `tools/weapons.cjs` (witness rule, shopping, a pistol round that hit a civilian for 15). Not yet: reload, police shooting back, weapon drops, gun sounds beyond a synthesised bang.

## Performance (measured)

There was no GPU in the build container, so these figures are from CPU-emulated rendering. Real frame rates need a real device: press **P** in game.

- Load to playable: 0.26 to 0.46 s, of which world generation (in a worker) is about 0.2 s and pipeline compile about 0.17 s.
- Download: about 290 KB uncompressed, about 90 KB gzipped, with no libraries or assets.
- Draw calls: 9 outdoors (10 with wrecked buildings), 5 indoors.
- Triangles: about 225k (terrain 131k).
- Instances: about 3k boxes plus 8k round shapes.
- JS time per frame: 1 to 2 ms normally, 3 to 5 ms in heavy destruction or traffic.
- WebGPU on SwiftShader held 56 to 60 fps in the city and in flight. It isn't a GPU benchmark.

## Play-test findings (bot playing with real key and mouse input)

A headless player bot follows the compass, the GPS line and the prompts, using only key presses and mouse moves. It has found and confirmed these fixes:

| Found | Fix |
|---|---|
| "Borrow a Car" pointed at moving traffic, which was gone by the time you got there | Points at the nearest parked vehicle first |
| The compass is a straight line, but the cities are grids | GPS route along roads, drawn on the minimap and big map |
| After losing your vehicle mid-quest, the arrow pointed 2 km away with no hint | On foot, the quest points to the nearest car |
| A car turning beside a wall could get wedged forever | A car already touching a wall may always move out |
| The GPS restarted from the junction behind you, so the line looped back | Skips a junction you have already passed |
| The highway ran 3 to 4 m above the ground near Northfield (sheer sides) with a 1 m step at the city edge | The road is levelled after the city plateaus, and its ends are pinned before the grade limit |
| The terminal door faced away from town, behind a 78 m wall | The terminal entrance faces the town and the hangars face the apron |
| The terminal and hangars stood about 1 m above the ground | Landside paving under them, and the airport zone extended |
| You walked through people and cars, and drove through traffic | Solid people and vehicles; car-to-car collisions with damage |
| You always carried a launcher | Fists by default, with the launcher as a story reward |
| Stealing a car made the driver vanish | Car-jack: stop, walk to the door, pull the driver out, get in |

**Flight play-test (2026-12-02):** the bot taxied from the apron to the runway, took off (rolled 13 s, lifted at about 187 km/h), flew a right-hand circuit over land at 150 to 200 m, and landed on the runway at 124 km/h with a 2 m lateral error, stopping in 6 s. Findings: a bank-limited trainer turns in about 375 m, so waypoints need a capture radius over 250 m or the pilot orbits forever; the first landing came down 64 m short on rising ground at the runway's west end (a pilot tuning problem, not a game bug). Nothing in the game needed fixing.

**Round 2026-12-02b (user feedback):** renamed DefinitelyNotGTA (save keys keep the `combo.` prefix so old saves load). Civilians have hit points (about 5 punches; a kick or the last hit knocks them down) and about 3 in 10 fight back; the same holds for people inside buildings, and you can now punch and kick indoors. You have 100 health with a bar, a red vignette, regeneration after 6 s unhurt, and a knock-out that costs 15% of your money and wakes you at the start point. Two-piece legs and arms, shoes, hands, belt, shoulders, face (eyes, brows, nose, ears) and hair styles on people near the camera; no extra draw calls (3.4k boxes, 8.4k round, 9 calls). Smoke puffs: 80% fewer and half the size (the renderer has no translucency, so this stands in for opacity). A building closes only when 50% is gone, and never when it is the current quest target (quest lookups no longer skip damaged buildings). Pulled drivers now slide out of the door and drop to the road; the cause of "nobody shown" was a full civilian pool, so the farthest civilian is recycled. Road flicker: highway slabs overlapped coplanar at every joint; alternate segments now sit 4 cm higher (not confirmed by eye: no GPU here).

**Play-test pass (2026-12-02, `tools/sea.cjs`, `tools/story.cjs`, `tools/twist.cjs`):** the bot sailed a fishing boat from Port Calder through the strait to Mesa Ridge's pier with no damage; rode the ferry for 435 m standing on deck (the deck carries you, boarding from the pier and stepping back off both work); entered the lighthouse, heard the keeper, got the launcher and $250; brought the condemned tower down with 4 to 8 rockets (it took one neighbour with it) for $500 and the council's lines; and played all four side-job kinds (taxi, demolition, courier, beat-the-clock) from talking to the giver to the payout. Bug found and fixed: in the courier job's ticking-parcel choice, "Throw it in the sea" still paid the time bonus; the bonus now scales with the choice. Not bugs, but noted: the ferry berths 8.5 m off the pier, so boarding means stepping over a gap (a jump on the last step is enough); aiming at the tower needs its true centre, not the corner plus a guess (test error, not a game one).

## Known rough edges

- Driving at speed through grid corners is easy to clip; there is no lane assist. The new car model is tested by script only; it still needs a real-device feel pass (steering rate, assist strength, per-style grip) and an AI traffic check at corners.
- The bot has now flown take-off, a full circuit and a landing (`tools/flight.cjs`, run with `node tools/bot.cjs ./flight.cjs` from `tools/` while `node serve.mjs` is up; the pilot runs inside the page because polling from outside is too slow on a software renderer). It has also played the boat crossing, the ferry, the lighthouse, the condemned tower and every side-job kind (see below).
- There's no police response to crime. Explosions, falls and crashes still don't hurt the player (only punches do).
- Saves drop an active side job.
- AI traffic doesn't collide with other AI traffic (it brakes instead).
- Saves live in the browser's local storage, so they don't carry over to another browser or device.

## Tutorials as quests
The story now opens with two tutorial steps (First Steps: walk, run, jump; Street Wise: punch, kick) tracked in `Q.tut`, and ends the scripted line with a Gun Shop step (buy a weapon; explains keys, witnesses, police). Main indices: 0 First Steps, 1 Street Wise, 2 Coffee, 3 Borrow a Car, 4 Highway North, 5 Interview, 6 First Flight, 7 Landing Practice, 8 Across the Water, 9 Keeper, 10 Condemned, 11 Gun Shop, 12+ free roam. Saves are v3 (older saves are shifted). Test: tools/tutorial.cjs.

## Visual pass (grade + road wear)
Outdoor `shade()` (WGSL + GLSL) now saturates slightly, applies a mild S-curve and rolls off highlights; city roads got low-frequency patchiness and polished tyre tracks in each lane (fades with distance, none at junctions). Zero extra draw calls or textures; shader math only. WebGPU 9 draw calls / 232k tris / 3479 boxes + 8417 round in the street view (software renderer, so FPS is not meaningful); WebGL2 compiles with no errors.

## Character detail and animation pass
Near people (<30 m) gained: shirt styles (collar, jacket with zip, hoodie with hood, stripes), backpacks, glasses, caps, shoe soles and toe caps, cuffs, fingers and thumbs. The player wears a hoodie and backpack so the back view reads. Animation: chest twists against the hips when walking/running with shoulders and arms following, the head counter-turns and stays level over the run lean, idle people look around, breathe and blink, phone callers tilt their head. All of it is arithmetic on boxes already in the frame (about 20 extra instances per near person, none beyond 30 m), no per-frame allocation.
Fight rig (combat.js `rig`) now matches: hoodie/jacket/collar/stripes, backpack, cap, glasses, shoe soles and knuckles while punching, kicking and carjacking. Punches and kicks run on WebGPU and WebGL2 with no page errors (not viewed).

## Pose blending and profile
`drawPerson` eases legs, arms, lean and drop toward the target pose (time constant ~40 ms) for people within 30 m, and the fight rig seeds that state with the guard pose, so walking resumes from the guard instead of snapping. Profile (12 s walking in Port Calder): JS is about 6% of samples (the rest is the software GPU), GC 1.2%, about 16 KB/s allocation, load 274 ms, 9 draw calls. Dynamic resolution already holds frame rate on slow GPUs. Nothing in JS worth chasing; real-hardware GPU numbers are still unmeasured.

## World life
Shops keep hours (Shop 8-21, Bookstore 9-20, Gym 6-23, Diner 6-1, Bank 9-17, Office 8-19, Gun Shop 8-22); the door prompt and a toast say when they open. Cafés, the terminal, hangars, lighthouse, police stations, apartments and a job's drop-off never close, so the story and jobs cannot stall. In rain, walkers without an umbrella hurry (jog in heavy rain) and bench sitters leave. Tests: tools/worldlife.cjs (hours, job exemption, rain), plus weapons/police/twist/tutorial all pass with no page errors.

## More people, night life
Population caps are now 90/190/330 (low/mid/high), up from 70/140/220, with a rush-hour swell (+18% around 8:30 and 17:30) and 40% at night. Spawns favour the 25-110 m ring (about 47 people in view within 60 m at start, was far fewer), and a 12% share of night walkers are drunk (slow, swaying). The dynamic instance buffer grew to 24000 boxes / 26000 round; a busy street uses about 3500 / 8900. Tests: tools/pop2.cjs counts visible people; police, weapons, worldlife pass.

## Benchmark (?bench)
Open the game with `?bench` (add `&gl` to force WebGL2) for a 45 s scripted run: street at noon, running through the city, then a night storm. It reports average fps, 1% low, worst frame, hitches, draw calls, tris, instance counts and the adaptive render scale, with a Copy button. In the headless software renderer here it reports 1-8 fps, so only a real GPU gives meaningful numbers.

## Open items (2026-12-03)
- **No real-hardware numbers yet.** This container has no GPU. Run `?bench` (add `&gl` for WebGL2) in Chrome on a real machine and send the report; the headless 1-8 fps is software rendering only.
- **Chrome extension testing** needs a local session (the cloud session cannot reach the user's browser or computer).
- Rain behaviour (hurrying, bench sitters leaving) is coded and error-free but wasn't seen at full wetness; drunk night walkers, the new clothes and the pose blending were not viewed in motion.
- Not done from the night-life idea: closed-shop signs and sleeping people.
- Fight-to-walk blending only eases the walk pose from the guard; the two drawing paths are still separate.
- Unresolved user reports: "still happening" (which NPCs clip and through what is unknown), car grip feel, more detail on player/NPC shapes.

## Round 2026-12-03b (arrests, fights, weapons in hand, gangs)

- **Arrests:** officers no longer arrest by standing next to you. On foot one lunges and tackles you (you are down 2.6 s, cannot move or act, 3 damage); another kneels and cuffs you, and you are arrested only after about 1.4 s of cuffing while down. Get up first and the count falls back, with a 7 s pause before the next tackle. A stopped car (under 4 m/s) gets its driver hauled out and put down the same way. Tests: police, police_stop (extended to follow the pull-out to the arrest), police_chase.
- **Cops** are capped at civilian height (0.96 to 1.02). Punch and kick keep your own facing, with only a gentle turn toward someone right in front.
- **Civilians:** 60% fight back at once (was 30%), anyone hit twice has a 50% chance to turn on you, a walking partner joins in, swings come faster. Cowering is rarer (5%), short and a shallow crouch.
- **Weapons in hand:** arms grip the gun (pistol one-handed, shotgun and SMG two-handed, bat gripped and kept in the fist through punches and kicks, launcher steadied on the shoulder). `drawHeld` in `src/life.js` builds the weapon from the hand position for anyone with `L.hold`. Checked in the in-app browser pane (real GPU).
- **Gangs (first pass, in `src/life.js`):** three gangs (Crimson Kings, Vipers, Blue Jackals) in coloured hoodies. Crews of 3 to 5 hang about on their own turf (a hash of city district), at most about 22 members at a time. Hurt one and the whole crew attacks (bats 6 to 9, pistols keep 10 m and shoot, others punch); that gang then stays hostile on sight within 28 m for 90 s (`S.gangHate`). Not yet: gang-versus-gang fights, quests, drive-bys, pistols visible when idle.
- **Not done:** better person models (the model code was being edited by someone else at the time), and police reacting to a gang fight unless civilians witness it.
- **Models (2026-12-03c):** officers now wear a peaked cap with badge, duty belt with buckle, holster and cuffs pouch, chest badge, tie, shoulder radio, epaulettes and a yellow POLICE strip across the back; they stay at civilian height. Everyone near gets a jaw and chin and eyelids; a new open-jacket top (lapels, shirt, pocket flaps) joins the civilian clothes. Checked in the in-app pane.
- **Fight-back is now 80%:** 80% of civilians swing back when hit (60% before), and a recycled person starts unhurt (before, a reused person could keep old damage and flee at once). Measured: 55 of 60 hit people fought back at once.
- **Civilian bug sweep (2026-12-03d):** found and fixed a long-standing bug where a knocked-down person stood up upright in the lying pose and could not be hit (the flee call ignored anyone still marked DOWN). Knock-downs now go ragdoll (limbs flail with speed) then DOWN, then a 1.5 s get-up (push up, squat, stand; the player gets the same in the last 0.9 s of a tackle), and then the person fights (brave ones) or runs. People lying or rising can be hit, and a rising person goes down again. Fight-back is 90%. Spawns now pick the roomiest of six candidate spots weighted toward the player, so the busiest 50 m cell fell from 25 people to about 12 with 46 within 60 m; bus-stop crowds are smaller. People within view slide along walls and props instead of cutting through, snap on to the path if boxed in, and push apart at under half a metre so runners do not pass through each other. Scripted scans (stuck states, NaN, invulnerable hits, knock-down cycle) are clean.
- **Round 2026-12-03e:** breathing and blinking removed. Everyone hit now fights back (100%, inside buildings too, which used to be 35%), with a faster chase (4.2 m/s), 5 to 9 damage and 0.6 to 1 s between swings. Bodies are more joined up: fuller thighs tapering to the knee with a knee joint, calves tapering to a slim ankle, elbow joints with a thicker upper arm and slimmer wrist, a proper neck, trapezius blending the neck into the shoulders. **Getting up** is now keyed like the attack rig (`drawGetUp` in `src/life.js`): seven poses of joint positions (face down, hands under shoulders, push-up, all fours, one knee down and one foot planted, rising, standing) blended and drawn as capsules between solved joints; elbows and knees come from two-bone solving so limbs keep human lengths. NPCs lie 2 to 4 s then get up over 1.8 s; the player is down 3.2 s and gets up over the last 1.8 s. **Walls:** fighters and officers slide along walls instead of through them and give up after 1.2 s if they cannot get at you; anyone making no headway for 0.9 s hops on to the path; the nearest path point is chosen so that the line to it is clear. Seen in the in-app pane: the all-fours stage reads as a person; the other stages are checked by limb-length maths and state tests, not by eye.
- **Models, second pass (2026-12-03f):** looked at them close up in the in-app pane. Stacked capsule segments gave legs and sleeves a beaded look, so each bone is now one long tapered ellipsoid (thigh, calf, upper arm, forearm: widest mid-limb, narrow at the joints) with small knee and elbow joints. Wrist cuffs are gone, hands are slimmer, shoulders narrower. Police, an old man with a cane, a child, and a man and woman checked side by side.
- **Smooth bodies (2026-12-03g):** people within 34 m are now one continuous skinned mesh instead of boxes and ellipsoids. `src/body.js` builds it once at start (a blend of tapering limb, torso, neck, hand and foot shapes, meshed with surface nets: about 820 vertices, built in a few ms, no lookup tables), then each frame skins up to 32 people onto it from the same joint maths as before: walking poses in `drawPerson`, the keyed get-up, and the punch, kick and car-jack rig all use it. One extra draw call (10, was 9) in both WebGPU and WebGL2 (`gfx.mesh`, `fr.skin`). Clothes are vertex-coloured regions (skin, shirt, sleeves, belt, trousers or bare legs, shoes); heads, hair, faces, hats, bags, skirts and police kit are still primitives on top. Far people keep the old primitives. Cost: about 2.2 ms of JS for 40 people at this density (measured in node), 1.3 MB of vertex upload a frame at most; fall back to primitives if the pool of 32 is full. Look checked in the in-app pane.
- **Fight-back and wingsuit fixes (2026-12-03h):** officers were not excluded from the flee reaction, so a punch or shot nearby made them run away; they now never flee, and an officer you hit comes straight for you. Most civilians who ran were bystanders set off by the punch alarm, not people who were hit: a melee alarm now makes civilians within 9 m wade in (further ones still run), and a fight lasts until someone is nearly beaten (flee only below 3 hp, was 12). With real mouse clicks 10 of 10 civilians fought back and none fled (the earlier misses were people already beaten from earlier trials). The wingsuit look came from the arm shapes hanging against the torso so the mesh blended them with a web of skin: the base pose now has arms out from the body (a gap at every height), arm bones only weight arm vertices and chest and pelvis bones only torso vertices (a narrow blend at the shoulder), and clothing regions are chosen by height so the hem and waist are crisp lines instead of a colour smear.
- **The real fight-back bug (2026-12-03i):** fighters, officers and gang members were chasing and hitting the camera position (`S.camX`), which in third person is about 3.5 m behind the player, so they stopped short and swung at empty air while damage still registered. They now use the player's position, close to 1.2 m and punch you. A melee alarm now makes every civilian within 14 m join in (so a missed punch no longer makes people run), civilian damage is 3 to 6 with 0.8 to 1.3 s between swings so a crowd is survivable. Traced with real clicks: missed punches at 1.8 to 12 m all end with the person at 1.2 m and punching.
