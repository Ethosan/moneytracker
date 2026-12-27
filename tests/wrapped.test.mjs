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
  vm.runInNewContext(source.slice(source.indexOf('function wrapCard('), source.indexOf('function wrapLanding(')), scope);
  const code = '2026.64.6.0';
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

for (const file of ['dates', 'wrapped']) {
  vm.runInNewContext(fs.readFileSync(new URL('../js/' + file + '.js', import.meta.url), 'utf8'), ctx);
}
const { Wrapped } = ctx;
const cats = [{ name: 'Salary', kind: 'earned' }, { name: 'Refund', kind: 'reimb' }];
const profile = rows => Wrapped.profile(rows, cats, end, Money.wrapped(rows, end));
const ids = list => Array.from(list, item => item.id);
const day = (month, n) => '2026-' + String(month).padStart(2, '0') + '-' + String(n).padStart(2, '0');
const series = (n, amount, category = 'Shopping') => Array.from({ length: n }, (_, i) =>
  row(day(1 + Math.floor(i / 25), 1 + i % 25), amount(i), category));
const salary = m => ({ ...row(day(m, 1), 1000, 'Salary'), t: 'inc' });

test('Saver needs six well-recorded months of real earnings and spending', () => {
  const months = [1, 2, 3, 4, 5, 6];
  const costs = months.flatMap(m => [1, 2, 3, 4, 5].map(d => row(day(m, d), 140, 'Shopping')));
  const pay = months.map(salary);
  assert.equal(profile([...costs, ...pay]).traits[0].id, 'squirrel');
  for (const rows of [costs, [...costs, ...pay.slice(1)], [...costs, ...pay.map(t => ({ ...t, cat: 'Refund' }))],
    [...costs.slice(1), ...pay], [...costs, ...pay, row(end, 0.01)]]) {
    assert.ok(!ids(profile(rows).traits).includes('squirrel'));
  }
});

test('Personality cutoffs respect split shares, focused categories and sparse histories', () => {
  assert.equal(profile([]), null);
  assert.deepEqual(ids(profile([row(end, 10000)]).traits), ['chick']);
  const split = series(20, i => 100 + i).map((t, i) => ({ ...t, split: { mine: i + 1 } }));
  assert.equal(profile(split).traits[0].id, 'treats');
  assert.equal(profile(split).smallTotal, 190);
  assert.equal(profile(series(20, i => 100 + i)).traits[0].id, 'spender');
  assert.equal(profile(series(20, i => i === 0 ? 9999 : i + 1)).traits[0].id, 'whale');
  assert.equal(profile(series(20, () => 7)).traits[0].id, 'habit');
  assert.equal(profile(series(20, i => 1 + i, '🍜 Food')).traits[0].id, 'foodie');
  assert.ok(!ids(profile(series(20, i => 1 + i, 'Pet food')).traits).includes('foodie'));
  const seasonal = [1, 2, 3, 4, 5, 6].flatMap(m => [1, 2, 3, 4, 5].map(d => row(day(m, d), m === 6 ? 65 : 20)));
  assert.equal(profile(seasonal).traits[0].id, 'seasonal');
});

test('Earned medals are capped and calculated from current personal spending', () => {
  const rows = series(1001, i => 1 + i % 20);
  // Keep all 1,001 purchases in this year.
  rows.forEach((t, i) => { t.d = day(1 + i % 11, 1 + i % 25); });
  assert.deepEqual(ids(profile(rows).badges), ['taps', 'treats', 'twenty']);
  const pay = [1, 2, 3].map(salary);
  const expenses = [1, 2, 3].flatMap(m => Array.from({ length: 15 }, (_, i) =>
    row(day(m, i + 2), i === 0 ? 100 : 1)));
  assert.ok(ids(profile([...expenses, ...pay]).badges).includes('payday'));
  assert.ok(!ids(profile([...expenses, ...pay.slice(1)]).badges).includes('payday'));
  assert.ok(!ids(profile([...expenses, ...pay.map(t => ({ ...t, cat: 'Refund' }))]).badges).includes('payday'));
});

test('Personality cards expose only known character and award IDs, including for demo ledgers', () => {
  const result = profile(series(25, i => i + 1, 'Private shop'));
  const code = Wrapped.encode(result, '2026', true);
  assert.match(code, /^2026\.p\.treats\.twenty-streak-week\.1$/);
  const card = Wrapped.card(code, end);
  assert.match(card, /Demo/);
  assert.match(card, /The Little Treat Collector/);
  assert.doesNotMatch(card, /Private shop|\$|325/);
  assert.equal(Wrapped.card(code, '2027-12-01'), '');
  assert.equal(Wrapped.card(code, '2026-11-30'), '');
  for (const invalid of ['constructor', 'unknown', 'treats-treats', '<svg>']) {
    assert.equal(Wrapped.card('2026.p.' + invalid + '.debut.0', end), '');
    assert.equal(Wrapped.card('2026.p.chick.' + invalid + '.0', end), '');
  }
  for (const id of Object.keys(Wrapped.names)) {
    assert.match(Wrapped.avatar(id), /<svg/);
    assert.doesNotMatch(Wrapped.avatar(id), /undefined/);
    assert.ok(Wrapped.card('2026.p.' + id + '.debut.0', end));
  }
});
