import { calculateConnectedScenario } from './components/Hydraulics'
import HydraulicPanel from './components/HydraulicPanel'
import VillageRoadNetwork from './components/VillageRoadNetwork'
import PopulationDensity from './components/PopulationDensity'
import BuildingExposure, { getBuildingFloodReport } from './components/BuildingExposure'
import SatelliteTerrain from './components/SatelliteTerrain'
import LandscapeDetails from './components/LandscapeDetails'

import Rain from './components/Rain'
import { useEffect, useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'

import Terrain from './components/Terrain'
import Rivers from './components/Rivers'
import City from './components/City'
import SettlementDetails from './components/SettlementDetails'

import Floodwater from './components/Floodwater'

import './App.css'

function App() {
  // GIS data
  const [terrain, setTerrain] = useState(null)
  const [rivers, setRivers] = useState(null)
  const [landcover, setLandcover] = useState(null)
  const [error, setError] = useState(null)

  // Interactive rainfall control
  const [rainfall, setRainfall] = useState(30)
  const [duration, setDuration] = useState(3)
  const [infiltration, setInfiltration] = useState(35)
  const [displayRise, setDisplayRise] = useState(0)
  const currentRise = useRef(0)


  const [hydraulicParams, setHydraulicParams] = useState({
    catchmentArea: 1,
    width: 12,
    slope: 0.005,
    roughness: 0.035
  })

  const hydraulic = calculateConnectedScenario({
    rainfall,
    duration,
    infiltration,
    ...hydraulicParams
  })

  const runoff = hydraulic.effectiveRainfall
  const riverWidth = hydraulicParams.width
  const targetRise = hydraulic.depth

  // Smoothly animate the visual water level.
  useEffect(() => {
    let frame

    const animate = () => {
      const current = currentRise.current
      const next = current + (targetRise - current) * 0.12

      if (Math.abs(targetRise - next) < 0.05) {
        currentRise.current = targetRise
        setDisplayRise(targetRise)
        return
      }

      currentRise.current = next
      setDisplayRise(next)
      frame = requestAnimationFrame(animate)
    }

    frame = requestAnimationFrame(animate)

    return () => cancelAnimationFrame(frame)
  }, [targetRise])

  // Load GIS datasets
  useEffect(() => {
    async function loadData() {
      try {
        const files = [
          '/simulation/data/terrain.json',
          '/simulation/data/rivers.json',
          '/simulation/data/landcover.json'
        ]

        const results = await Promise.all(
          files.map(async (file) => {
            const response = await fetch(file)

            if (!response.ok) {
              throw new Error(`${file}: HTTP ${response.status}`)
            }

            return response.json()
          })
        )

        const [terrainData, riverData, landcoverData] = results

        setTerrain(terrainData)
        setRivers(riverData)
        setLandcover(landcoverData)
      } catch (err) {
        setError(err.message)
      }
    }

    loadData()
  }, [])

  return (
    <div className="app">

      {/* INFORMATION AND CONTROLS */}
      <div className="info-panel">


        <h1>Rainfall scenario</h1>
        <p>Adjust the conditions to explore flooding.</p>

        <details className="terrain-information">
          <summary>About this terrain</summary>
          <p>Dar Chaoui · Real GIS terrain</p>
          <p>EPSG:26191 · MERIT Hydro F6</p>
          {terrain && (
            <p>
              Elevation: {terrain.minElevation}–
              {terrain.maxElevation} m
              <br />
              Grid: {terrain.width} × {terrain.height}
            </p>
          )}
          <p>Land cover: provisional classification</p>
        </details>

        {/* INTERACTIVE FLOOD CONTROLS */}
        <div className="flood-controls">
          <h3>Weather inputs</h3>

          <label htmlFor="rainfall">
            Rainfall intensity <strong>{rainfall} mm/h</strong>
          </label>
          <input
            id="rainfall"
            type="range"
            min="0"
            max="100"
            step="5"
            value={rainfall}
            onChange={(e) => setRainfall(Number(e.target.value))}
          />

          <label htmlFor="duration">
            Rainfall duration <strong>{duration} h</strong>
          </label>
          <input
            id="duration"
            type="range"
            min="1"
            max="12"
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
          />

          <label htmlFor="infiltration">
            Infiltration <strong>{infiltration}%</strong>
          </label>
          <input
            id="infiltration"
            type="range"
            min="0"
            max="90"
            step="5"
            value={infiltration}
            onChange={(e) => setInfiltration(Number(e.target.value))}
          />



          <div className="flood-readout">
            <div>Effective rainfall : {runoff.toFixed(1)} mm</div>
            <div>Illustrative water rise : {displayRise.toFixed(2)} m</div>
            <div>River width : {riverWidth.toFixed(0)} m</div>
            <strong>
              {displayRise < 2
                ? 'Low-intensity scenario'
                : displayRise < 12
                  ? 'Rising water'
                  : 'Simulated overflow'}
            </strong>
          </div>

          <button
            className="reset-button"
            type="button"
            onClick={() => {
              setRainfall(0)
              setDuration(3)
              setInfiltration(35)

            }}
          >
            Reset rainfall scenario
          </button>
        </div>




                {/* Instructions de navigation */}
        <p className="hint">
          Left click: rotate
          <br />
          Scroll: zoom
          <br />
          Right click: pan
        </p>

        <p style={{ fontSize: '11px', color: '#aebdc5' }}>
          Visual demonstration only.
          Not a validated hydraulic forecast.
        </p>

      </div>


      <div className="simulation-left-secondary">
                <HydraulicPanel
          params={hydraulicParams}
          setParams={setHydraulicParams}
          result={hydraulic}
          rainfall={rainfall}
          duration={duration}
          infiltration={infiltration}
        />
      </div>

      <div className="simulation-right">
                <PopulationDensity
          approaching={
            terrain && rivers
              ? getBuildingFloodReport(terrain, rivers, displayRise).approaching
              : 0
          }
          dry={
            terrain && rivers
              ? getBuildingFloodReport(terrain, rivers, displayRise).dry
              : 32
          }
          batimentsInondes={
            terrain && rivers
              ? getBuildingFloodReport(
                  terrain, rivers, displayRise
                ).affected
              : 0
          }
        />
      </div>

      {/* Error handling */}

      {error && (
        <div className="error">
          Error: {error}
        </div>
      )}

      {/* 3D SCENE */}
      {terrain && rivers && landcover ? (

        <Canvas
          camera={{
            position: [1800, 2200, 3300],
            fov: 55,
            near: 1,
            far: 50000
          }}
        >



          {/* Lighting */}
          <ambientLight intensity={1.3} />

          <directionalLight
            position={[2000, 6000, 3000]}
            intensity={2}
          />

          {/* Real DEM terrain */}
          <Terrain
            data={terrain}
            landcover={landcover}
          />
          <SatelliteTerrain terrain={terrain} />
          <LandscapeDetails terrain={terrain} />
          <Rain intensity={rainfall} />

          {/* Dynamic river */}
          <Rivers
            data={rivers}
            width={riverWidth}
          rise={displayRise} />

          {/* Illustrative city */}
          <City terrain={terrain} rivers={rivers} rise={displayRise} />
          <VillageRoadNetwork
            terrain={terrain}
            rivers={rivers}
            waterWidth={riverWidth}
          />


          <SettlementDetails terrain={terrain} />


          <Floodwater
            velocity={hydraulic.velocity}
            terrain={terrain}
            rivers={rivers}
            rise={displayRise}
          />

          {/* Camera controls */}
          <OrbitControls
            target={[0, 350, 0]}
            minDistance={300}
            maxDistance={25000}
            maxPolarAngle={Math.PI / 2.02}
          />

        </Canvas>

      ) : (
        !error && (
          <div className="loading">
            Loading TERRALERT terrain, rivers and land cover...
          </div>
        )
      )}

    </div>
  )
}

export default App
