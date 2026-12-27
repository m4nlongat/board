import test from 'node:test';
import assert from 'node:assert/strict';
import { booksByData } from '../lib/bookorder.js';
test('a priced book outside the catalog gets a column; consensus and opening lines do not', () => {
  const cat = [{ key: 'pin' }, { key: 'dk' }], out = booksByData(cat, [{ dk: {}, newbook: {}, cons: {}, open: {} }]);
  assert.deepEqual(out.map((b) => [b.key, !!b.idle]), [['dk', false], ['newbook', false], ['pin', true]]);
});
