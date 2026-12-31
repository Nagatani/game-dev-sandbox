import assert from 'node:assert/strict';
import test from 'node:test';
import {
  commitRunToProfile,
  generateDailyMissions,
  getCommuterTitle,
  loadProfile,
  unlockOrEquipSkin,
} from '../src/core/Storage';
import { PlayerUmbrella } from '../src/player/PlayerUmbrella';

// Minimal in-memory localStorage mock for Node test execution
function createMockLocalStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) as string) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function resetStorage(): void {
  (globalThis as unknown as { localStorage: Storage }).localStorage = createMockLocalStorage();
}

test('loadProfile initializes defaults and migrates legacy v2 record', () => {
  resetStorage();
  const day1 = new Date(2026, 4, 10);
  const p0 = loadProfile(day1);
  assert.equal(p0.version, 3);
  assert.equal(p0.equippedSkin, 'clear_vinyl');
  assert.deepEqual(p0.unlockedSkins, ['clear_vinyl']);
  assert.equal(p0.missions.length, 3);

  // Legacy v2 migration
  resetStorage();
  localStorage.setItem(
    'umbrella_passing_best_v2',
    JSON.stringify({ bestScore: 3450, bestTimeSec: 46.2, bestRank: 'A', bestMaxCombo: 7 })
  );
  const migrated = loadProfile(day1);
  assert.equal(migrated.records.standard.bestScore, 3450);
  assert.equal(migrated.records.standard.bestTimeSec, 46.2);
  assert.equal(migrated.records.standard.bestRank, 'A');
  assert.equal(migrated.records.standard.bestMaxCombo, 7);
});

test('loadProfile recovers gracefully from corrupted JSON and invalid skin', () => {
  resetStorage();
  localStorage.setItem('umbrella_passing_profile_v3', '{corrupt json');
  const recovered = loadProfile(new Date(2026, 4, 10));
  assert.equal(recovered.version, 3);
  assert.equal(recovered.equippedSkin, 'clear_vinyl');

  localStorage.setItem(
    'umbrella_passing_profile_v3',
    JSON.stringify({
      version: 3,
      unlockedSkins: ['nonexistent_skin'],
      equippedSkin: 'nonexistent_skin',
    })
  );
  const sanitized = loadProfile(new Date(2026, 4, 10));
  assert.equal(sanitized.equippedSkin, 'clear_vinyl');
  assert.ok(sanitized.unlockedSkins.includes('clear_vinyl'));
});

test('generateDailyMissions is deterministic per date+round and escalates rewards', () => {
  const r0a = generateDailyMissions('2026-05-10', 0);
  const r0b = generateDailyMissions('2026-05-10', 0);
  assert.deepEqual(r0a, r0b);
  assert.equal(r0a.length, 3);
  assert.equal(new Set(r0a.map((m) => m.kind)).size, 3);

  const r1 = generateDailyMissions('2026-05-10', 1);
  assert.equal(r1.length, 3);
  assert.notDeepEqual(
    r0a.map((m) => m.id),
    r1.map((m) => m.id)
  );
});

