/**
 * The furniture drawn with 3D models (free CC0 models from Poly Haven,
 * simplified and with small textures: see public/models/CREDITS.md).
 *
 * `size` is how big a piece is placed, in metres: [width, height, depth],
 * the depth being front to back. It is close to the model's real size, and
 * the model is stretched to fit it exactly, so its collision boxes (built
 * from the same sizes) match what you see. Every model's front faces its
 * own +z. Outdoor props (`outdoor`) are lit by the sky, not darkened like
 * the rooms, and are seen from further away.
 */
export const FURNITURE = {
  sofa: { file: 'Sofa_01', size: [1.6, 0.8, 0.68] },
  armchair: { file: 'ArmChair_01', size: [0.85, 1.05, 0.78] },
  coffeeTable: { file: 'coffee_table_round_01', size: [0.95, 0.45, 0.95] },
  sideboard: { file: 'painted_wooden_cabinet', size: [1.2, 1.18, 0.6] },
  dresser: { file: 'painted_wooden_cabinet_02', size: [1.0, 2.4, 0.66] },
  table: { file: 'painted_wooden_table', size: [1.6, 0.78, 0.85] },
  chair: { file: 'painted_wooden_chair_01', size: [0.43, 0.96, 0.52] },
  plasticChair: { file: 'plastic_monobloc_chair_01', size: [0.62, 0.88, 0.62] },
  cafeTable: { file: 'round_wooden_table_02', size: [0.8, 0.75, 0.8] },
  bed: { file: 'GothicBed_01', size: [1.5, 1.5, 2.04] },
  nightstand: { file: 'painted_wooden_nightstand', size: [0.5, 0.62, 0.5] },
  desk: { file: 'small_wooden_table_01', size: [1.1, 0.75, 0.55] },
  shopShelf: { file: 'steel_frame_shelves_01', size: [1.1, 2.1, 0.5] },
  crate: { file: 'wooden_crate_01', size: [0.82, 0.35, 0.42] },
  chandelier: { file: 'Chandelier_02', size: [0.62, 0.7, 0.58] },
  plant: { file: 'potted_plant_02', size: [0.7, 0.84, 0.66] },
  bookshelf: { file: 'Shelf_01', size: [1.0, 2.08, 0.28] },
  // outdoors: rubbish, junk by the houses, a covered car, benches
  rock: { file: 'rock07', size: [0.5, 0.2, 0.36], outdoor: true },
  trashbag: { file: 'trashbag', size: [0.52, 0.57, 0.46], outdoor: true },
  bins: { file: 'metal_trash_can', size: [1.78, 0.91, 0.55], outdoor: true },
  propane: { file: 'propane_tank', size: [0.33, 0.55, 0.34], outdoor: true },
  tyre: { file: 'old_tyre', size: [0.6, 0.6, 0.16], outdoor: true },
  barrel: { file: 'Barrel_01', size: [0.56, 0.88, 0.56], outdoor: true },
  cementBag: { file: 'cement_bag', size: [0.46, 0.18, 0.7], outdoor: true },
  coveredCar: { file: 'covered_car', size: [1.77, 1.37, 4.34], outdoor: true },
  bench: { file: 'painted_wooden_bench', size: [1.16, 0.89, 0.5], outdoor: true },
  jerrycan: { file: 'metal_jerrycan', size: [0.35, 0.45, 0.17], outdoor: true },
  compost: { file: 'compost_bags', size: [1.83, 0.7, 0.92], outdoor: true },
} as const;

export type FurnitureKind = keyof typeof FURNITURE;

export const FURNITURE_KINDS = Object.keys(FURNITURE) as FurnitureKind[];

/** Is this an outdoor prop (lit by the sky, seen from further away)? */
export function isOutdoor(kind: FurnitureKind): boolean {
  return 'outdoor' in FURNITURE[kind];
}
