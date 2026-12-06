import {t} from '../i18n/ui.mjs';
import { Activity, ArrowUpRight, CalendarDays, Database, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { m } from 'motion/react';
import { rise, stage } from '../components/motion/transitions';
import { format, stamp } from './Regional';

const stageNames = {
  daily_observation_collection: 'Daily observation collection',
  continuous_model_monitor: 'Continuous model monitoring',
  daily_archive_and_anomalies: 'Historical weather and anomaly detection',
  weather_rainfall_thermal_fwi: 'Weather, rainfall and hazard forecasts',
  satellite_detections: 'Satellite detections',
  postgis_archive: 'Saving historical data',
};
const stageStatus = { verified: 'Verified', published: 'Published', failed: 'Failed', credentials_required: 'Credentials required' };
const modelSplits = { train: 'Training', validation: 'Validation', test: 'Test' };
const forecastStatus = { completed: 'Published', stale: 'Update delayed', failed: 'Latest update failed', unavailable: 'Unavailable' };

function duration(start, end) {
  const seconds = (+new Date(end) - +new Date(start)) / 1000;
  if (!start || !end || !Number.isFinite(seconds) || seconds < 0) return 'Unavailable';
  return seconds < 60 ? format(seconds) + ' s' : Math.floor(seconds / 60) + ' min ' + Math.round(seconds % 60) + ' s';
}

export function ScienceOperations({ result }) {
  const [selected, setSelected] = useState(null);
  const data = result.data;
  if (!data) return <section className="panel operation-empty" aria-label={t("System and model monitoring")}>
    <h2>{t("System and model monitoring")}</h2>{result.status === 'loading' ? <div className="chart-skeleton" role="status" aria-label="Loading monitoring reports" /> :
      <div className="quiet-state" role="status"><p>Monitoring reports are unavailable. Retry, or ask the system administrator to check the monitoring service.</p>
        <button className="text-button" type="button" onClick={result.retry}>Retry reports</button></div>}
  </section>;
  const runs = data.runs;
  const run = runs.find(item => item.run_id === selected) ?? runs[0];
  const predictions = data.predictions;
  const monitoringRun = data.latest_model_monitoring ?? runs.find(item => item.model_monitor || item.stages?.continuous_model_monitor);
  const monitor = monitoringRun?.model_monitor;
  const collection = monitoringRun?.observation_collection;
  const monitorDecision = { no_persistent_drift: 'No persistent change detected', insufficient_new_observations: 'More observations needed', persistent_drift: 'Persistent change detected' };
  const decision = monitor?.status ? monitorDecision[monitor.status] ?? monitor.status.replaceAll('_', ' ') : null;
  return <m.div variants={stage} className="operations-content">
    <m.section variants={rise} className="operations-hero panel" aria-labelledby="operations-status">
      <div className="monitor-section-heading"><div><p className="eyebrow">{t("Automated monitoring")}</p><h2 id="operations-status">{t("Latest monitoring run")}</h2></div><Activity size={24} aria-hidden="true" /></div>
      <div className="operations-metrics">
        <div><Activity aria-hidden="true" /><span>{t("Status")}</span><strong>{runs[0] ? runs[0].status === 'SUCCESS' ? 'Completed' : 'Failed' : 'No reports yet'}</strong>
          {runs[0] && <time dateTime={runs[0].finished_at_utc}>{stamp(runs[0].finished_at_utc)}</time>}</div>
        <div><CalendarDays aria-hidden="true" /><span>{t("Next scheduled update")}</span><strong>{data.next_scheduled_at ? stamp(data.next_scheduled_at) : 'Schedule unavailable'}</strong>
          <small>{data.next_scheduled_at ? 'Configured Tangier time' : 'Set the deployment’s local schedule in the API configuration.'}</small></div>
        <div><ShieldCheck aria-hidden="true" /><span>{t("Model integrity")}</span><strong>{data.model ? 'Verified · v' + data.model.model_version : 'Unavailable'}</strong>
          <small>Approved Isolation Forest release</small></div>
        <div><Database aria-hidden="true" /><span>{t("Historical weather coverage")}</span><strong>{data.weather_period?.join(' – ') ?? 'Unavailable'}</strong>
          <small>{predictions ? predictions.communes + ' communes in the anomaly release' : 'Anomaly coverage unavailable'}</small></div>
      </div>
      {data.forecast && <div className="operations-freshness">
        <span>Forecast data · {forecastStatus[data.forecast.status] ?? 'Unavailable'}
          {data.forecast.finished_at && <> · <time dateTime={data.forecast.finished_at}>{stamp(data.forecast.finished_at)}</time></>}</span>
        <a href="#/forecasts" className="inline-link">View outlook <ArrowUpRight size={14} aria-hidden="true" /></a>
      </div>}
    </m.section>
    <div className="operations-grid">
      <m.section variants={rise} className="panel" aria-labelledby="execution-history">
        <div className="monitor-section-heading"><h2 id="execution-history">{t("Update history")}</h2>
          {data.operator_url && <a className="inline-link" href={data.operator_url} target="_blank" rel="noopener noreferrer">Model tracking (MLflow) <ArrowUpRight size={15} /></a>}
        </div>
        {runs.length ? <ul className="execution-list">{runs.map(item => <li key={item.run_id}><button type="button"
          aria-pressed={item.run_id === run.run_id} onClick={() => setSelected(item.run_id)}>
          <span><strong>{item.status === 'SUCCESS' ? 'Completed' : 'Failed'}</strong><time dateTime={item.finished_at_utc}>{stamp(item.finished_at_utc)}</time></span>
          <small>{duration(item.started_at_utc, item.finished_at_utc)}</small>
        </button></li>)}</ul> : <p className="quiet-state">Start the scientific worker to publish an execution report.</p>}
      </m.section>
      {run && <m.section variants={rise} className="panel" aria-labelledby="execution-stages">
        <h2 id="execution-stages">Steps in this update</h2>
        <p className="panel-note">{stamp(run.started_at_utc)} · {run.trigger === 'schedule' ? 'Scheduled' : 'Manual'} · {
          run.mlflow?.status === 'tracked' ? 'Tracked in MLflow' : 'MLflow ' + (run.mlflow?.status ?? 'unavailable')}</p>
        <dl className="stage-list">{Object.entries(run.stages ?? {}).map(([key, item]) => <div key={key}>
          <dt>{stageNames[key] ?? key}</dt><dd><strong>{stageStatus[item.status] ?? item.status}</strong>
          <span>{item.attempts?.length ?? 0} attempts</span></dd>
        </div>)}</dl>
        {run.mlflow?.run_id && <p className="panel-note">Tracking run <code>{run.mlflow.run_id}</code></p>}
      </m.section>}
    </div>
    <details className="analytics-disclosure analytics-expert"><summary>{t("Continuous model monitoring")}</summary>
    <section className="analytics-expert-body" aria-labelledby="continuous-monitor-title">
      <div className="monitor-section-heading"><h2 id="continuous-monitor-title">Latest model check</h2></div>
      <p className="panel-note">The approved model stays in use unless a replacement is independently reviewed and approved.</p>
      {monitoringRun?.finished_at_utc && <p className="panel-note">Last monitoring attempt · {stamp(monitoringRun.finished_at_utc)}</p>}
      {!monitor ? <p className="quiet-state">{monitoringRun?.stages?.continuous_model_monitor?.status === 'failed' ? 'The latest model check failed. The approved model remains in use.' : 'A model monitoring report is not available. Forecast and satellite updates do not run this daily check.'}</p> : <>
        <div className="model-evaluation-metrics"><div><small>Monitoring decision</small><strong>{decision}</strong></div><div><small>New commune-days checked</small><strong>{format(monitor.new_observations ?? 0, 0)}</strong></div></div>
        <p className="panel-note">Model v{monitor.model_version} · observations through {monitor.data_through}</p>
        <dl className="stage-list"><div><dt>Observation collection</dt><dd>{collection?.status === 'up_to_date' ? 'Up to date' : (collection?.status ?? 'Unavailable').replaceAll('_', ' ')}</dd></div>
          <div><dt>Candidate model</dt><dd>{monitor.candidate ? monitor.candidate.status.replaceAll('_', ' ') : 'Not needed for this check'}</dd></div></dl>
        <details className="analytics-disclosure"><summary>Technical monitoring details</summary>
        {monitor.windows?.length > 0 && <div className="monitor-table"><table><thead><tr><th>Observation window</th><th>Reference flagged share</th><th>Current flagged share</th><th>Score distribution difference (KS)</th><th>Screening</th></tr></thead>
          <tbody>{monitor.windows.map(window => <tr key={window.start}><th scope="row">{window.start} – {window.end}</th><td>{format(window.reference.flagged_share * 100, 2)}%</td><td>{format(window.current.flagged_share * 100, 2)}%</td><td>{format(window.score_ks, 3)}</td><td>{window.drift_detected ? 'Shift detected' : 'No trigger'}</td></tr>)}</tbody></table></div>}
        {monitor.candidate?.reasons?.length > 0 && <ul>{monitor.candidate.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
        <p className="panel-note">Drift measures whether the distribution has shifted. Score KS compares the reference and current score distributions. Independent performance validation remains unavailable.</p>
        </details>
      </>}
    </section></details>
    <section className="panel model-evaluation-panel" aria-labelledby="training-title">
      <div className="monitor-section-heading"><h2 id="training-title">{t("Weather anomaly model")}</h2></div>
      <p className="panel-note">Isolation Forest identifies unusual weather patterns relative to historical observations. A flagged record is not a prediction of a natural disaster.</p>
      {predictions && <>
        <div className="model-evaluation-metrics">
          <div><small>Scored commune-days</small><strong>{format(predictions.predictions, 0)}</strong></div>
          <div><small>Unusual weather records</small><strong>{format(predictions.flagged, 0)}</strong><small>{predictions.predictions > 0 ? format(100 * predictions.flagged / predictions.predictions, 2) + '% of scored commune-days' : 'No scored days'}</small></div>
        </div>
        <p className="panel-note">Published predictions · {predictions.start} to {predictions.end}</p>
      </>}
      <h3>{t("Historical evaluation")}</h3>
      {data.training.length ? <div className="model-split-list">{data.training.map(row => <div key={row.split}>
        <div className="model-split-heading"><strong>{modelSplits[row.split]}</strong><small>{row.start}–{row.end}</small><strong>{format(row.anomaly_pct, 2)}%</strong></div>
        <div className="model-split-track" aria-hidden="true"><i style={{width:Math.max(0, Math.min(100, row.anomaly_pct))+'%'}}/></div>
        <small>{format(row.records, 0)} unique model feature records</small>
      </div>)}</div> : <p className="quiet-state">Evaluation records could not be verified for this model version.</p>}
      <p className="panel-note">Percentages show the share of records flagged as unusual (0–100%), not model accuracy. Training features and published commune-days are different units.</p>
      <details className="analytics-disclosure"><summary>Advanced model evaluation (MLflow)</summary>
        {data.model && <p className="panel-note">Anomaly score threshold: {format(data.model.anomaly_threshold, 6)}. Scores at or below the configured cutoff are classified according to the approved model rule.</p>}
        {data.training.length > 0 && <div className="monitor-table"><table>
          <thead><tr><th>Split</th><th>{t("Period")}</th><th>Unique feature records</th><th>Mean score</th><th>Flagged records</th><th>Flagged share</th></tr></thead>
          <tbody>{data.training.map(row => <tr key={row.split}><th scope="row">{modelSplits[row.split]}</th><td>{row.start}–{row.end}</td><td>{format(row.records, 0)}</td><td>{format(row.mean_score, 6)}</td><td>{format(row.anomaly_count, 0)}</td><td>{format(row.anomaly_pct, 2)}%</td></tr>)}</tbody>
        </table></div>}
      </details>
    </section>
  </m.div>;
}
