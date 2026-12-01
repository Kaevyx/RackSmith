import assert from 'node:assert/strict';
import {passwordAssessment} from '../lib/password-policy.mjs';
assert.equal(passwordAssessment('').valid,false);
assert.equal(passwordAssessment('Short!12').valid,false);
assert.equal(passwordAssessment('a'.repeat(24)).valid,false);
assert.equal(passwordAssessment('Password123456789!').valid,false);
assert.equal(passwordAssessment('Long enough but spaces!').valid,false);
assert.equal(passwordAssessment('A'.repeat(129)).valid,false);
const strong=passwordAssessment('Cobalt!Meadow73_Falcon-Cloud');assert.equal(strong.valid,true);assert.equal(strong.strength,'Strong');assert.equal(strong.checks.every(x=>x.met),true);
assert.equal(passwordAssessment('New-fixture-password-12345').valid,true);
assert.equal(passwordAssessment('orchard-river-cloud-lantern').valid,true);
console.log('Password policy: length, supported characters, common/repeated password rejection, shared requirements and strength estimates passed.');

const rejected={reported:'password1234password1234',caseVariant:'Password1234PASSWORD1234',separated:'password1234-password1234!',leet:'P@ssw0rd!P@ssw0rd!',commonWithSymbols:'Password@1234567890123456',keyboard:'qwertyuiopasdfghjkl',alphabet:'abcdefghijklmnopqrstuvwxyz',dates:'2026202620262026',appName:'RackSmith@20262026!',publishedExample:'correcthorsebatterystaple',strongRepeated:'Cobalt!Meadow73_Falcon-Cloud'.repeat(2),changedNumbers:'sunshine1234sunshine5678'};
for(const [name,value] of Object.entries(rejected)){const assessment=passwordAssessment(value);assert.equal(assessment.valid,false,name);assert.ok(assessment.score<3,name);assert.notEqual(assessment.strength,'Good',name);assert.notEqual(assessment.strength,'Strong',name);assert.ok(assessment.feedback,name)}
assert.equal(passwordAssessment('7af09c82b631e4d590af6c27e918b3d4').valid,true);
console.log('Dictionary/pattern regression cases passed: reported password, repeated/case/separator variants, common words with affixes, leet, keyboard/alphabet sequences, dates and site names.');
