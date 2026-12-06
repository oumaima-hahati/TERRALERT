const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
export function facilityCriterion(question){
 const q=norm(question);
 const ranked=/\b(most|highest|largest|fewest|least|lowest|plus|moins)\b/.test(q);
 const kind=/\b(unis|universit\w*)\b/.test(q)?'university':/\b(schools?|ecoles?)\b/.test(q)?'school':/\b(hospitals?|hopitaux|hopital)\b/.test(q)?'hospital':/\b(clinics?|cliniques?)\b/.test(q)?'clinic':/\b(fire stations?|casernes)\b/.test(q)?'fire_station':/\b(facilities|infrastructure|equipements|infrastructures)\b/.test(q)?'all':null;
 return kind?{kind,ranked,lowest:/\b(fewest|least|lowest|moins)\b/.test(q)}:null;
}
function ringContains(p,ring){
 let inside=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [x,y]=ring[i], [a,b]=ring[j];
  if((y>p[1])!==(b>p[1])&&p[0]<(a-x)*(p[1]-y)/(b-y)+x)inside=!inside;
 }
 return inside;
}
function contains(p,g){
 const polygons=g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
 return polygons.some(rings=>ringContains(p,rings[0])&&!rings.slice(1).some(r=>ringContains(p,r)));
}
export function rankFacilities(features,entries,criterion){
 if(entries.length!==11||entries.some(e=>!['Polygon','MultiPolygon'].includes(e.feature?.geometry?.type)))return null;
 const rows=entries.map(e=>({code:e.code,name:e.name,count:0}));
 let unmatched=0;
 for(const f of features){
  if(criterion.kind!=='all'&&f.properties?.kind!==criterion.kind)continue;
  if(f.geometry?.type!=='Point')continue;
  const hits=entries.flatMap((e,i)=>contains(f.geometry.coordinates,e.feature.geometry)?[i]:[]);
  if(hits.length===1)rows[hits[0]].count++;else unmatched++;
 }
 rows.sort((a,b)=>(criterion.lowest?a.count-b.count:b.count-a.count)||a.name.localeCompare(b.name));
 return {rows,winners:rows.filter(r=>r.count===rows[0].count),unmatched};
}
