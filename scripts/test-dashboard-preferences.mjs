import assert from 'node:assert/strict';
import {defaultWidgetOrder,normalizeWidgetOrder,normalizeHiddenWidgets} from '../lib/dashboard-preferences.mjs';
assert.deepEqual(normalizeWidgetOrder(null),defaultWidgetOrder);
const old=['inventory','stats','health'];
const upgraded=normalizeWidgetOrder(old);
assert.deepEqual(upgraded.slice(0,old.length),old);
assert.equal(upgraded.filter(x=>x==='postgres').length,1);
assert.deepEqual(normalizeWidgetOrder(upgraded),upgraded);
assert.deepEqual(normalizeHiddenWidgets(['postgres','postgres','invalid']),['postgres']);
assert.deepEqual(normalizeHiddenWidgets(null),[]);
console.log('Default PostgreSQL widget, layout preservation and persisted visibility passed.');

assert.equal(upgraded.filter(x=>x==='backups').length,1);
assert.deepEqual(normalizeHiddenWidgets(['backups']),['backups']);
