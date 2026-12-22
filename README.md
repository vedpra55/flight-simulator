# Goa Bound

A 3D flight simulator in Three.js. You are the captain of Jazz Airlines 427, an amber regional jet, on six short flights between Mumbai and Goa. Each takes three to five minutes and asks a little more of you.

| Level | What happens |
|---|---|
| 1 First flight | Clear sky. Take off from Mumbai, land at Goa. |
| 2 Monsoon | Cloud at 600 feet, a soaked runway, weak brakes. |
| 3 Crosswind | A gusty evening. The wind pushes you sideways. |
| 4 Engine failure | One engine quits on take-off. Turn back and land on the other. |
| 5 Night storm | Lightning, and the wind can drop out from under you. |
| 6 No engines | Both stop over the sea. Glide to Goa. |

A safe landing unlocks the next level and earns up to three stars. You get three tries at each landing. If one fails, the jet lines up again a few kilometres out. On the second try Maya, your first officer, holds the speed for you. On the third she steadies the jet with you too. A crash before the approach goes back to the last checkpoint.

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
| P | Parking brake | | |

Gamepad and touch controls work too. If the game is slow, choose low quality in Settings.

## How it works

- `src/sim`: flight model, autopilot, routes and terrain. No graphics, so it can be tested on its own.
- `src/levels.ts`, `src/director.ts`: weather, scenarios, tasks, warnings and radio.
- `src/world`, `src/craft`: sky, sea, land, airports, the jet, cabin and cockpit. Shapes are generated in code and covered with photo textures from `src/assets`.
- `src/audio.ts`: engines, rain, wind, alarms and the jazz trio, all synthesised.

The distances are compressed and both airports are simplified. It is a game, not a training tool.

## Tests

```bash
npm test
```

`npm test` flies every level without graphics, once well, once badly and once doing only what Maya says. After a build, `node tests/play.mjs 1 good` `node tests/play.mjs 1 bad` or `node tests/play.mjs 1 lose` (fails all three landings) plays a level in the real game with key presses only, and `node tests/shots.mjs <folder> <names>` takes screenshots.

## Credits

Photo textures and scanned trees: [Poly Haven](https://polyhaven.com) and [ambientCG](https://ambientcg.com), CC0. People: [MakeHuman](http://www.makehumancommunity.org) base meshes and clothes, CC0. Water normals: [three.js](https://threejs.org) examples, MIT.
