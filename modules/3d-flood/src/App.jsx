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
  const [capacity, setCapacity] = useState(70)
  const [displayRise, setDisplayRise] = useState(0)
  const currentRise = useRef(0)

  // Illustrative river width
  const riverWidth = 12 + rainfall * 0.6

  // Deliberately simplified visual scenario calculation.
  // Not a rainfall-runoff or hydraulic prediction.
  const runoff = rainfall * duration * (1 - infiltration / 100)
  const targetRise = Math.min(30, runoff / capacity * 10)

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
          '/data/terrain.json',
          '/data/rivers.json',
          '/data/landcover.json'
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

        <h1>TERRALERT</h1>
        <p>Visualisation 3D des inondations</p>

        <div className="status">
          Terrain SIG réel · EPSG:26191
        </div>

        {/* Terrain information */}
        {terrain && (
          <p>
            Altitude : {terrain.minElevation}–
            {terrain.maxElevation} m
            <br />
            Terrain : {terrain.width} × {terrain.height} cells
          </p>
        )}

        {/* River information */}
        {rivers && (
          <p>
            Tracés hydrographiques : {rivers.paths.length}
            <br />
            Source : MERIT Hydro-Vector F6
          </p>
        )}

        {/* Land-cover information */}
        {landcover && (
          <p>
            Occupation du sol : chargée
            <br />
            Couleurs : classification provisoire
          </p>
        )}

        {/* INTERACTIVE FLOOD CONTROLS */}
        <div className="flood-controls">
          <h3>Scénario d'inondation</h3>

          <label htmlFor="rainfall">
            Précipitations <strong>{rainfall} mm/h</strong>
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
            Durée des précipitations <strong>{duration} h</strong>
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

          <label htmlFor="capacity">
            Capacité relative du cours d'eau <strong>{capacity}</strong>
          </label>
          <input
            id="capacity"
            type="range"
            min="20"
            max="100"
            step="5"
            value={capacity}
            onChange={(e) => setCapacity(Number(e.target.value))}
          />

          <div className="flood-readout">
            <div>Ruissellement indicatif : {runoff.toFixed(1)} mm</div>
            <div>Hausse simulée du niveau d'eau : {displayRise.toFixed(1)} m</div>
            <div>Largeur du cours d'eau : {riverWidth.toFixed(0)} m</div>
            <strong>
              {displayRise < 2
                ? 'Scénario de faible intensité'
                : displayRise < 12
                  ? 'Montée des eaux'
                  : 'Débordement simulé'}
            </strong>
          </div>

          <button
            className="reset-button"
            type="button"
            onClick={() => {
              setRainfall(0)
              setDuration(3)
              setInfiltration(35)
              setCapacity(70)
            }}
          >
            Réinitialiser le scénario
          </button>
        </div>

        {/* shared-flood-exposure-v1 */}
        {terrain && rivers && (
          <div className="flood-readout">
            <strong>Exposition des 32 bâtiments</strong>
            <div>
              Rouge · Zone inondée :
              {' '}
              {getBuildingFloodReport(terrain,rivers,displayRise).affected}
            </div>
            <div>
              Orange · Proximité des eaux :
              {' '}
              {getBuildingFloodReport(terrain,rivers,displayRise).approaching}
            </div>
            <div>
              Vert · Hors zone inondée :
              {' '}
              {getBuildingFloodReport(terrain,rivers,displayRise).dry}
            </div>
            <small>Scénario illustratif, risque non validé.</small>
          </div>
        )}

        <PopulationDensity
          batimentsInondes={
            terrain && rivers
              ? getBuildingFloodReport(
                  terrain, rivers, displayRise
                ).affected
              : 0
          }
        />
        {/* Instructions de navigation */}
        <p className="hint">
          Clic gauche : rotation
          <br />
          Molette : zoom
          <br />
          Clic droit : déplacement
        </p>

        <p style={{ fontSize: '11px', color: '#aebdc5' }}>
          Visual demonstration only.
          Il ne s'agit pas d'une prévision hydraulique validée.
        </p>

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
            position: [3500, 4200, 6500],
            fov: 55,
            near: 1,
            far: 50000
          }}
        >

          <color
            attach="background"
            args={['#d9e4ea']}
          />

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
