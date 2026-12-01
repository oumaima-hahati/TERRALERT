export default function PopulationDensity({
  batimentsInondes = 0
}) {
  // Hypothèses pédagogiques uniquement.
  // Ces valeurs ne proviennent pas du HCP.
  const OCCUPANTS_PAR_BATIMENT = 4
  const TAUX_MORTALITE_FICTIF = 0.10

  const personnesExposees =
    batimentsInondes * OCCUPANTS_PAR_BATIMENT

  const decesSimules = Math.round(
    personnesExposees * TAUX_MORTALITE_FICTIF
  )

  const ligne = {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
    fontSize: 12
  }

  return (
    <div style={{
      position: 'fixed',
      top: 20,
      right: 20,
      zIndex: 100,
      width: 275,
      maxWidth: 'calc(100vw - 40px)',
      maxHeight: 'calc(100vh - 40px)',
      overflowY: 'auto',
      boxSizing: 'border-box',
      padding: 18,
      borderRadius: 14,
      background: 'rgba(35, 23, 29, 0.95)',
      border: '1px solid rgba(255, 85, 95, 0.5)',
      color: '#fff',
      boxShadow: '0 8px 30px rgba(0,0,0,0.25)',
      fontFamily: 'Arial, sans-serif'
    }}>

      <div style={{
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: 1,
        color: '#ff9c9c'
      }}>
        DENSITÉ DE POPULATION
      </div>

      <div style={{
        fontSize: 36,
        fontWeight: 800,
        color: '#ff555e',
        marginTop: 8
      }}>
        ≈ 46,5
      </div>

      <div style={{fontSize: 12}}>
        habitants / km²
      </div>

      <div style={{
        marginTop: 10,
        fontWeight: 700,
        fontSize: 13
      }}>
        Commune de Dar Chaoui
      </div>

      <div style={{
        marginTop: 5,
        color: '#dac2c5',
        fontSize: 11
      }}>
        Population : 4 471 — HCP, RGPH 2024
      </div>

      <div style={{
        fontSize: 10,
        marginTop: 6,
        color: '#bca9af'
      }}>
        Densité communale calculée, non locale
      </div>

      <div style={{
        marginTop: 17,
        paddingTop: 15,
        borderTop: '1px solid rgba(255,100,100,0.4)'
      }}>
        <div style={{
          color: '#ff9c9c',
          fontSize: 12,
          fontWeight: 800,
          letterSpacing: 0.5
        }}>
          IMPACT HUMAIN SIMULÉ
        </div>

        <div style={ligne}>
          <span>Bâtiments inondés</span>
          <strong>{batimentsInondes} / 32</strong>
        </div>

        <div style={ligne}>
          <span>Personnes exposées</span>
          <strong style={{color: '#ffbe6d'}}>
            {personnesExposees}
          </strong>
        </div>

        <div style={{
          marginTop: 17,
          fontSize: 11,
          color: '#f8b9bc'
        }}>
          DÉCÈS SIMULÉS — HYPOTHÈSE FICTIVE
        </div>

        <div style={{
          fontSize: 39,
          fontWeight: 800,
          color: '#ff555e',
          marginTop: 4
        }}>
          {decesSimules}
        </div>

        <div style={{
          fontSize: 10,
          lineHeight: 1.5,
          color: '#d7bcc0'
        }}>
          Hypothèses : 4 occupants par bâtiment
          et 10 % de mortalité fictive.
          Ce résultat n'est ni une prévision de décès,
          ni une estimation scientifique ou HCP.
        </div>
      </div>
    </div>
  )
}
