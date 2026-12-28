const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeBoxConstruction } = require('../src/utils/boxConstruction');

test('legacy and omitted values default to a regular stitched box', () => {
  assert.deepEqual(normalizeBoxConstruction(), { constructionType: 'regular', jointType: 'stitched', dieReference: '' });
  assert.deepEqual(normalizeBoxConstruction({ constructionType: 'regular' }), { constructionType: 'regular', jointType: 'stitched', dieReference: '' });
});

test('die-cut boxes retain their die reference and selected joint', () => {
  assert.deepEqual(normalizeBoxConstruction({ constructionType: 'die_cut', jointType: 'locking', dieReference: 'DC-APPLE-04' }), { constructionType: 'die_cut', jointType: 'locking', dieReference: 'DC-APPLE-04' });
  assert.deepEqual(normalizeBoxConstruction({ constructionType: 'die_cut', jointType: 'stitched', dieReference: 'DIE-22' }), { constructionType: 'die_cut', jointType: 'stitched', dieReference: 'DIE-22' });
});

test('die reference is mandatory for die-cut boxes', () => {
  assert.throws(() => normalizeBoxConstruction({ constructionType: 'die_cut' }), /die reference/);
});

test('unsupported construction and non-stitched regular joints are rejected', () => {
  assert.throws(() => normalizeBoxConstruction({ constructionType: 'custom' }), /Regular or Die-cut/);
  assert.throws(() => normalizeBoxConstruction({ constructionType: 'regular', jointType: 'glued' }), /currently uses the stitched joint/);
});
