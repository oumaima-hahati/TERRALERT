import { ArrowUpRight } from 'lucide-react';
import { studyArea } from '../data/studyArea';

export function Overview() {
  return (
    <section className="overview-intro" aria-labelledby="overview-heading">
      <p className="eyebrow">Environmental monitoring</p>
      <h1 id="overview-heading">{studyArea.name}</h1>
      <p className="overview-scope">{studyArea.scope}</p>
      <a className="primary-button" href="#/explore-map">
        Open Explore Map <ArrowUpRight size={17} aria-hidden="true" />
      </a>
    </section>
  );
}
