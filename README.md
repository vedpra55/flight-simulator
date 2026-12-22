# Goa Bound

A 3D flight simulator in Three.js. You are the captain of Jazz Airlines 427, an amber regional jet with 96 seats, and you fly it from Mumbai to Goa on a clear afternoon.

One flight, no levels: start the engines, talk to the tower, take off, cruise down the Konkan coast and land. It takes about 12 minutes. If you only want the hard part, choose **Practise the landing**.

## Run it

```bash
npm install
```

```bash
npm run dev
```

`npm run build` writes the whole game to one file, `dist/index.html`. It opens straight from disk.

## Fly it

Maya, your first officer, shows the next step at the top left: which key, and the nose angle, flaps, speed and height to aim for. Green numbers are on target.

| Key | Does | Key | Does |
|---|---|---|---|
| W / S | Nose down / up | Z | Autopilot |
| A / D | Bank left / right | T | Autothrottle |
| Q / E | Rudder | Enter | Answer the radio |
| R / F | Thrust up / down (F reverses on the ground) | C, 1–5 | Cameras |
| V / X | Flaps down / up | N | Speed up time in cruise |
| G | Landing gear | J | Skip to the approach |
| B / Space | Spoilers / brakes | K | Guidance gates |
| P / I / L | Parking brake / engines / lights | H / Esc | Hide display / pause |

A gamepad and touch controls work too.

## How it works

- `src/sim`: flight model, autopilot, route and terrain. No graphics, so it can be tested on its own. The controls are fly-by-wire: the stick asks for a climb or a bank, and letting go holds it.
- `src/world`, `src/craft`: sky, sea, land, airports, the jet, cabin and cockpit. Everything is generated in code; there are no model or texture files.
- `src/director.ts`: the first officer, air traffic control, callouts and warnings.
- `src/audio.ts`: engines, wind, chimes and the jazz trio, all synthesised.

The route is compressed to 88 km, and both airports are simplified. It is a game, not a training tool.

## Tests

```bash
npm test
```

`npm test` flies the route without graphics. After a build, `node tests/play.mjs full` plays the real game with key presses only, and `node tests/shots.mjs <folder> <views>` takes screenshots.
