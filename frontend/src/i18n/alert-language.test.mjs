import test from 'node:test';
import assert from 'node:assert/strict';
import {localizedSimulation,localizedAdvisory,notificationSubject} from './alert-language.mjs';
import {setUiLanguage,t} from './ui.mjs';
test('French and English notifications retain hazard, scientific values and warning',()=>{
 for(const hazard of ['Flood','Wildfire','Heatwave','Cold wave']){
  assert.match(localizedSimulation(hazard,'fr'),/Scénario fictif/);
  assert.match(localizedSimulation(hazard,'en'),/Fictional scenario/);
 }
 const item={hazard:'Wildfire',name:'Al Manzla',priority:'High priority',classification:'High',date:'2026-12-07',reason:'FWI 28.2 · Fire weather, not predicted ignition.'};
 assert.match(localizedAdvisory(item,'live','fr'),/FWI 28.2 · Conditions météorologiques/);
 assert.match(localizedAdvisory(item,'live','fr'),/PAS UNE ALERTE OFFICIELLE/);
 assert.match(notificationSubject(item,'live','fr'),/Incendie de forêt/);
 setUiLanguage('fr');assert.equal(t('Forecasts'),'Prévisions');
 setUiLanguage('en');assert.equal(t('Forecasts'),'Forecasts');
});
