// Never choose a commune unless explicitly named.
export function delegatedActions(question,entries,selectedCode,pendingSelection=false){
 const q=question.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/[.!?]+$/,'');
 const parts=q.split(/\s*(?:,|;|\band then\b|\band\b|\bthen\b|\bpuis\b|\bet\b)\s*/).filter(Boolean);
 const actions=[];
 const normalize=v=>v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 if(pendingSelection){
  const match=entries.find(e=>normalize(e.name)===q);
  if(match)return {actions:[{type:'select_commune',commune_code:match.code}],needsCommune:false};
 }
 let needsCommune=false;
 for(const part of parts){
  if(/^(?:please )?(?:go to|open|navigate to|show|va sur|ouvre|affiche) (?:the |la )?(?:explore )?(?:map|carte)(?: interactive)?$/.test(part)){actions.push({type:'navigate',target:'explore-map'});continue;}
  if(/^(?:please )?(?:select|choose|pick|selectionne|choisis) (?:a|any|one|une) commune(?: for me| at random| au hasard)?$/.test(part)){
   needsCommune=true;continue;
  }
  if(/^(?:please )?(?:select|choose|pick|zoom (?:in )?(?:to|on)|selectionne|choisis) /.test(part)){
   const name=part.replace(/^(?:please )?(?:select|choose|pick|zoom (?:in )?(?:to|on)|selectionne|choisis) /,'').trim();
   const chosen=entries.find(e=>e.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')===name);
   if(!chosen)return null;
   actions.push({type:'select_commune',commune_code:chosen.code});continue;
  }
  if(/^(?:show|activate|enable|affiche|active) (?:the |le |la )?(?:rivers|river network|reseau hydrographique)$/.test(part)){actions.push({type:'show_layer',layer_id:'rivers'});continue;}
  if(/^(?:show|activate|enable|open|affiche|active) (?:the |la )?(?:flood forecast|prevision d.inondation)$/.test(part)){actions.push({type:'set_flood_overlay',target:'on'});continue;}
  return null;
 }
 return (needsCommune||actions.length)&&actions.length<=8?{actions,needsCommune}:null;
}
