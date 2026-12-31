export const GAME_CONFIG = {
  loop: {
    fixedTimeStep: 1 / 60,
    maxFrameDelta: 0.05,
  },
  renderer: {
    maxPixelRatio: 2,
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
    minHeightOffset: -0.24, // Mouse down: lower canopy (1.74m)
    maxHeightOffset: 0.34, // Mouse up: raise canopy (2.32m)
    maxTiltRad: 0.68, // Max roll angle (~39 deg) on mouse X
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
  },
  pedestrians: {
    spawnDistanceAhead: 36, // Spawn Z distance ahead of player
    despawnDistanceBehind: 6,
    spawnIntervalMin: 1.75,
    spawnIntervalMax: 2.55,
    standardWalkSpeed: 1.55, // Approaching speed relative to ground
    standardUmbrellaRadius: 0.54,
    standardUmbrellaHeight: 1.94,
  },
  camera: {
    fov: 66,
    near: 0.08,
    far: 140,
  },
} as const;
