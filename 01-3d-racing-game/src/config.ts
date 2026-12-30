export interface TrackTheme {
  id: string;
  name: string;
  skyColor: number;
  skyZenithColor: number;
  skyMidColor: number;
  skyHorizonColor: number;
  sunDiscColor: number;
  sunDirection: [number, number, number];
  fogColor: number;
  fogDensity: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  groundColor: number;
  sandColor: number;
  oceanColor: number;
  roadColor: number;
  roadEdgeLineColor: number;
  roadCenterLineColor: number;
  curbPrimaryColor: number;
  curbSecondaryColor: number;
  guardrailColor: number;
  guardrailPostColor: number;
  checkpointColor: number;
  lampGlowColor: number;
}

export const DAYTIME_CIRCUIT_THEME: TrackTheme = {
  id: 'daytime-circuit',
  name: 'Daytime Circuit',
  skyColor: 0x7ec8f2,
  skyZenithColor: 0x2563eb,
  skyMidColor: 0x60a5fa,
  skyHorizonColor: 0xdbeafe,
  sunDiscColor: 0xfffbeb,
  sunDirection: [45, 75, 35],
  fogColor: 0xbfe3fb,
  fogDensity: 0.0022,
  hemiSkyColor: 0xe6f4ff,
  hemiGroundColor: 0x3f6a2e,
  hemiIntensity: 0.85,
  sunColor: 0xfff8e7,
  sunIntensity: 1.55,
  groundColor: 0x4b8b3b,
  sandColor: 0xe6d3a3,
  oceanColor: 0x0284c7,
  roadColor: 0x2c3038,
  roadEdgeLineColor: 0xf8fafc,
  roadCenterLineColor: 0xfacc15,
  curbPrimaryColor: 0xdc2626,
  curbSecondaryColor: 0xf8fafc,
  guardrailColor: 0xdbe4ee,
  guardrailPostColor: 0x64748b,
  checkpointColor: 0x38bdf8,
  lampGlowColor: 0xfef08a,
};

/**
 * Sunset Coastal Arcade Theme:
 * Warm orange backlight, deep cobalt zenith sky, vibrant low-poly coastal palette.
 */
export const SUNSET_COAST_THEME: TrackTheme = {
  id: 'sunset-coast',
  name: 'Sunset Bay Circuit',
  skyColor: 0x1b3b73,
  skyZenithColor: 0x0f2557,
  skyMidColor: 0x434a8c,
  skyHorizonColor: 0xff8c42,
  sunDiscColor: 0xffd27d,
  sunDirection: [-95, 28, -120],
  fogColor: 0xf4975c,
  fogDensity: 0.0021,
  hemiSkyColor: 0x4f75c2,
  hemiGroundColor: 0xc26a3d,
  hemiIntensity: 0.95,
  sunColor: 0xff9f59,
  sunIntensity: 2.25,
  groundColor: 0x2d8a56,
  sandColor: 0xf2c879,
  oceanColor: 0x0e6ba8,
  roadColor: 0x262934,
  roadEdgeLineColor: 0xf8fafc,
  roadCenterLineColor: 0xffb703,
  curbPrimaryColor: 0xef4444,
  curbSecondaryColor: 0xfff7ed,
  guardrailColor: 0xe2e8f0,
  guardrailPostColor: 0x475569,
  checkpointColor: 0x38bdf8,
  lampGlowColor: 0xffae42,
};

