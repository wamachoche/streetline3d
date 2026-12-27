// MINI LAB — the playable 3D skate map built from the uploaded arena map
// (uploaded file: hypersomnia/content/arenas/fy_minilab/fy_minilab.json).
//
// The source map is a top-down floor plan. Its nodes were converted to metres
// with one 128-unit tile = 2.05 m, centred on the lab floor:
//   worldX = (nodeX - 128) * 0.016,  worldZ = nodeZ * 0.016.
// The lab walls, inner wooden walls, crates, lamps, aquariums, particle
// emitters and floor size come from the source nodes. Skate ramps, rails and
// game markers are placed in the free space of the same floor plan.

export const LAB = {
  name: 'MINI LAB',
  source: 'fy_minilab arena map (uploaded)',
  bounds: { minX: -28.3, maxX: 28.3, minZ: -11.9, maxZ: 11.9 },
  floor: { w: 57.34, d: 24.58 },
  start: { x: 0.6, z: 3.6, yaw: 0 },
  menuIdle: { x: 0.6, z: 2.2, yaw: 2.5 },

  // Perimeter of the lab. kind: 'wall' (lab panels), 'glass' (aquarium window),
  // 'barrier' (energy door on the east side, where the source map has a door).
  outerWalls: [
    // North wall (z = -12.54) with the aquarium glass window at x 1.5..14.8.
    { x: -13.72, z: -12.54, w: 30.42, d: 0.51, kind: 'wall' },
    { x: 8.15, z: -12.54, w: 13.30, d: 0.34, kind: 'glass' },
    { x: 21.87, z: -12.54, w: 14.12, d: 0.51, kind: 'wall' },
    // South wall (z = +12.54) with the second aquarium window.
    { x: -13.72, z: 12.54, w: 30.42, d: 0.51, kind: 'wall' },
    { x: 8.15, z: 12.54, w: 13.30, d: 0.34, kind: 'glass' },
    { x: 21.87, z: 12.54, w: 14.12, d: 0.51, kind: 'wall' },
    // West wall.
    { x: -28.93, z: 0, w: 0.51, d: 25.59, kind: 'wall' },
    // East wall with the 8.2 m door gap from the source map.
    { x: 28.93, z: -8.19, w: 0.51, d: 8.19, kind: 'wall' },
    { x: 28.93, z: 8.19, w: 0.51, d: 8.19, kind: 'wall' },
    { x: 28.88, z: 0, w: 0.10, d: 8.20, kind: 'barrier' }
  ],
  outerWallHeight: 3.3,
  innerWallHeight: 2.6,

  // Inner "hard_wooden_wall" nodes from the source map (solid walls).
  innerWalls: [
    { x: -13.31, z: 9.22, w: 2.05, d: 2.05 },
    { x: -9.22, z: 5.12, w: 4.10, d: 2.05 },
    { x: -17.41, z: 1.02, w: 2.05, d: 6.14 },
    { x: -12.29, z: -5.12, w: 2.05, d: 4.10 },
    { x: -13.31, z: -11.26, w: 6.14, d: 2.05 },
    { x: 0, z: -8.19, w: 4.10, d: 4.10 },
    { x: 5.12, z: -1.02, w: 2.05, d: 2.05 },
    { x: 15.36, z: -5.12, w: 6.14, d: 2.05 },
    { x: 17.41, z: -7.17, w: 2.05, d: 2.05 },
    { x: 3.07, z: 8.19, w: 2.05, d: 4.10 },
    { x: 11.26, z: 5.12, w: 2.05, d: 2.05 },
    { x: 13.31, z: 7.17, w: 6.14, d: 2.05 },
    { x: -7.17, z: -1.02, w: 2.05, d: 2.05 }
  ],

  // Low ride-over pads. Three are the source crates (0.36 m cases); the fourth
  // is the top of the bottom-right grind ledge.
  pads: [
    { x: 8.70, z: -5.12, w: 2.05, d: 2.05, h: 0.36, crate: true },
    { x: 13.31, z: 0.00, w: 2.05, d: 3.07, h: 0.36, crate: true },
    { x: -2.05, z: 2.82, w: 2.05, d: 2.56, h: 0.36, crate: true },
    { x: 7.50, z: -9.30, w: 4.80, d: 0.70, h: 0.55 }
  ],

  ramps: [
    { x: -25.6, z: -5.5, w: 7.0, l: 4.2, h: 1.75, yaw: -Math.PI / 2, type: 'quarter', name: 'West Quarter' },
    { x: 22.5, z: -1.0, w: 6.2, l: 4.2, h: 1.70, yaw: -Math.PI / 2, type: 'quarter', name: 'East Quarter' },
    { x: 23.4, z: 7.0, w: 4.8, l: 4.6, h: 1.60, yaw: Math.PI, type: 'wedge', name: 'Big Kicker' },
    { x: -5.6, z: 8.6, w: 5.0, l: 3.4, h: 0.95, yaw: Math.PI, type: 'wedge', name: 'Center Bank' }
  ],

  rails: [
    { name: 'Lab Ledge', kind: 'ledge', a: [5.2, 0.55, -9.30], b: [9.8, 0.55, -9.30], width: 0.7 },
    { name: 'North Rail', kind: 'rail', a: [6.5, 0.72, 10.40], b: [17.5, 0.72, 10.40], width: 0.5 },
    { name: 'East Bay Rail', kind: 'rail', a: [19.6, 0.72, -3.0], b: [19.6, 0.72, -10.5], width: 0.5 },
    { name: 'West Coping', kind: 'rail', a: [-27.65, 1.76, -9.0], b: [-27.65, 1.76, -2.0], width: 0.5 },
    { name: 'East Coping', kind: 'rail', a: [20.55, 1.71, -4.1], b: [20.55, 1.71, 2.1], width: 0.5 }
  ],

  coins: [
    [0.6, 1.2, 0.6], [0.6, 1.2, -3.4], [-5.6, 2.0, 4.6], [23.4, 2.6, 6.2],
    [23.4, 1.3, 0.5], [22.5, 2.4, -5.5], [22.5, 1.3, -10.4], [-25.6, 2.4, -9.2],
    [-25.6, 1.3, 9.5], [7.5, 1.5, -9.3], [13.31, 1.25, 0.0], [11.5, 1.35, 10.7]
  ],

  gates: [
    { x: 0.6, y: 1.5, z: 0.6, ry: 0 }, { x: 0.6, y: 1.6, z: -3.4, ry: 0 },
    { x: 7.5, y: 1.5, z: -9.3, ry: 0 }, { x: 19.0, y: 1.6, z: -9.0, ry: 0.4 },
    { x: 23.4, y: 1.7, z: 2.6, ry: 0 }, { x: 11.5, y: 1.5, z: 10.4, ry: 1.57 },
    { x: -25.6, y: 1.7, z: -7.5, ry: 0.5 }
  ],

  // Hazard Run sweepers. axis 'x': moves along X at z = fixed. axis 'z': moves
  // along Z at x = fixed.
  hazards: [
    { axis: 'x', fixed: 10.6, base: 0, amp: 25, speed: 1.05, phase: 0.9 },
    { axis: 'x', fixed: -10.6, base: 0, amp: 25, speed: 0.90, phase: 0.0 },
    { axis: 'x', fixed: 0.0, base: 0, amp: 26, speed: 1.18, phase: 1.5 },
    { axis: 'z', fixed: 20.3, base: 0, amp: 9.5, speed: 0.84, phase: 0.8 },
    { axis: 'z', fixed: -20.3, base: 0, amp: 9.5, speed: 1.13, phase: 2.4 },
    { axis: 'z', fixed: 8.6, base: 0, amp: 10.0, speed: 0.93, phase: 4.8 },
    { axis: 'z', fixed: -8.6, base: 0, amp: 10.0, speed: 1.02, phase: 3.0 },
    { axis: 'x', fixed: 4.5, base: 0, amp: 22, speed: 1.24, phase: 4.2 }
  ],

  // Wall lamp colours taken from the source map's point_light nodes.
  wallLights: [
    { x: -21.5, z: -12.2, wall: 'north', color: '#ffe14a' },
    { x: 7.6, z: -12.2, wall: 'north', color: '#49c0ff' },
    { x: 23.6, z: -12.2, wall: 'north', color: '#49c0ff' },
    { x: -21.5, z: 12.2, wall: 'south', color: '#ffe14a' },
    { x: 7.6, z: 12.2, wall: 'south', color: '#49c0ff' },
    { x: 23.6, z: 12.2, wall: 'south', color: '#49c0ff' },
    { x: -28.6, z: 6.0, wall: 'west', color: '#ffb700' },
    { x: -28.6, z: -6.0, wall: 'west', color: '#ffb700' },
    { x: 28.6, z: 6.4, wall: 'east', color: '#19ff17' },
    { x: 28.6, z: -6.4, wall: 'east', color: '#00e0ff' }
  ],

  // Source "wandering_pixels" boxes [x, z, w, d] and "wandering_smoke" points.
  pixelBoxes: [
    [24.9, 4.1, 16.0, 3.0], [25.9, -4.1, 20.0, 3.0], [-21.3, 11.7, 10.0, 2.0],
    [-21.3, -11.0, 10.0, 2.0], [3.0, -10.5, 8.0, 2.4], [-6.0, 2.0, 6.0, 4.0]
  ],
  smokePoints: [
    [-24.0, 9.8], [-27.5, -10.8], [20.0, 10.8]
  ]
};
