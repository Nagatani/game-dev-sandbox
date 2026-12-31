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
    highDensityRain: true,
    enableRainRipples: true,
    enableDynamicLampLights: true,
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
    /** Hurrying to catch the train: brisk initial pace that ramps even faster when clean */
    startWalkSpeed: 4.3, // m/s brisk hurry pace right from the start
    maxCruiseSpeed: 7.4, // m/s fast stride when dodging cleanly
    cruiseAcceleration: 0.28, // m/s^2 gradual pace ramp-up while dodging cleanly
    /** Jogging-start acceleration after a stop or slowdown (0 -> 4.3 m/s in ~1.25s) */
    recoveryAcceleration: 3.4, // m/s^2
    strafeSpeed: 2.75,
    strafeDamping: 13.5,
    touchFollowGain: 6.8, // Direct horizontal follow speed when dragging on touch screen
    lateralBound: 0.86, // Max |x| inside the 2.4m sidewalk
    /** Speed retention on impact: Body (0%) < Umbrella (25%) < Pole (42%) < Wall (62%) */
    impactRetention: {
      body: 0.0, // Full stop when colliding directly with a person
      umbrella: 0.25, // Heavy slowdown on umbrella bump
      pole: 0.42, // Moderate-heavy slowdown on street-lamp hit
      wall: 0.62, // Noticeable slowdown on left-wall scrape
    },
    /** Cruise-speed drop on impact (keeps the same hierarchy) */
    impactCruiseDrop: {
      body: 2.8,
      umbrella: 2.0,
      pole: 1.3,
      wall: 0.7,
    },
    /** Smooth time-based human stride cadence (~1.8-2.5 Hz) with stabilized eye camera */
    bobBaseHz: 1.5,
    bobSpeedHzFactor: 0.16,
    cameraBobAmplitudeY: 0.0025,
    cameraBobAmplitudeX: 0.0,
    umbrellaBobAmplitudeY: 0.013,
    umbrellaBobAmplitudeX: 0.005,
  },
  umbrella: {
    openRadius: 0.56,
    closedRadius: 0.24,
    baseHeight: 1.98,
    forwardOffset: -0.44,
    minHeightOffset: -0.26,
    maxHeightOffset: 0.36,
    maxTiltRad: 0.68,
    guardTiltRad: Math.PI * 0.49,
    guardLateralShift: 0.34,
    guardHeightOffset: -0.34,
    maxLateralShift: 0.28,
    followSmoothness: 13.0,
    shrinkSmoothness: 16.0,
    recoilRecovery: 10.0,
    canopyOpacity: 0.34,
  },
  collision: {
    /** Extra thickness margin between two umbrella discs */
    umbrellaHitMargin: 0.055,
    /** Horizontal radius for direct body-to-body pedestrian bump */
    bodyHitRadius: 0.46,
    /** Passing without hitting within this umbrella edge clearance awards "Smart!" */
    smartPassMargin: 0.28,
    /** Proximity distance where player's umbrella rim glows amber/red as a clear cue */
    rimWarningMargin: 0.38,
    hitInvulnerabilitySeconds: 0.55,
  },
  wetness: {
    maxWetness: 100,
    tiltSafeThresholdRad: 0.24,
    tiltWetRate: 8.5,
    liftSafeThreshold: 0.14,
    liftWetRate: 6.0,
    shrinkWetRate: 13.0,
    dryRecoveryRate: 1.5,
    splashHitPenalty: 20,
  },
  pedestrians: {
    spawnDistanceAhead: 40,
    despawnDistanceBehind: 6,
    minSafeZSpacing: 6.4,
    pairExtraZSpacing: 8.6,
    waves: [
      { untilDistance: 80, intervalMin: 1.95, intervalMax: 2.65 },
      { untilDistance: 185, intervalMin: 1.5, intervalMax: 2.15 },
      { untilDistance: 300, intervalMin: 1.2, intervalMax: 1.85 },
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
    roadLaneX: 3.15,
    carSpeed: 18.5,
    spawnDistanceAhead: 58,
    despawnDistanceBehind: 16,
    intervalMin: 9.5,
    intervalMax: 14.5,
    warningLeadDistance: 28,
    splashTriggerZWindow: 1.6,
    guardMinTiltRad: 0.26,
    guardMaxHeightOffset: 0.08,
    guardMaxShrink: 0.45,
  },
  scoring: {
    /** Points awarded per meter walked while staying dry (not actively getting wetter) */
    dryDistancePointsPerMeter: 10,
    smartPassPoints: 180,
    awkwardMirrorDodgePoints: 260,
    splashGuardPoints: 250,
    comboStepPoints: 40,
    /** Penalties for bumping & getting soaked (no instant game over) */
    umbrellaHitPenalty: 120,
    bodyHitPenalty: 250,
    /** Heavy immediate point deduction when hit by a passing car's puddle splash */
    carSplashPointPenalty: 700,
    /** Points deducted at goal per 1% of final wetness (e.g. 50% wet = -900pt) */
    wetnessPenaltyPerPercent: 18,
    /** Train departure target time (seconds) for speed bonus & flavor ending */
    targetClearTimeSec: 52,
    stormTargetClearTimeSec: 55,
    lateClearTimeSec: 62,
    timeBonusPerSecSaved: 45,
    stormScoreMultiplier: 1.35,
    smartPassSpeedBoost: 0.32,
    splashGuardSpeedBoost: 0.42,
    rankThresholds: {
      SPlus: 5200,
      S: 4000,
      A: 3000,
      B: 2100,
    },
  },
  modes: {
    standard: {
      label: '終電ダッシュ',
      shortLabel: '300m 標準',
      goalDistance: 300,
      pedestrianRateMultiplier: 1.0,
      trafficIntervalMultiplier: 1.0,
      scoreMultiplier: 1.0,
    },
    storm: {
      label: '豪雨タイムアタック',
      shortLabel: '300m 豪雨',
      goalDistance: 300,
      pedestrianRateMultiplier: 1.22,
      trafficIntervalMultiplier: 0.78,
      scoreMultiplier: 1.35,
    },
    endless: {
      label: 'エンドレス夜道',
      shortLabel: '∞ 限界挑戦',
      goalDistance: Infinity,
      pedestrianRateMultiplier: 1.05,
      trafficIntervalMultiplier: 0.9,
      scoreMultiplier: 1.0,
    },
  },
  camera: {
    fov: 66,
    portraitFov: 76, // Slightly wider FOV on vertical mobile screens so sidewalk edges stay clear
    near: 0.08,
    far: 140,
  },
  audio: {
    masterVolume: 0.5,
    /** Gentle ambient street rain in standard/endless mode (ramps up strongly in storm mode) */
    rainLowVolume: 0.13,
    rainMidVolume: 0.08,
    stormRainMultiplier: 2.8,
    /** Direct rain hitting the player's vinyl umbrella (prominent & close overhead) */
    umbrellaPatterVolume: 0.11,
    umbrellaDrumVolume: 0.3,
    rainDropTickVolume: 0.24,
    trafficVolume: 0.22,
    sfxVolume: 0.36,
  },
} as const;
