/**
 * MAIN MENU SHOT - every number that shapes the cinematic background lives here.
 *
 * Coordinates: the aisle runs along Z. The camera looks down -Z, the monster runs
 * towards it (+Z). The set scrolls past the camera at `runSpeed`, so the monster
 * can stay inside the frame while the corridor streams by.
 */

/** Where the menu scene finds the real monster model (the one wired in the map). */
export const MONSTER_MODEL = {
  url: 'assets/library/models/asset-mx9aceg9-pqgpj/0-robal_2_przod.glb',
  /** Clip name used by the map's monster placement. */
  clip: 'Run',
  /** The game rotates this model by 180 degrees (`faceOffset`) to face its heading. */
  yaw: Math.PI,
  /** Rendered height in metres (the model is auto-fitted to this). */
  height: 2.1,
};

/** Dolly, shake and framing of the camera. */
export const CAMERA_SHOT = {
  fov: 34,
  /** Metres the aim point is pushed left on wide screens, so the monster sits right of the menu text. */
  frameShift: 0.9,
  /** Metres the aim point drops on portrait screens (monster rides above the menu). */
  portraitLift: 0.9,
  /** Base camera position and the point it keeps looking at (metres). */
  position: [0.35, 0.62, 2.2],
  target: [0, 1.05, -4],
  /** Slow push-in: the camera drifts along Z over `dollyPeriod` seconds (ping-pong). */
  dollyDistance: 1.1,
  dollyPeriod: 14,
  /** Handheld shake: amplitude in metres / radians and speed in Hz. */
  shakePosition: 0.018,
  shakeRoll: 0.012,
  shakeSpeed: 0.9,
};

/** The monster's position relative to the camera target and its lunge cycle. */
export const MONSTER_SHOT = {
  /** Home position (x, z). It stays near this while the set scrolls. */
  position: [0.15, -5.2],
  /** Metres it surges towards the camera and back, per `lungePeriod` seconds. */
  lungeDistance: 0.9,
  lungePeriod: 9,
  /** Playback speed of the Run clip. */
  clipSpeed: 1.05,
};

/** The corridor of shelves streaming past the camera. */
export const SET_SHOT = {
  /** Metres per second the set moves towards the camera. */
  runSpeed: 7.5,
  segmentLength: 4,
  segmentCount: 9,
  aisleHalfWidth: 1.75,
  ceilingHeight: 4.2,
};

/** Colours (hex) of the lighting and grade. */
export const SHOT_COLORS = {
  background: 0x05070a,
  fog: 0x070b10,
  rim: 0x6fb4ff,
  rimStrength: 110,
  edgeStrength: 55,
  fillStrength: 34,
  warmFill: 0xff7a3d,
  warmFillStrength: 7,
  lampTube: 0xcfe6ff,
  lampGlow: 0x7fb0ff,
  dust: 0xaec6dd,
  /** Grade: shadow tint, highlight tint. */
  gradeShadow: [0.02, 0.07, 0.12],
  gradeHighlight: [1.0, 0.86, 0.72],
};

/** Occasional lightning-like flash and lamp flicker. */
export const FLICKER = {
  /** Seconds between flashes (random in [min, max]). */
  flashEvery: [6, 11],
  flashDuration: 0.5,
  flashStrength: 5.5,
  /** Idle flicker of the lamps (0 = steady). */
  lampFlicker: 0.22,
};

/** Post-processing look. */
export const POST_LOOK = {
  bloomStrength: 0.55,
  bloomRadius: 0.7,
  bloomThreshold: 1.0,
  /** Depth of field (BokehPass): focus distance is the camera-to-monster distance. */
  dofAperture: 0.00045,
  dofMaxBlur: 0.012,
  grain: 0.085,
  vignette: 0.78,
  aberration: 0.0022,
  radialBlur: 0.006,
};

/** Resolution of the exported stills. */
export const STILL_SIZE = { width: 2560, height: 1440 };
/** Moment of the loop used for the still (seconds on the scene clock). */
export const STILL_TIME = 3.0;
