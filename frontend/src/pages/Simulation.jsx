import { useEffect, useRef } from 'react';

export function Simulation() {
  const frame = useRef(null);

  function syncTheme() {
    frame.current?.contentWindow?.postMessage({
      type: 'terralert-theme',
      theme: document.documentElement.dataset.theme
    }, window.location.origin);
  }

  useEffect(() => {
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme']
    });
    syncTheme();
    return () => observer.disconnect();
  }, []);

  return (
    <div className="simulation-container">
      <iframe
        ref={frame}
        onLoad={syncTheme}
        src="/simulation/index.html"
        title="Interactive 3D flood simulation"
        className="simulation-frame"
        allowFullScreen
      />
      <p className="simulation-disclaimer">
        Illustrative flood scenario using real terrain. Not a prediction of flood extent or an official warning.
      </p>
    </div>
  );
}
