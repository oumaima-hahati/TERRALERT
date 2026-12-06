import test from 'node:test';
import assert from 'node:assert/strict';
import {delegatedActions} from './compound-actions.mjs';
const entries=[{code:'A',name:'Dar Chaoui'},{code:'B',name:'Médina'}];
test('navigate but ask which commune',()=>assert.deepEqual(delegatedActions('go to map and select a commune',entries),{actions:[{type:'navigate',target:'explore-map'}],needsCommune:true}));
test('never choose a default even if one is selected',()=>assert.deepEqual(delegatedActions('select a commune',entries,'A'),{actions:[],needsCommune:true}));
test('named follow-up resolves clarification',()=>assert.deepEqual(delegatedActions('Medina',entries,null,true),{actions:[{type:'select_commune',commune_code:'B'}],needsCommune:false}));
test('three explicit actions',()=>assert.equal(delegatedActions('open map and select Médina and show rivers',entries).actions.length,3));
test('unsupported clause never silently dropped',()=>assert.equal(delegatedActions('open map and delete database',entries),null));
