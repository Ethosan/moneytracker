// December Wrapped. IDs in links are stable and refer only to this public vocabulary.
var Wrapped = (function () {
  'use strict';
  var names = {
    squirrel: 'The Squirrel', seasonal: 'The Seasonal Spender', whale: 'The Whale',
    spender: 'The Big Spender', owl: 'The Weekend Warrior', foodie: 'The Foodie',
    habit: 'The Creature of Habit', treats: 'The Little Treat Collector',
    coaster: 'The Roller Coaster Rider', ghost: 'The Disappearing Act',
    minimal: 'The Minimalist', steady: 'The Balanced One', explorer: 'The Explorer',
    chick: 'The Early Bird'
  };
  var awards = {
    taps: 'A Thousand Taps', treats: 'Just One More Treat', twenty: 'The 20bucks Loyalist',
    busy: 'Your Wallet Filed a Complaint', repeat: 'Same Price, Different Day',
    payday: 'Payday Rush', peak: 'Main Character Month', streak: 'On a Roll',
    variety: 'The Grand Tour', week: 'All Week Long', debut: 'Opening Act'
  };

  function profile(rows, cats, end, s) {
    var year = Money.wrappedYear(end);
    if (!year || !s) return null;
    var entries = rows.filter(function (t) { return t.d.slice(0, 4) === year && t.d <= end; });
    var expenses = entries.filter(function (t) { return Money.wrappedExpense(t, end); });
    var active = s.months.filter(Boolean), peak = Math.max.apply(null, active);
    var weekend = s.weekdays[0] + s.weekdays[6], large = 0;
    var repeatedDays = new Set(), daily = new Map(), paydays = new Set();
    var months = Array.from({ length: 12 }, function () { return { days: new Set(), income: 0 }; });
    entries.forEach(function (t) {
      if (t.t !== 'inc' || Money.catKind(cats, t.cat) !== 'earned') return;
      months[+t.d.slice(5, 7) - 1].income += Math.round(t.amt * 100);
      if (/\b(salary|paycheck|paycheque|wages)\b/i.test(t.cat)) paydays.add(t.d);
    });
    var amounts = expenses.map(function (t) {
      var cents = Math.round(Money.ea(t) * 100);
      months[+t.d.slice(5, 7) - 1].days.add(t.d);
      daily.set(t.d, (daily.get(t.d) || 0) + cents);
      if (cents === Math.round(s.price * 100)) repeatedDays.add(t.d);
      if (cents >= 10000) large++;
      return cents;
    }).sort(function (a, b) { return b - a; });
    var dates = Array.from(daily.keys()).sort(), gap = 0, streak = 1, run = 1;
    for (var i = 1; i < dates.length; i++) {
      var diff = (Date.parse(dates[i]) - Date.parse(dates[i - 1])) / 86400000;
      gap = Math.max(gap, diff - 1);
      run = diff === 1 ? run + 1 : 1;
      streak = Math.max(streak, run);
    }
    var matches = [], earned = [];
    function match(id, reason) { matches.push({ id: id, reason: reason }); }
    function award(id, reason) { earned.push({ id: id, reason: reason }); }
    var total = Math.round(s.total * 100), topThree = Money.sum(amounts.slice(0, 3));
    var paired = months.filter(function (m) { return m.days.size >= 5 && m.income > 0; });
    var saved = months.filter(function (m, j) {
      return m.days.size >= 5 && m.income > 0 && Math.round(s.months[j] * 100) * 10 <= m.income * 7;
    }).length;
    var income = Money.sum(months, function (m) { return m.income; });
    // Specific patterns come first. The comparisons use personal spending before paybacks.
    if (s.count >= 10 && s.days >= 4) {
      if (paired.length >= 6 && saved >= 6 && saved * 4 >= paired.length * 3 && total * 10 <= income * 7)
        match('squirrel', 'You spent 70% or less of your earnings in ' + saved + ' months.');
      if (s.count >= 20 && topThree * 2 >= total)
        match('whale', 'Three purchases made up at least half of your spending. That’s a big splash.');
      if (active.length >= 6 && Math.round(peak * 100) * 100 >= total * 35)
        match('seasonal', 'One month accounted for at least 35% of your spending. Your wallet had a peak season.');
      if (large >= 5 && large * 4 >= s.count)
        match('spender', large + ' of your ' + s.count + ' purchases cost $100 or more.');
      if (s.count >= 20 && weekend * 2 > s.count)
        match('owl', 'Over half your purchases happened on weekends.');
      if (/^[^a-z0-9]*(food(?: (?:&|and) (?:drinks?|beverages?))?|dining(?: out)?|restaurants?|meals?|eating out)$/i.test(s.categories[0].name) &&
          Math.round(s.categories[0].amount * 100) * 100 >= total * 35 && (!s.categories[1] || s.categories[0].amount > s.categories[1].amount))
        match('foodie', 'Food took first place with at least 35% of spending.');
      if (repeatedDays.size >= 5 && s.repeats * 5 >= s.count)
        match('habit', 'The same price popped up on ' + repeatedDays.size + ' different days.');
      if (s.count >= 20 && s.under20 * 5 >= s.count * 3)
        match('treats', 'At least six in ten purchases cost under $20.');
      if (gap >= 30 && active.length >= 3)
        match('ghost', 'You had a ' + gap + '-day gap between recorded purchases.');
      if (active.length >= 6 && s.count <= 4 * active.length && s.total <= 100 * active.length)
        match('minimal', 'You averaged at most four purchases and $100 per active month.');
      if (active.length >= 6 && Math.round(peak * 100) >= Math.round(Math.min.apply(null, active) * 100) * 3)
        match('coaster', 'Your peak month cost at least triple your lowest active month.');
      if (s.categories.length >= 4 && Math.round(s.categories[0].amount * 100) * 100 <= total * 35)
        match('steady', 'No category took more than 35% of your spending.');
      if (s.categories.length >= 3)
        match('explorer', 'You explored ' + s.categories.length + ' spending categories.');
    }
    if (!matches.length && s.count >= 10 && s.days >= 4) match('habit', 'You kept your purchases within ' + (s.categories.length === 1 ? 'one category' : 'two categories') + '.');
    if (!matches.length) match('chick', 'A few more purchases could change your character.');

    if (s.count >= 1000) award('taps', 'You logged at least 1,000 purchases.');
    if (s.under20 >= 500) award('treats', 'At least 500 purchases cost you under $20.');
    if (s.exact20) award('twenty', s.exact20 === 1 ? 'One purchase came to exactly $20.' : s.exact20 + ' purchases came to exactly $20.');
    // Use complete, non-overlapping three-day windows after recorded salary dates.
    var rushes = 0, last = '';
    Array.from(paydays).sort().forEach(function (date) {
      var through = addDays(date, 3);
      if (date <= last || through > end) return;
      last = through;
      var subtotal = 0;
      for (var d = 1; d <= 3; d++) subtotal += daily.get(addDays(date, d)) || 0;
      if (subtotal * dates.length >= 6 * total) rushes++;
    });
    if (rushes >= 3) award('payday', 'After ' + rushes + ' paydays, you spent at least six times your usual daily amount in three days.');
    if (s.busiestCount >= 5) award('busy', 'You logged ' + s.busiestCount + ' purchases in a single day.');
    if (repeatedDays.size >= 5) award('repeat', 'One price appeared on ' + repeatedDays.size + ' different days.');
    if (streak >= 7) award('streak', 'You logged purchases for ' + streak + ' days in a row.');
    if (active.length >= 3 && active.filter(function (v) { return v === peak; }).length === 1)
      award('peak', 'You spent the most in ' + new Date(2000, s.months.indexOf(peak), 1).toLocaleString('en-SG', { month: 'long' }) + '.');
    if (s.categories.length >= 5) award('variety', 'You logged purchases in ' + s.categories.length + ' categories.');
    if (s.weekdays.every(Boolean)) award('week', 'You logged purchases on every day of the week.');
    if (!earned.length) award('debut', 'You logged your first purchase of the year.');
    return { traits: matches.slice(0, 2), badges: earned.slice(0, 3),
      smallTotal: Money.sum(amounts.filter(function (cents) { return cents < 2000; })) / 100 };
  }
  // Each character has its own silhouette and accessory. No external images or fonts.
  function avatar(id) {
    var ink = '#191635', cream = '#fff6dd', gold = '#ffcd49', rose = '#ff8093';
    var colors = { squirrel:'#ed8953', seasonal:'#e9faff', whale:'#78cdfa', spender:'#ffb9dd',
      owl:'#b59bff', foodie:cream, habit:'#b1ec91', treats:'#ffbb73', coaster:'#a4eaf4',
      ghost:'#faf8ff', minimal:'#e1e8fa', steady:'#ffd379', explorer:'#f38c4c', chick:gold };
    function path(d, fill) { return '<path d="' + d + '" fill="' + (fill || 'none') + '"/>'; }
    function dot(x, y, r, fill) { return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + fill + '"/>'; }
    function pair(shape) { return shape + '<g transform="translate(240 0) scale(-1 1)">' + shape + '</g>'; }
    var fur = colors[id], behind = '', front = '', mask = '', face = '';
    var head = path('M48 119C48 34 192 34 192 119C202 202 38 202 48 119Z', fur);
    switch (id) {
      case 'squirrel':
        behind = path('M165 160C259 149 232 13 174 41C143 58 175 92 195 70Q202 114 154 118Z', fur) +
          pair(path('M65 85Q47 4 98 66Z', fur));
        mask = '<g stroke="none">' + pair(dot(93,141,25,cream)) + '</g>';
        front = path('M107 137v13h13v-13h13v13h-13', 'white') + path('M95 62l9 18 8-20m14 0 9 20 8-18',ink);
        break;
      case 'seasonal':
        behind = pair(path('M63 93Q9 61 62 53Q86 55 86 74Z',fur));
        front = path('M63 76C72 1 165 0 178 76Z','#fe655f') + dot(121,25,14,cream) +
          path('M62 63Q120 49 178 63Q194 68 179 84Q120 74 61 84Q46 74 62 63Z','#ff9980');
        break;
      case 'whale':
        behind = path('M167 125Q212 130 205 88Q178 85 182 60Q203 61 211 77Q217 52 235 55Q240 85 217 90Q222 162 162 161Z',fur) +
          path('M116 62Q115 26 86 43Q88 12 119 34Q131 4 153 23Q130 28 126 61Z','#90ecff');
        mask = path('M49 128Q120 155 191 128Q184 181 120 180Q55 179 49 128Z',cream);
        break;
      case 'spender':
        behind = pair(path('M65 89Q20 9 91 62Z',fur));
        front = path('M81 59L71 25L102 44L120 14L138 44L169 25L159 59Z',gold) +
          path('M81 137C81 106 159 106 159 137C159 165 81 165 81 137Z',rose) + pair(dot(108,136,4,ink));
        break;
      case 'owl':
        head = path('M49 104L42 43L89 65Q120 53 151 65L198 43L191 104C213 210 27 210 49 104Z',fur);
        mask = pair(dot(88,107,31,cream));
        front = path('M107 128L120 146L133 128L120 121Z',gold);
        break;
      case 'foodie':
        behind = pair(dot(64,73,25,ink));
        mask = pair(dot(90,108,21,ink));
        front = path('M87 73L82 55C42 53 61 9 92 28C103 1 139 3 148 28C184 9 194 56 158 55L153 73Z','white') +
          path('M87 59H153M112 46L109 32M128 46L131 32');
        break;
      case 'habit':
        behind = pair(dot(89,65,29,fur));
        mask = pair(dot(90,102,26,cream));
        front = path('M115 101Q120 96 125 101');
        break;
      case 'treats':
        behind = pair(path('M73 75C-2 73 25 189 64 137L96 71Z','#bd6e46'));
        front = path('M81 62Q115 28 159 62Q152 80 134 63Q117 88 105 65Q86 78 81 62Z',cream) +
          path('M120 47Q112 19 136 18') + dot(119,42,13,'#ff545a');
        break;
      case 'coaster':
        behind = pair(path('M78 79C7 14 93-34 104 66Z',fur));
        front = path('M52 92Q120 76 188 92M111 105H129') + pair(dot(89,104,23,'#fff')) +
          pair(path('M76 105q14-17 25 0'));
        break;
      case 'ghost':
        head = path('M48 177V111C48 26 192 26 192 111V177Q169 146 144 177Q120 150 96 177Q71 146 48 177Z',fur);
        front = path('M75 71L61 50L134 35L149 59Z',ink) + path('M49 77L162 52');
        break;
      case 'minimal':
        behind = pair(dot(66,67,25,fur));
        front = pair(path('M79 108q10 10 20 0'));
        break;
      case 'steady':
        behind = pair(path('M54 96L49 42L96 62Z',fur));
        front = path('M120 55V24M86 24H154') + pair(path('M86 24L70 45Q86 62 102 45Z',cream));
        break;
      case 'explorer':
        behind = pair(path('M54 93L39 28L103 67Z',fur));
        mask = path('M49 124Q94 112 120 139Q146 112 191 124Q184 181 120 180Q56 179 49 124Z',cream);
        front = path('M70 62Q120 0 170 62Z','#6fb897') + path('M52 71Q120 48 188 71Q120 82 52 71Z','#a3eaba');
        break;
      case 'chick':
        behind = path('M101 69Q61 3 119 43Q161 1 139 68Z',gold);
        front = path('M99 130Q120 108 141 130Q120 152 99 130Z','#fb8852');
    }
    if (id !== 'minimal' && id !== 'coaster') {
      face = '<g class="wr-eyes">' + pair(dot(90,106,8,ink) + '<circle cx="88" cy="103" r="3" stroke="none" fill="white"/>') + '</g>';
    }
    if (['chick','spender','owl'].indexOf(id) === -1) face += path('M106 129Q120 145 134 129');
    var cheeks = pair('<ellipse cx="74" cy="130" rx="10" ry="6" stroke="none" fill="' + rose + '"/>');
    return '<svg aria-hidden="true" class="wr-avatar" viewBox="0 0 240 200" stroke="' + ink + '" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">' +
      '<ellipse fill="' + ink + '" stroke="none" opacity=".15" cx="120" cy="189" rx="60" ry="6"/><g class="wr-character">' +
      behind + head + mask + cheeks + face + front + '</g></svg>';
  }

  // Only enum keys from the fixed dictionaries above can travel in a personality card.
  function encode(profile, year, demo) {
    return [year, 'p', profile.traits.map(function (t) { return t.id; }).join('-'),
      profile.badges.map(function (b) { return b.id; }).join('-'), demo ? '1' : '0'].join('.');
  }
  function readCard(code, end) {
    var parts = /^(\d{4})\.p\.([a-z]+(?:-[a-z]+)?)\.([a-z]+(?:-[a-z]+){0,2})\.([01])$/.exec(code);
    if (!parts || parts[1] !== Money.wrappedYear(end)) return '';
    var ids = parts[2].split('-'), badges = parts[3].split('-');
    function valid(list, dictionary) {
      return new Set(list).size === list.length && list.every(function (id) { return Object.prototype.hasOwnProperty.call(dictionary, id); });
    }
    if (!valid(ids, names) || !valid(badges, awards)) return '';
    return { ids: ids, badges: badges, demo: parts[4] === '1', year: parts[1] };
  }
  function card(code, end) {
    if (!code.includes('.p.')) {
      var old = /^(\d{4})\.(low|high|100|[1-9]?\d)\.([0-7])\.([01])$/.exec(code);
      if (!old || old[1] !== Money.wrappedYear(end)) return '';
      var day = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][+old[3]];
      var pct = old[2] === 'low' ? '&lt;1' : old[2] === 'high' ? '&gt;99' : old[2];
      return '<div class="wr-card"><b>' + (old[4] === '1' ? 'Demo · ' : '') + old[1] + ' · 20bucks Wrapped</b>' +
        '<strong>' + pct + '%</strong>of my purchases cost me under $20.<p>' +
        (day ? 'Most purchases on ' + day + 's.' : 'Several days tied for first.') + '</p></div>';
    }
    var info = readCard(code, end);
    if (!info) return '';
    var ids = info.ids, badges = info.badges;
    return '<div class="wr-card wr-id"><b>' + (info.demo ? 'Demo · ' : '') + info.year + ' · 20bucks Wrapped</b>' +
      avatar(ids[0]) + '<strong>' + names[ids[0]] + '</strong>' + (ids[1] ? '<p>Runner-up · ' + names[ids[1]] + '</p>' : '') +
      '<ul>' + badges.map(function (id) { return '<li>' + awards[id] + '</li>'; }).join('') + '</ul></div>';
  }
  return { profile: profile, names: names, awards: awards, avatar: avatar, encode: encode, readCard: readCard, card: card };
})();