test('commitRunToProfile tracks modes, skill skin unlocks, and daily streaks', () => {
  resetStorage();
  const day1 = new Date(2026, 4, 10);

  // Day 1: Storm clear with S rank & 9 combo -> unlocks neon_cyber, starry_night, crimson_wagasa, royal_gold
  const out1 = commitRunToProfile(
    {
      mode: 'storm',
      score: 4800,
      clearTimeSec: 49.5,
      distance: 300,
      rank: 'S',
      maxCombo: 9,
      smartCount: 10,
      guardCount: 3,
      mirrorCount: 2,
      bodyHits: 0,
      wetness: 8,
      reachedGoal: true,
    },
    day1
  );

  assert.equal(out1.isNewBestScore, true);
  assert.equal(out1.isNewBestTime, true);
  assert.equal(out1.profile.streakDays, 1);
  assert.ok(out1.streakBonusShizuku > 0);
  assert.ok(out1.newlyUnlockedSkins.includes('neon_cyber'));
  assert.ok(out1.newlyUnlockedSkins.includes('starry_night'));
  assert.ok(out1.newlyUnlockedSkins.includes('crimson_wagasa'));
  assert.ok(out1.newlyUnlockedSkins.includes('royal_gold'));

  // Same day second run: Endless mode, no duplicate streak bonus, tracks distance
  const out2 = commitRunToProfile(
    {
      mode: 'endless',
      score: 2600,
      clearTimeSec: 65,
      distance: 420,
      rank: 'B',
      maxCombo: 4,
      smartCount: 6,
      guardCount: 1,
      mirrorCount: 0,
      bodyHits: 1,
      wetness: 100,
      reachedGoal: false,
    },
    day1
  );
  assert.equal(out2.streakBonusShizuku, 0);
  assert.equal(out2.isNewBestDistance, true);
  assert.equal(out2.profile.records.endless.bestDistance, 420);
  assert.equal(out2.profile.records.endless.bestTimeSec, null);
  // Cumulative smart passes = 10 + 6 = 16 >= 15 -> night_sakura unlocked!
  assert.ok(out2.newlyUnlockedSkins.includes('night_sakura'));

  // Next consecutive day -> streak increments to 2
  const day2 = new Date(2026, 4, 11);
  const out3 = commitRunToProfile(
    {
      mode: 'standard',
      score: 2200,
      clearTimeSec: 53,
      distance: 300,
      rank: 'B',
      maxCombo: 3,
      smartCount: 2,
      guardCount: 1,
      mirrorCount: 0,
      bodyHits: 0,
      wetness: 12,
      reachedGoal: true,
    },
    day2
  );
  assert.equal(out3.profile.streakDays, 2);
  assert.ok(out3.streakBonusShizuku > 120);

  // Skip 2 days -> streak resets to 0 on load, then becomes 1 on run
  const day5 = new Date(2026, 4, 14);
  const loadedDay5 = loadProfile(day5);
  assert.equal(loadedDay5.streakDays, 0);
});

test('unlockOrEquipSkin enforces currency cost and equips unlocked skins', () => {
  resetStorage();
  // Initially 0 shizuku -> cannot unlock neon_cyber (cost 700)
  const fail = unlockOrEquipSkin('neon_cyber');
  assert.equal(fail.changed, false);
  assert.equal(fail.unlockedNow, false);
  assert.equal(fail.profile.equippedSkin, 'clear_vinyl');

  // Grant enough shizuku manually via profile save
  const prof = loadProfile();
  prof.shizuku = 1000;
  localStorage.setItem('umbrella_passing_profile_v3', JSON.stringify(prof));

  const buy = unlockOrEquipSkin('neon_cyber');
  assert.equal(buy.changed, true);
  assert.equal(buy.unlockedNow, true);
  assert.equal(buy.profile.equippedSkin, 'neon_cyber');
  assert.equal(buy.profile.shizuku, 300);

  // Equipping already unlocked clear_vinyl costs 0
  const equip = unlockOrEquipSkin('clear_vinyl');
  assert.equal(equip.changed, true);
  assert.equal(equip.unlockedNow, false);
  assert.equal(equip.profile.shizuku, 300);
  assert.equal(equip.profile.equippedSkin, 'clear_vinyl');
});

test('getCommuterTitle returns accurate levels across boundaries', () => {
  assert.equal(getCommuterTitle(0).level, 1);
  assert.equal(getCommuterTitle(499).level, 1);
  assert.equal(getCommuterTitle(500).level, 2);
  assert.equal(getCommuterTitle(1500).level, 3);
  assert.equal(getCommuterTitle(10000).level, 6);
  assert.equal(getCommuterTitle(10000).nextThreshold, null);
  assert.equal(getCommuterTitle(10000).progressRatio, 1);
});

