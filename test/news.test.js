import test from 'node:test';
import assert from 'node:assert/strict';
import { NEWS, newsView } from '../public/views/news.js';

test('что нового: даты верные и идут от новых к старым, пустых записей нет', () => {
  const days = NEWS.map(([d]) => d);
  assert.deepEqual(days, [...new Set(days)].sort().reverse());
  assert.ok(days.every((d) => /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d))));
  assert.ok(NEWS.every(([, items]) => items.length && items.every((x) => x.length === 2 && x.every(Boolean))));
  assert.match(newsView(), /25 декабря/);
});
