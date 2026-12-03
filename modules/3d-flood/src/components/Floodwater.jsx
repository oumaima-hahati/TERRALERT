import { useMemo, useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { getFloodSnapshot } from './FloodLogic'

const vertexShader = `
  attribute float wetness;

  varying float vWetness;
  varying vec2 vLocation;

  void main() {
    vWetness = wetness;
    vLocation = position.xz;

    gl_Position =
      projectionMatrix *
      modelViewMatrix *
      vec4(position, 1.0);
  }
`

const fragmentShader = `
  uniform float uTime;

  varying float vWetness;
  varying vec2 vLocation;

  void main() {
    float wave1 = sin(
      vLocation.x * 0.035 +
      vLocation.y * 0.018 -
      uTime * 1.3
    );

    float wave2 = sin(
      vLocation.x * 0.075 -
      vLocation.y * 0.040 +
      uTime * 1.8
    );

    float ripple = wave1 * 0.5 + wave2 * 0.5;

    float shimmer = pow(
      max(0.0, ripple),
      3.0
    ) * 0.13;

    vec3 darkWater = vec3(
      0.035, 0.29, 0.43
    );

    vec3 lightWater = vec3(
      0.11, 0.52, 0.66
    );

    float colorMix = clamp(
      0.55 + ripple * 0.12 + shimmer,
      0.0,
      1.0
    );

    vec3 waterColor = mix(
      darkWater,
      lightWater,
      colorMix
    );

    float alpha = clamp(
      vWetness * 0.76,
      0.0,
      0.76
    );

    gl_FragColor = vec4(
      waterColor,
      alpha
    );
  }
`

export default function Floodwater({terrain,rivers,rise,velocity=1}) {
  const snapshot=useMemo(
    ()=>getFloodSnapshot(terrain,rivers,rise),
    [terrain,rivers,rise]
  )

  const geometry=useMemo(()=>{
    const {width,height,positionsXZ,wetness,surface}=snapshot
    const positions=new Float32Array(width*height*3)
    const indices=[]

    for (let k=0; k<width*height; k++) {
      positions[k*3]=positionsXZ[k*2]
      positions[k*3+1]=surface[k]
      positions[k*3+2]=positionsXZ[k*2+1]
    }

    for (let r=0; r<height-1; r++) {
      for (let c=0; c<width-1; c++) {
        const a=r*width+c,b=a+1,d=a+width,e=d+1
        indices.push(a,d,b,b,d,e)
      }
    }

    const g=new THREE.BufferGeometry()
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(positions,3)
    )
    g.setAttribute(
      'wetness',
      new THREE.BufferAttribute(wetness,1)
    )
    g.setIndex(indices)
    g.computeVertexNormals()
    return g
  },[snapshot])

  const material=useMemo(()=>new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms:{uTime:{value:0}},
    transparent:true,
    depthWrite:false,
    side:THREE.DoubleSide
  }),[])

  useFrame((_, delta)=>{
    const speed = THREE.MathUtils.clamp(
      velocity / 1.5, 0, 4
    )
    material.uniforms.uTime.value += delta * speed
  })

  useEffect(()=>()=>geometry.dispose(),[geometry])
  useEffect(()=>()=>material.dispose(),[material])

  if (rise<=0.05) return null

  return (
    <mesh
      geometry={geometry}
      material={material}
      renderOrder={3}
    />
  )
}
