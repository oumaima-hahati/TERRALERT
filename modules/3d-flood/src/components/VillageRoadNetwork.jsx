import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { BUILDINGS } from '../data/buildings'

// Réseau routier fictif, construit pour la démonstration.
// Les altitudes proviennent du DEM réel.

const CELL = 30

function sceneX(terrain, col) {
  return (col - (terrain.width - 1) / 2) * CELL
}

function sceneZ(terrain, row) {
  return (row - (terrain.height - 1) / 2) * CELL
}

function elevationAt(terrain, x, z) {
  const {
    width, height, elevations,
    minElevation, pixelSizeX, pixelSizeY
  } = terrain

  const col = THREE.MathUtils.clamp(
    x / Math.abs(pixelSizeX) + (width - 1) / 2,
    0, width - 1
  )

  const row = THREE.MathUtils.clamp(
    z / Math.abs(pixelSizeY) + (height - 1) / 2,
    0, height - 1
  )

  const c0 = Math.floor(col)
  const r0 = Math.floor(row)
  const c1 = Math.min(c0 + 1, width - 1)
  const r1 = Math.min(r0 + 1, height - 1)

  const tx = col - c0
  const tz = row - r0

  return (
    elevations[r0][c0] * (1-tx) * (1-tz) +
    elevations[r0][c1] * tx * (1-tz) +
    elevations[r1][c0] * (1-tx) * tz +
    elevations[r1][c1] * tx * tz -
    minElevation
  )
}

// Distance minimale aux segments de la rivière SIG.
function distanceToRiver(x, z, rivers) {
  if (!rivers?.paths?.length) return Infinity

  let best = Infinity

  for (const path of rivers.paths) {
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i]
      const b = path[i + 1]

      const dx = b[0] - a[0]
      const dz = b[2] - a[2]
      const length2 = dx*dx + dz*dz

      const t = length2 > 0
        ? THREE.MathUtils.clamp(
            ((x-a[0])*dx + (z-a[2])*dz) / length2,
            0, 1
          )
        : 0

      const px = a[0] + t*dx
      const pz = a[2] + t*dz

      best = Math.min(best, Math.hypot(x-px, z-pz))
    }
  }

  return best
}

function makeRoad(
  terrain, rivers, start, end, width, clearance
) {
  const vertices = []
  const indices = []
  const permitted = []

  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const length = Math.hypot(dx, dz)

  const geometry = new THREE.BufferGeometry()

  if (length < 0.01) return geometry

  const nx = -dz / length
  const nz = dx / length
  const steps = Math.ceil(length / 3)

  for (let i = 0; i <= steps; i++) {
    const t = i / steps

    const x = start[0] + dx*t
    const z = start[1] + dz*t

    const safe =
      distanceToRiver(x, z, rivers) >
      clearance + width / 2

    permitted.push(safe)

    for (const side of [-1, 1]) {
      const px = x + nx*side*width/2
      const pz = z + nz*side*width/2

      const y = elevationAt(terrain, px, pz) + 2.7

      vertices.push(px, y, pz)
    }

    // Leave a gap on both sides of the river.
    if (i > 0 && permitted[i] && permitted[i-1]) {
      const k = (i-1)*2

      indices.push(
        k, k+2, k+1,
        k+1, k+2, k+3
      )
    }
  }

  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(vertices, 3)
  )

  geometry.setIndex(indices)
  geometry.computeVertexNormals()

  return geometry
}

function Road({
  terrain, rivers, start, end,
  width, color, clearance
}) {
  const geometry = useMemo(
    () => makeRoad(
      terrain, rivers, start, end, width, clearance
    ),
    [terrain, rivers, start, end, width, clearance]
  )

  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <mesh geometry={geometry} renderOrder={4}>
      <meshStandardMaterial
        color={color}
        roughness={0.98}
        side={THREE.DoubleSide}
        polygonOffset
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
      />
    </mesh>
  )
}

// Configuration cohérente avec le plan des 32 maisons.
const STREET_ROWS = [55.4, 58.2, 61.0]
const MAIN_COL = 40.25

const ROADS = [
  // Une route principale suivant l'axe du village.
  {
    start: [MAIN_COL, 52.5],
    end: [MAIN_COL, 64],
    width: 8,
    color: '#666560'
  },

  // Trois rues secondaires entre les rangées de maisons.
  ...STREET_ROWS.map(row => ({
    start: [26, row],
    end: [54.5, row],
    width: 5,
    color: '#777168'
  }))
]

// Accès individuels depuis les façades jusqu'aux rues.
const PATHS = BUILDINGS.map(building => {
  const closestRow = STREET_ROWS.reduce(
    (best, row) =>
      Math.abs(row - building.row) <
      Math.abs(best - building.row)
        ? row : best
  )

  const sign = Math.sign(closestRow - building.row)

  const offset = (
    building.depth / 2 + 3
  ) / CELL

  return {
    start: [
      building.col,
      building.row + sign*offset
    ],
    end: [
      building.col,
      closestRow
    ],
    width: 2.5,
    color: '#a49b87'
  }
})

export default function VillageRoadNetwork({
  terrain, rivers, waterWidth = 12
}) {
  // Illustrative buffer around the visible river.
  const clearance = Math.max(
    15,
    waterWidth / 2 + 8
  )

  const roads = useMemo(() => (
    [...ROADS, ...PATHS].map(road => ({
      ...road,
      start: [
        sceneX(terrain, road.start[0]),
        sceneZ(terrain, road.start[1])
      ],
      end: [
        sceneX(terrain, road.end[0]),
        sceneZ(terrain, road.end[1])
      ]
    }))
  ), [terrain])

  if (!terrain || !rivers) return null

  return (
    <group>
      {roads.map((road, index) => (
        <Road
          key={index}
          terrain={terrain}
          rivers={rivers}
          start={road.start}
          end={road.end}
          width={road.width}
          color={road.color}
          clearance={clearance}
        />
      ))}
    </group>
  )
}
