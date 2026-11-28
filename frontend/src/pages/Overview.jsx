import { useApiQuery } from '../hooks/useApiQuery';
import { endpoints, readFeatures, readHealth } from '../services/api';

function Connectivity({ label, result }) {
  const status = {
    loading: 'Checking',
    ready: 'Connected',
    error: 'Unavailable',
  }[result.status];

  return (
    <li className={`connection connection-${result.status}`}>
      <span className="status-dot" aria-hidden="true" />
      {label} · {status}
    </li>
  );
}

export function Overview() {
  const api = useApiQuery(endpoints.health, { read: readHealth });
  const database = useApiQuery(endpoints.databaseHealth, { read: readHealth });
  const communes = useApiQuery(endpoints.communes, { read: readFeatures });
  const communeCount = communes.data?.features.length;
  const coverage = {
    loading: 'Loading commune coverage…',
    empty: 'No commune boundaries returned',
    error: 'Commune coverage unavailable',
    ready: `${communeCount} communes`,
  }[communes.status];

  return (
    <section className="page-intro" aria-labelledby="overview-heading">
      <div>
        <h1 id="overview-heading">Tangier–Assilah</h1>
        <p>Regional multi-hazard monitoring</p>
      </div>
      <div className="overview-status" role="status">
        <span className="coverage">{coverage}</span>
        <ul className="connections">
          <Connectivity label="API" result={api} />
          <Connectivity label="PostGIS" result={database} />
        </ul>
      </div>
    </section>
  );
}
