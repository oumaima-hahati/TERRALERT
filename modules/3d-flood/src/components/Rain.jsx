import { useMemo, useRef, useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

const COUNT = 3000

export default function Rain({ intensity = 0 }) {
  const group = useRef()

  const data = useMemo(() => {
    const positions = new Float32Array(COUNT * 6)
    const speeds = new Float32Array(COUNT)

    for (let i = 0; i < COUNT; i++) {
      const x = (Math.random() - 0.5) * 1500
      const y = (Math.random() - 0.5) * 900
      const z = -150 - Math.random() * 1100

      const k = i * 6

      positions[k] = x
      positions[k + 1] = y
      positions[k + 2] = z

      positions[k + 3] = x - 5
      positions[k + 4] = y + 45
      positions[k + 5] = z

      speeds[i] = 300 + Math.random() * 250
    }

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(positions, 3)
    )

    const material = new THREE.LineBasicMaterial({
      color: '#c9eaff',
      transparent: true,
      opacity: 0.85,
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    })

    return { geometry, material, positions, speeds }
  }, [])

  useFrame(({ camera }, delta) => {
    if (group.current) {
      group.current.position.copy(camera.position)
      group.current.quaternion.copy(camera.quaternion)
    }

    const count = Math.floor(
      COUNT * THREE.MathUtils.clamp(
        intensity / 100, 0, 1
      )
    )

    data.geometry.setDrawRange(0, count * 2)

    const dt = Math.min(delta, 0.05)

    for (let i = 0; i < count; i++) {
      const k = i * 6

      let y = data.positions[k + 1]
      y -= data.speeds[i] * dt

      if (y < -450) {
        y = 450 + Math.random() * 120
      }

      data.positions[k + 1] = y
      data.positions[k + 4] = y + 45
    }

    if (count > 0) {
      data.geometry.attributes.position.needsUpdate = true
    }
  })

  useEffect(() => {
    return () => {
      data.geometry.dispose()
      data.material.dispose()
    }
  }, [data])

  return (
    <group ref={group} visible={intensity > 0}>
      <lineSegments
        geometry={data.geometry}
        material={data.material}
        frustumCulled={false}
        renderOrder={100}
      />
    </group>
  )
}
