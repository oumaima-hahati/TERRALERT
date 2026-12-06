export const alertLanguage=value=>value==='fr'?'fr':'en';
const fr={
 'Flood':'Inondation','Wildfire':'Incendie de forêt','Heatwave':'Vague de chaleur','Cold wave':'Vague de froid',
 'High priority':'Priorité élevée','Urgent':'Urgent','Low priority':'Priorité faible','Monitoring':'Surveillance',
 'Very Low':'Très faible','Low':'Faible','Moderate':'Modéré','High':'Élevé','Very High':'Très élevé','Extreme':'Extrême',
 'Elevated experimental':'Niveau expérimental élevé','Extreme experimental':'Niveau expérimental extrême',
 'Duration rule met':'Critère de durée atteint','Simulated example':'Exemple simulé','Threshold crossing':'Dépassement du seuil',
 'Potential event · includes current day':'Événement potentiel · jour actuel inclus',
 'Elevated experimental flood screening.':'Niveau élevé selon le modèle expérimental de crue.',
 'Extreme experimental flood screening.':'Niveau extrême selon le modèle expérimental de crue.',
 'Fire weather, not predicted ignition.':'Conditions météorologiques propices aux incendies, sans prédiction de départ de feu.',
 'Synthetic test of notification delivery only.':'Essai fictif de transmission uniquement.'
};
export function alertText(value,language){
 if(alertLanguage(language)!=='fr')return value;
 const text=String(value??'');
 if(Object.hasOwn(fr,text))return fr[text];
 const fire=text.match(/^FWI (.+) · Fire weather, not predicted ignition\.$/);
 if(fire)return 'FWI '+fire[1]+' · '+fr['Fire weather, not predicted ignition.'];
 const thermal=text.match(/^(\d+) consecutive threshold days(\.|; fully future run not established\.)$/);
 if(thermal)return thermal[1]+' jours consécutifs de dépassement du seuil'+(thermal[2]==='.'?'.':'; la séquence entièrement future n’est pas confirmée.');
 return text;
}
const emoji={'Flood':'🌊','Wildfire':'🔥','Heatwave':'🌡️','Cold wave':'❄️'};
export function localizedAdvisory(item,mode,language,dashboardUrl=''){
 const french=alertLanguage(language)==='fr', t=x=>alertText(x,language);
 return [mode==='test'?(french?'🧪 TERRALERT | EXEMPLE SIMULÉ — TEST UNIQUEMENT':'🧪 TERRALERT | SIMULATED EXAMPLE — TEST ONLY'):(french?'🔔 TERRALERT | AVIS DE RECHERCHE':'🔔 TERRALERT | RESEARCH ADVISORY'),
 (emoji[item.hazard]||'⚠️')+' '+t(item.hazard).toUpperCase(),
 (french?'📍 Lieu : ':'📍 Location: ')+item.name,
 (item.priority==='Urgent'?'🔴':'🟠')+(french?' Priorité : ':' Priority: ')+t(item.priority),
 (french?'📊 Classification : ':'📊 Classification: ')+t(item.classification),
 (french?'🕒 Validité de la prévision : ':'🕒 Forecast validity: ')+item.date,
 (french?'📋 Détails de la prévision : ':'📋 Forecast details: ')+t(item.reason),
 ...(item.publishedAt?[(french?'🗓️ Prévision publiée le : ':'🗓️ Forecast published: ')+item.publishedAt]:[]),
 ...(dashboardUrl?[(french?'🔎 Tableau de bord : ':'🔎 Dashboard: ')+dashboardUrl]:[]),
 french?'⚠️ AVIS DE RECHERCHE — PAS UNE ALERTE OFFICIELLE. Consultez les prévisions et suivez les autorités compétentes.':'⚠️ RESEARCH ADVISORY — NOT AN OFFICIAL EMERGENCY WARNING. Review forecast evidence and follow official authorities.'].join('\n\n');
}
export function localizedSimulation(hazard,language){
 const french=alertLanguage(language)==='fr';
 const scenarios=french?{'Flood':'Fortes précipitations et risque accru de ruissellement.','Wildfire':'Conditions météorologiques favorables à la propagation des incendies.','Heatwave':'Températures exceptionnellement élevées pendant plusieurs jours.','Cold wave':'Températures exceptionnellement basses pendant plusieurs jours.'}:{'Flood':'Heavy rainfall and elevated runoff risk.','Wildfire':'Elevated fire weather danger.','Heatwave':'Unusually high temperatures over consecutive days.','Cold wave':'Unusually low temperatures over consecutive days.'};
 return [french?'🧪 TERRALERT | EXEMPLE SIMULÉ — TEST UNIQUEMENT':'🧪 TERRALERT | SIMULATED EXAMPLE — TEST ONLY',(emoji[hazard]||'⚠️')+' '+alertText(hazard,language).toUpperCase(),french?'📍 Lieu : Al Manzla (exemple)':'📍 Location: Al Manzla (example)',french?'🟠 Priorité : Élevée (simulée)':'🟠 Priority: High (simulated)',(french?'📋 Scénario : ':'📋 Scenario: ')+scenarios[hazard],french?'⚠️ Scénario fictif uniquement. Aucun danger réel détecté par ce test. Ce n’est pas une alerte officielle.':'⚠️ Fictional scenario only. No real hazard detected by this test. Not an official emergency warning.'].join('\n\n');
}
export function notificationSubject(item,mode,language){
 const french=alertLanguage(language)==='fr';
 return mode==='test'?(french?'🧪 TERRALERT — Notification de test':'🧪 TERRALERT — TEST notification'):(emoji[item.hazard]||'⚠️')+(french?' TERRALERT — Avis de recherche — ':' TERRALERT research advisory — ')+alertText(item.hazard,language)+' — '+alertText(item.priority,language);
}
