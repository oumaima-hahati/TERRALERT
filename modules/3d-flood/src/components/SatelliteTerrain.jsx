import { useEffect, useMemo, useState } from 'react'
import * as THREE from 'three'

// Satellite image is geographically aligned with
// the existing DEM grid, 100 x 100 cells.
//
// This component changes appearance only.
// It does not modify the original DEM elevations.

export default function SatelliteTerrain({ terrain }) {
  const [texture, setTexture] = useState(null)

  useEffect(() => {
    const loader = new THREE.TextureLoader()
    let active = true
    let loadedTexture = null

    loader.load(
      '/simulation/data/satellite_texture_10m.png',
      (map) => {
        loadedTexture = map

        map.colorSpace = THREE.SRGBColorSpace
        map.magFilter = THREE.LinearFilter
        map.minFilter = THREE.LinearMipmapLinearFilter
        map.anisotropy = 8

        if (active) {
          setTexture(map)
        } else {
          map.dispose()
        }
      },
      undefined,
      (error) => {
        console.error(
          'Could not load satellite texture:',
          error
        )
      }
    )

    return () => {
      active = false
      loadedTexture?.dispose()
    }
  }, [])

  const geometry = useMemo(() => {
    const {
      width,
      height,
      elevations,
      pixelSizeX,
      pixelSizeY,
      minElevation
    } = terrain

    const vertices = []
    const uvs = []
    const indices = []

    const dx = Math.abs(pixelSizeX)
    const dz = Math.abs(pixelSizeY)

    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const x = (col - (width - 1) / 2) * dx
        const z = (row - (height - 1) / 2) * dz

        // Match the original DEM geometry.
        const elevation = elevations[row][col]

        const y =
          (Number.isFinite(elevation)
            ? elevation
            : minElevation) - minElevation + 0.45

        vertices.push(x, y, z)

        // Top row of the north-up image maps to
        // the first DEM row.
        // DEM vertices are pixel centers, not raster edges.
        // Map each vertex to the corresponding image-pixel center.
        uvs.push(
          (col + 0.5) / width,
          1 - (row + 0.5) / height
        )

        if (row < height - 1 && col < width - 1) {
          const a = row * width + col
          const b = a + 1
          const c = a + width
          const d = c + 1

          indices.push(a, c, b)
          indices.push(b, c, d)
        }
      }
    }

    const mesh = new THREE.BufferGeometry()

    mesh.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(vertices, 3)
    )

    mesh.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(uvs, 2)
    )

    mesh.setIndex(indices)
    mesh.computeVertexNormals()

    return mesh
  }, [terrain])

  useEffect(() => {
    return () => geometry.dispose()
  }, [geometry])

  if (!texture) return null

  return (
    <mesh geometry={geometry} renderOrder={1}>
      <meshBasicMaterial
        map={texture}
        side={THREE.DoubleSide}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
      />
    </mesh>
  )
}
