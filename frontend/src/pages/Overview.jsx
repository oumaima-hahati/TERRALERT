import {t} from '../i18n/ui.mjs';
import { EconomicScenario } from "../components/impact/EconomicScenario";
import { ImpactPanel } from "../components/impact/ImpactPanel";
import { Activity, ArrowRight, ArrowUpRight, ChartNoAxesCombined, Map, Radio } from 'lucide-react';
import { m, useReducedMotion } from 'motion/react';
import { rise, stage } from '../components/motion/transitions';
import { useApiQuery } from '../hooks/useApiQuery';
import { studyArea } from '../data/studyArea';
import { endpoints } from '../services/api';
import { OverviewWeather } from './Monitoring';
import { useFloodForecast } from '../components/map/FloodForecast';
import { floodSummary } from '../components/map/flood-display.mjs';
import { HazardSummary, RegionalWeather, dayLabel, hazardSummaries, stamp, useRegional } from './Regional';

import { AlertAdvisories } from './AlertAdvisories';

export function Overview({ entries, code, name, onChange, inspect }) {
  const reduced = useReducedMotion();
  const outlook = useRegional();
  const pipeline = useApiQuery(endpoints.pipeline, { pollMs: 60_000 });
  const all = outlook.data?.data ?? [];
  const rows = code ? all.filter(row => row.code === code) : all;
  const flood = useFloodForecast();
  const reports = hazardSummaries(rows, outlook.data?.candidates, floodSummary(flood, code, stamp(flood.time)));
  const attention = [...(reports.heatwave.events ?? []).map(event => ({ ...event, topic: 'Potential heatwave' })),
    ...(reports.coldwave.events ?? []).map(event => ({ ...event, topic: 'Potential cold wave' })),
    ...(reports.wildfire.candidates ?? []).map(candidate => ({
      code: rows.find(row => row.name === candidate.commune)?.code,
      name: candidate.commune, start_date_utc: candidate.forecast_date, topic: candidate.danger_level + ' fire weather',
    }))].sort((a, b) => a.start_date_utc.localeCompare(b.start_date_utc));
  const updated = pipeline.data;
  const pipelineStatus = { completed: 'Forecasts published', failed: 'Update failed', stale: 'Update delayed', unavailable: 'Awaiting publication' };

  return <>
    <m.header variants={stage} initial={reduced ? false : 'initial'} animate="enter" className="overview-intro horizon-intro">
      <div className="overview-brand">
        <m.p variants={rise} className="eyebrow">{t("Intelligent environmental monitoring")}</m.p>
        <m.h1 variants={rise} id="overview-heading">TERRALERT</m.h1>
        <m.div variants={rise} className="overview-location"><Map size={16} aria-hidden="true"/> {t(studyArea.name)} · {t(studyArea.scope)}</m.div>
      </div>
      <div className="overview-brand-copy">
        <m.p variants={rise} className="overview-tagline">{t("Understand the territory. Anticipate natural hazards.")}</m.p>
        <m.p variants={rise} className="overview-description">{t("An intelligent monitoring and forecasting platform combining artificial intelligence, geographic information systems and environmental data to assess flood, wildfire, heatwave and cold-wave conditions.")}</m.p>
      </div>
      <m.div variants={rise} className="overview-actions">
        <span className="overview-workspace-label">{t("Explore the study area")}</span>
        <label className="monitor-control">{t("Monitoring area")}
          <select aria-label={t("Monitoring area")} value={code ?? ''} onChange={event => onChange(event.target.value || null)}>
            <option value="">{t("All monitored communes")}</option>
            {entries.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
          </select>
        </label>
        <a className="primary-button" href="#/explore-map">{t("Open Explore Map")} <ArrowUpRight size={16} aria-hidden="true" /></a>
      </m.div>
    </m.header>
    <m.section variants={rise} initial={reduced ? false : 'initial'} animate="enter" className="briefing panel" aria-labelledby="briefing-title">
      <div className="monitor-section-heading">
        <div><p className="eyebrow">{t("Weather outlook")}</p><h2 id="briefing-title">{code ? name : t('Weather summary')}</h2></div>
        <a href="#/forecasts" className="inline-link">{t("Forecasts")} <ArrowRight size={15} aria-hidden="true" /></a>
      </div>
      {code || outlook.status === 'error' ? <OverviewWeather code={code ?? entries[0]?.code} name={code ? name : entries[0]?.name} /> :
        outlook.status === 'loading' ? <div className="chart-skeleton briefing-loading" role="status" aria-label="Loading regional weather" /> :
          <RegionalWeather rows={rows} />}
    </m.section>
    <m.section variants={rise} initial={reduced ? false : 'initial'} animate="enter" className="overview-hazards" aria-labelledby="overview-hazard-title">
      <div className="monitor-section-heading section-heading"><h2 id="overview-hazard-title">{t("Risk outlook")}</h2>
        <a href="#/alerts" className="inline-link">{t("View details")} <ArrowRight size={15} aria-hidden="true" /></a>
      </div>
      <HazardSummary summaries={reports} />
    </m.section>
    <AlertAdvisories rows={rows} flood={flood} inspect={inspect} regionStatus={outlook.status} />
    <ImpactPanel rows={rows} flood={flood} code={code} regionalSummary />
    <EconomicScenario />
    <section className="overview-next panel" aria-labelledby="attention-title">
      <div className="monitor-section-heading"><h2 id="attention-title">{t("Communes to check")}</h2><Radio size={18} aria-hidden="true" /></div>
      {attention.length ? <ul className="priority-list">{attention.slice(0, 5).map(item => <li key={item.name + item.start_date_utc + item.topic}>
        <button type="button" onClick={() => inspect(item.code, 'forecasts')}><span><strong>{item.name}</strong>
          <small>{t(item.topic)} · {dayLabel(item.start_date_utc)}</small></span><ArrowUpRight size={16} aria-hidden="true" /></button>
      </li>)}</ul> : <p className="quiet-state">{rows.some(row => row.wildfire || row.thermal)
        ? 'No published research candidates or duration-qualified thermal events in the available window.'
        : 'A current research forecast is needed to identify communes for review.'}</p>}
    </section>
    <section className="overview-science panel" aria-labelledby="overview-science-title">
      <div className="monitor-section-heading"><h2 id="overview-science-title">{t("Latest monitoring updates")}</h2><Activity size={19} aria-hidden="true" /></div>
      <p className="science-update"><strong>{t(pipelineStatus[updated?.status] ?? (pipeline.status === 'loading' ? 'Checking update' : 'Status unavailable'))}</strong>
        {updated?.finished_at && <time dateTime={updated.finished_at}>{stamp(updated.finished_at)} · Tangier time</time>}</p>
      <div className="jump-links">
        <a href="#/analytics?workspace=operations"><Activity size={17} aria-hidden="true" /> {t("System and model monitoring")} <ArrowRight size={16} aria-hidden="true" /></a>
        <a href="#/analytics"><ChartNoAxesCombined size={17} aria-hidden="true" /> {t("Explore historical trends")} <ArrowRight size={16} aria-hidden="true" /></a>
        <a href="#/explore-map"><Map size={17} aria-hidden="true" /> {t("View commune map")} <ArrowRight size={16} aria-hidden="true" /></a>
      </div>
    </section>
  </>;
}
