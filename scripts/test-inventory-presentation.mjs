import assert from 'node:assert/strict';
import {defaultInventoryKind,catalogSupportsKind,inventoryHints,formatTrueNasUptime} from '../lib/inventory-presentation.mjs';
for(const type of ['Proxmox','TrueNAS','PostgreSQL','Technitium DNS']){assert.equal(defaultInventoryKind(type),'server');assert.equal(catalogSupportsKind(type,'server'),true);assert.equal(catalogSupportsKind(type,'service'),false)}
for(const type of ['Docker','UniFi','Nginx Proxy Manager','n8n','NetBird']){assert.equal(defaultInventoryKind(type),'service');assert.equal(catalogSupportsKind(type,'service'),true);assert.equal(catalogSupportsKind(type,'server'),false)}
assert.equal(catalogSupportsKind('Custom','server'),true);assert.equal(catalogSupportsKind('Custom','service'),true);
assert.equal(inventoryHints('TrueNAS','server').url,'https://truenas.example.net');assert.match(inventoryHints('Docker','service').help,/separate HTTPS Docker API/);assert.match(inventoryHints('PostgreSQL','server').help,/not a PostgreSQL connection string/);assert.notEqual(inventoryHints('Custom','server').url,inventoryHints('Custom','service').url);
assert.equal(formatTrueNasUptime({uptime:'18 days, 21:59:04.025496'}),'18 Days, 21 Hours, 59 Minutes');
assert.equal(formatTrueNasUptime({uptime_seconds:60,uptime:'18 days, 21:59:04.025496'}),'1 Minute');
assert.equal(formatTrueNasUptime({uptime_seconds:90061.8}),'1 Day, 1 Hour, 1 Minute');
assert.equal(formatTrueNasUptime({uptime:'0:00:04.025496'}),'4 Seconds');
assert.equal(formatTrueNasUptime({uptime_seconds:0}),'0 Seconds');
for(const uptime of ['bad','1:99:00','-1 days, 02:00:00',null])assert.equal(formatTrueNasUptime({uptime}),'Unavailable');
assert.equal(formatTrueNasUptime({uptime_seconds:Infinity}),'Unavailable');
console.log('Inventory presentation passed: platform-specific console hints, server/service catalog filters, correct default entry kinds, and TrueNAS numeric/legacy uptime formatting.');
