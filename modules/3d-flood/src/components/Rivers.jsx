import { useMemo, useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

const vertexShader = `
  attribute vec2 waterUv;
  varying vec2 vWaterUv;

  void main() {
    vWaterUv = waterUv;

    gl_Position =
      projectionMatrix *
      modelViewMatrix *
      vec4(position, 1.0);
  }
`

const fragmentShader = `
  uniform float uTime;
  uniform float uRise;

  varying vec2 vWaterUv;

  void main() {
    vec2 uv = vWaterUv;

    float flow = sin(
      uv.y * 0.025 - uTime * 1.4
    );

    float ripple = sin(
      uv.y * 0.075 - uTime * 2.1
      + uv.x * 9.0
    );

    float crossWave = sin(
      uv.y * 0.045 + uTime * 1.0
      - uv.x * 12.0
    );

    float animation =
      flow * 0.09 +
      ripple * 0.045 +
      crossWave * 0.035;

    // Gradual transition between bank and center.
    float bankBlend =
      smoothstep(0.0, 0.22, uv.x) *
      (1.0 - smoothstep(0.78, 1.0, uv.x));

    vec3 deepWater = vec3(
      0.035, 0.28, 0.39
    );

    vec3 shallowWater = vec3(
      0.14, 0.48, 0.54
    );

    vec3 base = mix(
      shallowWater,
      deepWater,
      bankBlend * 0.70
    );

    // Moving highlights.
    vec3 color = base + animation;

    // Subtle bright reflections.
    float shimmer = pow(
      max(0.0, ripple * 0.5 + 0.5),
      8.0
    ) * 0.12;

    color += vec3(shimmer);

    // Soften the banks rather than cutting off
    // the river with a hard blue boundary.
    float bankAlpha = mix(
      0.58,
      0.98,
      bankBlend
    );

    // During flooding, reduce the contrast
    // between the river and overflow surface.
    float flooding = clamp(
      uRise / 30.0,
      0.0,
      1.0
    );

    float alpha = bankAlpha *
      mix(1.0, 0.70, flooding);

    gl_FragColor = vec4(
      clamp(color, 0.0, 1.0),
      alpha
    );
  }
`

function createSmoothRiver(path, width) {
  if (!Array.isArray(path) || path.length < 2) {
    return null
  }

  const points = path
    .filter(p =>
      Array.isArray(p) &&
      p.length >= 3 &&
      p.every(Number.isFinite)
    )
    .map(p => new THREE.Vector3(
      p[0],
      p[1] - 2.5,
      p[2]
    ))

  // Remove repeated consecutive coordinates.
  const unique = []

  for (const p of points) {
    if (
      unique.length === 0 ||
      p.distanceToSquared(unique[unique.length - 1]) > 0.0001
    ) {
      unique.push(p)
    }
  }

  if (unique.length < 2) return null

  // Centripetal Catmull-Rom follows the existing GIS
  // centerline while rounding angular corners.
  const curve = new THREE.CatmullRomCurve3(
    unique,
    false,
    'centripetal'
  )

  const samples = Math.min(
    1200,
    Math.max(40, (unique.length - 1) * 5)
  )

  const centerline = curve.getPoints(samples)

  const vertices = []
  const uvs = []
  const indices = []

  let cumulativeDistance = 0

  for (let i = 0; i < centerline.length; i++) {
    const current = centerline[i]

    const previous =
      centerline[Math.max(0, i - 1)]

    const next =
      centerline[Math.min(centerline.length - 1, i + 1)]

    const tangent = next.clone().sub(previous)
    tangent.y = 0

    if (tangent.lengthSq() < 0.000001) {
      tangent.set(1, 0, 0)
    }

    tangent.normalize()

    const normal = new THREE.Vector3(
      -tangent.z,
      0,
      tangent.x
    )

    const left = current.clone().addScaledVector(
      normal,
      width / 2
    )

    const right = current.clone().addScaledVector(
      normal,
      -width / 2
    )

    vertices.push(
      left.x, left.y, left.z,
      right.x, right.y, right.z
    )

    if (i > 0) {
      // Use horizontal distance for flowing-water
      // animation along the river centerline.
      cumulativeDistance += Math.hypot(
        current.x - previous.x,
        current.z - previous.z
      )
    }

    uvs.push(
      0, cumulativeDistance,
      1, cumulativeDistance
    )

    if (i < centerline.length - 1) {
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

  geometry.setAttribute(
    'waterUv',
    new THREE.Float32BufferAttribute(uvs, 2)
  )

  geometry.setIndex(indices)
  geometry.computeVertexNormals()

  return geometry
}

function RiverSurface({ path, width, rise }) {
  const geometry = useMemo(
    () => createSmoothRiver(path, width),
    [path, width]
  )

  const material = useMemo(
    () => new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uRise: { value: 0 }
      },
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false
    }),
    []
  )

  useFrame(({ clock }) => {
    material.uniforms.uTime.value = clock.elapsedTime
    material.uniforms.uRise.value = rise
  })

  useEffect(() => {
    return () => geometry?.dispose()
  }, [geometry])

  useEffect(() => {
    return () => material.dispose()
  }, [material])

  if (!geometry) return null

  return (
    <mesh
      geometry={geometry}
      material={material}
      renderOrder={2}
    />
  )
}

export default function Rivers({ data, width = 20, rise = 0 }) {
  if (!data?.paths) return null

  return (
    <group>
      {data.paths.map((path, index) => (
        <RiverSurface
          key={index}
          path={path}
          width={width}
          rise={rise}
        />
      ))}
    </group>
  )
}
