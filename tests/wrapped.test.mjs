import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const ctx = {};
vm.runInNewContext(fs.readFileSync(new URL('../js/money.js', import.meta.url), 'utf8'), ctx);
const { Money } = ctx;
const end = '2026-12-27';
const row = (d, amt, cat = 'Food') => ({ t: 'exp', d, amt, cat });

test('Wrapped includes today, ignores income, transfers and future rows, and isolates years', () => {
  const rows = [row('2025-12-31', 8), row('2026-01-01', 20), row(end, 19.99),
    row('2026-12-28', 70), row('2027-01-01', 50),
    { ...row(end, 50), t: 'inc' }, { ...row(end, 100), t: 'xfer' }];
  assert.deepEqual([...Money.spendingYears(rows, end)], ['2026', '2025']);
  const s = Money.wrapped(rows, '2026', end);
  assert.equal(s.total, 39.99);
  assert.equal(s.under20, 1);
  assert.equal(s.months[0], 20);
  assert.equal(s.months[11], 19.99);
  assert.equal(s.weekdays[0], 1);
  assert.equal(Money.wrapped(rows, '2025', end).total, 8);
  assert.equal(Money.wrapped(rows, '2027', end), null);
});

test('Wrapped counts personal shares, distinct dates and tied categories to the cent', () => {
  const rows = [{ ...row(end, 80), split: { mine: 0 } }];
  assert.equal(Money.spendingYears(rows, end).length, 0);
  rows.push({ ...row(end, 80), split: { mine: 0.3 } }, row(end, 0.1, 'Bus'), row(end, 0.2, 'Bus'));
  const s = Money.wrapped(rows, '2026', end);
  assert.equal(s.count, 3);
  assert.equal(s.under20, 3);
  assert.equal(s.days, 1);
  assert.equal(s.total, 0.6);
  assert.equal(s.categories[0].name, 'Bus');
  assert.equal(s.categories[0].amount, s.categories[1].amount);
});
