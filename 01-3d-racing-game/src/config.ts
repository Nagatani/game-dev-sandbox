export interface TrackTheme {
  id: string;
  name: string;
  skyColor: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  groundColor: number;
  roadColor: number;
  roadEdgeLineColor: number;
  roadCenterLineColor: number;
  curbPrimaryColor: number;
  curbSecondaryColor: number;
  guardrailColor: number;
  guardrailPostColor: number;
  checkpointColor: number;
}

export const DAYTIME_CIRCUIT_THEME: TrackTheme = {
  id: 'daytime-circuit',
  name: 'Daytime Circuit',
  skyColor: 0x7ec8f2,
  fogColor: 0x9ad4f5,
  fogNear: 120,
  fogFar: 420,
  hemiSkyColor: 0xe6f4ff,
  hemiGroundColor: 0x3f6a2e,
  hemiIntensity: 0.85,
  sunColor: 0xfff8e7,
  sunIntensity: 1.55,
  groundColor: 0x4b8b3b,
  roadColor: 0x2c3038,
  roadEdgeLineColor: 0xf8fafc,
  roadCenterLineColor: 0xfacc15,
  curbPrimaryColor: 0xdc2626,
  curbSecondaryColor: 0xf8fafc,
  guardrailColor: 0xdbe4ee,
  guardrailPostColor: 0x64748b,
  checkpointColor: 0x38bdf8,
};

export const GAME_CONFIG = {
  loop: {
    fixedTimeStep: 1 / 60,
    maxFrameDelta: 0.05,
  },
  renderer: {
    maxPixelRatio: 2,
    shadowMapSize: 2048,
  },
  track: {
    roadWidth: 16,
    curbWidth: 1.25,
    shoulderWidth: 3.5, // Road edge to guardrail
    guardrailHeight: 1.05,
    samples: 420,
    checkpointCount: 4,
    curbSegmentLength: 3.0,
    guardrailPostInterval: 6,
  },
  vehicle: {
    maxForwardSpeed: 54, // m/s (~194 km/h)
    maxReverseSpeed: 14, // m/s
    acceleration: 28, // m/s^2
    braking: 44, // m/s^2
    coastDrag: 7.5, // m/s^2
    airDragFactor: 0.0045,
    offRoadDragMultiplier: 2.8,
    offRoadMaxSpeedRatio: 0.58,

    // Steering & yaw dynamics
    steerRate: 2.35, // rad/s base target angular velocity
    driftSteerBoost: 1.38, // extra yaw authority during drift
    highSpeedSteerFactor: 0.72, // steering reduction near top speed
    angularDamping: 9.5, // rad/s^2-like exponential damping
    driftAngularDamping: 5.5,

    // Grip & lateral slip (arcade feel)
    gripLateralFriction: 11.5, // high grip kills lateral slip quickly
    driftLateralFriction: 2.4, // low lateral friction lets tail slide smoothly
    driftEntryMinSpeed: 16, // m/s required to engage drift
    driftSpeedRetention: 0.996, // slight drag during drift
    driftCounterSteerAssist: 0.45,

    // Collision with guardrails
    collisionRadius: 1.45,
    wallBounce: 0.25,
    wallSpeedRetention: 0.72,

    // Visual body dynamics
    maxVisualSteerAngle: 0.48,
    bodyRollFactor: 0.018,
    bodyPitchFactor: 0.0022,
    wheelRadius: 0.38,
  },
  camera: {
    distance: 9.2,
    height: 4.1,
    lookAheadDistance: 8.5,
    lookAtHeight: 1.3,
    positionSmoothness: 8.5,
    lookAtSmoothness: 12.0,
    baseFov: 60,
    maxFov: 76,
    fovSmoothness: 6.0,
    cornerLateralOffset: 2.4,
    driftLateralMultiplier: 1.35,
    lateralSmoothness: 5.0,
  },
} as const;
