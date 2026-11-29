import { m, useReducedMotion } from 'motion/react';
import { rise, stage } from '../components/motion/transitions';
import { ArrowUpRight } from 'lucide-react';
import { studyArea } from '../data/studyArea';

export function Overview() {
  const reduced = useReducedMotion();
  return (
    <m.section variants={stage} initial={reduced ? false : "initial"} animate="enter" className="overview-intro" aria-labelledby="overview-heading">
      <m.p variants={rise} className="eyebrow">Environmental monitoring</m.p>
      <m.h1 variants={rise} id="overview-heading">{studyArea.name}</m.h1>
      <m.p variants={rise} className="overview-scope">{studyArea.scope}</m.p>
      <m.a variants={rise} className="primary-button" href="#/explore-map">
        Open Explore Map <ArrowUpRight size={17} aria-hidden="true" />
      </m.a>
    </m.section>
  );
}
