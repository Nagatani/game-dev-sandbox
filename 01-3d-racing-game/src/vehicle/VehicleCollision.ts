import { GAME_CONFIG } from '../config';
import { VehiclePhysics } from './VehiclePhysics';

/**
 * Resolves lightweight circle-circle overlaps between all racing vehicles
 * so cars bump and push cleanly instead of clipping through each other.
 * Returns the maximum collision impulse experienced by vehicle index 0 (player).
 */
export function resolveVehicleCollisions(vehicles: VehiclePhysics[]): number {
  const minDist = GAME_CONFIG.vehicle.collisionRadius * 2.05;
  const minDistSq = minDist * minDist;
  const restitution = 0.35;
  let playerImpact = 0;

  for (let i = 0; i < vehicles.length; i++) {
    const a = vehicles[i];
    for (let j = i + 1; j < vehicles.length; j++) {
      const b = vehicles[j];

      const dx = b.position.x - a.position.x;
      const dz = b.position.z - a.position.z;
      const distSq = dx * dx + dz * dz;

      if (distSq >= minDistSq) continue;

      let dist = Math.sqrt(distSq);
      let nx = 1;
      let nz = 0;
      if (dist > 1e-4) {
        nx = dx / dist;
        nz = dz / dist;
      } else {
        dist = 0;
      }

      // 1. Positional separation (prevent overlap)
      const overlap = (minDist - dist) * 0.52;
      a.position.x -= nx * overlap;
      a.position.z -= nz * overlap;
      b.position.x += nx * overlap;
      b.position.z += nz * overlap;

      // 2. Relative velocity impulse along contact normal
      const rvx = b.velocity.x - a.velocity.x;
      const rvz = b.velocity.z - a.velocity.z;
      const velAlongNormal = rvx * nx + rvz * nz;

      if (velAlongNormal < 0) {
        const impulse = -(1 + restitution) * velAlongNormal * 0.5;
        a.velocity.x -= nx * impulse;
        a.velocity.z -= nz * impulse;
        b.velocity.x += nx * impulse;
        b.velocity.z += nz * impulse;

        if (i === 0 || j === 0) {
          playerImpact = Math.max(playerImpact, Math.abs(velAlongNormal));
        }
      }
    }
  }

  return playerImpact;
}
