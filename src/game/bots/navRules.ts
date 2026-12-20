/** How the bots' waypoint map (public/missions/nav.json) is made, and checked by its tests. */
export const NAV_RULES = {
  /** The area covered (the village), m. */
  x0: -160,
  x1: 210,
  z0: -160,
  z1: 120,
  /** Grid spacing, m. */
  cell: 5,
  /** The low layer: above the ground (clear of the traffic) or above a roof. */
  groundLow: 3.2,
  roofLow: 2.5,
  /** The high layer, above the low one. */
  layerGap: 4.5,
  /** Free room around a waypoint, m (no walls and no leaves). */
  nodeRoom: 1.0,
  /** Free room along a link, m. */
  edgeRoom: 0.7,
  /** Room from leaves, wires and washing along a link, m. */
  leafRoom: 0.5,
  /** Links are checked every this many metres. */
  edgeStep: 0.4,
  /** Steepest link: rise over run. */
  maxSlope: 1.4,
} as const;
