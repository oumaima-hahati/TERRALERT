import { m, useReducedMotion } from 'motion/react';

export const stage = {
  initial: {},
  enter: { transition: { staggerChildren: .055, delayChildren: .02 } },
};
const soft = { type: 'spring', duration: .54, bounce: .06 };

export const rise = {
  initial: { opacity: 0, y: 11 },
  enter: { opacity: 1, y: 0, transition: { y: soft, opacity: { duration: .39, ease: 'easeOut' } } },
};
export const panel = {
  initial: { opacity: 0, y: 8, scale: .993, visibility: 'visible' },
  enter: { opacity: 1, y: 0, scale: 1, visibility: 'visible',
    transition: { y: soft, scale: soft, opacity: { duration: .26 } } },
  exit: { opacity: 0, y: 4, scale: .995, transition: { duration: .18, ease: 'easeInOut' },
    transitionEnd: { visibility: 'hidden' } },
};
export const quietPanel = {
  initial: { opacity: 1, visibility: 'visible' },
  enter: { opacity: 1, visibility: 'visible', transition: { duration: 0 } },
  exit: { opacity: 0, visibility: 'hidden', transition: { duration: 0 } },
};

export function MotionReading({ children }) {
  const reduced = useReducedMotion();
  return <m.span className="motion-reading" key={String(children)}
    initial={reduced ? false : { opacity: .4, y: 5 }} animate={{ opacity: 1, y: 0 }}
    transition={reduced ? { duration: 0 } : soft}>{children}</m.span>;
}
