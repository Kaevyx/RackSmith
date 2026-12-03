import assert from 'node:assert/strict';
import {fullChangelogUrl,releaseNoteLines} from '../lib/release-changelog.mjs';
const url='https://github.com/Kaevyx/RackSmith/compare/v1.0.9...v1.0.10';
assert.equal(fullChangelogUrl('**Full Changelog**: '+url),url);
assert.equal(fullChangelogUrl('[Full Changelog]('+url+')'),url);
assert.equal(fullChangelogUrl('Full Changelog: javascript:alert(1)'),null);
assert.equal(fullChangelogUrl('Full Changelog: https://github.com.evil.invalid/Kaevyx/RackSmith/compare/a...b'),null);
assert.equal(fullChangelogUrl('Full Changelog: https://github.com/Someone/Other/compare/a...b'),null);
assert.equal(fullChangelogUrl('Release Notes'),null);
console.log('Changelog links: raw/Markdown links, repository scope and unsafe URL rejection passed.');

const other='https://github.com/Kaevyx/RackSmith/compare/v1.0.10...v1.0.11';
const notes=['# Release Notes','A useful change.','[Full Changelog]('+url+')','**Full Changelog**: '+url,'Full Changelog: '+other];
assert.deepEqual(releaseNoteLines(notes.join('\r\n')),notes.filter((_,i)=>i!==3));
assert.deepEqual(releaseNoteLines(''),['']);
console.log('Duplicate raw/Markdown changelog URLs are removed; prose and distinct links are preserved.');
