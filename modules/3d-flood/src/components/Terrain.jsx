
import { useMemo } from 'react'
import * as THREE from 'three'

// Provisional palette: verify original classification legend.
const PALETTE = {
  10: '#315d3d',
  20: '#718452',
  30: '#a0a878',
  40: '#b2a078',
}

export default function Terrain({ data, landcover }) {
  const geometry = useMemo(() => {
    const { width, height, elevations, pixelSizeX, pixelSizeY } = data

    if (
      landcover.width !== width ||
      landcover.height !== height
    ) {
      throw new Error('Terrain and land-cover dimensions differ')
    }

    const positions = []
    const colors = []
    const indices = []

    const min = data.minElevation
    const max = data.maxElevation
    const verticalExaggeration = 1

    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const elevation = elevations[row][col]
        const code = landcover.classes[row][col]

        const x = (col - (width - 1) / 2) * pixelSizeX
        const y = (elevation - min) * verticalExaggeration
        const z = (row - (height - 1) / 2) * pixelSizeY

        positions.push(x, y, z)

        const color = new THREE.Color(
          PALETTE[code] || '#8d9185'
        )

        // Subtle deterministic variation to avoid flat,
        // completely uniform categorical colors.
        const variation =
          Math.sin(col * 12.9898 + row * 78.233) *
          Math.cos(row * 4.123 + col * 8.541)

        const shade = 1 + variation * 0.075
        color.multiplyScalar(shade)

        // Gentle elevation-related shading.
        const elevationFactor =
          (elevation - min) / Math.max(1, max - min)

        color.lerp(
          new THREE.Color('#aea397'),
          elevationFactor * 0.12
        )

        colors.push(color.r, color.g, color.b)
      }
    }

    for (let row = 0; row < height - 1; row++) {
      for (let col = 0; col < width - 1; col++) {
        const a = row * width + col
        const b = a + 1
        const c = a + width
        const d = c + 1

        indices.push(a, c, b)
        indices.push(b, c, d)
      }
    }

    const mesh = new THREE.BufferGeometry()

    mesh.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3)
    )

    mesh.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(colors, 3)
    )

    mesh.setIndex(indices)
    mesh.computeVertexNormals()

    return mesh
  }, [data, landcover])

  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial onBeforeCompile={addTerrainSurfaceDetail}
        vertexColors
        side={THREE.DoubleSide}
        roughness={0.95}
        metalness={0}
      />
    </mesh>
  )
}



// Subtle procedural terrain texture.
// Visualization only; does not alter GIS classifications.
function addTerrainSurfaceDetail(shader) {
  shader.vertexShader = shader.vertexShader.replace(
    '#include <common>',
    `#include <common>
    varying vec3 vTerrainDetailPosition;`
  )

  shader.vertexShader = shader.vertexShader.replace(
    '#include <begin_vertex>',
    `#include <begin_vertex>
    vTerrainDetailPosition = position;`
  )

  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <common>',
    `#include <common>
    varying vec3 vTerrainDetailPosition;

    float terrainHash(vec2 p) {
      return fract(
        sin(dot(p, vec2(127.1, 311.7))) * 43758.5453
      );
    }

    float terrainNoise(vec2 p) {
      vec2 cell = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);

      float a = terrainHash(cell);
      float b = terrainHash(cell + vec2(1.0, 0.0));
      float c = terrainHash(cell + vec2(0.0, 1.0));
      float d = terrainHash(cell + vec2(1.0, 1.0));

      return mix(
        mix(a, b, f.x),
        mix(c, d, f.x),
        f.y
      );
    }`
  )

  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <color_fragment>',
    `#include <color_fragment>

    vec2 terrainUV = vTerrainDetailPosition.xz;

    float broad = terrainNoise(terrainUV * 0.018);
    float medium = terrainNoise(terrainUV * 0.085);
    float fine = terrainNoise(terrainUV * 0.32);

    float detail =
      broad * 0.45 +
      medium * 0.35 +
      fine * 0.20;

    float variation = 0.86 + detail * 0.26;

    diffuseColor.rgb *= variation;`
  )
}
