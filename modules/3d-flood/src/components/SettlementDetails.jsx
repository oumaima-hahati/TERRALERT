import { useMemo, useEffect } from 'react'
import * as THREE from 'three'

const BASE_X = 463065 - 463530
const BASE_Z = 553170 - 552915

// Illustrative village layout: NOT mapped roads.
const ROADS = [
  {
    start: [BASE_X - 100, BASE_Z + 7],
    end: [BASE_X + 105, BASE_Z + 7],
    width: 11
  },
  {
    start: [BASE_X + 3, BASE_Z - 90],
    end: [BASE_X + 3, BASE_Z + 95],
    width: 9
  }
]

function heightAt(terrain, x, z) {
  const {
    width, height, elevations,
    pixelSizeX, pixelSizeY, minElevation
  } = terrain

  const col = THREE.MathUtils.clamp(
    x / pixelSizeX + (width - 1) / 2,
    0, width - 1
  )
  const row = THREE.MathUtils.clamp(
    z / pixelSizeY + (height - 1) / 2,
    0, height - 1
  )

  const c0 = Math.floor(col)
  const r0 = Math.floor(row)
  const c1 = Math.min(c0 + 1, width - 1)
  const r1 = Math.min(r0 + 1, height - 1)

  const tx = col - c0
  const tz = row - r0

  const h00 = elevations[r0][c0]
  const h10 = elevations[r0][c1]
  const h01 = elevations[r1][c0]
  const h11 = elevations[r1][c1]

  return (
    h00 * (1 - tx) * (1 - tz) +
    h10 * tx * (1 - tz) +
    h01 * (1 - tx) * tz +
    h11 * tx * tz -
    minElevation
  )
}

// Creates a terrain-following ribbon.
// The slight lift prevents the road from disappearing
// underneath the terrain mesh.
function makeRibbon(terrain, start, end, width, lift = 2.5) {
  const vertices = []
  const indices = []

  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const length = Math.hypot(dx, dz)

  if (length < 0.001) return new THREE.BufferGeometry()

  const nx = -dz / length
  const nz = dx / length
  const steps = Math.max(2, Math.ceil(length / 2))

  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const x = start[0] + dx * t
    const z = start[1] + dz * t

    for (const side of [-1, 1]) {
      const px = x + nx * side * width / 2
      const pz = z + nz * side * width / 2
      const y = heightAt(terrain, px, pz) + lift
      vertices.push(px, y, pz)
    }

    if (i < steps) {
      const k = i * 2
      indices.push(
        k, k + 2, k + 1,
        k + 1, k + 2, k + 3
      )
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(vertices, 3)
  )
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function Ribbon({ terrain, start, end, width, lift, color }) {
  const geometry = useMemo(
    () => makeRibbon(terrain, start, end, width, lift),
    [terrain, start, end, width, lift]
  )

  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <mesh geometry={geometry} renderOrder={4}>
      <meshStandardMaterial
        color={color}
        roughness={0.96}
        side={THREE.DoubleSide}
        polygonOffset
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
      />
    </mesh>
  )
}

function Road({ terrain, start, end, width }) {
  const markings = useMemo(() => {
    const dx = end[0] - start[0]
    const dz = end[1] - start[1]
    const length = Math.hypot(dx, dz)
    const pieces = []

    for (let distance = 8; distance + 5 < length; distance += 17) {
      const a = distance / length
      const b = (distance + 5) / length

      pieces.push({
        start: [start[0] + dx * a, start[1] + dz * a],
        end: [start[0] + dx * b, start[1] + dz * b]
      })
    }

    return pieces
  }, [start, end])

  return (
    <group>
      <Ribbon
        terrain={terrain}
        start={start}
        end={end}
        width={width + 3}
        lift={2.1}
        color="#c2b59b"
      />
      <Ribbon
        terrain={terrain}
        start={start}
        end={end}
        width={width}
        lift={2.9}
        color="#535b5b"
      />
      {markings.map((mark, index) => (
        <Ribbon
          key={index}
          terrain={terrain}
          start={mark.start}
          end={mark.end}
          width={0.75}
          lift={3.4}
          color="#eee3bd"
        />
      ))}
    </group>
  )
}

const TREES = [
  [-110, -42], [-99, 53], [-70, 66],
  [-45, -65], [42, 65], [78, 53],
  [112, -45], [105, 46], [-90, 5],
  [95, 8], [69, -67], [-16, 77]
]

function VillageTree({ x, y, z, size, index }) {
  return (
    <group position={[x, y, z]}>
      <mesh position={[0, size * 0.32, 0]}>
        <cylinderGeometry
          args={[0.85, 1.25, size * 0.64, 7]}
        />
        <meshStandardMaterial color="#66503b" />
      </mesh>
      <mesh position={[0, size * 0.75, 0]}>
        <dodecahedronGeometry args={[size * 0.34, 1]} />
        <meshStandardMaterial
          color={index % 2 ? '#387445' : '#4e8951'}
          roughness={0.95}
          flatShading
        />
      </mesh>
      <mesh
        position={[
          -size * 0.18,
          size * 0.65,
          size * 0.12
        ]}
      >
        <dodecahedronGeometry args={[size * 0.22, 1]} />
        <meshStandardMaterial
          color="#538e55"
          roughness={0.95}
          flatShading
        />
      </mesh>
    </group>
  )
}

export default function SettlementDetails({ terrain }) {
  const trees = useMemo(() => {
    if (!terrain) return []

    return TREES.map(([dx, dz], index) => {
      const x = BASE_X + dx
      const z = BASE_Z + dz

      return {
        x,
        z,
        y: heightAt(terrain, x, z),
        size: 13 + (index % 4) * 2,
        index
      }
    })
  }, [terrain])

  if (!terrain) return null

  return (
    <group>

      {trees.map(tree => (
        <VillageTree
          key={tree.index}
          {...tree}
        />
      ))}
    </group>
  )
}
