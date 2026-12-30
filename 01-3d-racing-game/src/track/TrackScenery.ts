import * as THREE from 'three';
import { TrackData } from './TrackData';

interface Placement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  colorHex?: number;
}

/**
 * Checks that a candidate world point stays safely outside the entire circuit
 * (so props never intrude into adjacent S-curves or hairpins).
 */
function isClearOfTrack(track: TrackData, x: number, z: number, minClearance: number): boolean {
  const minDistSq = minClearance * minClearance;
  const samples = track.samples;
  for (let i = 0; i < samples.length; i += 2) {
    const p = samples[i].position;
    const dx = x - p.x;
    const dz = z - p.z;
    if (dx * dx + dz * dz < minDistSq) {
      return false;
    }
  }
  return true;
}

function createSeededRandom(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * Generates vibrant low-poly coastal scenery outside the track using InstancedMesh
 * to provide strong speed-reference landmarks with minimal draw calls:
 * - Palm trees (trunk + layered fronds)
 * - Coastal street lamps (with warm glowing heads for bloom)
 * - Arcade sponsor / chevron billboards
 * - Grandstands near the home straight
 * - Low-poly coastal rocks
 */
export function createTrackScenery(track: TrackData): THREE.Group {
  const group = new THREE.Group();
  const theme = track.definition.theme;
  const samples = track.samples;
  const rand = createSeededRandom(2026);

  const lampPlacements: Placement[] = [];
  const palmPlacements: Placement[] = [];
  const boardPlacements: Placement[] = [];
  const rockPlacements: Placement[] = [];
  const standPlacements: Placement[] = [];

  const boardPalette = [0x06b6d4, 0xf97316, 0xeab308, 0xec4899, 0x22c55e];

  // 1. Street lamps spaced evenly along both sides of the circuit
  for (let i = 0; i < samples.length; i += 14) {
    const s = samples[i];
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    for (const side of [-1, 1]) {
      const dist = track.wallOffset + 1.8;
      const x = s.position.x + s.right.x * side * dist;
      const z = s.position.z + s.right.z * side * dist;
      if (isClearOfTrack(track, x, z, track.wallOffset + 1.1)) {
        lampPlacements.push({
          x,
          y: 0,
          z,
          yaw: yaw + (side > 0 ? Math.PI : 0),
          scale: 1,
        });
      }
    }
  }

  // 2. Palm trees lining the coastal edges & infield
  for (let i = 0; i < samples.length; i += 5) {
    const s = samples[i];
    for (const side of [-1, 1]) {
      if (rand() < 0.32) continue;
      const dist = track.wallOffset + 6.5 + rand() * 22;
      const x = s.position.x + s.right.x * side * dist;
      const z = s.position.z + s.right.z * side * dist;
      if (isClearOfTrack(track, x, z, track.wallOffset + 4.5)) {
        palmPlacements.push({
          x,
          y: 0,
          z,
          yaw: rand() * Math.PI * 2,
          scale: 0.85 + rand() * 0.55,
        });
      }
    }
  }

  // 3. Vibrant arcade billboards outside corners & straights
  for (let i = 4; i < samples.length; i += 24) {
    const s = samples[i];
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    const side = i % 48 === 4 ? 1 : -1;
    const dist = track.wallOffset + 3.8;
    const x = s.position.x + s.right.x * side * dist;
    const z = s.position.z + s.right.z * side * dist;
    if (isClearOfTrack(track, x, z, track.wallOffset + 2.8)) {
      boardPlacements.push({
        x,
        y: 0,
        z,
        yaw: yaw + (side > 0 ? -Math.PI * 0.42 : Math.PI * 0.42),
        scale: 1,
        colorHex: boardPalette[Math.floor(rand() * boardPalette.length)],
      });
    }
  }

  // 4. Grandstands along the start/home straight (samples near index 0)
  const standIndices = [samples.length - 18, samples.length - 8, 6, 16];
  for (const idx of standIndices) {
    const s = samples[idx];
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    const side = -1; // Left side of home straight
    const dist = track.wallOffset + 9.5;
    const x = s.position.x + s.right.x * side * dist;
    const z = s.position.z + s.right.z * side * dist;
    if (isClearOfTrack(track, x, z, track.wallOffset + 6.0)) {
      standPlacements.push({ x, y: 0, z, yaw: yaw + Math.PI / 2, scale: 1 });
    }
  }

  // 5. Low-poly coastal rocks around the outer beach perimeter
  for (let i = 0; i < 65; i++) {
    const angle = (i / 65) * Math.PI * 2 + rand() * 0.1;
    const radius = 195 + rand() * 38;
    const x = 85 + Math.cos(angle) * radius;
    const z = 5 + Math.sin(angle) * radius;
    if (isClearOfTrack(track, x, z, track.wallOffset + 8)) {
      rockPlacements.push({
        x,
        y: -0.4,
        z,
        yaw: rand() * Math.PI * 2,
        scale: 1.6 + rand() * 3.4,
      });
    }
  }

  const dummy = new THREE.Object3D();

  // --- Instanced Street Lamps (3 InstancedMeshes total) ---
  if (lampPlacements.length > 0) {
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 6.2, 6);
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.55,
      roughness: 0.45,
    });
    const armGeo = new THREE.BoxGeometry(1.8, 0.14, 0.14);
    const bulbGeo = new THREE.BoxGeometry(0.75, 0.22, 0.36);
    const bulbMat = new THREE.MeshStandardMaterial({
      color: theme.lampGlowColor,
      emissive: theme.lampGlowColor,
      emissiveIntensity: 2.3,
    });

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPlacements.length);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, lampPlacements.length);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPlacements.length);
    poles.castShadow = true;

    lampPlacements.forEach((p, idx) => {
      dummy.position.set(p.x, 3.1, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);

      // Arm reaches inward toward track
      const cosY = Math.cos(p.yaw);
      const sinY = Math.sin(p.yaw);
      dummy.position.set(p.x + cosY * 0.85, 6.15, p.z - sinY * 0.85);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.updateMatrix();
      arms.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x + cosY * 1.6, 6.02, p.z - sinY * 1.6);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.updateMatrix();
      bulbs.setMatrixAt(idx, dummy.matrix);
    });

    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    group.add(poles, arms, bulbs);
  }

  // --- Instanced Palm Trees (Trunk + 5 Fronds per tree, 2 InstancedMeshes total) ---
  if (palmPlacements.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.36, 7.2, 6);
    trunkGeo.translate(0, 3.6, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x8d5b3c,
      roughness: 0.9,
      flatShading: true,
    });

    const frondGeo = new THREE.ConeGeometry(0.95, 4.4, 4);
    frondGeo.scale(1.0, 1.0, 0.25);
    frondGeo.rotateX(Math.PI * 0.42);
    frondGeo.translate(0, 0, 1.9);
    const frondMat = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      roughness: 0.72,
      flatShading: true,
    });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palmPlacements.length);
    const fronds = new THREE.InstancedMesh(frondGeo, frondMat, palmPlacements.length * 5);
    trunks.castShadow = true;
    fronds.castShadow = true;

    let frondIdx = 0;
    palmPlacements.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0.08, p.yaw, 0.05);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      const topY = p.y + 7.0 * p.scale;
      for (let f = 0; f < 5; f++) {
        dummy.position.set(p.x, topY, p.z);
        dummy.rotation.set(0.15, p.yaw + (f / 5) * Math.PI * 2, 0);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        fronds.setMatrixAt(frondIdx++, dummy.matrix);
      }
    });

    trunks.instanceMatrix.needsUpdate = true;
    fronds.instanceMatrix.needsUpdate = true;
    group.add(trunks, fronds);
  }

  // --- Instanced Arcade Billboards (Frame + Colored Panel) ---
  if (boardPlacements.length > 0) {
    const frameGeo = new THREE.BoxGeometry(5.6, 2.3, 0.28);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.55,
      metalness: 0.35,
    });
    const panelGeo = new THREE.BoxGeometry(5.2, 1.9, 0.32);
    const panelMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.4,
      metalness: 0.1,
    });

    const frames = new THREE.InstancedMesh(frameGeo, frameMat, boardPlacements.length);
    const panels = new THREE.InstancedMesh(panelGeo, panelMat, boardPlacements.length);
    frames.castShadow = true;

    const color = new THREE.Color();
    boardPlacements.forEach((p, idx) => {
      dummy.position.set(p.x, 1.75, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      frames.setMatrixAt(idx, dummy.matrix);
      panels.setMatrixAt(idx, dummy.matrix);
      color.setHex(p.colorHex ?? 0x06b6d4);
      panels.setColorAt(idx, color);
    });

    frames.instanceMatrix.needsUpdate = true;
    panels.instanceMatrix.needsUpdate = true;
    if (panels.instanceColor) panels.instanceColor.needsUpdate = true;
    group.add(frames, panels);
  }

  // --- Instanced Grandstands ---
  if (standPlacements.length > 0) {
    const baseGeo = new THREE.BoxGeometry(12, 3.8, 5.2);
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.75,
    });
    const roofGeo = new THREE.BoxGeometry(12.6, 0.35, 6.2);
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.45,
      metalness: 0.2,
    });

    const bases = new THREE.InstancedMesh(baseGeo, baseMat, standPlacements.length);
    const roofs = new THREE.InstancedMesh(roofGeo, roofMat, standPlacements.length);
    bases.castShadow = true;
    bases.receiveShadow = true;
    roofs.castShadow = true;

    standPlacements.forEach((p, idx) => {
      dummy.position.set(p.x, 1.9, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      bases.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, 5.4, p.z);
      dummy.rotation.set(0.08, p.yaw, 0);
      dummy.updateMatrix();
      roofs.setMatrixAt(idx, dummy.matrix);
    });

    bases.instanceMatrix.needsUpdate = true;
    roofs.instanceMatrix.needsUpdate = true;
    group.add(bases, roofs);
  }

  // --- Instanced Coastal Rocks ---
  if (rockPlacements.length > 0) {
    const rockGeo = new THREE.DodecahedronGeometry(1.0, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.92,
      flatShading: true,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockPlacements.length);
    rocks.castShadow = true;
    rocks.receiveShadow = true;

    rockPlacements.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.yaw * 0.3, p.yaw, p.yaw * 0.2);
      dummy.scale.set(p.scale * 1.25, p.scale * 0.72, p.scale);
      dummy.updateMatrix();
      rocks.setMatrixAt(idx, dummy.matrix);
    });

    rocks.instanceMatrix.needsUpdate = true;
    group.add(rocks);
  }

  return group;
}
