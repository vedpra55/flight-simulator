# Goa Bound

A 3D flight simulator in Three.js for Mac and PC. You start with the Firefly, a four-seat propeller plane, and a sack of letters. Pick jobs, get paid, climb the ranks.

## Career

The job board always offers three flights: easy, normal and risky. They run between Goa, Palm Strip and Tea Hill, two of which are short country runways. You carry parcels, take people sightseeing, or drop medicine by parachute on orange smoke.

On some flights something goes wrong, and nobody tells you which: a bird strike, a sick passenger, sudden fog, or a tractor on the runway. Handle it and the pay goes up. Every landing ends with a pay slip that lists what earned money and what cost it. Stars raise your rank. The hangar sells stronger wheels, a bigger engine and three paint jobs.

You get three tries at each landing. After the third the job is gone and the repair is paid from your account. The first job is free to repeat.

The private jet and the jumbo are planned, not built.

## Story flights

Six flights in the amber Jazz Airlines jet between Mumbai and Goa, three to five minutes each.

| Flight | What happens |
|---|---|
| 1 First flight | Clear sky. Take off from Mumbai, land at Goa. |
| 2 Monsoon | Cloud at 600 feet, a soaked runway, weak brakes. |
| 3 Crosswind | A gusty evening. The wind pushes you sideways. |
| 4 Engine failure | One engine quits on take-off. Turn back and land on the other. |
| 5 Night storm | Lightning, and the wind can drop out from under you. |
| 6 No engines | Both stop over the sea. Glide to Goa. |

A safe landing unlocks the next flight and earns up to three stars. If a landing fails, the plane lines up again a few kilometres out. On the second try Maya, your first officer, holds the speed for you. On the third she steadies the plane with you too. A crash before the approach goes back to the last checkpoint.

While you land, Maya talks you down with one short instruction at a time, such as "Nose up a little" or "Less thrust". You can switch this off in Settings under "Landing help from Maya".

## Run it

```bash
npm install
```

```bash
npm run dev
```

`npm run build` writes the whole game to one file, `dist/index.html`. It opens straight from disk.

## Fly it

The top of the screen shows one task at a time and the key for it. The middle shows a green tick when it is done, or a red cross with the reason and the fix. Put the white marker inside the amber ring.

| Key | Does | Key | Does |
|---|---|---|---|
| W / S | Nose down / up | Z | Autopilot |
| A / D | Bank left / right | T | Auto thrust |
| Q / E | Rudder | I | Engines, restart |
| R / F | Thrust up / down (F reverses on the ground) | C, 1–5 | Cameras |
| V / X | Flaps down / up | J | Go around |
| G | Landing gear | H | Hide display |
| B / Space | Spoilers, air brakes / brakes | Esc | Pause |
| P | Parking brake | Enter | Drop the box |

A gamepad works too. If the game is slow, choose low quality in Settings.

## How it works

- `src/sim`: flight model, autopilot, routes and terrain. No graphics, so it can be tested on its own.
- `src/levels.ts`, `src/director.ts`: weather, scenarios, tasks, warnings and radio.
- `src/career.ts`: job board, pay, ranks and the hangar.
- `src/world`, `src/craft`: sky, sea, land, airports, both planes, cabins and cockpits. Shapes are generated in code and covered with photo textures from `src/assets`.
- `src/audio.ts`: engines, rain, wind, alarms and the jazz trio, all synthesised.

The distances are compressed and both airports are simplified. It is a game, not a training tool.

## Tests

```bash
npm test
```

`npm test` flies every story flight, job and surprise without graphics, once well, once badly and once doing only what Maya says. After a build, `node tests/play.mjs 1 good` `node tests/play.mjs 1 bad` or `node tests/play.mjs 1 lose` (fails all three landings) plays a story flight in the real game with key presses only, `node tests/play.mjs first` plays a new career from the menu, `node tests/play.mjs goa-hill:birds` plays one job with a surprise, and `node tests/shots.mjs <folder> <names>` takes screenshots.

## Credits

Photo textures and scanned trees: [Poly Haven](https://polyhaven.com) and [ambientCG](https://ambientcg.com), CC0. People: [MakeHuman](http://www.makehumancommunity.org) base meshes and clothes, CC0. Water normals: [three.js](https://threejs.org) examples, MIT.
