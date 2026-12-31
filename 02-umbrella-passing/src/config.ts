export const GAME_CONFIG = {
  loop: {
    fixedTimeStep: 1 / 60,
    maxFrameDelta: 0.05,
  },
  renderer: {
    maxPixelRatio: 2,
    maxAnisotropy: 8,
    toneMappingExposure: 1.12,
  },
  graphics: {
    /** Toggle high-density rain streaks (false reduces count for low-end/mobile GPUs) */
    highDensityRain: true,
    /** Toggle ground puddle ripple rings */
    enableRainRipples: true,
    /** Toggle dynamic PointLights tracking nearby street lamps */
    enableDynamicLampLights: true,
    /** Lightweight selective Bloom for warm street lamps, vending machines & headlights */
    enableBloom: true,
    bloomStrength: 0.34,
    bloomRadius: 0.48,
    bloomThreshold: 0.9,
    autoDisableBloomOnLowFps: true,
    lowFpsThreshold: 38,
  },
  world: {
    sidewalkWidth: 2.4, // Walkable sidewalk width in meters
    roadWidth: 5.5,
    goalDistance: 300, // Meters to reach the station
    segmentLength: 120,
    lampInterval: 16,
  },
  player: {
    eyeHeight: 1.6,
    baseWalkSpeed: 3.8, // m/s (300m in ~79s)
    fastWalkSpeed: 5.0, // W / Up
    slowWalkSpeed: 2.1, // S / Down
    strafeSpeed: 2.45, // A / D lateral movement speed
    strafeDamping: 12.0,
    lateralBound: 0.86, // Max |x| inside the 2.4m sidewalk
    bobFrequency: 2.1, // Steps per meter
    bobAmplitudeY: 0.028,
    bobAmplitudeX: 0.014,
    maxLives: 3,
  },
  umbrella: {
    openRadius: 0.56, // Normal open vinyl umbrella radius (m)
    closedRadius: 0.24, // Shrunk umbrella radius while holding Space / LMB (m)
    baseHeight: 1.98, // Center height above ground (m)
    forwardOffset: -0.44, // Slightly ahead of eye camera (-Z is forward)
    minHeightOffset: -0.26, // Mouse down: lower canopy (1.72m) for tall umbrellas & splash guard
    maxHeightOffset: 0.36, // Mouse up: raise canopy (2.34m) to clear short umbrellas
    maxTiltRad: 0.68, // Max roll angle (~39 deg) on mouse X
    guardTiltRad: Math.PI * 0.49, // Nearly full 90-deg horizontal shield on right-click
    guardLateralShift: 0.34,
    guardHeightOffset: -0.34,
    maxLateralShift: 0.28, // Extra lateral shift paired with mouse X tilt
    followSmoothness: 13.0, // Damping for responsive, weighty umbrella feel
    shrinkSmoothness: 16.0, // Speed of opening/closing umbrella
    recoilRecovery: 10.0, // Spring recovery after bumping another umbrella
    canopyOpacity: 0.34, // Translucent vinyl for clear forward visibility
  },
  collision: {
    /** Extra thickness margin between two umbrella discs to count as a bump */
    hitMargin: 0.055,
    /** Passing without hitting within this edge clearance awards a "Smart!" pass */
    smartPassMargin: 0.26,
    /** Cooldown after a bump so one pedestrian never double-hits */
    hitInvulnerabilitySeconds: 0.55,
  },
  wetness: {
    maxWetness: 100,
    tiltSafeThresholdRad: 0.24, // Tilting beyond this starts letting rain in
    tiltWetRate: 9.5, // % per second at full tilt
    liftSafeThreshold: 0.14, // Lifting beyond this starts letting rain in
    liftWetRate: 6.5, // % per second at full lift
    shrinkWetRate: 14.5, // % per second while fully shrunk
    dryRecoveryRate: 1.1, // Slight recovery when holding umbrella straight & open
    splashHitPenalty: 22, // % wetness added when failing to guard a roadside car splash
  },
  pedestrians: {
    spawnDistanceAhead: 38,
    despawnDistanceBehind: 6,
    /** Minimum Z spacing between consecutive pedestrian spawns to prevent impossible walls */
    minSafeZSpacing: 6.2,
    pairExtraZSpacing: 8.4,
    /** Wave pacing by distance (meters): intervals shorten gently as station gets closer */
    waves: [
      { untilDistance: 80, intervalMin: 2.0, intervalMax: 2.75 },
      { untilDistance: 185, intervalMin: 1.55, intervalMax: 2.25 },
      { untilDistance: 300, intervalMin: 1.25, intervalMax: 1.9 },
    ],
    types: {
      standard: { walkSpeed: 1.55, radius: 0.54, height: 1.94 },
      tall: { walkSpeed: 1.65, radius: 0.64, height: 2.34 },
      short: { walkSpeed: 1.35, radius: 0.44, height: 1.52 },
      phone: { walkSpeed: 1.25, radius: 0.52, height: 1.88, swayAmp: 0.34, swayFreq: 1.85 },
      pair: { walkSpeed: 1.35, radius: 0.49, height: 1.94, pairGap: 0.98 },
    },
  },
  traffic: {
    roadLaneX: 3.15, // Car center X on right-hand roadway
    carSpeed: 18.5, // Passing car speed (m/s)
    spawnDistanceAhead: 56,
    despawnDistanceBehind: 16,
    intervalMin: 9.5,
    intervalMax: 14.5,
    warningLeadDistance: 26, // Distance ahead where splash warning lights up
    splashTriggerZWindow: 1.6,
    /** Shield posture required to block roadside splash: tilt right & keep canopy low + open */
    guardMinTiltRad: 0.26, // ~15 deg right tilt
    guardMaxHeightOffset: 0.08, // Lower or neutral height
    guardMaxShrink: 0.45, // Cannot block well if umbrella is folded shut
  },
  scoring: {
    clearBaseScore: 1000,
    smartPassPoints: 180,
    splashGuardPoints: 250,
    comboStepPoints: 45,
    lifeBonusPoints: 300,
    drynessMaxBonus: 600,
    rankThresholds: {
      S: 3200,
      A: 2400,
      B: 1600,
    },
  },
  camera: {
    fov: 66,
    near: 0.08,
    far: 140,
  },
  audio: {
    masterVolume: 0.42,
    rainVolume: 0.22,
    umbrellaPatterVolume: 0.16,
    trafficVolume: 0.22,
    sfxVolume: 0.36,
  },
} as const;
