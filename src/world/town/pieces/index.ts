import type { Maker } from './piece';

/** Every piece of furniture drawn in code, as `family/piece`. */
const FAMILIES = import.meta.glob<Record<string, Maker>>('./{seats,wood,kitchen,cafe,grocer,works,house}.ts', { import: 'PIECES', eager: true });

export const PIECES: Readonly<Record<string, Maker>> = Object.fromEntries(
  Object.entries(FAMILIES).flatMap(([file, pieces]) => Object.entries(pieces ?? {}).map(([name, make]) => [`${file.slice(2, -3)}/${name}`, make])),
);
