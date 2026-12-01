import { BUILDINGS } from '../data/buildings'
import { getFloodSnapshot, sampleWetness } from './FloodLogic'

// Use the same coordinates as City.jsx.
function getPosition(terrain,b) {
  const cell=terrain.cellSize||30
  const x=b.col*cell-(terrain.width-1)*cell/2
  const z=b.row*cell-(terrain.height-1)*cell/2
  const row=Math.max(0,Math.min(
    terrain.height-1,Math.round(b.row)
  ))
  const col=Math.max(0,Math.min(
    terrain.width-1,Math.round(b.col)
  ))
  const ground=terrain.elevations[row][col]
    -terrain.minElevation
  return {x,z,ground}
}

export function getBuildingFloodReport(terrain,rivers,rise) {
  const snapshot=getFloodSnapshot(terrain,rivers,rise)
  const result=BUILDINGS.map(b=>{
    const {x,z,ground}=getPosition(terrain,b)
    const w=b.width/2,d=b.depth/2

    const samples=[
      [0,0],[-w,-d],[-w,d],[w,-d],[w,d],
      [-w,0],[w,0],[0,-d],[0,d]
    ]

    const maxWetness=Math.max(
      ...samples.map(([px,pz])=>
        sampleWetness(snapshot,x+px,z+pz)
      )
    )

    // A visible flood-overlay intersection.
    const affected=rise>0.05 && maxWetness>=0.10

    // Near the edge of the same rasterized overlay.
    let approaching=!affected && maxWetness>0.005

    if (!affected && !approaching && rise>0.05) {
      const step=30
      for (let dr=-2;dr<=2 && !approaching;dr++) {
        for (let dc=-2;dc<=2;dc++) {
          const distance=Math.hypot(dr,dc)*step
          if (distance>55) continue

          if (
            sampleWetness(
              snapshot,x+dc*step,z+dr*step
            )>=0.10
          ) {
            approaching=true
            break
          }
        }
      }
    }

    const status=affected
      ? 'affected'
      : approaching ? 'approaching' : 'dry'

    return {
      ...b,x,z,ground,status,maxWetness,
      markerY:ground+b.height+b.roofHeight+37
    }
  })

  return {
    buildings:result,
    affected:result.filter(b=>b.status==='affected').length,
    approaching:result.filter(b=>b.status==='approaching').length,
    dry:result.filter(b=>b.status==='dry').length
  }
}

export default function BuildingExposure({terrain,rivers,rise=0}) {
  if (!terrain||!rivers) return null

  const report=getBuildingFloodReport(terrain,rivers,rise)

  return (
    <group>
      {report.buildings.map(b=>{
        const color=b.status==='affected'
          ? '#e53935'
          : b.status==='approaching'
            ? '#ffae32'
            : '#35bd72'

        return (
          <group
            key={b.id}
            position={[b.x,b.markerY,b.z]}
          >
            <mesh>
              <sphereGeometry args={[5.5,14,10]}/>
              <meshBasicMaterial
                color={color}
                depthTest={false}
              />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}
