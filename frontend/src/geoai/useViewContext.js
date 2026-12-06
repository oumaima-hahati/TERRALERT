import {useEffect} from 'react';
import {useMapState} from '../context/MapState';
export function useViewContext(key,value){
 const {setState}=useMapState();
 const encoded=JSON.stringify(value??null);
 useEffect(()=>{
  const snapshot=JSON.parse(encoded);
  setState(s=>({...s,viewContext:{...s.viewContext,[key]:snapshot}}));
  return ()=>setState(s=>s.viewContext?.[key]===snapshot?({...s,viewContext:{...s.viewContext,[key]:null}}):s);
 },[key,encoded,setState]);
}
