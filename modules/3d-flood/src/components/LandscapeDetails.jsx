import { useEffect, useMemo, useLayoutEffect, useRef, useState } from 'react'
import * as THREE from 'three'

function elevationAt(terrain, x, z) {
  const {
    width, height, elevations,
    pixelSizeX, pixelSizeY, minElevation
  } = terrain

  const c = THREE.MathUtils.clamp(
    x / Math.abs(pixelSizeX) + (width - 1) / 2,
    0, width - 1
  )

  const r = THREE.MathUtils.clamp(
    z / Math.abs(pixelSizeY) + (height - 1) / 2,
    0, height - 1
  )

  const c0 = Math.floor(c)
  const r0 = Math.floor(r)
  const c1 = Math.min(c0 + 1, width - 1)
  const r1 = Math.min(r0 + 1, height - 1)

  const tx = c - c0
  const tz = r - r0

  return (
    elevations[r0][c0] * (1-tx) * (1-tz) +
    elevations[r0][c1] * tx * (1-tz) +
    elevations[r1][c0] * (1-tx) * tz +
    elevations[r1][c1] * tx * tz
    - minElevation
  )
}

function InstancedPlants({ terrain, points, type }) {
  const foliage = useRef()
  const trunks = useRef()

  const plants = useMemo(() => (
    points.map(([x, z, size]) => ({
      x, z, size,
      y: elevationAt(terrain, x, z)
    }))
  ), [terrain, points])

  useLayoutEffect(() => {
    const dummy = new THREE.Object3D()
    const color = new THREE.Color()

    plants.forEach((p, i) => {
      const tree = type === 'tree'

      dummy.position.set(
        p.x,
        p.y + p.size * (tree ? 0.8 : 0.45),
        p.z
      )
      dummy.rotation.set(0, (i * 2.4) % 6.28, 0)
      dummy.scale.set(
        p.size * (tree ? 0.38 : 0.65),
        p.size * (tree ? 0.48 : 0.36),
        p.size * (tree ? 0.38 : 0.65)
      )

      dummy.updateMatrix()
      foliage.current.setMatrixAt(i, dummy.matrix)

      color.set(
        tree
          ? (i % 3 === 0 ? '#386944' : '#477b45')
          : (i % 2 === 0 ? '#73884b' : '#618045')
      )
      foliage.current.setColorAt(i, color)

      if (tree && trunks.current) {
        dummy.position.set(
          p.x, p.y + p.size * 0.35, p.z
        )
        dummy.rotation.set(0, 0, 0)
        dummy.scale.set(
          p.size * 0.09,
          p.size * 0.7,
          p.size * 0.09
        )
        dummy.updateMatrix()
        trunks.current.setMatrixAt(i, dummy.matrix)
      }
    })

    foliage.current.instanceMatrix.needsUpdate = true

    if (foliage.current.instanceColor) {
      foliage.current.instanceColor.needsUpdate = true
    }

    foliage.current.computeBoundingSphere()

    if (trunks.current) {
      trunks.current.instanceMatrix.needsUpdate = true
      trunks.current.computeBoundingSphere()
    }
  }, [plants, type])

  if (!plants.length) return null

  return (
    <group>
      {type === 'tree' && (
        <instancedMesh
          ref={trunks}
          args={[null, null, plants.length]}
        >
          <cylinderGeometry args={[1, 1, 1, 6]} />
          <meshStandardMaterial color="#66503b" />
        </instancedMesh>
      )}

      <instancedMesh
        ref={foliage}
        args={[null, null, plants.length]}
      >
        <dodecahedronGeometry args={[1, 1]} />
        <meshStandardMaterial
          color="#ffffff"
          roughness={0.95}
          flatShading
        />
      </instancedMesh>
    </group>
  )
}

export default function LandscapeDetails({ terrain }) {
  const [locations, setLocations] = useState(null)

  useEffect(() => {
    let active = true

    fetch('/simulation/data/landscape_positions.json')
      .then(response => {
        if (!response.ok) throw new Error('Vegetation data missing')
        return response.json()
      })
      .then(data => {
        if (active) setLocations(data)
      })
      .catch(console.error)

    return () => { active = false }
  }, [])

  if (!terrain || !locations) return null

  return (
    <group>
      <InstancedPlants
        terrain={terrain}
        points={locations.trees}
        type="tree"
      />
      <InstancedPlants
        terrain={terrain}
        points={locations.shrubs}
        type="shrub"
      />
    </group>
  )
}
