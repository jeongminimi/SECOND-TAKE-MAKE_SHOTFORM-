'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const edit = fs.readFileSync(path.join(__dirname, '..', 'src', 'web', 'public', 'edit.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'web', 'public', 'index.html'), 'utf8');

test('editor panel has five tabs and keeps actions outside tab panes', () => {
  for (const label of ['글자', '모양·위치', '올릴 글', '보기', '지난 작업']) assert.match(edit, new RegExp(label));
  assert.match(edit, /data-tab="\$\{id\}"/);
  assert.match(edit, /id="make"/);
  assert.match(edit, /id="export"/);
  assert.match(edit, /id="state"/);
  assert.match(html, /id="notice"/, 'notice remains in index.html outside the panel panes');
});

test('tab changes only toggle visibility and do not call panelHtml', () => {
  const tabHandler = edit.slice(edit.indexOf("const tab = t.closest('[data-tab]')"), edit.indexOf("const sw = t.closest('[data-accent]')"));
  assert.doesNotMatch(tabHandler, /panelHtml\(\)/);
  assert.match(tabHandler, /classList\.toggle\('active'/);
});
