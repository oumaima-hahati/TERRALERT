import * as THREE from 'three'

const cache = new WeakMap()

function smoothstep(a, b, x) {
  if (b <= a) return x >= b ? 1 : 0
  const t = THREE.MathUtils.clamp((x-a)/(b-a), 0, 1)
  return t*t*(3-2*t)
}

export function getFloodBase(terrain, rivers) {
  const previous = cache.get(terrain)
  if (previous?.rivers === rivers) return previous.base

  const { width, height, elevations, minElevation } = terrain
  const dx = Math.abs(terrain.pixelSizeX)
  const dz = Math.abs(terrain.pixelSizeY)

  const segments = []
  for (const path of rivers.paths || []) {
    for (let i=0; i<path.length-1; i++) {
      segments.push([path[i], path[i+1]])
    }
  }

  const size = width * height
  const ground = new Float32Array(size)
  const distance = new Float32Array(size)
  const riverHeight = new Float32Array(size)
  const positionsXZ = new Float32Array(size*2)

  for (let row=0; row<height; row++) {
    for (let col=0; col<width; col++) {
      const k = row*width+col
      const x = (col-(width-1)/2)*dx
      const z = (row-(height-1)/2)*dz

      positionsXZ[k*2] = x
      positionsXZ[k*2+1] = z
      ground[k] = elevations[row][col]-minElevation

      let nearest = Infinity
      let referenceHeight = ground[k]

      for (const [p,q] of segments) {
        const vx=q[0]-p[0], vz=q[2]-p[2]
        const length2=vx*vx+vz*vz

        const t=length2>0
          ? THREE.MathUtils.clamp(
              ((x-p[0])*vx+(z-p[2])*vz)/length2,0,1
            )
          : 0

        const px=p[0]+t*vx
        const pz=p[2]+t*vz
        const d2=(x-px)**2+(z-pz)**2

        if (d2<nearest) {
          nearest=d2
          // The original exported river has a +6 m
          // visual offset over the sampled DEM.
          referenceHeight =
            p[1]+t*(q[1]-p[1])-6
        }
      }

      distance[k] = Math.sqrt(nearest)
      riverHeight[k] = referenceHeight
    }
  }

  const base={
    width,height,dx,dz,ground,distance,
    riverHeight,positionsXZ,
    lastRise:null,lastSnapshot:null
  }

  cache.set(terrain,{rivers,base})
  return base
}

export function getFloodSnapshot(terrain,rivers,rise) {
  const base=getFloodBase(terrain,rivers)

  if (base.lastRise===rise && base.lastSnapshot) {
    return base.lastSnapshot
  }

  const count=base.width*base.height
  const wetness=new Float32Array(count)
  const surface=new Float32Array(count)
  const reach=40+rise*10

  for (let k=0; k<count; k++) {
    const waterLevel=base.riverHeight[k]+rise
    const depth=waterLevel-base.ground[k]

    const distanceFactor=1-smoothstep(
      Math.max(0,reach-60),reach,base.distance[k]
    )

    const depthFactor=smoothstep(0,3,depth)

    const alpha=rise<=0.05
      ? 0
      : distanceFactor*depthFactor

    wetness[k]=alpha
    surface[k]=alpha>0.001
      ? Math.max(base.ground[k]+1.5,waterLevel+0.5)
      : base.ground[k]+1.5
  }

  const snapshot={...base,wetness,surface,rise}
  base.lastRise=rise
  base.lastSnapshot=snapshot

  return snapshot
}

// Bilinear interpolation of the SAME wetness values
// used to render the floodwater surface.
export function sampleWetness(snapshot,x,z) {
  const {width,height,dx,dz,wetness}=snapshot

  const c=THREE.MathUtils.clamp(
    x/dx+(width-1)/2,0,width-1
  )
  const r=THREE.MathUtils.clamp(
    z/dz+(height-1)/2,0,height-1
  )

  const c0=Math.floor(c),r0=Math.floor(r)
  const c1=Math.min(c0+1,width-1)
  const r1=Math.min(r0+1,height-1)
  const tx=c-c0,tz=r-r0

  return (
    wetness[r0*width+c0]*(1-tx)*(1-tz)+
    wetness[r0*width+c1]*tx*(1-tz)+
    wetness[r1*width+c0]*(1-tx)*tz+
    wetness[r1*width+c1]*tx*tz
  )
}
