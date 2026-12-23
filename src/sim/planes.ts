import type { CrashKind } from './aircraft';

/** Everything that makes one aeroplane different from another. The flight model, Maya and the display all read from here. */
export interface Flap { name: string; cl: number; cd: number; max: number; vfe: number; deg: number; /** lowest speed at which it may be raised to this setting */ keep: number }
export interface Plane {
  id: 'jet' | 'prop'; name: string; call: string; seats: number;
  mass: number; S: number; CL0: number; CLA: number; CD0: number; K: number; gearCd: number;
  /** full thrust standing still, N */ tmax: number; /** propeller power in W; 0 for a jet */ power: number;
  /** pitch, yaw, roll inertia */ I: [number, number, number];
  flaps: Flap[]; takeFlap: number; landFlap: number; gearFixed: boolean; spoilers: boolean; reverse: boolean; engines: 1 | 2;
  /** decision, rotate, climb, approach, too-slow-with-landing-flaps, first circuit speed */ v1: number; vr: number; v2: number; vapp: number; vmin: number; vjoin: number;
  /** centre height above the ground, wheels loaded */ rest: number; /** height error the guidance adds near the runway */ bias: number;
  legs: { p: [number, number, number]; k: number; c: number; nose: boolean }[]; wheel: number;
  body: { p: [number, number, number]; kind: CrashKind }[];
  /** engine spool multiplier */ spool: number; /** how quickly hands become movement: pitch, roll, yaw */ lag: [number, number, number];
  /** degrees a second */ roll: number; /** where bank starts and stops resisting */ bank: [number, number]; bankWarn: number;
  /** dynamic pressure for full control */ qFull: number; /** slowest speed the control law divides by, m/s */ vFloor: number;
  /** nose starts to lift between these, kt */ lift: [number, number]; rudder: [number, number];
  /** ground effect starts at, m */ ge: number; /** flare help below this height, m */ settle: number;
  /** m/s */ hard: number; tail: number; /** m/s that grass can take */ grass: number; sink: number; low: number;
  /** how much rough air moves her */ light: number; /** how hard the stick pulls */ pull: number; /** settling angles at touchdown and at `settle`, degrees */ sag: [number, number]; /** seconds to close a sideways error */ keen: number; /** sideways tyre grip: a small plane would rather slide than tip */ side: number;
  /** guidance looks this far ahead, m */ look: number; slowest: number;
  /** distances and height errors shrink with the plane */ far: number; tall: number;
  /** display: knots and feet from the middle of the tape to the end */ span: [number, number]; near: [number, number];
  /** camera distance compared with the jet */ size: number; tips: [number, number, number];
}

