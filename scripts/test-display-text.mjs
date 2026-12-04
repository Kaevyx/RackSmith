import fs from 'node:fs';
import assert from 'node:assert/strict';
import ts from 'typescript';
const source=ts.transpileModule(fs.readFileSync(new URL('../lib/display-text.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
const {displayLabel}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
for(const value of ['hdd','Hdd','HDD'])assert.equal(displayLabel(value),'HDD');
for(const value of ['ssd','Ssd','SSD'])assert.equal(displayLabel(value),'SSD');
assert.equal(displayLabel('hdd_and_ssd'),'HDD And SSD');assert.equal(displayLabel('online'),'Online');
console.log('Storage acronym labels passed: HDD/SSD casing variants and combined labels.');
