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
  assert.equal(Money.wrappedYear(end), '2026');
  const s = Money.wrapped(rows, end);
  assert.equal(s.total, 39.99);
  assert.equal(s.under20, 1);
  assert.equal(s.months[0], 20);
  assert.equal(s.months[11], 19.99);
  assert.equal(s.weekdays[0], 1);
  assert.equal(Money.wrapped(rows, '2025-12-31').total, 8);
  assert.equal(Money.wrapped(rows, '2027-01-01'), null);
});

test('Wrapped counts personal shares, distinct dates and tied categories to the cent', () => {
  const rows = [{ ...row(end, 80), split: { mine: 0 } }];
  assert.equal(Money.wrapped(rows, end), null);
  rows.push({ ...row(end, 80), split: { mine: 0.3 } }, row(end, 0.1, 'Bus'), row(end, 0.2, 'Bus'));
  const s = Money.wrapped(rows, end);
  assert.equal(s.count, 3);
  assert.equal(s.under20, 3);
  assert.equal(s.days, 1);
  assert.equal(s.total, 0.6);
  assert.equal(s.categories[0].name, 'Bus');
  assert.equal(s.categories[0].amount, s.categories[1].amount);
});

test('Only current-year purchases qualify, from December 1 through December 31', () => {
  const rows = [row('2026-01-01', 5)];
  assert.equal(Money.wrapped(rows, '2026-11-30'), null);
  assert.equal(Money.wrapped(rows, '2026-12-01').total, 5);
  assert.equal(Money.wrapped(rows, '2026-12-31').total, 5);
  assert.equal(Money.wrapped(rows, '2027-01-01'), null);
  assert.equal(Money.wrapped(rows, '2027-12-01'), null);
});

test('Funny facts count repeated prices, exact twenties and busy days using personal shares', () => {
  const rows = Array.from({ length: 4 }, () => row(end, 2.55));
  rows.push({ ...row(end, 45), split: { mine: 20 } }, row('2026-12-01', 20));
  const s = Money.wrapped(rows, end);
  assert.equal(s.exact20, 2);
  assert.equal(s.repeats, 4);
  assert.equal(s.price, 2.55);
  assert.equal(s.busiest, end);
  assert.equal(s.busiestCount, 5);
  assert.equal(s.under20, 4);
});

test('Shared cards use a fixed set of fields, expire and reject arbitrary text', () => {
  const source = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const scope = { Money, today: () => end, DEMO: false };
  vm.runInNewContext(source.slice(source.indexOf('function wrapSnapshot('), source.indexOf('function wrapLanding(')), scope);
  const stats = { count: 1039, under20: 661, weekdays: [1, 2, 3, 4, 5, 6, 1018],
    total: 1234.56, categories: [{ name: 'Private' }] };
  const code = scope.wrapSnapshot(stats, '2026');
  assert.equal(code, '2026.64.6.0');
  assert.match(scope.wrapCard(code), /64%/);
  assert.match(scope.wrapCard(code), /Saturdays/);
  for (const invalid of ['2025.64.6.0', '2026.101.0.0', '2026.64.8.0', code + '<script>']) {
    assert.equal(scope.wrapCard(invalid), '');
  }
  scope.today = () => '2026-11-30';
  assert.equal(scope.wrapCard(code), '');
  scope.today = () => '2027-12-01';
  assert.equal(scope.wrapCard(code), '');
});