export const GAME_CONFIG = {
  loop: {
    fixedTimeStep: 1 / 60,
    maxFrameDelta: 0.05,
  },
  renderer: {
    maxPixelRatio: 2,
    shadowMapSize: 2048,
    maxAnisotropy: 8,
    toneMappingExposure: 1.08,
  },
  postProcessing: {
    enableBloom: true,
    bloomStrength: 0.36,
    bloomRadius: 0.42,
    bloomThreshold: 0.92,
    autoDisableBloomOnLowFps: true,
    lowFpsThreshold: 38,
    lowFpsGraceSeconds: 2.5,
  },
  effects: {
    maxSmokeParticles: 140,
    maxSparkParticles: 90,
    maxSkidMarks: 260,
    tailTrailSegments: 24,
    turboVisualMinSpeed: 36, // m/s (~130 km/h) for visual turbo trails & sparks
    postDriftBoostVisualSeconds: 1.15,
  },
  track: {
    roadWidth: 18,
    curbWidth: 1.35,
    shoulderWidth: 3.8, // Road edge to guardrail
    guardrailHeight: 1.1,
    samples: 720,
    checkpointCount: 8,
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
    offRoadDragMultiplier: 1.55,
    offRoadMaxSpeedRatio: 0.74,
    offRoadDecelRate: 1.4,

    // Terrain slope response (positive slope = uphill, negative = downhill)
    slopeGravityFactor: 95, // m/s^2 per unit grade (tan theta)
    slopeMaxSpeedFactor: 110, // m/s top speed shift per unit grade
    slopeMaxSpeedDeltaCap: 10, // clamp max uphill/downhill speed shift (m/s)

    // Steering & yaw dynamics
    steerRate: 2.25, // rad/s base target angular velocity
    driftSteerBoost: 1.22, // extra yaw authority during drift
    highSpeedSteerFactor: 0.72, // steering reduction near top speed
    angularDamping: 9.5, // rad/s^2-like exponential damping
    driftAngularDamping: 6.0,

    // Grip & lateral slip (arcade feel)
    gripLateralFriction: 11.5, // high grip kills lateral slip quickly
    driftLateralFriction: 2.8, // low lateral friction lets tail slide smoothly
    maxGripSlipAngleDeg: 22, // prevents spin-out in tight corners during grip driving
    maxDriftSlipAngleDeg: 42, // locks dramatic but controllable arcade drift angle
    driftEntryMinSpeed: 16, // m/s required to engage drift
    driftSpeedRetention: 0.996, // slight drag during drift
    driftCounterSteerAssist: 0.45,

    // Drift mini-turbo
    driftMiniTurboChargeSeconds: 0.95, // hold drift this long to charge mini-turbo
    miniTurboDuration: 1.35, // seconds of boost after exiting charged drift
    miniTurboAcceleration: 24, // extra m/s^2 during mini-turbo
    miniTurboSpeedBonus: 12, // extra m/s top speed (~237 km/h)

    // Collision with guardrails
    collisionRadius: 1.45,
    wallBounce: 0.22,
    wallSlideRetention: 0.88,
    wallImpactScrub: 0.82,

    // Visual body dynamics
    maxVisualSteerAngle: 0.48,
    bodyRollFactor: 0.018,
    bodyPitchFactor: 0.0024,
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
    maxFov: 74,
    boostFovBonus: 9,
    fovSmoothness: 6.5,
    cornerLateralOffset: 2.4,
    driftLateralMultiplier: 1.35,
    lateralSmoothness: 5.0,
    titleOrbitSpeed: 0.045,
    titleOrbitHeight: 28,
    titleOrbitDistance: 58,
  },
  race: {
    totalLaps: 3,
    countdownSeconds: 3,
    gridRowSpacing: 9.5,
    gridLateralOffset: 3.4,
  },
  ai: {
    lookAheadDistance: 24,
    curvatureLookAheadDistance: 46,
    cornerSlowdownSensitivity: 1.15,
    minCornerSpeedRatio: 0.56,
    steerGain: 2.2,
    laneWeaveAmplitude: 1.4,
    laneWeaveFrequency: 0.22,
    rubberBand: {
      enabled: true,
      /** Progress delta (in laps, e.g. 0.08 = ~150m) at which max adjustment is reached */
      maxDelta: 0.09,
      /** Speed multiplier boost when AI is far behind player */
      maxCatchUpBoost: 0.14,
      /** Speed multiplier reduction when AI is far ahead of player */
      maxSlowDownPenalty: 0.11,
    },
    rivals: [
      { name: 'AZURE', bodyColor: 0x2563eb, accentColor: 0xe0f2fe, skill: 0.94, laneOffset: -3.2 },
      { name: 'SOLAR', bodyColor: 0xf59e0b, accentColor: 0x1e293b, skill: 0.90, laneOffset: 2.8 },
      { name: 'VENOM', bodyColor: 0x10b981, accentColor: 0xecfdf5, skill: 0.86, laneOffset: -1.4 },
    ],
  },
  audio: {
    masterVolume: 0.36,
    engineVolume: 0.24,
    skidVolume: 0.2,
    sfxVolume: 0.32,
    gearThresholdsKmh: [0, 48, 86, 124, 162, 198, 250],
  },
} as const;
