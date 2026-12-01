import assert from 'node:assert/strict';
import {stableVersion,newerVersion} from '../lib/release-version.mjs';
assert.equal(stableVersion('v1.2.3'),'1.2.3');
for(const invalid of ['v1.2.3-beta','latest','1.2','../../1.2.3',null])assert.equal(stableVersion(invalid),null);
assert.ok(newerVersion('1.10.0','1.9.9'));assert.ok(newerVersion('2.0.0','1.99.99'));
assert.equal(newerVersion('1.0.3','1.0.3'),false);assert.equal(newerVersion('1.0.2','1.0.3'),false);
console.log('Stable release selection and semantic version comparisons passed.');
