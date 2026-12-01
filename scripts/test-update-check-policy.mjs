import assert from 'node:assert/strict';
import {createUpdateCheckPolicy} from '../lib/update-check-policy.mjs';
let time=100000;
const policy=createUpdateCheckPolicy({now:()=>time});
assert.equal(policy.claim(),0);
assert.equal(policy.claim(),15);
time+=1001;
assert.equal(policy.claim(),14);
// Rejected requests must not extend the cooldown.
time=115000;
assert.equal(policy.claim(),0);
assert.equal(policy.claim(),15);
const otherServer=createUpdateCheckPolicy({now:()=>time});
assert.equal(otherServer.claim(),0);
console.log('Update check cooldown: first request, repeated requests, expiry and independent instances passed.');
