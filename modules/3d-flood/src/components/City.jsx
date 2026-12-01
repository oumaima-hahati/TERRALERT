import { getBuildingFloodReport } from './BuildingExposure'
import { BUILDINGS } from '../data/buildings'

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function sampleGround(terrain, row, col) {
  if (!terrain || !terrain.elevations) return 0

  const r = clamp(Math.round(row), 0, terrain.height - 1)
  const c = clamp(Math.round(col), 0, terrain.width - 1)

  return terrain.elevations[r][c] - terrain.minElevation
}

function gridToScene(terrain, row, col) {
  const cell = terrain.cellSize || 30
  const x = col * cell - ((terrain.width - 1) * cell) / 2
  const z = row * cell - ((terrain.height - 1) * cell) / 2
  return [x, z]
}

function Building({ terrain, building, index, status }) {
  const ground = sampleGround(terrain, building.row, building.col)
  const [x, z] = gridToScene(terrain, building.row, building.col)

  const wallColor =
    ['#e6dccf', '#d9c8b4', '#cfc2b0', '#e4d2c0'][index % 4]
  // roof-flood-status-v1
  // Colors represent the illustrative flood-overlay status.
  const roofColor =
    status === 'affected'
      ? '#e53935'
      : status === 'approaching'
        ? '#ffad32'
        : '#30c86f'

  return (
    <group position={[x, ground, z]}>
      {/* Foundation */}
      <mesh position={[0, 1, 0]} castShadow receiveShadow>
        <boxGeometry args={[building.width + 2, 2, building.depth + 2]} />
        <meshStandardMaterial color="#b8b0a6" />
      </mesh>

      {/* Main building */}
      <mesh
        position={[0, building.height / 2 + 2, 0]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[building.width, building.height, building.depth]} />
        <meshStandardMaterial color={wallColor} />
      </mesh>

      {/* Roof */}
      <mesh
        position={[0, building.height + building.roofHeight / 2 + 2, 0]}
        castShadow
        receiveShadow
      >
        <boxGeometry
          args={[
            building.width + 1.2,
            building.roofHeight,
            building.depth + 1.2
          ]}
        />
        <meshStandardMaterial color={roofColor} />
      </mesh>

      {/* Door */}
      <mesh
        position={[0, 4.2, building.depth / 2 + 0.1]}
        castShadow
      >
        <boxGeometry args={[2.2, 5.5, 0.35]} />
        <meshStandardMaterial color="#5c3b2e" />
      </mesh>

      {/* Small window left */}
      <mesh
        position={[-building.width * 0.22, building.height * 0.58, building.depth / 2 + 0.11]}
      >
        <boxGeometry args={[2.2, 1.8, 0.2]} />
        <meshStandardMaterial color="#9fd3f5" emissive="#25475c" emissiveIntensity={0.15} />
      </mesh>

      {/* Small window right */}
      <mesh
        position={[building.width * 0.22, building.height * 0.58, building.depth / 2 + 0.11]}
      >
        <boxGeometry args={[2.2, 1.8, 0.2]} />
        <meshStandardMaterial color="#9fd3f5" emissive="#25475c" emissiveIntensity={0.15} />
      </mesh>
    </group>
  )
}

export default function City({ terrain, rivers, rise = 0 }) {
  if (!terrain) return null

  const report = rivers
    ? getBuildingFloodReport(terrain, rivers, rise)
    : null

  const statusById = new Map(
    report
      ? report.buildings.map(b => [b.id, b.status])
      : []
  )

  return (
    <group>
      {BUILDINGS.map((building, index) => (
        <Building
          key={building.id}
          terrain={terrain}
          building={building}
          index={index}
          status={statusById.get(building.id) || 'dry'}
        />
      ))}
    </group>
  )
}
