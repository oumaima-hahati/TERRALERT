import { ArrowUpRight, ShieldCheck } from 'lucide-react';
import { studyArea } from '../data/studyArea';
import { useApiQuery } from '../hooks/useApiQuery';
import { endpoints, readHealth } from '../services/api';

function Connectivity({ label, result }) {
  const status = { loading: 'Checking', ready: 'Connected', error: 'Unavailable' }[result.status];
  return (
    <li className={'connection connection-' + result.status}>
      <span aria-hidden="true" />{label} · {status}
    </li>
  );
}

export function Overview() {
  return (
    <section className="overview-intro" aria-labelledby="overview-heading">
      <p className="eyebrow">Environmental monitoring</p>
      <h1 id="overview-heading">{studyArea.name}</h1>
      <p className="overview-scope">{studyArea.scope}</p>
      <a className="primary-button" href="#/explore-map">
        Open Explore Map <ArrowUpRight size={17} aria-hidden="true" />
      </a>
      <div className="overview-reference">
        <ShieldCheck size={19} aria-hidden="true" />
        <div>
          <strong>Official boundaries and drainage</strong>
          <p className="muted">Commune profiles and MERIT Hydro–Vector F6</p>
        </div>
      </div>
    </section>
  );
}

export function OverviewCoverage({ datasets }) {
  const api = useApiQuery(endpoints.health, { read: readHealth });
  const database = useApiQuery(endpoints.databaseHealth, { read: readHealth });
  const items = [
    ['Official communes', datasets.communes],
    ['MERIT reaches', datasets.rivers],
    ['Final commune profiles', datasets.profiles],
  ];

  return (
    <section className="coverage" aria-label="Published data coverage">
      <dl className="coverage-stats">
        {items.map(([label, result]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {result.data ? result.data.features.length.toLocaleString('en-US') : '—'}
              {!result.data && <small>{result.status === 'loading' ? 'Loading' : 'Unavailable'}</small>}
            </dd>
          </div>
        ))}
      </dl>
      <ul className="connections" aria-label="System connectivity">
        <Connectivity label="API" result={api} />
        <Connectivity label="PostGIS" result={database} />
      </ul>
    </section>
  );
}
