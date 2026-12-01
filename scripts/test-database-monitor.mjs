import assert from 'node:assert/strict';
import {sampleDatabase} from '../lib/postgres-sample.mjs';
let queries=[];
const client={async query(sql){queries.push(sql);if(sql.includes('pg_extension'))return {rows:[]};if(sql.includes('pg_stat_activity')&&sql.includes('COUNT'))return {rows:[{total:2,active:1}]};if(sql.includes('pg_stat_activity'))return {rows:[]};if(sql.includes('pg_stat_user_tables'))return {rows:[]};if(sql.includes('pg_stat_database'))return {rows:[{xact_commit:'1'}]};return {rows:[{database:'test'}]}}};
const d=await sampleDatabase(client,false);assert.ok(d.statementError);assert.ok(!queries.some(q=>/LEFT\(query/.test(q)));assert.ok(!queries.some(q=>/^\s*(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP)/i.test(q)));queries=[];await sampleDatabase(client,true);assert.ok(queries.some(q=>/LEFT\(query/.test(q)));
console.log('Database sampler passed: read-only SQL, optional extension handling, and explicit-only query text.');
