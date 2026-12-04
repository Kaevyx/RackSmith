import assert from 'node:assert/strict';
import {defaultWidgetOrder,normalizeWidgetOrder,normalizeHiddenWidgets,dashboardLinks,dashboardCompactWidgets} from '../lib/dashboard-preferences.mjs';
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

assert.equal(defaultWidgetOrder.filter(x=>x==='changelog').length,1);
assert.deepEqual(normalizeWidgetOrder(['inventory','health','postgres']).slice(0,3),['inventory','health','postgres']);
assert.deepEqual(normalizeHiddenWidgets(['changelog','changelog','postgres']),['changelog','postgres']);
assert.equal(dashboardLinks(defaultWidgetOrder,['changelog'],defaultWidgetOrder).some(x=>x.target==='changelog'),false);
assert.equal(dashboardLinks(defaultWidgetOrder,[],['stats']).map(x=>x.target).join(','),'stats');
assert.deepEqual(dashboardCompactWidgets(['health','postgres','npm','inventory','backups','changelog']),['postgres','npm','backups','changelog']);
assert.deepEqual(dashboardCompactWidgets(['postgres','inventory','changelog']),[]);
assert.deepEqual(dashboardCompactWidgets(['postgres','backups','changelog']),['postgres','backups']);
console.log('Changelog default/visibility, saved order, available navigation and gap-free compact pairing passed.');

// Check the shared layout renders actual DOM order, not just CSS reordering.
import fs from 'node:fs';import ts from 'typescript';import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
let source=ts.transpileModule(fs.readFileSync(new URL('../app/dashboard-layout.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
source=source.replace(/from ['"]react['"]/g,'from '+JSON.stringify(import.meta.resolve('react'))).replace(/from ['"]react\/jsx-runtime['"]/g,'from '+JSON.stringify(import.meta.resolve('react/jsx-runtime'))).replace(/from ['"]lucide-react['"]/g,'from '+JSON.stringify(import.meta.resolve('lucide-react'))).replace(/from ['"]@\/lib\/dashboard-preferences.mjs['"]/g,'from '+JSON.stringify(new URL('../lib/dashboard-preferences.mjs',import.meta.url).href));
const {default:Layout,DashboardWidget}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const children=['changelog','inventory','health','stats'].map(id=>React.createElement(DashboardWidget,{key:id,widgetId:id,title:id},React.createElement('p',null,id+' content')));
const markup=renderToStaticMarkup(React.createElement(Layout,{enabled:true},children));
assert(markup.indexOf('id="dashboard-health"')<markup.indexOf('id="dashboard-stats"'));
assert(markup.indexOf('id="dashboard-inventory"')<markup.indexOf('id="dashboard-changelog"'));
assert.match(markup,/Overview Sections/);assert.match(markup,/dashboard-widget-grid/);
const plain=renderToStaticMarkup(React.createElement(Layout,{enabled:false},children));assert(!plain.includes('dashboard-widget-grid'));assert(!plain.includes('Overview Sections'));
console.log('Dashboard DOM ordering and isolated non-Overview pages passed.');

assert.equal(defaultWidgetOrder.filter(x=>x==='netbird').length,1);assert.equal(normalizeWidgetOrder(['inventory','health']).slice(0,2).join(','),'inventory,health');assert.deepEqual(normalizeHiddenWidgets(['netbird','netbird']),['netbird']);
