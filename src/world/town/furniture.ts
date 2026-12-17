/**
 * The furniture drawn with 3D models (free CC0 models from Poly Haven,
 * simplified and with small textures: see public/models/CREDITS.md).
 *
 * `size` is how big a piece is placed, in metres: [width, height, depth],
 * the depth being front to back. It is close to the model's real size, and
 * the model is stretched to fit it exactly, so its collision boxes (built
 * from the same sizes) match what you see. Every model's front faces its
 * own +z.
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
} as const;

export type FurnitureKind = keyof typeof FURNITURE;

export const FURNITURE_KINDS = Object.keys(FURNITURE) as FurnitureKind[];
