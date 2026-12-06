import {translate} from '../language'
export default function PopulationDensity({
  batimentsInondes = 0,
  approaching = 0,
  language = "en",
  dry = 32
}) {
  const t=text=>translate(text,language)
  return (
    <>
      <section className="population-banner workspace-panel">
        <div className="location-heading">Dar Chaoui</div>

        <div className="population-stats">
          <div>
            <strong>4,471</strong>
            <small>{t("Population")} </small>
          </div>
          <div>
            <strong>46.5/km²</strong>
            <small>{t("Population density")} </small>
          </div>
        </div>

        <small className="panel-description">
          {t("Commune-wide statistics · HCP, RGPH 2024")}
        </small>
      </section>

      <section className="exposure-banner workspace-panel">
        <div className="location-heading">
          {t("Simulated building exposure")}
        </div>

        <div className="exposure-stats">
          <div>
            <strong style={{color:'#d97570'}}>
              {batimentsInondes}
            </strong>
            <small>{t("Flooded")} </small>
          </div>

          <div>
            <strong style={{color:'#d6a44c'}}>
              {approaching}
            </strong>
            <small>{t("Near water")} </small>
          </div>

          <div>
            <strong style={{color:'#64aa86'}}>
              {dry}
            </strong>
            <small>{t("Unaffected")} </small>
          </div>

          <div>
            <strong>{batimentsInondes * 4}</strong>
            <small>{t("People exposed*")} </small>
          </div>
        </div>

        <small className="panel-description">
          {t("32 illustrative buildings · *4 people per building assumed")}
        </small>
      </section>
    </>
  );
}