test('completing all 3 daily missions rotates into bonus mission round', () => {
  resetStorage();
  const day = new Date(2026, 4, 15);
  const prof = loadProfile(day);
  // Mark 2 missions already completed and leave the 3rd as smart_run
  prof.missions[0].completed = true;
  prof.missions[1].completed = true;
  prof.missions[2] = {
    id: 'test_m3',
    kind: 'smart_run',
    title: 'test smart',
    target: 3,
    progress: 0,
    reward: 250,
    completed: false,
  };
  localStorage.setItem('umbrella_passing_profile_v3', JSON.stringify(prof));

  const out = commitRunToProfile(
    {
      mode: 'standard',
      score: 3200,
      clearTimeSec: 48,
      distance: 300,
      rank: 'A',
      maxCombo: 4,
      smartCount: 5,
      guardCount: 1,
      mirrorCount: 0,
      bodyHits: 0,
      wetness: 5,
      reachedGoal: true,
    },
    day
  );

  assert.equal(out.newlyCompletedMissions.length, 1);
  assert.equal(out.missionBonusShizuku, 250);
  assert.equal(out.allMissionsRefreshed, true);
  assert.equal(out.profile.missionRound, 1);
  assert.equal(out.profile.missions.length, 3);
  assert.ok(out.profile.missions.every((m) => !m.completed));
});

test('loadProfile sanitizes negative/non-finite numbers and malformed missions', () => {
  resetStorage();
  const day = new Date(2026, 4, 16);
  localStorage.setItem(
    'umbrella_passing_profile_v3',
    JSON.stringify({
      version: 3,
      shizuku: -500,
      lifetimeShizuku: null,
      streakDays: -3,
      missionDate: '2026-05-16',
      missionRound: -2,
      missions: [{ id: 'bad', kind: 'unknown_kind', target: -1 }],
      records: {
        standard: { bestScore: -10, bestTimeSec: -5, bestDistance: -1 },
      },
    })
  );

  const prof = loadProfile(day);
  assert.equal(prof.shizuku, 0);
  assert.equal(prof.lifetimeShizuku, 0);
  assert.equal(prof.streakDays, 0);
  assert.equal(prof.missionRound, 0);
  assert.equal(prof.records.standard.bestScore, 0);
  assert.equal(prof.records.standard.bestTimeSec, null);
  assert.equal(prof.missions.length, 3);
  assert.ok(prof.missions.every((m) => m.target > 0));
});

test('PlayerUmbrella.triggerSpeedBoost persists and decays smoothly instead of snapping back', () => {
  // Minimal DOM stub for canvas texture creation in Node
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => ({
      width: 512,
      height: 512,
      getContext: () => null,
    }),
  };

  const player = new PlayerUmbrella(16 / 9, 'clear_vinyl');
  player.reset();
  // Push player to max cruise speed, then trigger a boost
  player.cruiseSpeed = 7.4;
  player.walkSpeed = 7.4;
  player.triggerSpeedBoost(0.42);

  const boostedImmediate = player.walkSpeed;
  assert.ok(boostedImmediate > 7.4, 'boost should exceed maxCruiseSpeed immediately');

  // Step 1 frame (1/60s) with neutral input — speed must NOT snap straight back to 7.4
  const neutralInput = {
    strafe: 0,
    touchTargetX: null,
    aimX: 0,
    aimY: 0,
    shrink: false,
    guard: false,
  };
  player.step(neutralInput, 1 / 60, 0);
  assert.ok(
    player.walkSpeed > 7.4 + 0.3,
    `speed boost should persist after 1 frame, got ${player.walkSpeed}`
  );

  // After ~1 second, it should have smoothly decayed back to cruiseSpeed
  for (let i = 0; i < 60; i++) {
    player.step(neutralInput, 1 / 60, 0);
  }
  assert.equal(player.walkSpeed, 7.4);
});
