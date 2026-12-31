import * as THREE from 'three';

function disposeMaterial(material: THREE.Material): void {
  const record = material as unknown as Record<string, unknown>;
  for (const val of Object.values(record)) {
    if (val instanceof THREE.Texture) {
      val.dispose();
    }
  }
  material.dispose();
}

/**
 * Recursively disposes all geometries, materials, and textures under an Object3D.
 */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) {
          disposeMaterial(m);
        }
      } else {
        disposeMaterial(mesh.material);
      }
    }
  });
}
