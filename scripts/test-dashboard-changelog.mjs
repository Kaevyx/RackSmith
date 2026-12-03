import assert from 'node:assert/strict';
import {changelogPreview} from '../lib/dashboard-changelog.mjs';
assert.deepEqual(changelogPreview(''),{summary:null,highlights:[]});
const notes='# RackSmith v1.3.2\n\n## Docker Controls\nManage **your containers**.\n\n```bash\nsudo example-command\n```\n\n## Accurate History\nHistory details.\n\n## Validation\nTests passed.\n\n[Full Changelog](https://github.com/Kaevyx/RackSmith/compare/a...b)';
assert.deepEqual(changelogPreview(notes),{summary:'Manage your containers.',highlights:['Docker Controls','Accurate History']});
assert.deepEqual(changelogPreview('# Release\n- **First** improvement\n- Second improvement').highlights,['First improvement','Second improvement']);
assert.equal(changelogPreview('## A\n## A\n## B\n## C\n## D').highlights.length,3);
assert.equal(changelogPreview(notes).highlights.some(x=>x.includes('command')),false);
console.log('Changelog preview: actual headings, safe plaintext, code exclusion, deduplication and empty states passed.');