export const JET: Plane = {
  id: 'jet', name: 'Amber jet', call: 'Jazz 427', seats: 96, mass: 43000, S: 92.5, CL0: 0.2, CLA: 5.2, CD0: 0.022, K: 0.049, gearCd: 0.019, tmax: 146000, power: 0, I: [2.0e6, 2.4e6, 6.5e5],
  flaps: [
    { name: '0', cl: 0, cd: 0, max: 1.45, vfe: 320, deg: 0, keep: 150 }, { name: '1', cl: 0.25, cd: 0.006, max: 1.75, vfe: 230, deg: 7, keep: 128 }, { name: '2', cl: 0.5, cd: 0.013, max: 1.95, vfe: 215, deg: 12, keep: 118 },
    { name: '3', cl: 0.75, cd: 0.022, max: 2.15, vfe: 200, deg: 20, keep: 112 }, { name: '5', cl: 1.0, cd: 0.034, max: 2.35, vfe: 180, deg: 27, keep: 108 }, { name: 'FULL', cl: 1.25, cd: 0.048, max: 2.55, vfe: 165, deg: 37, keep: 108 }],
  takeFlap: 2, landFlap: 5, gearFixed: false, spoilers: true, reverse: true, engines: 2, v1: 128, vr: 134, v2: 140, vapp: 135, vmin: 118, vjoin: 175, rest: 2.95, bias: 2.9,
  legs: [{ p: [0, -3.25, -12.9], k: 1.1e5, c: 3.2e4, nose: true }, { p: [-2.97, -3.25, 0.9], k: 6.3e5, c: 1.35e5, nose: false }, { p: [2.97, -3.25, 0.9], k: 6.3e5, c: 1.35e5, nose: false }], wheel: 0.5,
  body: [{ p: [0, -1.2, -16.5], kind: 'nose' }, { p: [0, -1.68, 0], kind: 'gearup' }, { p: [4.9, -2.45, -4.6], kind: 'gearup' }, { p: [-4.9, -2.45, -4.6], kind: 'gearup' }, { p: [14.3, 0.2, 3.6], kind: 'wing' }, { p: [-14.3, 0.2, 3.6], kind: 'wing' }],
  spool: 1, lag: [4.2, 2.7, 4], roll: 17, bank: [27, 36], bankWarn: 37, qFull: 2400, vFloor: 30, lift: [92, 128], rudder: [35, 110], ge: 16, settle: 14, hard: 6.2, tail: 11, grass: 62, sink: 2000, low: 180, light: 1, pull: 1, sag: [0.75, 1.5], keen: 14, side: 0.72,
  look: 600, slowest: 40, far: 1, tall: 1, span: [40, 700], near: [11, 190], size: 1, tips: [14.7, 1.6, 5.4],
};

export const PROP: Plane = {
  id: 'prop', name: 'Firefly', call: 'Firefly 21', seats: 4, mass: 1150, S: 16.2, CL0: 0.3, CLA: 4.8, CD0: 0.026, K: 0.056, gearCd: 0.011, tmax: 4800, power: 235000, I: [2100, 2700, 1500],
  flaps: [
    { name: '0', cl: 0, cd: 0, max: 1.55, vfe: 180, deg: 0, keep: 62 }, { name: '1', cl: 0.3, cd: 0.012, max: 1.8, vfe: 120, deg: 10, keep: 52 }, { name: '2', cl: 0.55, cd: 0.03, max: 2.0, vfe: 100, deg: 22, keep: 48 }, { name: 'FULL', cl: 0.8, cd: 0.055, max: 2.2, vfe: 88, deg: 35, keep: 46 }],
  takeFlap: 1, landFlap: 3, gearFixed: true, spoilers: false, reverse: false, engines: 1, v1: 999, vr: 55, v2: 75, vapp: 66, vmin: 54, vjoin: 95, rest: 1.17, bias: 1.2,
  legs: [{ p: [0, -1.25, -1.72], k: 2.2e4, c: 2600, nose: true }, { p: [-1.28, -1.25, 0.42], k: 6e4, c: 7000, nose: false }, { p: [1.28, -1.25, 0.42], k: 6e4, c: 7000, nose: false }], wheel: 0.22,
  body: [{ p: [0, -0.45, -2.75], kind: 'nose' }, { p: [0, -0.6, 0], kind: 'gearup' }, { p: [5.5, 0.95, 0], kind: 'wing' }, { p: [-5.5, 0.95, 0], kind: 'wing' }],
  spool: 4, lag: [6.5, 5, 6], roll: 32, bank: [42, 55], bankWarn: 56, qFull: 620, vFloor: 17, lift: [38, 54], rudder: [14, 48], ge: 7, settle: 5, hard: 4.9, tail: 15, grass: 80, sink: 1300, low: 70, light: 1.35, pull: 0.62, sag: [1.1, 2.7], keen: 8.5, side: 0.4,
  look: 240, slowest: 24, far: 0.4, tall: 0.6, span: [24, 420], near: [6, 110], size: 0.36, tips: [5.5, 0.95, 0.5],
};
export const PLANES = { jet: JET, prop: PROP };
