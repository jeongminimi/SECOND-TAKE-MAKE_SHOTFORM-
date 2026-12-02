'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('../src/db');
const { loadTemplate, drawTemplate } = require('../src/render/templateEngine');
const { shapeEdit } = require('../src/edit/editVideo');
const { makeEnv } = require('./helpers');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'src', 'web', 'public', name), 'utf8');

test('text_offsets is nullable JSON on reels and editor rows', () => {
  const db = openDb(':memory:');
  const reels = db.prepare('PRAGMA table_info(reels)').all().find((c) => c.name === 'text_offsets');
  const edits = db.prepare('PRAGMA table_info(edits)').all().find((c) => c.name === 'text_offsets');
  assert.ok(reels && edits);
  assert.equal(reels.notnull, 0);
  assert.equal(edits.notnull, 0);
});

test('renderer applies one offset without changing the flow of other elements', () => {
  const tpl = loadTemplate('clip-large');
  const data = { brand: 'A', accent: '0x2EC4B6', tag: 'COVER', headline: 'Headline', performerLine: 'Performer', koLine: 'Korean', why: 'Why', footer: 'Footer', credit: 'Credit' };
  const capture = () => ({ texts: [], boxes: [], text(s, opts) { this.texts.push([s, opts]); }, box(...a) { this.boxes.push(a); }, chain() { return ''; } });
  const base = capture(); const moved = capture();
  drawTemplate(base, tpl, data, { accent: '0x2EC4B6', duration: 20 });
  drawTemplate(moved, tpl, data, { accent: '0x2EC4B6', duration: 20, textOffsets: { headline: { dx: 0, dy: -40 } } });
  const b = base.texts.find((x) => x[0] === 'Headline');
  const m = moved.texts.find((x) => x[0] === 'Headline');
  assert.ok(b && m);
  assert.equal(m[1].y, b[1].y - 40);
  const otherB = base.texts.find((x) => x[0] === 'Performer');
  const otherM = moved.texts.find((x) => x[0] === 'Performer');
  assert.equal(otherM[1].y, otherB[1].y);
});

test('editor and renderer both carry the same offset payload and clamp it at render time', () => {
  const edit = read('edit.js');
  const compose = read('compose.js');
  const engine = fs.readFileSync(path.join(__dirname, '..', 'src', 'render', 'templateEngine.js'), 'utf8');
  assert.match(edit, /text_offsets: E\.textOffsets/);
  assert.match(compose, /offsetOf\(el\.bind\)/);
  assert.match(engine, /textOffsets = null/);
  assert.match(engine, /bounded\(cursor \+ offset\.dy/);
});

test('changing shape clears offsets in the browser before the new panel is drawn', () => {
  const edit = read('edit.js');
  assert.match(edit, /E\.textOffsets = \{\};/);
  assert.match(edit, /모양을 바꿔서 글자 위치가 처음으로 돌아갔습니다/);
});
