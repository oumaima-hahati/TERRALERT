import {translate} from './language'
import { calculateConnectedScenario } from './components/Hydraulics'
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
  const [language,setLanguage]=useState(()=>{try{return localStorage.getItem('terralert-language')==='fr'?'fr':'en'}catch{return 'en'}})
  const t=text=>translate(text,language)
  useEffect(()=>{
    const receive=event=>{
      if(event.origin!==window.location.origin||event.source!==window.parent||event.data?.type!=='terralert-theme')return
      if(['en','fr'].includes(event.data.language))setLanguage(event.data.language)
    }
    window.addEventListener('message',receive)
    return ()=>window.removeEventListener('message',receive)
  },[])
  useEffect(()=>{document.documentElement.lang=language},[language])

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


  const hydraulicParams = {
    catchmentArea: 1,
    // Illustrative capacity-to-width mapping.
    width: 12 * capacity / 70,
    slope: 0.005,
    roughness: 0.035
  }

  const hydraulic = calculateConnectedScenario({
    rainfall,
    duration,
    infiltration,
    ...hydraulicParams
  })

  const runoff = hydraulic.effectiveRainfall
  const riverWidth = hydraulicParams.width
  // Illustrative floodplain visualization, not Manning depth.
  const targetRise = Math.min(30, runoff / capacity * 10)
  const visualRiverWidth = 12 + rainfall * 0.6
  useEffect(()=>{
    const timer=setTimeout(()=>window.parent.postMessage({type:'terralert-simulation-context',values:{rainfall,duration,infiltration,capacity,runoff,depth:hydraulic.depth,rise:displayRise,discharge:hydraulic.discharge}},window.location.origin),100)
    return ()=>clearTimeout(timer)
  },[rainfall,duration,infiltration,capacity,runoff,hydraulic.depth,displayRise,hydraulic.discharge])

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


        <h1>{t("Explore a rainfall scenario")} </h1>
        <p>{t("Adjust the conditions to explore flooding.")} </p>

        <details className="terrain-information">
          <summary>{t("About this terrain")} </summary>
          <p>{t("Dar Chaoui · Real GIS terrain")} </p>
          <p>EPSG:26191 · MERIT Hydro F6</p>
          {terrain && (
            <p>
              {t("Elevation:")}  {terrain.minElevation}–
              {terrain.maxElevation} m
              <br />
              {t("Grid:")}  {terrain.width} × {terrain.height}
            </p>
          )}
          <p>{t("Land cover: provisional classification")} </p>
        </details>

        {/* INTERACTIVE FLOOD CONTROLS */}
        <div className="flood-controls">
          <h3>{t("Scenario settings")} </h3>

          <label htmlFor="rainfall">
            {t("Rainfall intensity")}  <span className="science-symbol">(i)</span> <strong>{rainfall} mm/h</strong>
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
            {t("Rainfall duration")}  <span className="science-symbol">(t)</span> <strong>{duration} h</strong>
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
            {t("Infiltration")}  <span className="science-symbol">(f)</span> <strong>{infiltration}%</strong>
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
            {t("Relative river capacity")}  <span className="science-symbol">(C)</span>
            <strong>{capacity}</strong>
          </label>
          <input
            id="capacity"
            type="range"
            min="20"
            max="100"
            step="5"
            value={capacity}
            onChange={e => setCapacity(Number(e.target.value))}
          />
          <p className="capacity-hint">
            {t("Higher capacity represents a wider effective channel.")}
          </p>

<div className="flood-readout">
            <div>{t("Effective rainfall")}  <span className="science-symbol">(P<sub>e</sub>)</span></div>
            <strong>{runoff.toFixed(1)} mm</strong>
            <div>{t("Calculated channel depth")}  <span className="science-symbol">(h)</span></div>
            <strong>{hydraulic.depth.toFixed(2)} m</strong>
            <div>{t("Illustrative water rise")} </div>
            <strong>{displayRise.toFixed(2)} m</strong>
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
            {t("Reset rainfall scenario")}
          </button>
        </div>




                {/* Instructions de navigation */}
        <p className="hint">
          {t("Left click: rotate")}
          <br />
          {t("Scroll: zoom")}
          <br />
          {t("Right click: pan")}
        </p>

        <p style={{ fontSize: '11px', color: '#aebdc5' }}>
          {t("Visual demonstration only. Not a validated hydraulic forecast.")}
        </p>

      </div>





      <aside className="hydraulic-sidebar workspace-panel">
        <h2>{t("Estimated water flow")} </h2>
        <p className="panel-description">
          {t("Manning equation · Uniform channel flow")}
        </p>

        <div className="hydraulic-equation">
          Q = (1/n) A R<sub>h</sub><sup>2/3</sup> √S
        </div>

        <div className="hydraulic-discharge">
          <small>{t("Calculated discharge (Q)")} </small>
          <div className="hydraulic-answer">
            {hydraulic.discharge.toFixed(2)}
            <small> m³/s</small>
          </div>
        </div>

        <h3>{t("Water flow calculation details")} </h3>

        <div className="equation-variables">
          {[
            ['Q', 'Water discharge',
              hydraulic.discharge.toFixed(2), 'm³/s'],
            ['n', 'Manning roughness',
              hydraulicParams.roughness, 's/m⅓'],
            ['A', 'Wetted cross-sectional area',
              (hydraulicParams.width * hydraulic.depth)
                .toFixed(2), 'm²'],
            ['Rₕ', 'Hydraulic radius',
              hydraulic.hydraulicRadius.toFixed(3), 'm'],
            ['S', 'Riverbed slope',
              hydraulicParams.slope.toFixed(3), 'm/m']
          ].map(([symbol, label, value, unit]) => (
            <div className="equation-variable" key={symbol}>
              <span className="variable-symbol">{symbol}</span>
              <div>
                <small>{t(label)}</small>
                <strong>{value} {unit}</strong>
              </div>
            </div>
          ))}
        </div>

        <details className="technical-details">
          <summary>{t("Model assumptions")} </summary>
          <p>{t("Drainage area:")}  {hydraulicParams.catchmentArea} km²</p>
          <p>{t("Estimated flow width:")}  {riverWidth.toFixed(2)} m</p>
          <p>{t("Water flow speed:")}  {hydraulic.velocity.toFixed(2)} m/s</p>
          <p>{t("Runoff volume:")}  {hydraulic.runoffVolume.toFixed(0)} m³</p>
          <p>
            {t("Relative capacity scales an assumed 12 m channel width, with 70 as the reference setting.")}
          </p>
          <p>
            {t("Duration affects accumulated rainfall and runoff volume, not steady-state depth at fixed intensity.")}
          </p>
        </details>

        <p className="panel-description">
          {t("Illustrative hydraulic estimates. Not a validated flood forecast.")}
        </p>
      </aside>

<div className="simulation-right">
                <PopulationDensity language={language}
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
          {t("Error:")}  {error}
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
            width={visualRiverWidth}
          rise={displayRise} />

          {/* Illustrative city */}
          <City terrain={terrain} rivers={rivers} rise={displayRise} />
          <VillageRoadNetwork
            terrain={terrain}
            rivers={rivers}
            waterWidth={visualRiverWidth}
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
            {t("Loading TERRALERT terrain, rivers and land cover...")}
          </div>
        )
      )}

    </div>
  )
}

export default App
