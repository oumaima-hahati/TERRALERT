import {useMapState} from '../context/MapState';
import {t} from '../i18n/ui.mjs';
import { useEffect, useRef } from 'react';

export function Simulation() {
  const frame = useRef(null);
  const {setState}=useMapState();
  useEffect(()=>{
   function receive(e){
    if(e.origin!==location.origin||e.source!==frame.current?.contentWindow||e.data?.type!=='terralert-simulation-context')return;
    const values=e.data.values;
    const keys=['rainfall','duration','infiltration','capacity','runoff','depth','rise','discharge'];
    if(!values||!keys.every(k=>Number.isFinite(values[k])&&values[k]>=0))return;
    const snapshot=Object.fromEntries(keys.map(k=>[k,values[k]]));
    setState(s=>({...s,viewContext:{...s.viewContext,simulation:snapshot}}));
   }
   window.addEventListener('message',receive);
   return ()=>{window.removeEventListener('message',receive);setState(s=>({...s,viewContext:{...s.viewContext,simulation:null}}))};
  },[setState]);

  function syncTheme() {
    frame.current?.contentWindow?.postMessage({
      type: 'terralert-theme',
      theme: document.documentElement.dataset.theme,
      language: document.documentElement.lang
    }, window.location.origin);
  }

  useEffect(() => {
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme','lang']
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
        title={t("Interactive 3D flood simulation")}
        className="simulation-frame"
        allowFullScreen
      />
      <p className="simulation-disclaimer">
        {t("Illustrative flood scenario using real terrain. Not a prediction of flood extent or an official warning.")}
      </p>
    </div>
  );
}
