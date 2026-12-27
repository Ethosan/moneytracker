(function () {
'use strict';
// ---------- the demo ----------
// index.html?demo opens the app on made-up data (js/demo.js) with no sign-in. It must never touch
// your real copy: everything it stores goes to this tab's sessionStorage under names of its own,
// so it is gone when the tab closes, and the demo never talks to Supabase.
var DEMO = /(^|&)demo(=|&|$)/.test(location.search.slice(1));
var wrapRoute = new URLSearchParams(location.search).get('wrapped');
if (/^\/wrapped\/?$/.test(location.pathname)) wrapRoute = location.hash ? 'card' : '1';
var wrapPending = wrapRoute === '1';
// Capture the entry URL before the auth library consumes an email callback.
var homeVisit = (location.pathname === '/' || location.pathname === '/index.html') &&
  !location.hash && Array.from(new URLSearchParams(location.search).keys()).every(function (key) {
    return /^utm_/.test(key) || key === 'ref';
  });
// Safari with "Block All Cookies" (and Firefox with cookies off) throw on the first touch of localStorage.
// That used to kill the whole script and leave a blank page: fall back to memory and say so once.
var LS_BLOCKED = false;
var LS = DEMO ? demoStorage() : (function () {
  try { var s = window.localStorage; s.getItem('ledger-probe'); return s; } catch (e) { LS_BLOCKED = true; return demoStorage(true); }
})();
function demoStorage(memOnly) {
  var P = 'demo:', ss = null; if (!memOnly) { try { ss = window.sessionStorage; } catch (e) { } }
  var mem = {};
  return {
    getItem: function (k) {
      var v = ss ? ss.getItem(P + k) : (k in mem ? mem[k] : null);
      // your light or dark choice carries into the demo; nothing else of yours is read
      if (v == null && k === 'ledger-theme') { try { v = window.localStorage.getItem(k); } catch (e) { } }
      return v;
    },
    setItem: function (k, v) { if (ss) ss.setItem(P + k, String(v)); else mem[k] = String(v); },
    removeItem: function (k) { if (ss) ss.removeItem(P + k); else delete mem[k]; }
  };
}
function startDemo() {
  if (!(S.meta && S.meta.demo) || !allTx().length) {
    S = window.Demo.build(today()); normalize(); saveLocal(); histSnap();
  }
  store.mode = 'demo'; store.connectBusy = false; setSync('Demo'); render(); ratesMaybe();
}
// Leaving throws the demo's copy away and goes back to the sign-in page.
function demoExit() {
  try { var ss = window.sessionStorage, ks = []; for (var i = 0; i < ss.length; i++) if (ss.key(i).indexOf('demo:') === 0) ks.push(ss.key(i)); ks.forEach(function (k) { ss.removeItem(k); }); } catch (e) { }
  location.href = location.pathname + '?signin';
}
// ---------- helpers ----------
var $ = function (s, r) { return (r || document).querySelector(s); };
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function uid() { return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
// Money maths lives in js/money.js (tested on its own); these pass the app's state to it.
function r2(n) { return Money.r2(n); }
function money(n, dp) {
  if (n == null || isNaN(n)) return '–';
  var d = dp == null ? 2 : dp; // cents everywhere; summaries pass 0 for whole dollars
  var s = Math.abs(n).toLocaleString('en-SG', { minimumFractionDigits: d, maximumFractionDigits: d });
  return (n < 0 ? '−' : '') + '$' + s;
}
// The Month hero's big figure in whole dollars. A minus goes before the $ the way money() writes it
// ("−$7", not "$-7"); the count-up animation runs to the figure without its sign.
function heroBig(v) { var n = Math.round(v); return '<div class="big">' + (n < 0 ? '−' : '') + '<small>$</small><span data-count="' + Math.abs(n) + '">' + Math.abs(n).toLocaleString('en-SG') + '</span></div>'; }
function tone(n) { return n > 0.005 ? 'pos' : n < -0.005 ? 'neg' : ''; }
function signed(n, dp) { return n == null ? '–' : (n > 0 ? '+' : '') + money(n, dp); }
function monthLabel(m, short) { var i = +m.slice(5, 7) - 1; return short ? MN[i] : ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][i] + ' ' + m.slice(0, 4); }
function dayLabel(d) { var dt = new Date(d + 'T00:00:00'); return dt.toLocaleDateString('en-SG', { weekday: 'short', day: 'numeric', month: 'short' }); }
function timeLabel(ms) { return new Date(ms).toLocaleTimeString('en-SG', { hour: 'numeric', minute: '2-digit' }); }
// A balance count's day with the moment it was saved: "Sun, 26 Oct, 2:32 pm". A count is a snapshot of
// that moment, not of the end of its day, so an entry logged later that day is after it (dates.js afterCount).
function countLabel(c) { var t = c && whenMade(c); return dayLabel(c.d) + (t != null ? ', ' + timeLabel(t) : ''); }
// The same for the assistant: "2026-10-26 at 14:32"
function countStamp(c) { var t = c && whenMade(c); return c.d + (t != null ? ' at ' + new Date(t).toTimeString().slice(0, 5) : ''); }
// Is wallet flow or move f (a day plus the entry it came from) after count c?
function flowAfter(c, f) { return Money.flowAfter(c, f); }
// A new entry dated a count's day gets a time just before that count, so it sits inside the count's stretch.
function stampBefore(t, c) { var at = besideCount(c, -1); if (at) t.at = at; return t; }
// Put an entry on the asked side ('before' or 'after') of the balance count made on its day, if there was one.
function stampSide(t, side) { if (!side) return; var ck = checksSorted().filter(function (c) { return c.d === t.d; }).pop(); var at = ck && besideCount(ck, side === 'after' ? 1 : -1); if (at) t.at = at; }
function localZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Singapore'; } catch (e) { return 'Asia/Singapore'; } }
function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
function sum(a, f) { return Money.sum(a, f); }
// A map keyed by names the owner typed (categories, notes, people, wallets): no prototype, so a name
// like "constructor" or "__proto__" is counted like any other and never reaches Object.prototype.
function bag() { return Object.create(null); }
// Every change is recorded as one history entry holding the previous version of just the
// parts that changed (a month of transactions, People, PayLater...). Undo steps back
// through them in order; undoing is itself recorded, so it can be redone.
var HIST = { shadow: {}, list: [], label: '', timer: null, KEY: 'ledger-hist-v1', MAX: 40 };
try { HIST.list = JSON.parse(LS.getItem(HIST.KEY) || '[]'); } catch (e) { HIST.list = []; }
function histDocs() {
  var d = ['meta', 'ledger', 'debts', 'bills', 'checks', 'inbox'], seen = {};
  Object.keys(S.tx).forEach(function (m) { d.push('tx-' + m); });
  Object.keys(HIST.shadow).forEach(function (k) { if (k.indexOf('tx-') === 0) d.push(k); });
  return d.filter(function (k) { if (seen[k]) return false; seen[k] = 1; return true; });
}
function histSnap() { HIST.shadow = {}; histDocs().forEach(function (d) { HIST.shadow[d] = JSON.stringify(bodyFor(d)); }); }
function histSave() {
  while (HIST.list.length > HIST.MAX) HIST.list.pop();
  for (var i = 0; i < 4; i++) {
    try { LS.setItem(HIST.KEY, JSON.stringify(HIST.list)); return; }
    catch (e) { HIST.list = HIST.list.slice(0, Math.max(5, Math.floor(HIST.list.length / 2))); }
  }
}
var DOC_NAME = { meta: 'Settings', ledger: 'Investments', debts: 'People', bills: 'PayLater', checks: 'Balance counts', inbox: 'Imports' };
function docName(d) { return DOC_NAME[d] || (d.indexOf('tx-') === 0 ? monthLabel(d.slice(3)) : d); }
function histDescribe(changed) {
  var parts = [];
  Object.keys(changed).forEach(function (d) {
    if (d.indexOf('tx-') !== 0) { parts.push(docName(d)); return; }
    var was = JSON.parse(changed[d] || 'null'), now = bodyFor(d);
    var a = {}, b = {}; ((was && was.items) || []).forEach(function (t) { a[t.id] = JSON.stringify(t); });
    ((now && now.items) || []).forEach(function (t) { b[t.id] = JSON.stringify(t); });
    var add = 0, del = 0, ed = 0;
    Object.keys(b).forEach(function (id) { if (!a[id]) add++; else if (a[id] !== b[id]) ed++; });
    Object.keys(a).forEach(function (id) { if (!b[id]) del++; });
    var bits = []; if (add) bits.push(add + ' added'); if (ed) bits.push(ed + ' edited'); if (del) bits.push(del + ' deleted');
    // a single entry changed: name it, which is far easier to recognise later
    if (add + ed + del === 1) {
      var id = Object.keys(b).filter(function (k) { return !a[k] || a[k] !== b[k]; })[0] || Object.keys(a).filter(function (k) { return !b[k]; })[0];
      var it = JSON.parse(b[id] || a[id]);
      parts.push((it.note || plain(it.cat) || 'Entry') + ' ' + money(it.amt) + ' ' + (add ? 'added' : ed ? 'edited' : 'deleted'));
      return;
    }
    parts.push(docName(d) + (bits.length ? ': ' + bits.join(', ') : ''));
  });
  return parts.join(' \u00b7 ');
}
function histCommit() {
  HIST.timer = null;
  var changed = {}, n = 0;
  histDocs().forEach(function (d) {
    var now = JSON.stringify(bodyFor(d)), was = HIST.shadow[d] === undefined ? 'null' : HIST.shadow[d];
    if (now !== was) { changed[d] = was; n++; }
  });
  if (!n) { HIST.label = ''; HIST.pending = null; return; }
  var what = histDescribe(changed);
  Object.keys(changed).forEach(function (d) { HIST.shadow[d] = JSON.stringify(bodyFor(d)); });
  var fresh = HIST.label && (HIST.pending || Date.now() - (HIST.labelT || 0) < 2000);
  var e = { id: uid(), t: Date.now(), label: fresh ? HIST.label : 'Edited', what: what, docs: changed };
  if (HIST.pending) { e.kind = HIST.pending.kind; e.of = HIST.pending.of; }
  HIST.list.unshift(e); HIST.label = ''; HIST.pending = null;
  histSave();
}
function histTouch() { if (HIST.ready) { clearTimeout(HIST.timer); HIST.timer = setTimeout(histCommit, 0); } }
function setBody(d, body) {
  if (d === 'meta') { if (body) S.meta = body; }
  else if (d.indexOf('tx-') === 0) { var m = d.slice(3); if (body && body.items && body.items.length) S.tx[m] = body.items; else delete S.tx[m]; }
  else if (d === 'inbox') S.inbox = body ? body.items || [] : [];
  else S[d] = body ? body.entries || [] : [];
  mark(d);
}
function histApply(e, kind) {
  if (HIST.timer) histCommit(); // settle anything in flight first
  HIST.pending = { kind: kind, of: e.id };
  HIST.label = (kind === 'redo' ? 'Redo: ' : 'Undo: ') + e.label.replace(/^(Undo|Redo): /, '');
  Object.keys(e.docs).forEach(function (d) { setBody(d, JSON.parse(e.docs[d])); });
  e.undone = kind !== 'redo';
  if (kind === 'redo') { var orig = HIST.list.filter(function (x) { return x.id === e.of; })[0]; if (orig) orig.undone = false; }
  normalize(); histCommit(); chgReconcile(); render();
}
// Chats aren't part of undo history, so after an undo or redo, set each applied Ask card back
// to what the ledger now shows: undone means Apply is offered again, redone means Applied.
function chgReconcile() {
  var changed = false;
  (S.chats || []).forEach(function (ch) {
    (ch.msgs || []).forEach(function (m) {
      (m.changes || []).forEach(function (c) {
        if (!c.ap || (c.st !== 'done' && c.st !== 'new')) return;
        var x = c.op === 'add' ? (c.tid && findTx(c.tid)) : findTx(c.id), st;
        if (c.op === 'add') st = x ? 'done' : 'new';
        else if (c.op === 'delete') st = x ? 'new' : 'done';
        else st = x && JSON.stringify(chgSig(x)) === JSON.stringify(c.was) ? 'new' : 'done';
        if (st !== c.st) { c.st = st; changed = true; }
      });
    });
  });
  if (changed) mark('chats');
}
// the newest change that has not been undone (skipping the undo records themselves)
function histLast() { return HIST.list.filter(function (e) { return !e.undone && e.kind !== 'undo' && e.kind !== 'redo'; })[0] || null; }
function histRedoable() { var top = HIST.list[0]; return top && top.kind === 'undo' && !top.undone ? top : null; }
function undoLast() { var e = histLast(); if (!e) { toast('Nothing to undo'); return; } histApply(e, 'undo'); toast('Undid: ' + e.label); }
function redoLast() { var u = histRedoable(); if (!u) { toast('Nothing to redo'); return; } histApply(u, 'redo'); toast('Redone'); }
function snapshot() { /* kept for older call sites: history records every change automatically */ }
function agoLabel(t) {
  var s = Math.round((Date.now() - t) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : dayLabel(ymdOf(t));
}
function historySheet() {
  var list = HIST.list, last = histLast(), redo = histRedoable();
  var body = '<div class="actions" style="margin-top:0"><button class="btn ghost" id="hredo"' + (redo ? '' : ' disabled') + '>Redo</button><button class="btn" id="hundo"' + (last ? '' : ' disabled') + '>Undo last change</button></div>' +
    (list.length ? '<div class="panel" style="margin-top:14px">' + list.map(function (e) {
      var sys = e.kind === 'undo' || e.kind === 'redo';
      return '<div class="row hist' + (e.undone ? ' undone' : '') + (sys ? ' sys' : '') + '"><div class="l"><b>' + esc(e.label) + '</b><span>' + agoLabel(e.t) + (e.what ? ' \u00b7 ' + esc(e.what) : '') + '</span></div>' +
        (!e.undone && !sys ? '<button class="chip sm" data-hback="' + e.id + '">Undo to here</button>' : e.undone ? '<span class="note" style="margin:0">undone</span>' : '') + '</div>';
    }).join('') + '</div>' : '<div class="empty">No changes recorded yet on this device.</div>') +
    '<p class="note">The last ' + HIST.MAX + ' changes made on this device. "Undo to here" steps back through everything newer as well, in order, so nothing is left half-undone.' +
    (matchMedia('(pointer: fine)').matches ? ' Shortcut: Ctrl or \u2318 + Z, and Shift to redo.' : '') + '</p>';
  openSheet('Change history', body, function (el) {
    $('#hundo', el).addEventListener('click', function () { closeSheet(); undoLast(); historySheet(); });
    $('#hredo', el).addEventListener('click', function () { closeSheet(); redoLast(); historySheet(); });
    el.querySelectorAll('[data-hback]').forEach(function (b) {
      b.addEventListener('click', function () {
        var target = b.dataset.hback, steps = 0;
        while (true) { var e = histLast(); if (!e) break; histApply(e, 'undo'); steps++; if (e.id === target) break; }
        closeSheet(); toast('Undid ' + steps + ' change' + (steps === 1 ? '' : 's')); historySheet();
      });
    });
  });
}
// A sheet is a modal <dialog> in the browser's top layer, so an ordinary fixed element sits
// under it and its messages were never seen. The bar goes into the top layer too (as a
// popover, re-raised above the newest sheet), or inside the open sheet where popovers aren't supported.
function raiseToast(t) {
  if (t.showPopover) {
    try { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); return; } catch (e) { }
  }
  var host = dlg && dlg.open ? dlg : document.body;
  if (t.parentNode !== host) host.appendChild(t);
}
function toastUndo(msg, ms) { HIST.label = msg; HIST.labelT = Date.now();
  var t = $('#toast'); t.innerHTML = '<span class="msg">' + esc(msg) + '</span><button id="undo" class="undo">Undo</button>'; raiseToast(t); t.classList.add('on', 'act');
  $('#undo').onclick = function () { t.classList.remove('on', 'act'); undoLast(); };
  clearTimeout(toast.h); toast.h = setTimeout(function () { t.classList.remove('on', 'act'); }, ms || 5000);
}
function toast(msg) { if (msg && !/^Undid|^Redone|^Nothing to/.test(msg)) { HIST.label = msg; HIST.labelT = Date.now(); } $('#toast').classList.remove('act'); var t = $('#toast'); t.innerHTML = '<span class="msg">' + esc(msg) + '</span>'; raiseToast(t); t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(function () { t.classList.remove('on'); }, Math.max(1800, String(msg || '').length * 60)); }

// ---------- state ----------
var DEFAULT_CATS = [
  ['🍜 Food', 'exp'], ['🚖 Transport', 'exp'], ['💝 Dates', 'exp'], ['🗓 Subscriptions', 'exp'], ['🧥 Shopping', 'exp'],
  ['👨‍👩‍👧 Family', 'exp'], ['🙏 Giving', 'exp'], ['🤝 Help others', 'exp'], ['🎁 Gift', 'exp'], ['🎮 Games', 'exp'],
  ['👬 Social life', 'exp'], ['🎟 Experiences', 'exp'], ['❓ Unaccounted', 'exp'], ['📦 Other', 'exp'],
  ['📖 Tutoring', 'inc', 'earned'], ['💼 Salary', 'inc', 'earned'], ['🌐 Website', 'inc', 'earned'], ['💹 Interest', 'inc', 'earned'],
  ['🤑 Allowance', 'inc', 'earned'], ['🏅 Bonus', 'inc', 'other'], ['↩️ Paybacks', 'inc', 'reimb'], ['💵 Petty cash', 'inc', 'reimb']
];
function freshMeta() {
  return { cats: DEFAULT_CATS.map(function (c) { return { name: c[0], type: c[1], kind: c[2] }; }), tags: [], budgets: [], subs: [], venues: {}, accounts: [], rules: [], subcats: {}, basis: 'cash' };
}
var S = { meta: freshMeta(), ledger: [], debts: [], tx: {}, inbox: [], checks: [], bills: [], chats: [] };
var SCHEMA = 3;
function num(v) { return Money.num(v); }
// Runs on every load and after every sync. It only ever repairs shape (missing
// fields, text amounts, rows filed under the wrong month, repeated ids); it
// never decides what your money means, so it is safe to run as often as needed.

// ---------- prop firms as spending ----------
// Prop firm fees (evaluations, funded-account fees) count as spending and payouts as income.
// The Invest tab stays the source of truth: each fee/payout there is mirrored as a
// transaction (stable id "pf_" + entry id) that spending, insights and budgets see. The
// mirror carries no cash of its own, since the investment entry already moved the money.
var PROP_CAT = '\uD83D\uDCC9 Prop firms', PROP_INC = '\uD83D\uDCB8 Prop payouts';
function feeKind(e) {
  if (e.feeType) return e.feeType;
  var n = (e.note || '').toLowerCase();
  if (/eval|challenge|combine|test/.test(n)) return 'Evaluation';
  if (/fund|activ|\bpa\b|payout plan/.test(n)) return 'Funded';
  return 'Evaluation';
}
function syncPropMirror() {
  var want = {}, changed = {};
  S.ledger.forEach(function (e) {
    if (venueType(e.venue) !== 'prop' || (e.f !== 'in' && e.f !== 'out') || (e.who && e.who !== 'me') || !(e.amt > 0)) return;
    want['pf_' + e.id] = {
      id: 'pf_' + e.id, propOf: e.id, d: e.d, t: e.f === 'in' ? 'exp' : 'inc', amt: e.amt,
      cat: e.f === 'in' ? PROP_CAT : PROP_INC, sub: e.f === 'in' ? feeKind(e) : '',
      note: e.note && e.note.toLowerCase().indexOf(e.venue.toLowerCase().split(/\s+/)[0]) > -1 ? e.note : e.venue + (e.note ? ': ' + e.note : ''),
      tags: [], acct: e.acct || undefined, src: 'mirror'
    };
  });
  var have = {};
  Object.keys(S.tx).forEach(function (m) {
    S.tx[m] = S.tx[m].filter(function (t) {
      if (!t.propOf) return true;
      var w = want[t.id];
      if (!w || monthOf(w.d) !== m || have[t.id]) { changed[m] = 1; return false; } // gone, moved month, or a duplicate
      have[t.id] = 1;
      ['d', 't', 'amt', 'cat', 'sub', 'note', 'acct'].forEach(function (k) { if (t[k] !== w[k]) { t[k] = w[k]; changed[m] = 1; } });
      return true;
    });
    if (!S.tx[m].length) delete S.tx[m];
  });
  Object.keys(want).forEach(function (id) {
    if (have[id]) return; var w = want[id], m = monthOf(w.d);
    (S.tx[m] = S.tx[m] || []).push(w); changed[m] = 1;
  });
  if (Object.keys(want).length) {
    if (!catObj(PROP_CAT)) { S.meta.cats.push({ name: PROP_CAT, type: 'exp' }); changed.__meta = 1; }
    if (!catObj(PROP_INC)) { S.meta.cats.push({ name: PROP_INC, type: 'inc', kind: 'other' }); changed.__meta = 1; }
  }
  if (typeof store !== 'undefined' && store.dirty) Object.keys(changed).forEach(function (m) { store.dirty[m === '__meta' ? 'meta' : 'tx-' + m] = true; });
  return Object.keys(changed).length > 0;
}

// ---------- tags: people vs topics, and automatic tagging ----------
// A tag is a "person" if money moves with them (People entries or shared investing);
// otherwise it is a topic, like Trading. Wording and the Month screen follow from that.
function isPersonTag(g) { return S.debts.some(function (x) { return x.person === g; }) || S.ledger.some(function (e) { return e.who === g; }); }
function personTag() { var t = (S.meta.tags || []).filter(isPersonTag); return t[0] || null; }
// Rules add a tag to every entry in a category and/or subcategory. Removing an auto tag by
// hand is remembered (t.untag), so it is never put back.
function ruleTags(t) {
  if (t.t !== 'exp' && t.t !== 'inc') return [];
  return (S.meta.tagRules || []).filter(function (r) {
    if (!r.cat && !r.sub) return false;
    if (r.cat && t.cat !== r.cat) return false;
    if (r.sub && (cleanSub(t.sub) || '').toLowerCase() !== r.sub.toLowerCase()) return false;
    return true;
  }).map(function (r) { return r.tag; });
}
function applyTagRules() {
  var changed = {};
  Object.keys(S.tx).forEach(function (m) {
    S.tx[m].forEach(function (t) {
      ruleTags(t).forEach(function (g) {
        if ((t.tags || []).indexOf(g) < 0 && (t.untag || []).indexOf(g) < 0) { t.tags = (t.tags || []).concat(g); changed[m] = 1; }
      });
    });
  });
  if (typeof store !== 'undefined' && store.dirty) Object.keys(changed).forEach(function (m) { store.dirty['tx-' + m] = true; });
  return Object.keys(changed).length;
}
var TAG_ICON = '<span class="ms" aria-hidden="true"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi"><path d="M243.31,136,144,36.69A15.86,15.86,0,0,0,132.69,32H40a8,8,0,0,0-8,8v92.69A15.86,15.86,0,0,0,36.69,144L136,243.31a16,16,0,0,0,22.63,0l84.68-84.68a16,16,0,0,0,0-22.63ZM84,96A12,12,0,1,1,96,84,12,12,0,0,1,84,96Z"/></svg></span>';
// Untagged entries that probably belong: they mention the tag, one of your investment
// accounts (for topic tags), or a word that mostly appears on entries already tagged.
function tagSuggestions(g) {
  var low = g.toLowerCase(), words = {}, tot = {}, person = isPersonTag(g);
  var tok = function (s) { return (s || '').toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length >= 4; }); };
  allTx().forEach(function (t) {
    if (t.t !== 'exp') return; var tagged = (t.tags || []).indexOf(g) > -1, seen = {};
    tok(t.note).forEach(function (w) { if (seen[w]) return; seen[w] = 1; tot[w] = (tot[w] || 0) + 1; if (tagged) words[w] = (words[w] || 0) + 1; });
  });
  var key = Object.keys(words).filter(function (w) { return words[w] / tot[w] >= 0.6; });
  if (!person) Object.keys(S.meta.venues || {}).forEach(function (v) { tok(v).forEach(function (w) { key.push(w); }); });
  tok(low).forEach(function (w) { key.push(w); });
  var K = {}; key.forEach(function (w) { K[w] = 1; });
  return allTx().filter(function (t) {
    if (t.t !== 'exp' || (t.tags || []).indexOf(g) > -1 || (t.untag || []).indexOf(g) > -1 || t.propOf) return false;
    return tok((t.note || '') + ' ' + (t.sub || '')).some(function (w) { return K[w]; });   // whole words only
  }).sort(function (a, b) { return a.d < b.d ? 1 : -1; });
}
function tagSheet(g) {
  var rules = (S.meta.tagRules || []).filter(function (r) { return r.tag === g; }), sug = tagSuggestions(g).slice(0, 40);
  var n = allTx().filter(function (t) { return (t.tags || []).indexOf(g) > -1; }).length;
  var body = '<div class="kv" style="margin-top:0"><span>Tagged</span><span>' + n + ' entr' + (n === 1 ? 'y' : 'ies') + '</span></div>' +
    '<label class="f">Tag automatically</label>' +
    (rules.length ? '<div class="panel">' + rules.map(function (r) {
      return '<div class="row"><div class="l"><b>' + esc(r.cat ? plain(r.cat) : 'Any category') + (r.sub ? ' \u203a ' + esc(r.sub) : '') + '</b><span>Everything here gets ' + esc(g) + ', including new entries</span></div><button class="chip sm" data-rmrule="' + (S.meta.tagRules || []).indexOf(r) + '">Remove</button></div>';
    }).join('') + '</div>' : '<p class="note">No rules yet.</p>') +
    '<div style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px;margin-top:10px"><select class="t" id="rcat" aria-label="Category"><option value="">Any category</option>' +
      S.meta.cats.filter(function (c) { return c.type === 'exp'; }).map(function (c) { return '<option value="' + esc(c.name) + '">' + esc(plain(c.name)) + '</option>'; }).join('') + '</select>' +
      '<input class="t" id="rsub" placeholder="Subcategory (optional)" aria-label="Subcategory"><button class="btn sm" id="radd">Add</button></div>' +
    '<label class="f" style="margin-top:20px" for="tsq">Find entries to tag</label><input class="search" id="tsq" type="search" placeholder="e.g. sierra, tradingview" autocomplete="off"><div id="tsl"></div>' +
    '<label class="f" style="margin-top:20px">Probably ' + esc(g) + '</label>' +
    (sug.length ? '<div class="actions" style="margin:2px 0 10px"><button class="btn sm ghost" id="sgall">Tag all ' + sug.length + '</button></div><div class="panel">' + sug.map(function (t, i) {
      return '<div class="row"><div class="l"><b>' + esc(t.note || plain(t.cat)) + '</b><span>' + dayLabel(t.d) + ', ' + esc(plain(t.cat)) + (t.sub ? ' \u00b7 ' + esc(t.sub) : '') + ', ' + money(ea(t)) + '</span></div>' +
        '<div style="display:flex;gap:6px"><button class="chip sm" data-sgno="' + i + '" aria-label="Not ' + esc(g) + '">Not this</button><button class="chip sm on" data-sgyes="' + i + '">Tag</button></div></div>';
    }).join('') + '</div>' : '<p class="note">No suggestions right now. You can also tag any entry from its edit screen.</p>');
  openSheet(g, body, function (el) {
    $('#radd', el).addEventListener('click', function () {
      var c = $('#rcat', el).value, sb = $('#rsub', el).value.trim(); if (!c && !sb) { toast('Choose a category or type a subcategory'); return; }
      S.meta.tagRules = (S.meta.tagRules || []).concat({ tag: g, cat: c || undefined, sub: sb || undefined });
      mark('meta'); var k = applyTagRules(); render(); tagSheet(g); toast(k ? 'Rule added and applied' : 'Rule added');
    });
    el.querySelectorAll('[data-rmrule]').forEach(function (b) { b.addEventListener('click', function () { S.meta.tagRules.splice(+b.dataset.rmrule, 1); mark('meta'); render(); tagSheet(g); }); });
    function tag(t, yes) { if (yes) { t.tags = (t.tags || []).concat(g); t.untag = (t.untag || []).filter(function (x) { return x !== g; }); } else t.untag = (t.untag || []).concat(g); markMonth(monthOf(t.d)); }
    el.querySelectorAll('[data-sgyes]').forEach(function (b) { b.addEventListener('click', function () { tag(sug[+b.dataset.sgyes], true); render(); tagSheet(g); }); });
    el.querySelectorAll('[data-sgno]').forEach(function (b) { b.addEventListener('click', function () { tag(sug[+b.dataset.sgno], false); render(); tagSheet(g); }); });
    var all = $('#sgall', el); if (all) all.addEventListener('click', function () { sug.forEach(function (t) { tag(t, true); }); render(); tagSheet(g); toast('Tagged ' + sug.length); });
    var found = [];
    function drawFound() {
      var q = $('#tsq', el).value.trim().toLowerCase();
      found = q.length < 2 ? [] : allTx().filter(function (t) { return t.t === 'exp' && (t.tags || []).indexOf(g) < 0 && ((t.note || '') + ' ' + (t.sub || '') + ' ' + plain(t.cat)).toLowerCase().indexOf(q) > -1; })
        .sort(function (a, b) { return a.d < b.d ? 1 : -1; }).slice(0, 25);
      $('#tsl', el).innerHTML = !q || q.length < 2 ? '' : found.length ? '<div class="panel" style="margin-top:8px">' + found.map(function (t, i) {
        return '<div class="row"><div class="l"><b>' + esc(t.note || plain(t.cat)) + '</b><span>' + dayLabel(t.d) + ', ' + esc(plain(t.cat)) + ', ' + money(ea(t)) + '</span></div><button class="chip sm on" data-fd="' + i + '">Tag</button></div>';
      }).join('') + '</div>' + (found.length > 1 ? '<button class="linkbtn" id="fdall">Tag all ' + found.length + '</button>' : '') : '<p class="note">Nothing untagged matches.</p>';
    }
    $('#tsq', el).addEventListener('input', drawFound);
    $('#tsl', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-fd]'); if (b) { tag(found[+b.dataset.fd], true); render(); drawFound(); toast('Tagged'); return; }
      if (e.target.closest('#fdall')) { found.forEach(function (t) { tag(t, true); }); render(); drawFound(); toast('Tagged ' + found.length); }
    });
  });
}

function normalize() {
  S.meta = S.meta || freshMeta();
  ['bills', 'inbox', 'checks', 'ledger', 'debts', 'chats'].forEach(function (k) { if (!Array.isArray(S[k])) S[k] = []; });
  S.tx = S.tx && typeof S.tx === 'object' ? S.tx : {};
  var m = S.meta;
  m.cats = Array.isArray(m.cats) && m.cats.length ? m.cats : freshMeta().cats;
  m.tags = Array.isArray(m.tags) ? m.tags : [];
  ['budgets', 'subs', 'accounts', 'rules'].forEach(function (k) { if (!Array.isArray(m[k])) m[k] = []; });
  m.venues = m.venues || {}; m.subcats = m.subcats || {};
  // a budget without a key would crash the Month tab, so drop it
  m.budgets = m.budgets.filter(function (b) { return b && typeof b.key === 'string'; });
  m.budgets.forEach(function (b) { b.amt = num(b.amt); });
  // bills and balance counts: a bill or count that isn't one (null, no date) is dropped; fees, counts and
  // each wallet's counted figure are numbers (money.js)
  S.bills = Money.cleanBills(S.bills);
  S.bills.forEach(function (b) { b.payments.forEach(function (p) { if (!p.id) p.id = uid(); }); });
  S.checks = Money.cleanChecks(S.checks);
  // transactions: one bucket per month, ids unique, amounts numeric and positive
  var seen = {}, fixed = {}, moved = 0;
  Object.keys(S.tx).forEach(function (k) {
    (Array.isArray(S.tx[k]) ? S.tx[k] : []).forEach(function (t) {
      if (!t || !t.d || !/^\d{4}-\d{2}-\d{2}$/.test(t.d)) return;
      if (!t.id || seen[t.id]) t.id = uid();
      seen[t.id] = 1;
      if (!Money.cleanTx(t)) return; // amount in cents and positive, tags a list, split share within the bill
      Money.cleanInst(t); // an instalment plan's count whole, its fee a number
      t.sub = cleanSub(t.sub);
      if (monthOf(t.d) !== k) moved++;
      (fixed[monthOf(t.d)] = fixed[monthOf(t.d)] || []).push(t);
    });
  });
  S.tx = fixed;
  S.ledger = Money.cleanLedger(S.ledger); S.debts = Money.cleanDebts(S.debts);
  ['ledger', 'debts'].forEach(function (k) {
    var ids = {};
    S[k].forEach(function (e) { if (!e.id || ids[e.id]) e.id = uid(); ids[e.id] = 1; });
  });
  if (!catObj('\u2753 Unaccounted')) m.cats.push({ name: '\u2753 Unaccounted', type: 'exp' });
  allTx().forEach(function (t) { rememberSub(t.cat, t.sub); });
  if (!m.walletsV1) {
    // one-time: everything paid by cash or bank so far is filed under the Cash wallet
    m.walletsV1 = 1;
    var first = (m.accounts.filter(function (a) { return !a.liability; })[0] || {}).name;
    if (!first) { first = 'Cash'; m.accounts.push({ name: first, liability: false }); }
    var touched = {};
    allTx().forEach(function (t) { if ((t.t === 'exp' || t.t === 'inc') && t.pm !== 'later' && !t.acct) { t.acct = first; touched[monthOf(t.d)] = 1; } });
    if (typeof store !== 'undefined' && store.dirty) { Object.keys(touched).forEach(function (k) { store.dirty['tx-' + k] = true; }); store.dirty.meta = true; }
  }
  if (!m.peopleWalletV1) {
    // people entries recorded before wallets existed on them: file them under Cash
    m.peopleWalletV1 = 1;
    var cashW = (m.accounts.filter(function (a) { return !a.liability && /^cash$/i.test(a.name); })[0] || m.accounts.filter(function (a) { return !a.liability; })[0] || {}).name;
    if (cashW) {
      var chg = 0;
      S.debts.forEach(function (x) { if (!x.acct && !x.txId && !x.ledgerId) { x.acct = cashW; chg++; } });
      allTx().forEach(function (t) { if (!t.acct && t.pm !== 'later' && /settling up with/i.test(t.note || '')) { t.acct = cashW; chg++; } });
      if (chg && typeof store !== 'undefined' && store.dirty) { store.dirty.debts = true; Object.keys(S.tx).forEach(function (k) { store.dirty['tx-' + k] = true; }); store.dirty.meta = true; }
    }
  }
  if (!m.tradingTagV1) {
    m.tradingTagV1 = 1;
    if ((m.tags || []).indexOf('Trading') < 0) m.tags = (m.tags || []).concat('Trading');
    m.tagRules = (m.tagRules || []).concat([{ tag: 'Trading', cat: '\uD83D\uDCC9 Prop firms' }, { tag: 'Trading', sub: 'Trading' }]);
    if (typeof store !== 'undefined' && store.dirty) store.dirty.meta = true;
  }
  if (typeof syncPropMirror === 'function') syncPropMirror();
  if (typeof applyTagRules === 'function') applyTagRules();
  S.bills.forEach(function (b) { (b.payments || []).forEach(function (p) { if (!p.payId) p.payId = p.id; }); });
  if (typeof reallocAll === 'function' && S.bills.length && reallocAll() && typeof store !== 'undefined' && store.dirty) store.dirty.bills = true;
  S.v = SCHEMA;
  return moved;
}
var UI = { locked: true, folds: {}, acct: 'bal', tab: 'home', month: monthOf(today()), filter: 'all', q: '', all: false };
var LS_KEY = 'ledger-state-v1';
var store = { mode: 'boot', col: null, dirty: {}, timer: null, writing: false };

// What the transaction actually cost you: if you paid for others, only your share
// counts as spending. The rest is money owed to you, tracked under People.
function ea(t) { return Money.ea(t); }
function allTx() { var a = []; Object.keys(S.tx).forEach(function (k) { a = a.concat(S.tx[k]); }); return a; }
function catObj(name) { for (var i = 0; i < S.meta.cats.length; i++) if (S.meta.cats[i].name === name) return S.meta.cats[i]; return null; }
function incKind(name) { return Money.catKind(S.meta.cats, name); }
function cleanSub(s) { return Money.cleanSub(s); }
// Subcategories per category name, stored as a plain object (it is saved as JSON). Read and write it by
// own key only: a category called "constructor" or "__proto__" would otherwise get JavaScript's
// built-ins back instead of a list, and the app failed to start.
function subList(cat) { var o = S.meta.subcats; return o && Object.prototype.hasOwnProperty.call(o, cat) && Array.isArray(o[cat]) ? o[cat] : null; }
// A venue's settings by name, the same way: own keys only, created as an own property when asked.
function venueMeta(v, make) {
  var o = S.meta.venues;
  if (Object.prototype.hasOwnProperty.call(o, v)) return o[v];
  if (!make) return null;
  return venueSet(v, make);
}
function venueSet(v, x) { Object.defineProperty(S.meta.venues, v, { value: x, enumerable: true, writable: true, configurable: true }); return x; }
function setSubs(cat, list) { S.meta.subcats = S.meta.subcats || {}; Object.defineProperty(S.meta.subcats, cat, { value: list, enumerable: true, writable: true, configurable: true }); }
function rememberSub(cat, sub) {
  sub = cleanSub(sub); if (!cat || !sub) return;
  var a = subList(cat); if (!a) { a = []; setSubs(cat, a); }
  if (a.indexOf(sub) < 0) { a.push(sub); a.sort(function (x, y) { return x.localeCompare(y); }); }
}
function subsFor(cat) { var a = subList(cat); return a ? a.slice() : []; }
function removeKnownSub(cat, sub) {
  var a = subList(cat); if (!a) return;
  a = a.filter(function (x) { return x !== sub; });
  if (a.length) setSubs(cat, a); else delete S.meta.subcats[cat];
}
function cashBasis() { return Money.cashBasis(S.meta); }
function isClosed(v) { return Money.isClosed(S.meta, v); }
function venueType(v) { return Money.venueType(S.meta, v); }
function hasPoker() { return Object.keys(S.meta.venues || {}).some(function (v) { return venueType(v) === 'poker'; }) || (S.ledger || []).some(function (e) { return venueType(e.venue) === 'poker'; }); }

// ---------- persistence ----------
function saveLocal() {
  try { LS.setItem(LS_KEY, JSON.stringify(S)); saveLocal.warned = false; }
  catch (e) {
    // the offline copy sits in one key with a ~5 MB cap: say so once instead of going stale in silence
    if (!saveLocal.warned) { saveLocal.warned = true; toast('The offline copy is full on this device. Changes still sync while you are online.'); }
  }
}
function loadLocal() {
  try { var raw = LS.getItem(LS_KEY); if (raw) { var o = JSON.parse(raw); if (o && o.meta) S = o; } } catch (e) { }
  normalize();
}
function mark(key) {
  store.dirty[key] = true;
  if (key === 'ledger' || key === 'meta') { syncPropMirror(); applyTagRules(); }
  if ((key === 'bills' || key.indexOf('tx-') === 0) && typeof reallocAll === 'function' && reallocAll()) store.dirty.bills = true;
  saveLocal(); saveDirty(); schedule(); histTouch();
}
function markMonth(m) { mark('tx-' + m); }
function schedule() { clearTimeout(store.timer); store.timer = setTimeout(flush, 700); }
function bodyFor(key) {
  if (key === 'meta') return JSON.parse(JSON.stringify(S.meta));
  if (key === 'ledger') return { entries: S.ledger };
  if (key === 'debts') return { entries: S.debts };
  if (key === 'inbox') return { items: S.inbox };
  if (key === 'checks') return { entries: S.checks };
  if (key === 'bills') return { entries: S.bills };
  if (key === 'chats') return { entries: S.chats };
  var m = key.slice(3); return (S.tx[m] && S.tx[m].length) ? { items: S.tx[m] } : null;
}

// ---------- three-way merge, so a phone and a laptop never overwrite each other ----------
// base[doc] holds the ids that doc had the last time this device synced it. Compared
// with local and remote, that tells an item added elsewhere (keep it) from one deleted
// here (drop it) from one deleted elsewhere (drop it too). Where both sides edited the
// same item, this device's version wins.
var BASE_KEY = 'ledger-base-v1';
store.base = (function () { try { return JSON.parse(LS.getItem(BASE_KEY) || '{}'); } catch (e) { return {}; } })();
function saveBase() { try { LS.setItem(BASE_KEY, JSON.stringify(store.base)); } catch (e) { } }
function listOf(doc, body) {
  if (!body) return [];
  if (doc.indexOf('tx-') === 0 || doc === 'inbox') return body.items || [];
  if (doc === 'meta') return [];
  return body.entries || [];
}
function idsOf(doc, body) { return doc === 'meta' ? metaKeys(body) : listOf(doc, body).map(function (x) { return x.id; }); }
function mergeList(local, remote, base) {
  var L = {}, R = {}, B = {}, out = [];
  local.forEach(function (x) { L[x.id] = x; });
  remote.forEach(function (x) { R[x.id] = x; });
  (base || []).forEach(function (id) { B[id] = 1; });
  local.forEach(function (x) { if (R[x.id] || !B[x.id]) out.push(x); }); // B && !R: deleted on the other device
  remote.forEach(function (x) { if (!L[x.id] && !B[x.id]) out.push(x); }); // new on the other device
  return out;
}
function mergeBy(a, b, key) {
  var seen = {}, out = [];
  (a || []).concat(b || []).forEach(function (x) { var k = key(x); if (!seen[k]) { seen[k] = 1; out.push(x); } });
  return out;
}
// Settings lists merge three ways too. base holds each list's keys as of the last sync, so
// something deleted here stays deleted, and something added elsewhere still arrives.
var META_LISTS = {
  cats: function (c) { return c.name; }, tags: function (t) { return t; }, subs: function (x) { return x.id; },
  accounts: function (x) { return x.name; }, budgets: function (x) { return x.key; }, rules: function (x) { return x.match + '>' + x.tag; },
  plProviders: function (x) { return x.name; }, dismissed: function (x) { return x; }, aiNotes: function (x) { return x.key; },
  tagRules: function (x) { return x.tag + '|' + (x.cat || '') + '|' + (x.sub || ''); }
};
function metaKeys(m) {
  var o = {};
  Object.keys(META_LISTS).forEach(function (k) { o[k] = (m && m[k] || []).map(META_LISTS[k]); });
  o.venues = Object.keys((m && m.venues) || {});
  return o;
}
function merge3(local, remote, base, key) {
  var L = {}, R = {}, B = {}, out = [];
  (local || []).forEach(function (x) { L[key(x)] = 1; });
  (remote || []).forEach(function (x) { R[key(x)] = 1; });
  (base || []).forEach(function (k) { B[k] = 1; });
  (local || []).forEach(function (x) { var k = key(x); if (R[k] || !B[k]) out.push(x); });      // deleted elsewhere: drop
  (remote || []).forEach(function (x) { var k = key(x); if (!L[k] && !B[k]) out.push(x); });     // added elsewhere: keep
  return out;
}
function mergeMeta(local, remote) {
  if (!remote) return local;
  var base = store.base.meta || null;
  // settings only the other device has (say, a new device's first sync) are kept; where both
  // have one, this device's wins. Lists, venues and subcategories are merged below.
  var m = Object.assign(JSON.parse(JSON.stringify(remote)), JSON.parse(JSON.stringify(local)));
  Object.keys(META_LISTS).forEach(function (k) {
    m[k] = base ? merge3(local[k], remote[k], base[k], META_LISTS[k]) : mergeBy(local[k], remote[k], META_LISTS[k]);
  });
  var v = Object.assign({}, remote.venues || {}, local.venues || {});
  if (base) Object.keys(v).forEach(function (n) {
    var inL = local.venues && local.venues[n], inB = base.venues && base.venues.indexOf(n) > -1, inR = remote.venues && remote.venues[n];
    if (!inL && inB) delete v[n]; else if (!inR && inB && inL) { /* deleted elsewhere */ delete v[n]; }
  });
  m.venues = v;
  m.subcats = JSON.parse(JSON.stringify(local.subcats || {}));
  Object.keys(remote.subcats || {}).forEach(function (c) {
    var has = function (o) { return o && Object.prototype.hasOwnProperty.call(o, c) && Array.isArray(o[c]); };
    if (base && !has(local.subcats)) return;
    if (!Array.isArray(remote.subcats[c])) return;
    Object.defineProperty(m.subcats, c, { value: mergeBy(has(m.subcats) ? m.subcats[c] : [], remote.subcats[c], function (x) { return x; }).sort(), enumerable: true, writable: true, configurable: true });
  });
  return m;
}
// Fold a remote document into local state for one doc id.
function absorb(doc, remoteBody) {
  if (doc === 'meta') { S.meta = mergeMeta(S.meta, remoteBody); return; }
  var local = listOf(doc, bodyFor(doc) || { items: [], entries: [] });
  var merged = mergeList(local, listOf(doc, remoteBody), store.base[doc]);
  if (doc.indexOf('tx-') === 0) { var m = doc.slice(3); if (merged.length) S.tx[m] = merged; else delete S.tx[m]; }
  else if (doc === 'inbox') S.inbox = merged;
  else S[doc] = merged;
}
function saveDirty() { try { LS.setItem('ledger-dirty', JSON.stringify(Object.keys(store.dirty))); } catch (e) { } }
function flush() {
  if (store.mode !== 'cloud' || store.writing) return;
  var keys = Object.keys(store.dirty); if (!keys.length) return;
  if (navigator.onLine === false) { setSync('Offline, will sync'); return; }
  store.writing = true; setSync('Saving…');
  (function next() {
    var k = keys.shift();
    if (!k) { store.writing = false; saveDirty(); setSync('Synced'); if (Object.keys(store.dirty).length) schedule(); return; }
    delete store.dirty[k];
    var t = store.sb.from('ledger_docs');
    var p = t.select('body').eq('user_id', store.uid).eq('id', k).maybeSingle().then(function (r) {
      if (r.error) throw r.error;
      if (r.data && r.data.body) { absorb(k, r.data.body); normalize(); saveLocal(); histSnap(); }
      var body = bodyFor(k), tb = store.sb.from('ledger_docs');
      return (body ? tb.upsert({ user_id: store.uid, id: k, body: body, updated_at: new Date().toISOString() }, { onConflict: 'user_id,id' })
        : tb.delete().eq('user_id', store.uid).eq('id', k)).then(function (w) { if (w.error) throw w.error; store.base[k] = idsOf(k, body); saveBase(); });
    });
    p.then(function () {
      store.err = null; next();
    }).catch(function (e) {
      store.dirty[k] = true; store.writing = false; saveDirty();
      store.err = errText(e);
      if (isNetworkErr(e)) { setSync('Offline, will sync'); setTimeout(flush, 5000); }
      else { store.mode = 'error'; setSync('Sync problem'); render(); }
    });
  })();
}
// A connection that hangs would leave "Saving…" on screen until the browser gave up. Data calls get 20 s,
// the AI function 120 s; a caller that brings its own signal (Ask's Stop) keeps it.
function timedFetch(input, init) {
  init = init || {};
  if (init.signal || typeof input !== 'string' || !window.AbortSignal || !AbortSignal.timeout) return fetch(input, init);
  return fetch(input, Object.assign({}, init, { signal: AbortSignal.timeout(input.indexOf('/functions/v1/') > -1 ? 120000 : 20000) }));
}
function errText(e) {
  if (!e) return 'Unknown error';
  return e.message || e.error_description || e.details || e.hint || (typeof e === 'string' ? e : JSON.stringify(e));
}
function isNetworkErr(e) {
  var t = errText(e);
  return navigator.onLine === false || /failed to fetch|networkerror|load failed|network request failed|timeout|timed out|aborted/i.test(t);
}
function syncMain() { return 'Couldn\u2019t save to the cloud. Your data is safe on this device. Try again, or send feedback.'; }
function syncHint(t) {
  if (/does not exist|relation .*ledger_docs|schema cache/i.test(t)) return 'The ledger_docs table is missing. Run supabase/schema.sql in the Supabase SQL editor.';
  if (/permission denied|row-level security|violates row-level/i.test(t)) return 'Supabase is refusing the write. The row level security policies from schema.sql are missing or incomplete.';
  if (/jwt|token|session|401|invalid api key|apikey/i.test(t)) return 'Your sign-in has expired or the keys in config.js are wrong. Sign out and back in.';
  if (/quota|payload|too large|413/i.test(t)) return 'The data is too large for one write. Download a backup and send feedback.';
  return 'Check the Supabase project is running.';
}
// The state, not just the words: on a phone the dot is all you see.
function syncState(t) {
  if (!t) return '';
  if (/problem/i.test(t)) return 'err';
  if (/offline/i.test(t)) return 'off';
  if (/saving|checking/i.test(t)) return 'busy';
  return store.mode === 'local' || store.mode === 'demo' ? 'local' : 'ok';
}
function setSync(t) {
  var el = $('#sync'); if (!el) return;
  el.textContent = t; el.dataset.state = syncState(t);
  el.title = t ? t + '. Tap for details.' : ''; el.setAttribute('aria-label', t ? 'Sync: ' + t + '. Open sync details' : 'Sync details');
}
function markAll() { mark('meta'); mark('ledger'); mark('debts'); mark('inbox'); mark('checks'); mark('bills'); mark('chats'); Object.keys(S.tx).forEach(markMonth); }

function docsToState(rows) {
  var n = { meta: freshMeta(), ledger: [], debts: [], tx: {}, inbox: [], checks: [], bills: [], chats: [] };
  rows.forEach(function (d) {
    var b = d.body || {};
    if (d.id === 'meta') n.meta = Object.assign(freshMeta(), b);
    else if (d.id === 'ledger') n.ledger = b.entries || [];
    else if (d.id === 'debts') n.debts = b.entries || [];
    else if (d.id === 'inbox') n.inbox = b.items || [];
    else if (d.id === 'checks') n.checks = b.entries || [];
    else if (d.id === 'bills') n.bills = b.entries || [];
    else if (d.id === 'chats') n.chats = b.entries || [];
    else if (d.id.indexOf('tx-') === 0) n.tx[d.id.slice(3)] = b.items || [];
  });
  return n;
}
function connect() {
  if (store.connectBusy) return;
  store.connectBusy = true;
  if (DEMO) { startDemo(); return; }
  var cfg = window.LEDGER_CONFIG || {};
  if (!window.supabase || !cfg.supabaseUrl || /YOUR-/.test(cfg.supabaseUrl + cfg.supabaseAnonKey)) {
    if (!window.supabase) { store.mode = 'auth'; store.err = 'A library failed to load, so sign-in is unavailable. Close and reopen the app to retry.'; render(); store.connectBusy = false; return; }
    store.mode = 'local'; setSync('On this device'); render(); ratesMaybe(); store.connectBusy = false; return;
  }
  store.sb = store.sb || window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }, global: { fetch: timedFetch } });
  if (!store.authSub) store.authSub = store.sb.auth.onAuthStateChange(function (ev) {
    // an email link landing on this page completes sign-in through the URL; pick it up here
    if (ev === 'SIGNED_IN' && store.mode !== 'cloud' && store.mode !== 'cloud-offline') connect();
    if (ev === 'SIGNED_OUT') { store.mode = 'auth'; render(); hideSplash(); }
  });
  store.sb.auth.getSession().then(function (r) {
    var sess = r.data && r.data.session;
    if (!sess) {
      if (!r.error && store.mode === 'boot' && homeVisit && navigator.onLine) {
        location.replace('/about/' + location.search);
        return;
      }
      if (store.mode === 'boot' || store.mode === 'connecting') { store.mode = 'auth'; render(); }
      store.connectBusy = false; hideSplash(); return;
    }
    store.uid = sess.user.id; store.email = sess.user.email;
    var gid0 = (sess.user.identities || []).filter(function (i) { return i.provider === 'google'; })[0];
    store.google = gid0 && gid0.identity_data && gid0.identity_data.email ? gid0.identity_data.email : null;
    // A different account signing in on this device must not inherit the previous
    // account's local copy: drop it before any merge or push can see it.
    try { var lastUid = LS.getItem('ledger-uid'); if (lastUid && lastUid !== store.uid) { [LS_KEY, 'ledger-dirty', BASE_KEY, HIST.KEY, RP_KEY].forEach(function (k) { LS.removeItem(k); }); S = { meta: freshMeta(), ledger: [], debts: [], tx: {}, inbox: [], checks: [], bills: [], chats: [] }; store.dirty = {}; store.base = {}; HIST.list = []; HIST.shadow = {}; HIST.ready = false; } LS.setItem('ledger-uid', store.uid); } catch (e) { }
    // A returning session: from here the splash covers the wait while your data loads.
    if (store.mode === 'boot') { store.mode = 'connecting'; render(); }
    return store.sb.from('ledger_docs').select('id,body').then(function (res) {
      if (res.error) throw res.error;
      try { (JSON.parse(LS.getItem('ledger-dirty') || '[]')).forEach(function (k) { store.dirty[k] = true; }); } catch (e) { }
      var hadLocalEdits = Object.keys(store.dirty).length > 0;
      if (res.data.length && !hadLocalEdits) {
        S = docsToState(res.data); normalize(); saveLocal(); histSnap();
        res.data.forEach(function (d) { store.base[d.id] = idsOf(d.id, d.body); }); saveBase();
      } else if (res.data.length) {
        // edits made offline on this device: fold the cloud copy in rather than choosing one side
        res.data.forEach(function (d) { absorb(d.id, d.body); }); histSnap();
        normalize(); saveLocal(); markAll();
      } else if (allTx().length || S.ledger.length) markAll();
      store.mode = 'cloud'; setSync('Synced'); render(); hideSplash(); flush(); aiMaybe(); ratesMaybe(); store.connectBusy = false;
    });
  }).catch(function (e) {
    store.connectBusy = false;
    store.err = errText(e);
    if (store.mode === 'boot' || store.mode === 'connecting') { store.mode = 'auth'; render(); } hideSplash();
    if (isNetworkErr(e)) {
      // genuinely offline: keep working from the local copy and try again shortly
      store.mode = 'cloud-offline'; setSync('Offline, will sync'); render(); hideSplash();
      clearTimeout(connect.t); connect.t = setTimeout(connect, 15000);
    } else {
      // something is wrong at the other end; retrying forever would just hide it
      store.mode = 'error'; setSync('Sync problem'); render(); hideSplash();
    }
  });
}
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState !== 'visible') return;
  ratesMaybe(); // throttled to 30 minutes inside refreshRates; keeps US$/crypto balances live
  if (store.mode === 'cloud' && !store.writing && !Object.keys(store.dirty).length) pull();
});
function pull() {
  store.sb.from('ledger_docs').select('id,body').then(function (res) {
    if (res.error || !res.data) return;
    res.data.forEach(function (d) { absorb(d.id, d.body); store.base[d.id] = idsOf(d.id, d.body); });
    normalize(); saveLocal(); saveBase(); histSnap(); render();
  });
}
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape' && UI.askDrawer && !(e.target && e.target.classList && e.target.classList.contains('ask-ren'))) { askDrawer(false); return; }
  var rb = e.target && e.target.closest && e.target.closest('[role="button"]');
  if (rb && rb.tagName !== 'BUTTON' && (e.key === 'Enter' || e.key === ' ') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); rb.click(); return; }
  var tb = e.target && e.target.closest && e.target.closest('.ins-tabs [role="tab"]');
  if (tb && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    var all = [].slice.call(document.querySelectorAll('.ins-tabs [role="tab"]')), i = all.indexOf(tb);
    var n = all[(i + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length]; UI.insView = n.dataset.insv; render();
    var f = document.querySelector('[data-insv="' + UI.insView + '"]'); if (f) f.focus({ focusVisible: true }); e.preventDefault(); return;
  }
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return;
  var tg = e.target; if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;
  e.preventDefault(); if (e.shiftKey) redoLast(); else undoLast();
});
window.addEventListener('online', function () { if (store.mode === 'cloud') flush(); else if (store.mode === 'cloud-offline') connect(); });
// Full-screen splash shown from the moment Google sign-in starts (tap on the button)
// through auth and data fetch, until the app is ready. Lives on <body> so render()
// calls that replace #app innerHTML don't remove it.
function showSplash(text) {
  clearTimeout(showSplash.timer);
  var el = document.getElementById('splash');
  if (el) { el.querySelector('.splash-text').textContent = text || 'Loading…'; el.classList.remove('splash-hide'); return; }
  el = document.createElement('div');
  el.id = 'splash';
  el.innerHTML = '<div class="splash-inner">' +
    '<div class="splash-logo">20bucks</div>' +
    '<div class="splash-spin"></div>' +
    '<div class="splash-text">' + (text || 'Loading…') + '</div>' +
    '</div>';
  document.body.appendChild(el);
  // Safety: if the Google popup is blocked and never opens, don't leave the user stuck
  showSplash.timer = setTimeout(function () {
    var s = document.getElementById('splash');
    if (s && !s.classList.contains('splash-hide')) {
      hideSplash();
      if (typeof toast === 'function') toast('Sign-in was cancelled. Tap the Google button to try again.');
    }
  }, 15000);
}
function setSplashText(t) {
  clearTimeout(showSplash.timer);
  var el = document.getElementById('splash'); if (el) el.querySelector('.splash-text').textContent = t;
}
function hideSplash() {
  clearTimeout(showSplash.timer);
  var el = document.getElementById('splash');
  if (!el) return;
  el.classList.add('splash-hide');
  setTimeout(function () { el.remove(); }, 350);
}

// Full-screen loading state between sign-in and the app: the gap while
// Supabase checks the session and fetches your data is not the login page.
function renderConnecting() {
  return '<div class="splash-static"><div class="splash-inner">' +
    '<div class="splash-logo">20bucks</div>' +
    '<div class="splash-spin"></div>' +
    '<div class="splash-text">Loading your money…</div>' +
    '</div></div>';
}

function loadTurnstile(done) {
  if (window.turnstile) { done(); return; }
  var s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true; s.onload = done;
  document.head.appendChild(s);
}
function renderLogin() {
  return '<main class="login"><div class="hero"><div class="lbl">20bucks</div><h1 class="big">Sign in</h1><div class="sub">' +
    (wrapPending ? (Money.wrappedYear(today()) ? 'Sign in to see your own 20bucks Wrapped.' : 'Wrapped returns in December.') : 'Your data syncs to your own private account. No password needed.') + '</div></div>' +
    '<div class=\"panel\">' + ((window.LEDGER_CONFIG || {}).googleClientId ? '<div id=\"gbtn\" class=\"gbtn\"></div><div class=\"or\"><span>or use email</span></div>' : '') + '<label class=\"f\" for=\"em\">Email</label><input class=\"t\" id=\"em\" type=\"email\" autocomplete=\"email\" placeholder=\"you@example.com\">' +
    '<div id=\"codebox\" hidden><label class=\"f\" for=\"code\">Code from the email</label><input class=\"t\" id=\"code\" inputmode=\"numeric\" autocomplete=\"one-time-code\" maxlength=\"8\" placeholder=\"123456\"></div>' +
    '<p class=\"neg\" id=\"lerr\" role=\"alert\"></p>' + ((window.LEDGER_CONFIG || {}).turnstileSiteKey ? '<div id=\"cfts\" class=\"cfts\"></div>' : '') +
    '<div class=\"actions\"><button class=\"btn ghost\" id=\"resend\" hidden>Resend code</button><button class=\"btn\" id=\"si\">Email me a code</button></div></div>' +
    '<div class=\"demo-cta\"><a class=\"btn ghost\" href=\"?demo\">Try the demo first</a><span>Made-up money, no account needed</span></div>' +
    '<p class=\"legal\"><a href=\"/about/\">About 20bucks</a> &middot; <a href=\"/privacy.html\">Privacy</a> · <a href=\"/terms.html\">Terms</a></p></main>';
}
function wireLogin() {
  var em = $('#em'), code = $('#code'), err = $('#lerr'), si = $('#si'), resend = $('#resend'), codebox = $('#codebox');
  var sentTo = '', sentAt = 0; var home = location.origin + location.pathname.replace(/[^/]*$/, '');
  function say(t) { err.textContent = t; }
  if (store.err) say(store.err);
  // Bot check (Cloudflare Turnstile) on the code email, so a script can't bomb inboxes or mass-create accounts.
  // Off until config.js has turnstileSiteKey AND Supabase Auth has CAPTCHA switched on with the matching secret.
  var tsKey = (window.LEDGER_CONFIG || {}).turnstileSiteKey || '', tsTok = '', tsWid = null;
  function otpOpts() { var o = { shouldCreateUser: true, emailRedirectTo: home }; if (tsKey && tsTok) o.captchaToken = tsTok; return o; }
  // a token works once: ask for a fresh one after every send
  function tsUsed() { tsTok = ''; try { if (window.turnstile && tsWid != null) window.turnstile.reset(tsWid); } catch (e) { } }
  if (tsKey && $('#cfts')) loadTurnstile(function () {
    var box = $('#cfts'); if (!box || !window.turnstile) return;
    tsWid = window.turnstile.render(box, { sitekey: tsKey, callback: function (t) { tsTok = t; }, 'expired-callback': function () { tsTok = ''; }, 'error-callback': function () { tsTok = ''; say('The quick check could not load. Check your connection and reopen the app.'); } });
  });
  function reset() { sentTo = ''; codebox.hidden = true; resend.hidden = true; si.textContent = 'Email me a code'; code.value = ''; }
  function otpErr(e) { var st = e && e.status; if (st === 502 || st === 503 || st === 504) return 'The sign-in service is unreachable right now. Try again in a few minutes. If it keeps happening, send feedback from Settings.'; return (e && e.message) || 'Could not reach the sign-in service. Check your connection and try again.'; }
  si.addEventListener('click', function () {
    if (!store.sb) { say('Sign-in is unavailable right now — check your connection, then reopen the app and try again.'); return; }
    if (!sentTo) {
      var addr = em.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) { say(addr ? 'That email doesn’t look right. Check for a typo.' : 'Enter your email address.'); return; }
      if (tsKey && !tsTok) { say('Hang on while the quick check finishes, then try again.'); return; }
      say(''); si.disabled = true; si.textContent = 'Sending…';
      store.sb.auth.signInWithOtp({ email: addr, options: otpOpts() }).then(function (r) {
        tsUsed();
        si.disabled = false; si.textContent = r.error ? 'Email me a code' : 'Verify code';
        if (r.error) { say(otpErr(r.error)); return; }
        sentTo = addr; sentAt = Date.now();
        codebox.hidden = false; resend.hidden = false; code.focus();
        toast('A code was sent to ' + addr + '. Only the newest code works.');
      }).catch(function () { tsUsed(); si.disabled = false; si.textContent = 'Email me a code'; say('Could not send the code. Check your connection and try again.'); });
      return;
    }
    var tok = code.value.trim().replace(/[\s-]/g, '');
    if (!/^\d{6,8}$/.test(tok)) { say('Enter the code from the email.'); return; }
    say(''); si.disabled = true; si.textContent = 'Checking…';
    store.sb.auth.verifyOtp(tsTok ? { email: sentTo, token: tok, type: 'email', options: { captchaToken: tsTok } } : { email: sentTo, token: tok, type: 'email' }).then(function (r) {
      if (r.error) { si.disabled = false; si.textContent = 'Verify code'; say(/expired|invalid/i.test(r.error.message) ? 'That code is wrong or expired. Request a new code and use the newest email — each new code replaces the previous one.' : otpErr(r.error)); return; }
      // a successful verify consumes the code: hold the button so a second press cannot reuse it
      store.mode = 'connecting'; render();
      connect();
      setTimeout(function () {
        if (store.mode === 'auth') { si.disabled = false; si.textContent = 'Verify code'; say('Sign-in succeeded but the app could not open your account. Close and reopen the app — you are already signed in.'); }
      }, 6000);
    }).catch(function () { si.disabled = false; si.textContent = 'Verify code'; say('Could not check the code. Check your connection and try again.'); });
  });
  resend.addEventListener('click', function () {
    if (!store.sb) { say('Sign-in is unavailable right now — check your connection, then reopen the app and try again.'); return; }
    if (!sentTo) return;
    if (Date.now() - sentAt < 60000) { say('Wait a minute before requesting another code.'); return; }
    if (tsKey && !tsTok) { say('Hang on while the quick check finishes, then try again.'); return; }
    sentAt = Date.now(); say('');
    store.sb.auth.signInWithOtp({ email: sentTo, options: otpOpts() }).then(function (r) {
      tsUsed();
      if (r.error) { say(otpErr(r.error)); return; }
      toast('New code sent — only the newest code works.');
    }).catch(function () { tsUsed(); say('Could not resend the code. Check your connection and try again.'); });
  });
  // Sign in with Google: one tap, no code to type. The email code stays as the fallback.
  var gbtn = $('#gbtn'), gid = (window.LEDGER_CONFIG || {}).googleClientId;
  if (gbtn && gid && window.GoogleSignIn && store.sb) {
    gbtn.addEventListener('pointerdown', function () {
      // Full-screen splash from the moment of tap: the Google popup takes a moment to
      // appear, and once it closes the auth + data fetch takes a few seconds. Neither
      // gap should show the login page.
      showSplash('Opening Google…');
    });
    GoogleSignIn.mount(gbtn, gid, function (idToken, nonce) {
      setSplashText('Signing in…');
      say(''); si.disabled = true;
      store.sb.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce: nonce }).then(function (r) {
        if (r.error) { hideSplash(); si.disabled = false; say(/provider is not enabled|unsupported provider/i.test(r.error.message) ? 'Google sign-in isn\'t switched on yet. Use the email code for now.' : otpErr(r.error)); return; }
        setSplashText('Loading your money…');
        store.mode = 'connecting'; render();
        connect();
      }).catch(function () { hideSplash(); si.disabled = false; store.mode = 'auth'; render(); say('Could not finish Google sign-in. Check your connection and try again.'); });
    }, { oneTap: true }).catch(function () { hideSplash(); gbtn.hidden = true; var o = gbtn.nextElementSibling; if (o) o.hidden = true; });
  }
  em.addEventListener('input', function () { if (sentTo && em.value.trim() !== sentTo) reset(); });
  em.addEventListener('keydown', function (e) { if (e.key === 'Enter') si.click(); });
  code.addEventListener('keydown', function (e) { if (e.key === 'Enter') si.click(); });
}

// ---------- calculations ----------
function monthStats(m) { return Money.monthStats(S.tx[m] || [], S.meta.cats, personTag()); }
function tagSpend(m, tag) { return Money.tagSpend(S.tx[m] || [], tag); }
function priorAvg(m) { return Money.priorAvg(S.tx, m, S.meta.cats, personTag()); }
function venuePnl(v) { return Money.venuePnl(S.ledger, v, S.meta); }
function venuesByType() {
  var names = {}; S.ledger.forEach(function (e) { names[e.venue] = 1; }); Object.keys(S.meta.venues).forEach(function (v) { names[v] = 1; });
  var g = { broker: [], crypto: [], prop: [], poker: [] };
  Object.keys(names).forEach(function (v) { var t = venueType(v); (g[t] || g.broker).push({ name: v, p: venuePnl(v) }); });
  return g;
}
function monthlyEquiv(s) { return Money.monthlyEquiv(s); }

// A repayment should be recorded once: either as a payback on the income side, or
// against the person's balance. Recording both inflates your money on paper.
function doubleCounts() {
  var inc = allTx().filter(function (t) { return t.t === 'inc' && incKind(t.cat) === 'reimb' && !t.ok; });
  var pays = S.debts.filter(function (d) { return d.amt < 0 && !d.ok && !d.ledgerId && !d.txId; });
  var out = [], used = {};
  inc.forEach(function (t) {
    var note = (t.note || '').toLowerCase();
    var hit = null;
    pays.forEach(function (d) {
      if (used[d.id] || hit) return;
      var gap = Math.abs(new Date(d.d) - new Date(t.d)) / 864e5;
      var near = Math.abs(Math.abs(d.amt) - t.amt) <= 2;
      var samePerson = note.indexOf(d.person.toLowerCase()) > -1;
      if (gap <= 7 && near && (samePerson || note === '')) hit = d;
    });
    if (hit) { used[hit.id] = 1; out.push({ tx: t, debt: hit }); }
  });
  return out;
}
function dupeSheet() {
  var list = doubleCounts();
  var body = list.length ? '<p style="margin-top:0">Each of these looks recorded twice: once as money coming in, and once against the person\u2019s balance. Keep one side of each.</p>' +
    list.map(function (x, i) {
      return '<div class="panel" style="margin-bottom:12px;padding:12px 16px"><div class="kv" style="margin:0"><span>' + esc(x.tx.note || x.tx.cat) + ', ' + dayLabel(x.tx.d) + '</span><span class="pos">+' + money(x.tx.amt) + '</span>' +
        '<span>' + esc(x.debt.person) + ', ' + dayLabel(x.debt.d) + '</span><span>' + money(Math.abs(x.debt.amt)) + '</span></div>' +
        '<div class="actions" style="margin-top:12px;gap:8px"><button class="btn sm ghost" data-dupe="tx:' + i + '">Keep the balance one</button>' +
        '<button class="btn sm ghost" data-dupe="debt:' + i + '">Keep the income one</button>' +
        '<button class="btn sm ghost" data-dupe="ok:' + i + '">Not a duplicate</button></div></div>';
    }).join('') : '<div class="empty">Nothing looks double counted.</div>';
  openSheet('Possible double counts', body, function (el) {
    el.querySelectorAll('[data-dupe]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = b.dataset.dupe.split(':'), x = list[+p[1]];
        if (p[0] === 'tx') { removeTx(x.tx); }
        else if (p[0] === 'debt') { S.debts = S.debts.filter(function (d) { return d.id !== x.debt.id; }); mark('debts'); }
        else { x.tx.ok = 1; x.debt.ok = 1; markMonth(monthOf(x.tx.d)); mark('debts'); }
        closeSheet(); render(); dupeSheet();
      });
    });
  });
}

// ---------- data health: finds anything inconsistent, fixes what is safe to fix ----------
function auditData() {
  var out = [], txIds = {}, ledIds = {};
  allTx().forEach(function (t) { txIds[t.id] = t; });
  S.ledger.forEach(function (e) { ledIds[e.id] = e; });
  var orphans = S.debts.filter(function (d) { return (d.txId && !txIds[d.txId]) || (d.ledgerId && !ledIds[d.ledgerId]); });
  if (orphans.length) out.push({ sev: 'fix', key: 'orphan', title: orphans.length + ' balance' + (orphans.length > 1 ? 's point' : ' points') + ' at deleted entries',
    sub: 'Left behind when a split purchase or investment was deleted. They inflate what people owe.', fix: function () { var o = {}; orphans.forEach(function (d) { o[d.id] = 1; }); S.debts = S.debts.filter(function (d) { return !o[d.id]; }); mark('debts'); } });
  var badSplit = allTx().filter(function (t) { return t.split && (!t.split.person || !S.debts.some(function (d) { return d.txId === t.id; })) && t.amt > t.split.mine; });
  if (badSplit.length) out.push({ sev: 'fix', key: 'split', title: badSplit.length + ' split purchase' + (badSplit.length > 1 ? 's are' : ' is') + ' missing the balance owed to you',
    sub: 'Rebuilds what each person owes from the split itself.', fix: function () { badSplit.forEach(function (t) { syncSplitDebt(t); }); } });
  var cats = {}; S.meta.cats.forEach(function (c) { cats[c.name] = 1; });
  var missingCats = {}; allTx().forEach(function (t) { if ((t.t === 'exp' || t.t === 'inc') && t.cat && !cats[t.cat]) missingCats[t.cat] = t.t; });
  var mc = Object.keys(missingCats);
  if (mc.length) out.push({ sev: 'fix', key: 'cats', title: mc.length + ' categor' + (mc.length > 1 ? 'ies are' : 'y is') + ' used but not in your list', sub: mc.join(', '),
    fix: function () { mc.forEach(function (n) { S.meta.cats.push({ name: n, type: missingCats[n], kind: missingCats[n] === 'inc' ? 'other' : undefined }); }); mark('meta'); } });
  var byPlain = {}; S.meta.cats.forEach(function (c) { var k = c.type + '|' + plain(c.name).toLowerCase(); (byPlain[k] = byPlain[k] || []).push(c); });
  var dupCats = Object.keys(byPlain).filter(function (k) { return byPlain[k].length > 1 && byPlain[k].some(function (c) { return avatar(c.name) && c.name !== plain(c.name); }); }).map(function (k) {
    var g = byPlain[k], keep = g.filter(function (c) { return c.name !== plain(c.name); })[0]; return { keep: keep.name, drop: g.filter(function (c) { return c !== keep; }).map(function (c) { return c.name; }) };
  });
  if (dupCats.length) out.push({ sev: 'fix', key: 'dupcat', title: dupCats.length + ' categor' + (dupCats.length > 1 ? 'ies appear' : 'y appears') + ' twice, once without an icon',
    sub: dupCats.map(function (d) { var n = allTx().filter(function (t) { return d.drop.indexOf(t.cat) > -1; }).length; return d.drop.join(', ') + (n ? ' (' + n + ' entr' + (n === 1 ? 'y' : 'ies') + ')' : ' (empty)'); }).join('; ') + '. Fix merges each into its icon version.',
    fix: function () { dupCats.forEach(function (d) { d.drop.forEach(function (n) { renameCat(n, d.keep); }); }); } });
  var badBud = S.meta.budgets.filter(function (b) { return b.key.indexOf('cat:') === 0 && !cats[b.key.slice(4)]; });
  if (badBud.length) out.push({ sev: 'fix', key: 'bud', title: badBud.length + ' budget' + (badBud.length > 1 ? 's' : '') + ' for categories that no longer exist', sub: 'They can never be spent against.',
    fix: function () { S.meta.budgets = S.meta.budgets.filter(function (b) { return badBud.indexOf(b) < 0; }); mark('meta'); } });
  var xf = allTx().filter(function (t) { return t.t === 'xfer' && (!t.from || !t.to || t.from === t.to); });
  if (xf.length) out.push({ sev: 'look', key: 'xfer', title: xf.length + ' transfer' + (xf.length > 1 ? 's are' : ' is') + ' missing an account', sub: 'Open it in Activity and pick both ends.' });
  var future = allTx().filter(function (t) { return t.d > addDays(today(), 1); });
  if (future.length) out.push({ sev: 'look', key: 'future', title: future.length + ' transaction' + (future.length > 1 ? 's are' : ' is') + ' dated in the future', sub: future.slice(0, 3).map(function (t) { return (t.note || plain(t.cat)) + ', ' + dayLabel(t.d); }).join('; ') });
  // e.g. 31 Feb from an older statement import; the day is moved back to the month's last day
  var badDay = allTx().filter(function (t) { return !isRealDate(t.d); });
  if (badDay.length) out.push({ sev: 'fix', key: 'badday', title: badDay.length + ' transaction' + (badDay.length > 1 ? 's have' : ' has') + ' a date that doesn’t exist',
    sub: badDay.slice(0, 3).map(function (t) { return (t.note || plain(t.cat)) + ', ' + t.d; }).join('; ') + '. Fix moves each to the last real day of its month.',
    fix: function () { var touched = {}; badDay.forEach(function (t) { touched[monthOf(t.d)] = 1; t.d = clampDate(t.d); touched[monthOf(t.d)] = 1; }); normalize(); Object.keys(touched).forEach(markMonth); } });
  var over = S.bills.filter(function (b) { return billPaid(b) - billDue(b) > 0.01; });
  if (over.length) out.push({ sev: 'fix', key: 'over', title: over.length + ' PayLater bill' + (over.length > 1 ? 's show' : ' shows') + ' more paid than owed',
    sub: over.map(function (b) { return billProv(b) + ', ' + periodLabel(b.from) + ': ' + money(r2(billPaid(b) - billDue(b))) + ' extra'; }).join('; ') + '. Usually interest or a fee. Fix records each difference as a charge on that bill.',
    fix: function () {
      over.forEach(function (b) {
        var diff = r2(billPaid(b) - billDue(b)); if (diff <= 0.005) return;
        var last = (b.payments || []).slice().sort(function (x, y) { return x.d < y.d ? 1 : -1; })[0];
        var t = { id: uid(), d: last ? last.d : today(), t: 'exp', amt: diff, cat: FEE_CAT(), sub: 'Unexplained charge', note: 'Paid to ' + billProv(b) + ' beyond your purchases', tags: [], src: 'app' };
        var m = monthOf(t.d); (S.tx[m] = S.tx[m] || []).push(t); markMonth(m);
        b.fee = r2((b.fee || 0) + diff); b.feeTxs = (b.feeTxs || []).concat(t.id);
      });
      mark('bills');
    } });
  var badPay = [];
  S.bills.forEach(function (b) { (b.payments || []).forEach(function (p) { if (payDateProblem(p.d, [b])) badPay.push({ b: b, p: p }); }); });
  if (badPay.length) out.push({ sev: 'look', key: 'paydate', title: badPay.length + ' PayLater payment' + (badPay.length > 1 ? 's have' : ' has') + ' an impossible date',
    sub: badPay.slice(0, 3).map(function (x) { return billProv(x.b) + ' ' + money(x.p.amt) + ' on ' + dayYear(x.p.d) + ' ' + payDateProblem(x.p.d, [x.b]); }).join('; ') + '. Usually the wrong year. Open it from Activity and fix the date.',
    open: 'paylater' });
  var pgroups = {};
  providers().forEach(function (pv) { var k = provKey(pv.name); (pgroups[k] = pgroups[k] || []).push(pv.name); });
  Object.keys(pgroups).filter(function (k) { return pgroups[k].length > 1; }).forEach(function (k) {
    var names = pgroups[k], uses = {};
    names.forEach(function (n) { uses[n] = allTx().filter(function (t) { return t.pm === 'later' && provOf(t) === n; }).length + S.bills.filter(function (b) { return billProv(b) === n; }).length; });
    var keep = names.slice().sort(function (a, b) { return uses[b] - uses[a] || (a === GRAB ? -1 : b === GRAB ? 1 : 0); })[0];
    var drop = names.filter(function (n) { return n !== keep; });
    out.push({ sev: 'fix', key: 'prov:' + k, title: 'One PayLater provider is spelled ' + names.length + ' ways',
      sub: names.map(function (n) { return n + ' (' + uses[n] + ')'; }).join(', ') + '. Fix keeps \u201c' + keep + '\u201d and moves its purchases, bills, payments and counts there.',
      fix: function () { drop.forEach(function (n) { moveProvider(n, keep); }); } });
  });
  var dup = doubleCounts();
  if (dup.length) out.push({ sev: 'look', key: 'dup', title: dup.length + ' repayment' + (dup.length > 1 ? 's look' : ' looks') + ' recorded twice', sub: 'Once as income and once against a balance.', open: 'dupes' });
  var stale = S.inbox.filter(function (r) { return r.d < addDays(today(), -90); });
  if (stale.length) out.push({ sev: 'look', key: 'inbox', title: stale.length + ' imported row' + (stale.length > 1 ? 's have' : ' has') + ' waited over 90 days', sub: 'Review or clear them so they stop matching against new imports.', open: 'inbox' });
  return out;
}
function healthSheet() {
  var list = auditData(), fixable = list.filter(function (x) { return x.fix; });
  var body = !list.length
    ? '<div class="healthy"><div class="tick" aria-hidden="true"></div><b>Everything is consistent</b><span>' + allTx().length + ' transactions, ' + S.ledger.length + ' investment entries and ' + S.debts.length + ' balance records checked.</span></div>'
    : '<p style="margin-top:0">' + list.length + ' thing' + (list.length > 1 ? 's' : '') + ' found. ' + (fixable.length ? fixable.length + ' can be fixed safely in one go; the rest need a look from you.' : 'Each needs a look from you.') + '</p>' +
      '<div class="panel">' + list.map(function (x, i) {
        return '<div class="row"><span class="av ' + (x.fix ? 'mv' : '') + '">' + (x.fix ? '\u2699' : '!') + '</span><div class="l"><b>' + esc(x.title) + '</b><span style="white-space:normal">' + esc(x.sub || '') + '</span></div>' +
          (x.fix ? '<button class="chip sm" data-hfix="' + i + '">Fix</button>' : x.open ? '<button class="chip sm" data-act="' + x.open + '">Open</button>' : '') + '</div>';
      }).join('') + '</div>' +
      (fixable.length > 1 ? '<div class="actions"><button class="btn" id="hall">Fix all ' + fixable.length + '</button></div>' : '');
  openSheet('Data health', body, function (el) {
    el.querySelectorAll('[data-hfix]').forEach(function (b) {
      b.addEventListener('click', function () { list[+b.dataset.hfix].fix(); normalize(); render(); healthSheet(); toast('Fixed'); });
    });
    var all = $('#hall', el); if (all) all.addEventListener('click', function () { fixable.forEach(function (x) { x.fix(); }); normalize(); render(); healthSheet(); toast('Fixed ' + fixable.length); });
  });
}
// ---------- suggestions: entries that look like slips, changed only when you approve ----------
function median(a) { var x = a.slice().sort(function (p, q) { return p - q; }), n = x.length; return n ? (n % 2 ? x[(n - 1) / 2] : (x[n / 2 - 1] + x[n / 2]) / 2) : 0; }
function noteKey(n) { return String(n || '').trim().toLowerCase(); }
function sugDay(d) { return d.slice(0, 4) === today().slice(0, 4) ? dayLabel(d) : dayYear(d); } // the year only when it isn't this one
// For each note you have logged, what you usually pay and which category you usually pick.
function noteHabits() {
  var g = bag();
  allTx().forEach(function (t) {
    if (t.t !== 'exp' || t.feeOf || t.propOf || !t.note) return;
    var o = g[noteKey(t.note)] || (g[noteKey(t.note)] = { amts: [], cats: bag(), n: 0 });
    o.amts.push(t.amt); o.cats[t.cat] = (o.cats[t.cat] || 0) + 1; o.n++;
  });
  Object.keys(g).forEach(function (k) {
    var o = g[k]; o.med = r2(median(o.amts));
    o.top = Object.keys(o.cats).sort(function (a, b) { return o.cats[b] - o.cats[a]; })[0];
  });
  return g;
}
// The usual pattern over the whole history for the notes and categories in `entries`:
// per note the usual type, amount and category, per category the usual type, and how
// often each appears. Sent with the weekly AI review so it can tell a habit (a
// subscription that is always the same amount, income under a category whose name
// sounds like an expense) from a real slip. Everything comes from the owner's own
// entries; nothing is fixed in advance.
function usualPatterns(entries) {
  var wantN = bag(), wantC = bag(), gn = bag(), gc = bag(), skip = bag();
  entries.forEach(function (t) {
    if (t.note) { var k = noteKey(t.note); if (!(k in wantN)) wantN[k] = t.note.trim(); }
    if (t.cat && !(t.cat in wantC)) wantC[t.cat] = 1;
    if (t.id) skip[t.id] = 1;
  });
  // only the other entries count as "usual": a new mistake mustn't vouch for itself
  allTx().forEach(function (t) {
    if (t.t !== 'exp' && t.t !== 'inc') return;
    if (skip[t.id]) return;
    if (t.note) {
      var k = noteKey(t.note);
      if (k in wantN) {
        var o = gn[k] || (gn[k] = { note: wantN[k], amts: [], types: bag(), cats: bag(), n: 0 });
        o.amts.push(t.amt); o.types[t.t] = (o.types[t.t] || 0) + 1; o.cats[t.cat || ''] = (o.cats[t.cat || ''] || 0) + 1; o.n++;
      }
    }
    if (t.cat && (t.cat in wantC)) {
      var c = gc[t.cat] || (gc[t.cat] = { cat: t.cat, types: bag(), n: 0 });
      c.types[t.t] = (c.types[t.t] || 0) + 1; c.n++;
    }
  });
  function top(m) { return Object.keys(m).sort(function (a, b) { return m[b] - m[a]; })[0]; }
  var notes = Object.keys(gn).map(function (k) {
    var o = gn[k];
    return { note: o.note, t: top(o.types), amt: r2(median(o.amts)), cat: top(o.cats), n: o.n };
  }).sort(function (a, b) { return b.n - a.n; }).slice(0, 100);
  var cats = Object.keys(gc).map(function (k) {
    var o = gc[k];
    return { cat: o.cat, t: top(o.types), n: o.n };
  }).sort(function (a, b) { return b.n - a.n; }).slice(0, 100);
  return { notes: notes, cats: cats };
}
// What looks wrong with one transaction and, where the correction is obvious, the fix.
// Nothing is changed here. onSave leaves out the category check: you just picked it.
function txDoubts(t, habits, onSave) {
  var out = [], h = t.t === 'exp' && t.note ? habits[noteKey(t.note)] : null, nm = t.note || plain(t.cat || '');
  if (h && h.n >= 4 && h.med > 0) {
    var hi = t.amt >= h.med * 5 && t.amt - h.med >= 20, lo = t.amt <= h.med / 5 && h.med - t.amt >= 5;
    if (hi || lo) {
      var guess = r2(hi ? t.amt / 10 : t.amt * 10), close = Math.abs(guess - h.med) <= h.med * 0.5;
      out.push({ kind: 'amt', msg: money(t.amt) + ' for ' + nm + ' is far ' + (hi ? 'more' : 'less') + ' than usual. You normally pay about ' + money(h.med) + '.' + (close ? ' A misplaced decimal point?' : ''),
        fix: close ? { label: 'Change to ' + money(guess), amt: guess, apply: function (x) { x.amt = guess; } } : null });
    }
  }
  if (!onSave && h && h.n >= 4 && h.top && h.top !== t.cat && h.cats[h.top] / h.n >= 0.8 && catObj(h.top)) {
    out.push({ kind: 'cat', msg: nm + ' is filed under ' + plain(t.cat || 'no category') + ', but ' + h.cats[h.top] + ' of your ' + h.n + ' entries for it are ' + plain(h.top) + '.',
      fix: { label: 'Move to ' + plain(h.top), apply: function (x) { x.cat = h.top; } } });
  }
  var last = lastDayOf(t.d.slice(0, 7));
  if (+t.d.slice(8, 10) > last) {
    var fixed = t.d.slice(0, 8) + pad2(last);
    out.push({ kind: 'day', msg: t.d + ' is not a real date.', fix: { label: 'Move to ' + sugDay(fixed), apply: function (x) { x.d = fixed; } } });
  } else if (t.d > addDays(today(), 1)) {
    var py = (+t.d.slice(0, 4) - 1) + t.d.slice(4), ok = +py.slice(8, 10) <= lastDayOf(py.slice(0, 7)) && py <= today();
    out.push({ kind: 'future', msg: dayYear(t.d) + ' is in the future. The wrong year?',
      fix: ok ? { label: 'Change to ' + sugDay(py), apply: function (x) { x.d = py; } } : null });
  }
  return out;
}
// Everything worth a look: the last 90 days, plus impossible dates from any time.
function allDoubts() {
  var habits = noteHabits(), since = addDays(today(), -90), gone = {}, out = [], groups = {};
  (S.meta.dismissed || []).forEach(function (k) { gone[k] = 1; });
  function add(t, d) { d.t = t; d.key = d.kind + ':' + t.id + ':' + t.amt + ':' + t.d + ':' + (t.cat || ''); if (!gone[d.key]) out.push(d); }
  allTx().forEach(function (t) {
    if (t.feeOf || t.propOf) return;
    var recent = t.d >= since;
    txDoubts(t, habits).forEach(function (d) { if (recent || d.kind === 'day') add(t, d); });
    if (recent && (t.t === 'exp' || t.t === 'inc')) { var g = t.t + '|' + t.d + '|' + t.amt + '|' + noteKey(t.note || t.cat); (groups[g] = groups[g] || []).push(t); }
  });
  Object.keys(groups).forEach(function (g) {
    groups[g].slice(1).forEach(function (t) {
      add(t, { kind: 'dup', msg: 'Logged twice? Another ' + (t.note || plain(t.cat || '')) + ' for ' + money(t.amt) + ' is on the same day.', fix: { label: 'Delete this copy', remove: true } });
    });
  });
  (S.meta.aiNotes || []).forEach(function (n) {
    var t = findTx(n.id); if (!t || gone[n.key] || t.amt + '|' + t.d + '|' + (t.cat || '') !== n.sig) return;
    var fix = n.cat && n.cat !== t.cat && catObj(n.cat) ? { label: 'Move to ' + plain(n.cat), apply: function (x) { x.cat = n.cat; } }
      : n.amt > 0 && Math.abs(n.amt - t.amt) > 0.005 ? { label: 'Change to ' + money(n.amt), amt: n.amt, apply: function (x) { x.amt = n.amt; } } : null;
    out.push({ kind: 'ai', ai: true, msg: n.issue, fix: fix, t: t, key: n.key });
  });
  return out.sort(function (a, b) { return a.t.d < b.t.d ? 1 : -1; });
}
function applyDoubt(d) {
  var t = findTx(d.t.id); if (!t) return;
  if (d.fix.remove) { removeTx(t); return; }
  var om = monthOf(t.d);
  d.fix.apply(t);
  if (monthOf(t.d) !== om) {
    S.tx[om] = (S.tx[om] || []).filter(function (y) { return y.id !== t.id; }); if (!S.tx[om].length) delete S.tx[om];
    (S.tx[monthOf(t.d)] = S.tx[monthOf(t.d)] || []).push(t); markMonth(om);
  }
  if (t.split) { t.split.mine = Math.min(t.split.mine, t.amt); syncSplitDebt(t); }
  markMonth(monthOf(t.d));
}
function dismissDoubt(d) { S.meta.dismissed = (S.meta.dismissed || []).concat(d.key).slice(-500); mark('meta'); }
function suggestSheet() {
  var list = allDoubts().slice(0, 60);
  var body = !list.length
    ? '<div class="healthy"><div class="tick" aria-hidden="true"></div><b>Nothing looks off</b><span>Your last 90 days were checked for unusual amounts, entries logged twice, odd categories and dates.</span></div>'
    : '<p style="margin-top:0">' + (list.length === 1 ? 'One entry looks' : list.length + ' entries look') + ' like a slip. Nothing changes unless you approve it.</p>' +
      list.map(function (d, i) {
        return '<div class="panel sug"><div class="row"><span class="av" aria-hidden="true">' + esc(avatar(d.t.cat)) + '</span><div class="l"><b>' + esc(d.t.note || plain(d.t.cat || '')) + '</b><span>' + sugDay(d.t.d) + (d.t.cat ? ', ' + esc(plain(d.t.cat)) : '') + '</span></div><div class="r">' + money(d.t.amt) + '</div></div>' +
          '<p class="sugmsg">' + (d.ai ? '<b class="aitag">AI</b> ' : '') + esc(d.msg) + '</p><div class="wrap">' +
          (d.fix ? '<button class="chip" data-sgfix="' + i + '" aria-pressed="true">' + esc(d.fix.label) + '</button>' : '') +
          '<button class="chip" data-sgedit="' + i + '">Edit</button><button class="chip" data-sgok="' + i + '">It\u2019s right</button></div></div>';
      }).join('');
  openSheet('Suggestions', body, function (el) {
    el.querySelectorAll('[data-sgfix]').forEach(function (b) { b.addEventListener('click', function () { var d = list[+b.dataset.sgfix]; applyDoubt(d); render(); suggestSheet(); toastUndo(d.fix.remove ? 'Deleted the copy' : 'Changed'); }); });
    el.querySelectorAll('[data-sgedit]').forEach(function (b) { b.addEventListener('click', function () { var t = findTx(list[+b.dataset.sgedit].t.id); if (t) txSheet(t); }); });
    el.querySelectorAll('[data-sgok]').forEach(function (b) { b.addEventListener('click', function () { dismissDoubt(list[+b.dataset.sgok]); render(); suggestSheet(); }); });
  });
}
// ---------- AI assistant (optional): a weekly look at new entries, and questions about your money ----------
// Runs through the ledger-ai Supabase function, which holds the API key. Off until you turn it on.
function aiOn() { return !!(S.meta.ai && S.meta.ai.on); }
function aiReady() { return aiOn() && store.mode === 'cloud' && !!store.sb; }
function aiCall(body, signal) {
  return store.sb.functions.invoke('ledger-ai', signal ? { body: body, signal: signal } : { body: body }).then(function (r) {
    if (!r.error) { if (r.data && r.data.error) throw new Error(r.data.error); return r.data || {}; }
    var res = r.error.context;
    return (res && res.json ? res.json().catch(function () { return {}; }) : Promise.resolve({})).then(function (j) {
      throw new Error((j && j.error) || (/not found|404/i.test(r.error.message || '') ? 'The ledger-ai function is not deployed yet.' : r.error.message) || 'The AI request failed');
    });
  });
}
// Entries not looked at yet (the last 30 days the first time), oldest first, at most 200 a run,
// sent with only date, type, amount, category and note. The ids looked at in the last 60 days
// are kept (ai.seen, [id, date] pairs), so an entry logged late with an earlier date still gets
// reviewed; when more than 200 are waiting, the rest go on the next open.
function aiReview() {
  if (!aiReady()) return Promise.resolve(null);
  var ai0 = S.meta.ai, since = ai0.reviewedTo || addDays(today(), -30), floor = addDays(today(), -60);
  var useSeen = Array.isArray(ai0.seen), seen = {};
  (ai0.seen || []).forEach(function (s) { seen[s[0]] = 1; });
  var waiting = allTx().filter(function (t) { return (t.t === 'exp' || t.t === 'inc') && !t.feeOf && !t.propOf && t.d <= today() && (useSeen ? t.d > floor && !seen[t.id] : t.d > since); })
    .sort(function (a, b) { return a.d < b.d ? -1 : 1; });
  var pick = waiting.slice(0, 200), more = waiting.length > pick.length;
  // S.meta.ai is read again when the answer lands: a sync during the request replaces S.meta
  var done = function (notes, model) {
    var ai = S.meta.ai || (S.meta.ai = {});
    var keep = Array.isArray(ai.seen) ? ai.seen.filter(function (s) { return s[1] > floor; })
      // first run with this list: what the old date-based review already covered counts as seen
      : allTx().filter(function (t) { return t.id && t.d > floor && t.d <= since; }).map(function (t) { return [t.id, t.d]; });
    pick.forEach(function (t) { if (t.id) keep.push([t.id, t.d]); });
    ai.seen = keep;
    if (!more) ai.lastRun = today();
    ai.reviewedTo = addDays(today(), -1); if (model) ai.model = model; delete ai.err; mark('meta'); render(); return notes;
  };
  if (!pick.length) return Promise.resolve(done(0));
  var items = pick.map(function (t, i) { return { i: i, d: t.d, t: t.t, amt: t.amt, cat: t.cat || '', note: t.note || '' }; });
  return aiCall({ action: 'review', items: items, cats: S.meta.cats.map(function (c) { return { name: c.name, t: c.type || '' }; }), history: usualPatterns(pick) }).then(function (res) {
    var have = {}; (S.meta.aiNotes || []).forEach(function (n) { have[n.key] = 1; });
    var notes = (res.findings || []).map(function (f) {
      var t = pick[f.i]; if (!t) return null;
      return { key: 'ai:' + t.id + ':' + t.amt + ':' + t.d + ':' + (t.cat || ''), id: t.id, sig: t.amt + '|' + t.d + '|' + (t.cat || ''), issue: String(f.issue || '').slice(0, 300), cat: f.cat, amt: f.amt };
    }).filter(function (n) { return n && n.issue && !have[n.key]; });
    S.meta.aiNotes = (S.meta.aiNotes || []).concat(notes).slice(-100);
    return done(notes.length, res.model);
  }, function (e) { (S.meta.ai || (S.meta.ai = {})).err = String(e.message || e); mark('meta'); throw e; });
}
// The passive part: at most once a week, a few seconds after the app opens and syncs.
function aiMaybe() {
  if (!aiReady() || (S.meta.ai.lastRun && S.meta.ai.lastRun > addDays(today(), -7))) return;
  clearTimeout(aiMaybe.t); aiMaybe.t = setTimeout(function () { aiReview().catch(function () { }); }, 4000);
}
// What a question gets to see: every month's totals (with what was saved), all-time top
// notes, budgets, subscriptions, people, trading accounts and wallet balances.
function aiContext() {
  var m0 = monthOf(today()), L = ['Today is ' + today() + '. Amounts in SGD.', 'Time zone: ' + localZone() + '.'];
  var months = Object.keys(S.tx).sort();
  months.forEach(function (m) {
    var st = monthStats(m), inc = incomeBy(m);
    var cats = Object.keys(st.byCat).sort(function (a, b) { return st.byCat[b] - st.byCat[a]; }).map(function (c) { return plain(c) + ' ' + r2(st.byCat[c]); }).join(', ');
    L.push(monthLabel(m) + (m === m0 ? ' (so far)' : '') + ': spent ' + r2(st.spend) + ', paid back by friends ' + r2(st.reimb) + ', earned from work ' + inc.work + ', other income ' + inc.other + ', saved ' + r2(st.saved) + '. By category: ' + (cats || 'none'));
  });
  // Averages and all-time top notes are no longer sent (1.5.1): the function works both out
  // exactly from the ledger (complete months only, every spelling of a note found by search),
  // and the rough versions here led the model to answer from them instead of looking up.
  if (S.meta.budgets.length) L.push('Monthly budgets: ' + S.meta.budgets.map(function (b) { return b.key.slice(4) + ' ' + b.amt; }).join(', '));
  var subs = S.meta.subs.filter(function (x) { return x.active !== false; });
  if (subs.length) L.push('Subscriptions: ' + subs.map(function (x) { return x.name + ' ' + x.amt + ' ' + cycleLabel(x.cycle); }).join(', '));
  var ppl = bag(); S.debts.forEach(function (d) { ppl[d.person] = r2((ppl[d.person] || 0) + d.amt); });
  var owed = Object.keys(ppl).filter(function (n) { return Math.abs(ppl[n]) > 0.005; });
  if (owed.length) L.push('People balances (positive means they owe me): ' + owed.map(function (n) { return n + ' ' + ppl[n]; }).join(', '));
  // income by source, month by month, all months, so "where did I earn money" can be broken down
  months.forEach(function (mi) {
    var ib = incomeBy(mi), src = Object.keys(ib.by).sort(function (a, b) { return ib.by[b] - ib.by[a]; });
    if (src.length) L.push('Income in ' + monthLabel(mi) + ': ' + src.map(function (c) { return plain(c) + ' ' + ib.by[c]; }).join(', '));
  });
  // trading: every prop firm, broker, crypto account and poker, all time
  var VB = venuesByType(), TN = { prop: 'Prop firm', broker: 'Broker', crypto: 'Crypto', poker: 'Poker' };
  ['prop', 'poker', 'broker', 'crypto'].forEach(function (ty) {
    (VB[ty] || []).forEach(function (v) {
      var p = v.p; if (!p.n) return;
      L.push(TN[ty] + ' ' + v.name + ' (all time): put in ' + r2(p.inn) + ', taken out ' + r2(p.out) + (p.pnl != null ? ', result ' + r2(p.pnl) : '') +
        (p.bal != null ? ', last balance ' + r2(p.bal) : '') + (p.outThere ? ', still in the account ' + p.outThere : '') + ', ' + p.n + ' entries, last ' + p.last + '.');
    });
  });
  var tl = S.ledger.filter(function (e) { var ty = venueType(e.venue); return (ty === 'prop' || ty === 'poker') && e.f !== 'bal'; })
    .sort(function (a, b) { return a.d < b.d ? -1 : 1; }).slice(-40);
  if (tl.length) L.push('Latest prop firm and poker entries (in = fee or buy-in paid, out = payout or win received): ' +
    tl.map(function (e) { return e.d + ' ' + e.venue + ' ' + (e.f === 'in' ? 'in' : 'out') + ' ' + r2(e.amt) + (e.note ? ' (' + e.note + ')' : ''); }).join('; '));
  // where the money is now
  var AB = accountBalances();
  if (AB.lc) {
    L.push('Wallet balances now: ' + AB.accs.map(function (n) { var a = acctOf(n), b = AB.bal[n]; return n + ' ' + (b == null ? 'not counted' : r2(b)) + (a && a.cur === 'USD' && b != null && usdRate() ? ' (US$' + r2(b / usdRate()) + ')' : '') + (a && a.cur === 'CRYPTO' ? ' (' + (a.coins || []).map(function (c) { return c.qty + ' ' + c.sym; }).join(', ') + ')' : ''); }).join(', ') + '. Last counted ' + countStamp(AB.lc) + '. A count is a snapshot of that moment, not of the end of its day: an entry dated the count day but logged after the count was not inside the counted figure and has already been taken off these balances; one logged before it was inside it.');
  }
  // gaps between counts that nothing explains yet; each stays open after later counts
  var OG = [];
  openCountGaps().forEach(function (G) { G.open.forEach(function (w) { OG.push(w.name + ' ' + r2(w.gap) + ' between the counts of ' + countStamp(G.prev) + ' and ' + countStamp(G.check) + ' (counted ' + r2(w.prev) + ' then ' + r2(w.counted) + ', logs said ' + r2(w.logs) + ')'); }); });
  if (OG.length) L.push('Balance-count gaps still unexplained, oldest first (negative: less money than my logs say). A gap stays open after later counts until an entry explains it. Two opposite gaps on one wallet either side of a count usually mean an entry dated on the wrong side of that count: ' + OG.slice(-30).join('; ') + '.');
  var owedPL = laterOwed(); if (owedPL > 0.005) L.push('Owed on PayLater: ' + r2(owedPL) + '.');
  return L.join('\n');
}

// ---------- Ask: a chat about your money, in a tab of its own ----------
// Conversations sync like everything else (the 'chats' document). Each question sends the
// full-history summary from aiContext() plus the last few messages of that conversation.
// An answer can carry proposed changes (add, edit or delete a transaction). They are kept on
// the message and shown as cards; nothing in the ledger changes until you tap Apply.
// Three starters for the day of the month: early on, last month is the story; mid-month, the
// pace; late, where the month went. Three fit a phone screen stacked; six did not.
function askStarters() {
  var day = +today().slice(8, 10);
  if (day <= 10) return ['What did I spend most on last month?', 'Why was last month more expensive?', 'Where could I cut $100 a month?'];
  if (day <= 20) return ['Am I on pace this month?', 'How much did I spend on food this month?', 'Are my subscriptions worth it?'];
  return ['Where did this month go?', 'How does this month compare with last month?', 'How much should I save each month to reach $100k?'];
}
// A markdown table as ledger rows for phones: the first column leads, the amount column sits
// bold on the right, the rest becomes one muted line ("11 entries · Transport"). Empty when no
// column reads as an amount (by header name, else by $ signs), so the table scrolls instead.
function mdRows(head, body) {
  if (head.length < 3 || !body.length) return '';
  var plainText = function (s) { return String(s || '').replace(/<[^>]+>/g, '').replace(/\*\*/g, '').trim(); };
  var isNum = function (s) { return /^[-−+]?\$?\s?[\d,]+(\.\d+)?%?$/.test(plainText(s)); };
  var isMoney = function (s) { return /\$/.test(plainText(s)) && isNum(s); };
  var share = function (f, k) { return body.filter(function (r) { return f(r[k]); }).length / body.length; };
  // the column that answers the question first (Result beats Paid In), then any money column
  var AMTS = [/result|total|amount|net|balance|saved|change|p&l/i, /spent|income|owed|paid|cost|value/i], amt = -1, k, a;
  for (a = 0; a < AMTS.length && amt < 0; a++) for (k = 1; k < head.length; k++) if (AMTS[a].test(plainText(head[k])) && share(isNum, k) >= .6) { amt = k; break; }
  if (amt < 0) for (k = 1; k < head.length; k++) if (share(isMoney, k) >= .6) { amt = k; break; }
  if (amt < 0) return '';
  return '<div class="mdrows">' + body.map(function (r) {
    var key = r[0] || '', more = [];
    head.forEach(function (h, j) {
      if (j === 0 || j === amt) return; var v = r[j]; if (!plainText(v)) return;
      // a count gets its header as a unit ("11 entries"); a second money column keeps its name
      more.push(isNum(v) && !isMoney(v) ? v + ' ' + plainText(h).toLowerCase() : share(isNum, j) >= .6 ? plainText(h) + ' ' + v : v);
    });
    var sum = /^(all|total)$/i.test(plainText(key));
    return '<div class="mdrow' + (sum ? ' sum' : '') + '"><div class="l"><b>' + key + '</b>' + (more.length ? '<span>' + more.join(' · ') + '</span>' : '') + '</div><div class="r">' + (r[amt] || '') + '</div></div>';
  }).join('') + '</div>';
}
// Forget the answer on its way: the request is abandoned (aborted where the client allows) and
// its number bumped, so whatever comes back is ignored.
function askCancel() {
  UI.askReq = (UI.askReq || 0) + 1;
  if (UI.askAbort) { try { UI.askAbort.abort(); } catch (e) { } UI.askAbort = null; }
  UI.askBusy = null;
}
// Stop waiting for an answer: the question goes back into the box, and a chat that held nothing
// else is dropped. It still works when the waiting chat has been deleted meanwhile.
function askStop() {
  if (!UI.askBusy) return;
  var c = chatById(UI.askBusy);
  askCancel();
  if (c) {
    var last = c.msgs[c.msgs.length - 1];
    if (last && last.role === 'user') { c.msgs.pop(); UI.askDraft = last.content; }
    if (!c.msgs.length) { S.chats = S.chats.filter(function (x) { return x.id !== c.id; }); if (UI.chatId === c.id) UI.chatId = null; }
    mark('chats');
  }
  render();
  var q = $('#askq'); if (q) { q.value = UI.askDraft || ''; askFit(q); var sb = document.querySelector('.ask-send[type=submit]'); if (sb) sb.disabled = !q.value.trim(); if (!isTouch()) q.focus(); }
}
function chatList() { return (S.chats || []).slice().sort(function (a, b) { return (b.u || b.t || '') > (a.u || a.t || '') ? 1 : -1; }); }
function chatById(id) { return (S.chats || []).filter(function (c) { return c.id === id; })[0] || null; }
function chatWhen(iso) {
  if (!iso) return '';
  var d = new Date(iso), ds = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  if (ds === today()) return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  if (ds === addDays(today(), -1)) return 'Yesterday';
  return ds.slice(0, 4) === today().slice(0, 4) ? dayLabel(ds) : dayYear(ds);
}
// Enough formatting for an answer to read well: paragraphs, lists, bold, headings as bold
// lines, markdown tables, and LaTeX math (real MathML once temml loads, readable text until then).
function mdLite(text) {
  // Pull out math before escaping: $$...$$ and \[...\] are display math, \(...\) is inline.
  // Single $...$ is never math: amounts are written with $, like $500.
  var maths = [];
  text = String(text || '');
  function grab(re, disp) { text = text.replace(re, function (all, src) { maths.push({ src: src, disp: disp }); return '\u0001' + (maths.length - 1) + '\u0001'; }); }
  grab(/\$\$([\s\S]+?)\$\$/g, true);
  grab(/\\\[([\s\S]+?)\\\]/g, true);
  grab(/\\\(([\s\S]+?)\\\)/g, false);
  var out = [], list = null;
  function close() { if (list) { out.push('</' + list + '>'); list = null; } }
  function inline(s) { return s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*\w])\*([^*\n]+?)\*(?!\w)/g, '$1<i>$2</i>'); }
  function cells(line) { return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (x) { return x.trim(); }); }
  function isSep(line) { var c = cells(line); return c.length > 0 && c.every(function (x) { return /^:?-+:?$/.test(x); }); }
  var lines = esc(text).split('\n'), i = 0;
  while (i < lines.length) {
    var l = lines[i], m;
    // a markdown table: a header row of pipes, a |---| separator row, then body rows
    if (l.indexOf('|') > -1 && i + 1 < lines.length && isSep(lines[i + 1])) {
      close();
      var head = cells(l), align = cells(lines[i + 1]).map(function (x) { return /^:-+:$/.test(x) ? ' style="text-align:center"' : /^-+:$/.test(x) ? ' style="text-align:right"' : ''; });
      var body = [], tbl = '';
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].indexOf('|') > -1) {
        var row = cells(lines[i]);
        body.push(head.map(function (x, k) { return inline(row[k] == null ? '' : row[k]); }));
        i++;
      }
      // phones get the same rows as ledger rows (mdRows); the table stays for wide screens
      var rowsHtml = mdRows(head.map(inline), body);
      tbl = '<table class="mdtbl' + (rowsHtml ? ' has-rows' : '') + '"><thead><tr>' + head.map(function (c, k) { return '<th' + (align[k] || '') + '>' + inline(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        body.map(function (r) { return '<tr>' + r.map(function (v, k) { return '<td' + (align[k] || '') + '>' + v + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
      out.push(tbl + rowsHtml);
      continue;
    }
    if ((m = l.match(/^\s*[-*\u2022]\s+(.*)$/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push('<li>' + inline(m[1]) + '</li>'); }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)$/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push('<li>' + inline(m[1]) + '</li>'); }
    else if (!l.trim()) close();
    else if ((m = l.match(/^#{1,6}\s+(.*)$/))) { close(); out.push('<p><b>' + inline(m[1]) + '</b></p>'); }
    else { close(); out.push('<p>' + inline(l) + '</p>'); }
    i++;
  }
  close();
  return out.join('').replace(/\u0001(\d+)\u0001/g, function (all, k) {
    var x = maths[+k];
    return '<span class="latex' + (x.disp ? ' disp' : '') + '" data-latex="' + esc(x.src.trim()) + '">' + esc(latexPlain(x.src)) + '</span>';
  });
}
// A readable plain-text stand-in for a formula, shown until temml renders it (and if it never loads).
function latexPlain(src) {
  var GREEK = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', sigma: 'σ', omega: 'ω', Delta: 'Δ', Gamma: 'Γ', Pi: 'Π', Sigma: 'Σ', Omega: 'Ω' };
  var OPS = { times: '×', cdot: '·', div: '÷', pm: '±', approx: '≈', leq: '≤', le: '≤', geq: '≥', ge: '≥', ne: '≠', infty: '∞', sum: 'Σ', prod: '∏', rightarrow: '→', to: '→' };
  var s = String(src || '').trim();
  s = s.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, function (a, x, y) { return '(' + x + ')/(' + y + ')'; });
  s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, function (a, x) { return '√(' + x + ')'; });
  s = s.replace(/\\text\s*\{([^{}]*)\}/g, '$1');
  s = s.replace(/\^\{([^{}]*)\}/g, '^($1)').replace(/_\{([^{}]*)\}/g, '_($1)');
  s = s.replace(/\\([A-Za-z]+)/g, function (a, c) { return OPS[c] || GREEK[c] || c; });
  s = s.replace(/\\(.)/g, '$1');
  return s.replace(/\s+/g, ' ');
}
// temml renders LaTeX to MathML with system fonts and no CSS; loaded on demand like the other big libraries.
function needMath() { return window.temml ? Promise.resolve() : (needMath.p = needMath.p || loadScript('vendor/temml.min.js').then(function () { if (!window.temml) throw new Error('temml did not load'); }).catch(function (e) { needMath.p = null; throw e; })); }
// Upgrade the readable stand-ins to real MathML once temml is there.
function hydrateMath() {
  var els = document.querySelectorAll('.latex[data-latex]');
  if (!els.length) return;
  if (window.temml) {
    els.forEach(function (el) {
      if (el.dataset.done) return;
      try { el.innerHTML = temml.renderToString(el.dataset.latex, { displayMode: el.classList.contains('disp') }); el.dataset.done = '1'; } catch (e) { }
    });
    return;
  }
  needMath().then(hydrateMath, function () { });
}
// The Ask tab is laid out like Oracular's chat (and Claude's or ChatGPT's): the chats in a list
// grouped by when each was last used, beside the thread on wide screens (it folds away) and in a
// drawer from the left on phones; the thread with your questions in grey bubbles and the answers
// as plain text under the mark; a message box that grows with the message.
var ASKI = (function () {
  function s(d, w) { return '<svg viewBox="0 0 24 24" width="' + w + '" height="' + w + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + '</svg>'; }
  return {
    panel: s('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>', 18),
    menu: s('<path d="M4 6h16M4 12h16M4 18h16"/>', 20),
    pen: s('<path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.4 2.6a1 1 0 0 1 3 3l-9 9a2 2 0 0 1-.85.5l-2.87.84a.5.5 0 0 1-.62-.62l.84-2.87a2 2 0 0 1 .5-.85z"/>', 18),
    edit: s('<path d="M21.2 6.8a1 1 0 0 0-4-4L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>', 15),
    trash: s('<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>', 15),
    copy: s('<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>', 14),
    check: s('<path d="M20 6 9 17l-5-5"/>', 14),
    close: s('<path d="M18 6 6 18M6 6l12 12"/>', 20),
    up: s('<path d="M12 19V5M5 12l7-7 7 7"/>', 18),
    stop: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor"/></svg>',
    alert: s('<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>', 16)
  };
})();
// the chats by when each was last used, the way Claude and ChatGPT list them
var CHAT_GROUPS = ['Today', 'Yesterday', 'Previous 7 days', 'Previous 30 days', 'Older'];
function chatGroup(c) {
  var d = new Date(c.u || c.t || 0); if (isNaN(d)) return 'Older';
  var n = new Date(), age = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  return age <= 0 ? 'Today' : age === 1 ? 'Yesterday' : age <= 7 ? 'Previous 7 days' : age <= 30 ? 'Previous 30 days' : 'Older';
}
// wide screens: the chat list folds away, and the choice is kept on this device
function askSideOn() { try { return LS.getItem('ledger-ask-side') !== '0'; } catch (e) { return true; } }
function askSideSet(on) { try { LS.setItem('ledger-ask-side', on ? '1' : '0'); } catch (e) { } }
// phones: the chat list is a drawer with a history entry of its own, so Back closes it
function askDrawer(open) {
  if (!!UI.askDrawer === open) return;
  UI.askDrawer = open;
  if (open) { try { history.pushState({ askDrawer: 1, tab: UI.tab }, ''); } catch (e) { } }
  else if (history.state && history.state.askDrawer) { try { history.back(); } catch (e) { } }
  render();
}
// Back (Android, or the browser's) works in layers: an open sheet closes first, then the chat drawer,
// then each tab you came from. Every sheet and every tab change is a history entry of its own.
function tabUrl(tab) {
  var p = new URLSearchParams(location.search);
  if (tab && tab !== 'home') p.set('tab', tab); else p.delete('tab');
  p.delete('add');
  var q = p.toString();
  return location.pathname + (q ? '?' + q : '');
}
function goTab(tab) {
  var st = history.state || {};
  UI.askDrawer = false; UI.tab = tab;
  try {
    // a sheet or drawer entry that is being left becomes the tab's entry, so Back never lands on a stale one
    if (st.sheet || st.askDrawer) history.replaceState({ tab: tab }, '', tabUrl(tab));
    else if (st.tab !== tab) history.pushState({ tab: tab }, '', tabUrl(tab));
  } catch (e) { }
}
window.addEventListener('popstate', function (e) {
  var st = e.state || {}, again = false;
  if (dlg && dlg.open) {
    if (dlg.dataset.dirty && !confirm('Discard this entry?')) { try { history.pushState({ sheet: 1, tab: UI.tab }, ''); } catch (x) { } return; }
    closeSheet();
  }
  if (UI.askDrawer && !st.askDrawer) { UI.askDrawer = false; again = true; }
  var tab = st.tab || (e.state ? UI.tab : 'home');
  if (tab !== UI.tab) { UI.tab = tab; again = true; }
  if (again) { render(); window.scrollTo(0, 0); }
});
function renderAsk() {
  var h = '<header class="top"><h1>Ask</h1>' + hdRight() + '</header>';
  if (!aiOn() || store.mode !== 'cloud') {
    return h + '<section class="blk ask-off"><div class="panel"><div class="ask-mark" aria-hidden="true">' + ICON.ask + '</div>' +
      '<b>Ask anything about your money</b><p>Questions like "why was last month expensive?" are answered from your full history. It can log or fix entries for you too, and nothing changes until you tap Apply.</p>' +
      (store.mode === 'demo' ? '<p class="note">Ask isn’t part of the demo: it reads your own ledger on the server, so it needs an account.</p><button class="btn ghost" data-act="demo-exit">Sign in to try Ask</button>' : store.mode === 'cloud-offline' ? '<p class="neg">You\u2019re offline. Ask works again when you\u2019re back online.</p>' : store.mode === 'error' ? '<p class="neg">Ask is paused while saving has a problem. Check Sync status in Settings.</p>' : store.mode !== 'cloud' ? '<p class="neg">This needs sync: sign in to your account first.</p>' : '<button class="btn" data-act="ai">Turn on the AI assistant</button>') +
      '</div></section>';
  }
  var chats = chatList(), cur = UI.chatId ? chatById(UI.chatId) : null;
  return h + '<div class="ask' + (cur ? ' in-chat' : '') + (askSideOn() ? '' : ' side-off') + (UI.askDrawer ? ' drawer-on' : '') + '" data-cur="' + esc(cur ? cur.id : '') + '">' +
    '<aside class="ask-side" aria-label="Your chats"><div class="ask-side-in" data-region="side">' + askSide(chats, cur) + '</div></aside>' +
    '<div class="ask-scrim" data-act="askdrawer" aria-hidden="true"></div>' +
    '<section class="ask-main">' +
    '<div class="ask-bar" data-region="bar">' + askBar(cur) + '</div>' +
    '<div class="ask-scroll" data-region="thread">' + askThread(cur) + '</div>' +
    '<div class="ask-foot"><form class="ask-compose" id="askform"><textarea id="askq" rows="1" placeholder="' + (cur ? 'Ask a follow-up' : 'Ask about your money') + '" aria-label="Your question" enterkeyhint="send">' + esc(UI.askDraft || '') + '</textarea>' +
    '<span class="ask-send-slot" data-region="send">' + askSendBtn() + '</span></form>' +
    '<p class="ask-fine">AI can be wrong. Nothing changes until you tap Apply.</p></div>' +
    '</section></div>';
}
function askSide(chats, cur) {
  var hd = '<div class="ask-side-hd"><b>Chats</b><span>' +
    '<button class="ask-ib" type="button" data-act="chatnew" aria-label="New chat" title="New chat">' + ASKI.pen + '</button>' +
    '<button class="ask-ib ask-fold" type="button" data-act="askside" aria-label="Hide the chat list" title="Hide the chat list">' + ASKI.panel + '</button>' +
    '<button class="ask-ib ask-shut" type="button" data-act="askdrawer" aria-label="Close the chat list">' + ASKI.close + '</button></span></div>';
  if (!chats.length) return hd + '<p class="ask-empty">Your chats are kept here, on every device you sign in on.</p>';
  return hd + '<div class="ask-list">' + CHAT_GROUPS.map(function (g) {
    var list = chats.filter(function (c) { return chatGroup(c) === g; }); if (!list.length) return '';
    return '<p class="ask-grp">' + g + '</p>' + list.map(function (c) {
      var on = !!(cur && cur.id === c.id);
      return '<div class="ask-row' + (on ? ' on' : '') + '"><button class="ask-open" type="button" data-chat="' + esc(c.id) + '"' + (on ? ' aria-current="page"' : '') + '>' + esc(c.title || 'New chat') + '</button>' +
        '<span class="ask-row-act"><button class="ask-ib sm" type="button" data-chatren="' + esc(c.id) + '" aria-label="Rename chat" title="Rename">' + ASKI.edit + '</button>' +
        '<button class="ask-ib sm del" type="button" data-chatdel="' + esc(c.id) + '" aria-label="Delete chat" title="Delete">' + ASKI.trash + '</button></span></div>';
    }).join('');
  }).join('') + '</div><p class="ask-side-ft">' + chats.length + ' chat' + (chats.length === 1 ? '' : 's') + ' · synced to your account</p>';
}
function askBar(cur) {
  return '<button class="ask-ib ask-menu" type="button" data-act="askdrawer" aria-label="Your chats" aria-expanded="' + !!UI.askDrawer + '">' + ASKI.menu + '</button>' +
    '<button class="ask-ib ask-unfold" type="button" data-act="askside" aria-label="Show the chat list" title="Show the chat list">' + ASKI.panel + '</button>' +
    '<div class="ask-ttl"><b>' + esc(cur ? cur.title || 'New chat' : 'New chat') + '</b><span>From your whole ledger</span></div>' +
    '<button class="ask-ib" type="button" data-act="chatnew" aria-label="New chat" title="New chat">' + ASKI.pen + '</button>';
}
function askThread(cur) {
  if (!cur) {
    return '<div class="ask-hello"><span class="ask-logo" aria-hidden="true">' + ICON.ask + '</span><h2>What would you like to know?</h2>' +
      '<p>Answers come from your full history. Ask it to log or fix an entry and it shows the change first.</p>' +
      '<div class="ask-starters">' + askStarters().map(function (q) { return '<button class="ask-start" type="button" data-askq="' + esc(q) + '">' + esc(q) + '</button>'; }).join('') + '</div></div>';
  }
  var busy = UI.askBusy === cur.id;
  return '<div class="ask-msgs" role="log" aria-live="polite">' + (cur.msgs || []).map(function (m, i) {
    if (m.role === 'user') return '<div class="ask-msg me"><div class="bubble">' + esc(m.content).replace(/\n/g, '<br>') + '</div></div>';
    if (m.role === 'error') return '<div class="ask-msg err"><span class="ask-av" aria-hidden="true">' + ASKI.alert + '</span><p><b>That didn’t go through.</b> ' + esc(m.content) + ' <button class="linkbtn" type="button" data-askretry="' + i + '">Try again</button></p></div>';
    return '<div class="ask-msg ai"><span class="ask-av" aria-hidden="true">' + ICON.ask + '</span><div class="ask-body"><div class="bubble">' + mdLite(m.content) + '</div>' + chgCard(m, i) + askSteps(m, cur.id + ':' + i) +
      '<div class="ask-tools"><button class="ask-tool" type="button" data-askcopy="' + i + '" aria-label="Copy this answer">' + ASKI.copy + '<span>Copy</span></button><time>' + chatWhen(m.at) + '</time></div></div></div>';
  }).join('') +
    (busy ? '<div class="ask-msg ai"><span class="ask-av" aria-hidden="true">' + ICON.ask + '</span><div class="ask-typing" aria-label="Thinking"><i></i><i></i><i></i><span class="typing-label"></span></div></div>' : '') + '</div>';
}
// while an answer is on its way the send button is Stop (askStop)
function askSendBtn() {
  return UI.askBusy && UI.askBusy === UI.chatId
    ? '<button class="ask-send ask-stop" type="button" data-askstop="1" aria-label="Stop waiting for this answer" title="Stop">' + ASKI.stop + '</button>'
    : '<button class="ask-send" type="submit" aria-label="Send"' + (String(UI.askDraft || '').trim() ? '' : ' disabled') + '>' + ASKI.up + '</button>';
}
// A redraw while the Ask tab is showing changes only the parts that differ (the chat list, the
// title bar, the thread, the send button) and never the message box, so a sync, an answer landing
// or a chat switch leaves the focus, the caret and the phone's keyboard where they were. Every
// region is compared with the markup it was last drawn from, not with the page (temml and open
// folds change the page). False when the tab has no chat to patch (AI off): the full redraw runs.
function askPatch(v) {
  var root = document.querySelector('main.tab-ask .ask'), q = $('#askq'); if (!root || !q) return false;
  var tpl = document.createElement('template'); tpl.innerHTML = v;
  var nr = tpl.content.querySelector('.ask'); if (!nr) return false;
  var last = askPatch.last || (askPatch.last = {}), moved = root.dataset.cur !== nr.dataset.cur;
  // kb-open belongs to the keyboard watcher (wireAsk), not to the markup
  root.className = nr.className + (root.classList.contains('kb-open') ? ' kb-open' : ''); root.dataset.cur = nr.dataset.cur;
  ['side', 'bar', 'thread', 'send'].forEach(function (k) {
    var a = root.querySelector('[data-region="' + k + '"]'), b = nr.querySelector('[data-region="' + k + '"]'); if (!a || !b) return;
    var html = b.innerHTML; if (last[k] === html) return;
    var ae = document.activeElement; if (ae && ae.tagName === 'INPUT' && a.contains(ae)) return; // a chat being renamed
    var end = k === 'thread' && a.scrollHeight - a.scrollTop - a.clientHeight < 80;
    a.innerHTML = html; last[k] = html;
    if (k === 'thread' && (end || moved)) a.scrollTop = a.scrollHeight;
  });
  var nq = nr.querySelector('#askq'); if (nq && q.placeholder !== nq.placeholder) q.placeholder = nq.placeholder;
  var hd = document.querySelector('main.tab-ask > header.top'), nh = tpl.content.querySelector('header.top');
  if (hd && nh && last.hd !== nh.innerHTML) { hd.innerHTML = nh.innerHTML; last.hd = nh.innerHTML; }
  return true;
}
// what each region was last drawn from, right after a full redraw
function askMark() {
  var last = askPatch.last = {};
  document.querySelectorAll('main.tab-ask .ask [data-region]').forEach(function (el) { last[el.dataset.region] = el.innerHTML; });
  var hd = document.querySelector('main.tab-ask > header.top'); if (hd) last.hd = hd.innerHTML;
}
function askFit(q) { q.style.height = 'auto'; q.style.height = Math.min(q.scrollHeight, 168) + 'px'; }
// once per full redraw: the message box, and where the chat sits on the screen
function wireAsk() {
  var q = $('#askq'), f = $('#askform'); if (!q || !f) { if (wireAsk.off) { wireAsk.off(); wireAsk.off = null; } return; }
  askMark(); askFit(q);
  q.addEventListener('input', function () {
    UI.askDraft = q.value; askFit(q);
    var s = document.querySelector('.ask-send[type=submit]'); if (s) s.disabled = !q.value.trim();
  });
  q.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); askSend(q.value); } });
  f.addEventListener('submit', function (e) { e.preventDefault(); askSend(q.value); });
  var sc = document.querySelector('.ask-scroll'); if (sc && UI.chatId) sc.scrollTop = sc.scrollHeight;
  if (wireAsk.off) { wireAsk.off(); wireAsk.off = null; }
  var mainEl = document.querySelector('main'), askEl = document.querySelector('main.tab-ask .ask'), offs = [];
  // Wide screens: the chat is a fixed-height card under the top bar and the thread scrolls inside
  // it; its height is the window minus the card's distance from the top, measured here.
  // (measured on every screen, a touch laptop included; only the wide layout reads it)
  if (askEl && mainEl) {
    var setTop = function () { mainEl.style.setProperty('--ask-top', Math.round(askEl.getBoundingClientRect().top + window.scrollY) + 'px'); };
    // again once the tab's entrance (a 6px lift) has finished
    setTop(); mainEl.addEventListener('animationend', setTop, { once: true });
    window.addEventListener('resize', setTop); offs.push(function () { window.removeEventListener('resize', setTop); });
  }
  // Phone keyboard. Chrome on Android and Safari on iOS do not shrink the page when the on-screen
  // keyboard opens: they shrink the visual viewport and pan it to the focused field, which slid the
  // message box under the keys and the chat bar off the top. The Ask tab is pinned to the visual
  // viewport instead (app.css, main.tab-ask:has(.ask)): its height and top follow visualViewport
  // on every resize and scroll, so it always covers exactly the visible area, with the message box
  // right above the keys. The keyboard counts as open when the viewport is well short of the
  // tallest it has been (the tab bar then steps aside).
  if (window.visualViewport && isTouch() && askEl && mainEl) {
    var vv = window.visualViewport;
    var onVV = function () {
      var h = vv.height, t = vv.offsetTop;
      ASK_VV.full = Math.max(ASK_VV.full || 0, h, window.innerHeight);
      mainEl.style.setProperty('--vvh', h + 'px'); mainEl.style.setProperty('--vvt', t + 'px');
      var a = document.querySelector('main.tab-ask .ask'), open = h < ASK_VV.full - 80;
      if (a && open !== a.classList.contains('kb-open')) { a.classList.toggle('kb-open', open); askScroll(); }
    };
    var settle = function () { onVV(); setTimeout(onVV, 120); setTimeout(onVV, 450); };
    var noScroll = function () { if (window.scrollY) window.scrollTo(0, 0); };
    vv.addEventListener('resize', onVV); vv.addEventListener('scroll', onVV); window.addEventListener('scroll', noScroll);
    q.addEventListener('focus', function () { settle(); setTimeout(askScroll, 300); });
    q.addEventListener('blur', settle);
    offs.push(function () { vv.removeEventListener('resize', onVV); vv.removeEventListener('scroll', onVV); window.removeEventListener('scroll', noScroll); });
    onVV();
  } else if (mainEl) { mainEl.style.removeProperty('--vvh'); mainEl.style.removeProperty('--vvt'); }
  wireAsk.off = function () { offs.forEach(function (fn) { fn(); }); };
}
// after every redraw of the tab, full or patched: the folds, the typing label and the maths
function askAfter() {
  document.querySelectorAll('.ask-steps[data-askstep]').forEach(function (d) {
    if (d.dataset.w) return; d.dataset.w = '1';
    d.addEventListener('toggle', function () { (UI.askOpen = UI.askOpen || {})[d.dataset.askstep] = d.open; });
  });
  // While an answer is on its way the typing line says what is happening: the function reads the
  // ledger through its tools and does the sums before the model writes, which takes longer than a
  // plain reply, so the dots alone read as a hang.
  clearInterval(askAfter.tk);
  if (UI.askBusy && document.querySelector('.typing-label')) {
    var t0 = UI.askStarted || Date.now(), stages = [[0, ''], [600, 'Reading your ledger'], [6000, 'Working out the numbers'], [14000, 'Writing the answer'], [30000, 'Still writing']];
    var tick = function () {
      var el = document.querySelector('.typing-label'); if (!el) { clearInterval(askAfter.tk); return; }
      var age = Date.now() - t0, s = ''; stages.forEach(function (x) { if (age >= x[0]) s = x[1]; });
      // past 20 s the wait is counted, so a long answer never looks like a hang
      el.textContent = s + (age >= 20000 ? ' · ' + Math.round(age / 1000) + ' s' : '');
    };
    askAfter.tk = setInterval(tick, 1000); tick();
  }
  hydrateMath();
}
// the tallest the visual viewport has been with the Ask tab open: the keyboard is open when it is well short of it
var ASK_VV = { full: 0 };
window.addEventListener('orientationchange', function () { ASK_VV.full = 0; });
function askScroll() { requestAnimationFrame(function () { var sc = document.querySelector('.ask-scroll'); if (sc) sc.scrollTop = sc.scrollHeight; }); }
// Rename in place: the chat's row becomes a text box; Enter or leaving it keeps the name, Escape doesn't.
function askRename(id) {
  var c = chatById(id), btn = [].filter.call(document.querySelectorAll('.ask-open'), function (b) { return b.dataset.chat === id; })[0];
  if (!c || !btn) return;
  var inp = document.createElement('input'), done = false;
  inp.className = 'ask-ren'; inp.value = c.title || ''; inp.maxLength = 80; inp.setAttribute('aria-label', 'Chat name');
  btn.closest('.ask-row').classList.add('editing'); btn.replaceWith(inp); inp.focus(); inp.select();
  function commit(save) {
    if (done) return; done = true;
    var v = inp.value.trim(); if (save && v && v !== c.title) { c.title = v; mark('chats'); }
    if (askPatch.last) askPatch.last.side = null; inp.blur(); render();
  }
  inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); commit(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); commit(false); } });
  inp.addEventListener('blur', function () { commit(true); });
}
// Copy an answer as plain text (no markdown stars), with a moment of "Copied" on the button
function askCopy(text, btn) {
  var txt = String(text || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,6}\s+/gm, '');
  var ok = function () { btn.innerHTML = ASKI.check + '<span>Copied</span>'; clearTimeout(btn.tm); btn.tm = setTimeout(function () { btn.innerHTML = ASKI.copy + '<span>Copy</span>'; }, 1500); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, function () { toast('Couldn’t copy that'); });
  else toast('Couldn’t copy that');
}
function askSend(text) {
  var q = String(text || '').trim(); if (!q) return;
  // one question at a time: the answer on its way belongs to another chat
  if (UI.askBusy) { var bc = chatById(UI.askBusy); toast('One question at a time: still answering ' + (bc ? '\u201c' + (bc.title || 'a chat') + '\u201d' : 'the last one')); return; }
  if (!aiReady()) { toast('Turn on the AI assistant first'); return; }
  var now = new Date().toISOString(), c = UI.chatId && chatById(UI.chatId);
  if (!c) { c = { id: uid(), title: q.length > 52 ? q.slice(0, 51) + '…' : q, t: now, msgs: [] }; S.chats.push(c); UI.chatId = c.id; }
  var hist = (c.msgs || []).filter(function (m) { return m.role === 'user' || m.role === 'assistant'; }).slice(-10).map(function (m) { return { role: m.role, content: m.content + chgRecap(m) }; });
  c.msgs.push({ role: 'user', content: q, at: now }); c.u = now;
  UI.askDraft = ''; UI.askBusy = c.id; UI.askStarted = Date.now();
  // the message box stays (askPatch), so it is emptied here
  var box = $('#askq'); if (box) { box.value = ''; askFit(box); }
  // each request carries a number; askStop() bumps it, so a stopped request's answer is ignored
  var req = UI.askReq = (UI.askReq || 0) + 1, ac = window.AbortController ? new AbortController() : null;
  UI.askAbort = ac;
  // keep the history bounded: 50 conversations, 60 messages each (this chat's own once its
  // answer is in, so a question that is stopped costs it nothing)
  S.chats = chatList().slice(0, 50); S.chats.forEach(function (x) { if (x !== c && x.msgs && x.msgs.length > 60) x.msgs = x.msgs.slice(-60); });
  mark('chats'); render(); askScroll(); if (box && !isTouch()) box.focus();
  // aiContext() runs inside the chain, so if it throws the error lands in the chat and Ask isn't left busy
  Promise.resolve().then(function () { return aiCall({ action: 'ask', question: q, context: aiContext(), history: hist }, ac && ac.signal); }).then(function (r) {
    if (UI.askReq !== req) return;
    var am = { role: 'assistant', content: r.answer || '(no answer)', at: new Date().toISOString() }, ch = chgTake(r.changes);
    if (ch.length) am.changes = ch;
    // the lookups and sums the function made for this answer, shown under it (askSteps)
    if (Array.isArray(r.steps) && r.steps.length) am.steps = r.steps.slice(0, 12).map(function (x) { return String(x).slice(0, 160); });
    c.msgs.push(am);
    if (r.model) S.meta.ai.model = r.model;
  }, function (e) {
    if (UI.askReq !== req) return;
    c.msgs.push({ role: 'error', content: String(e.message || e), at: new Date().toISOString() });
  }).then(function () {
    if (UI.askReq !== req) return;
    UI.askBusy = null; UI.askAbort = null; c.u = new Date().toISOString();
    if (c.msgs.length > 60) c.msgs = c.msgs.slice(-60);
    mark('chats');
    if (UI.tab === 'ask') { render(); if (UI.chatId === c.id) askScroll(); }
  });
}
// Proposed changes from an answer. Each keeps what the entry looked like when it was proposed
// (was), so Apply refuses if the entry has been edited or deleted since. st: new, done, skip, gone.
function chgSig(t) { return { d: t.d, t: t.t, amt: t.amt, cat: t.cat || '', note: t.note || '' }; }
function chgTake(list) {
  return (Array.isArray(list) ? list : []).slice(0, 20).map(function (x) {
    var c = { op: x.op, st: 'new' };
    ['id', 'd', 't', 'amt', 'cat', 'note', 'acct', 'count_side', 'why'].forEach(function (k) { if (x[k] != null) c[k] = x[k]; });
    if (c.count_side !== 'before' && c.count_side !== 'after') delete c.count_side;
    if (c.op === 'add') { if (!c.d) c.d = today(); if (!c.t) c.t = (catObj(c.cat) || {}).type || 'exp'; }
    else { var t = findTx(c.id); if (t) c.was = chgSig(t); else c.st = 'gone'; }
    return c;
  }).filter(function (c) { return c.op === 'add' || c.op === 'edit' || c.op === 'delete'; });
}
function chgName(w) { return w.note || plain(w.cat) || 'entry'; }
function chgText(c) {
  if (c.op === 'add') return 'Add ' + (c.t === 'inc' ? 'income ' : '') + '<b>' + money(c.amt) + '</b> ' + esc(c.note || '') + ' · ' + esc(plain(c.cat)) + ' · ' + sugDay(c.d) + (c.acct ? ' · ' + esc(c.acct) : '') + (c.count_side ? ' · ' + c.count_side + ' that day\u2019s balance count' : '');
  var w = c.was || {}, what = '<b>' + esc(chgName(w)) + '</b>' + (w.d ? ' on ' + sugDay(w.d) : '');
  if (c.op === 'delete') return 'Delete ' + what + (w.amt ? ', ' + money(w.amt) : '');
  var d = [];
  if (c.amt != null && c.amt !== w.amt) d.push(money(w.amt) + ' → <b>' + money(c.amt) + '</b>');
  if (c.cat != null && c.cat !== w.cat) d.push(esc(plain(w.cat) || 'no category') + ' → <b>' + esc(plain(c.cat)) + '</b>');
  if (c.t != null && c.t !== w.t) d.push(c.t === 'inc' ? 'spending → <b>income</b>' : 'income → <b>spending</b>');
  if (c.d != null && c.d !== w.d) d.push('date → <b>' + sugDay(c.d) + '</b>');
  if (c.note != null && c.note !== w.note) d.push('note → <b>' + esc(c.note || 'none') + '</b>');
  if (c.acct != null) d.push('paid with → <b>' + esc(c.acct) + '</b>');
  if (c.count_side) d.push('logged <b>' + c.count_side + '</b> that day\u2019s balance count');
  return 'Change ' + what + ': ' + (d.join(', ') || 'no difference');
}
// What the answer was worked out from: each lookup and sum the function made, folded away under
// the reply. Every figure in the answer came from one of these, never from the model's own adding.
function askSteps(m, key) {
  if (!m.steps || !m.steps.length) return '';
  var n = m.steps.length, open = key && UI.askOpen && UI.askOpen[key];
  return '<details class="ask-steps"' + (key ? ' data-askstep="' + esc(key) + '"' : '') + (open ? ' open' : '') + '><summary>Worked out from ' + n + ' lookup' + (n === 1 ? '' : 's') + '</summary><ul>' + m.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></details>';
}
// A delete is never one more Apply: it gets its own rose Delete button, and "Apply all" leaves
// deletes out, so removing a real entry is always a deliberate tap on its own.
function chgCard(m, i) {
  if (!m.changes || !m.changes.length) return '';
  var open = m.changes.filter(function (c) { return c.st === 'new'; }), dels = open.filter(function (c) { return c.op === 'delete'; }).length, keep = open.length - dels;
  var all = keep > 1 ? '<button class="chip sm" data-chgall="' + i + '">Apply ' + (dels ? keep + ' (not the delete' + (dels > 1 ? 's' : '') + ')' : 'all ' + keep) + '</button>' : '';
  return '<div class="ask-chg" role="group" aria-label="Proposed changes"><div class="ask-chg-hd"><b>' + (m.changes.length === 1 ? 'Proposed change' : m.changes.length + ' proposed changes') + '</b>' + all + '</div>' +
    m.changes.map(function (c, k) {
      var st = c.st === 'done' ? '<span class="chg-st ok">' + (c.op === 'delete' ? 'Deleted' : 'Applied') + '</span>' : c.st === 'skip' ? '<span class="chg-st">Skipped</span>'
        : c.st === 'gone' ? '<span class="chg-st">Not applied: that entry was changed or deleted since</span>'
        : (c.op === 'delete' ? '<button class="chip del" data-chg="' + i + ':' + k + '">Delete</button>' : '<button class="chip on" data-chg="' + i + ':' + k + '">Apply</button>') +
          '<button class="chip" data-chgskip="' + i + ':' + k + '">Skip</button>';
      return '<div class="chg' + (c.st !== 'new' ? ' settled' : '') + '"><p>' + chgText(c) + (c.why ? '<span class="chg-why">' + esc(c.why) + '</span>' : '') + '</p><div class="chg-act">' + st + '</div></div>';
    }).join('') + '</div>';
}
// One change, through the same path the Suggestions sheet uses. False when it no longer fits.
function chgApply(c) {
  if (c.op === 'add') {
    var cat = catObj(c.cat); if (!cat || !Money.changeOk(c, null, S.meta.cats)) return false;
    var t = { id: uid(), d: c.d || today(), t: c.t || cat.type || 'exp', amt: r2(c.amt), cat: c.cat, sub: '', note: c.note || '', tags: [], src: 'app' };
    t.acct = c.acct && wallets().indexOf(c.acct) > -1 ? c.acct : defWallet();
    stampSide(t, c.count_side);
    ruleTags(t).forEach(function (g) { if (t.tags.indexOf(g) < 0) t.tags.push(g); });
    var m = monthOf(t.d); (S.tx[m] = S.tx[m] || []).push(t); markMonth(m);
    c.tid = t.id; return true;
  }
  var x = findTx(c.id), w = c.was;
  if (!x || !w || JSON.stringify(chgSig(x)) !== JSON.stringify(w)) return false;
  if (!Money.changeOk(c, x, S.meta.cats)) return false; // checked again: a stored chat is replayed as it was saved
  if (c.op === 'delete') { applyDoubt({ t: x, fix: { remove: true } }); return true; }
  if (c.cat != null && !catObj(c.cat)) return false;
  applyDoubt({ t: x, fix: { apply: function (y) {
    ['d', 't', 'amt', 'cat', 'note'].forEach(function (k) { if (c[k] != null) y[k] = c[k]; });
    if (c.acct != null && y.pm !== 'later' && wallets().indexOf(c.acct) > -1) y.acct = c.acct;
    stampSide(y, c.count_side);
  } } });
  syncInstFee(x);
  return true;
}
function chgRun(mi, ks) {
  var cur = UI.chatId && chatById(UI.chatId), m = cur && cur.msgs[mi]; if (!m || !m.changes) return;
  var ok = 0, bad = 0;
  ks.forEach(function (k) { var c = m.changes[k]; if (!c || c.st !== 'new') return; if (chgApply(c)) { c.st = 'done'; c.ap = 1; ok++; } else { c.st = 'gone'; bad++; } });
  mark('chats'); render();
  var deleted = ks.filter(function (k) { var c = m.changes[k]; return c && c.op === 'delete' && c.ap && c.st === 'done'; }).length;
  // a longer undo window than the usual toast: this changed the ledger from a chat
  if (ok) toastUndo(ok === 1 ? (deleted ? 'Deleted the entry' : 'Applied the change') : 'Applied ' + ok + ' changes' + (deleted ? ' (' + deleted + ' deleted)' : ''), 8000);
  else if (bad) toast('That entry was changed or deleted since, so nothing was applied');
}
// What happened to an answer's proposals, for the model to see on the next question.
function chgRecap(m) {
  if (!m.changes || !m.changes.length) return '';
  var n = { done: 0, skip: 0, gone: 0, new: 0 }; m.changes.forEach(function (c) { n[c.st] = (n[c.st] || 0) + 1; });
  return '\n\n[Proposed changes: ' + n.done + ' applied by the owner, ' + n.skip + ' skipped, ' + n.gone + ' could not be applied, ' + n.new + ' not decided yet]';
}

// ---------- app lock: a PIN (and Face ID / fingerprint where the device has it), per device ----------
// A privacy screen for whoever picks up the phone or laptop. It is set on each device and never
// synced; your data itself is protected by your sign-in. The PIN is stored only as a salted hash.
var LOCK_KEY = 'ledger-lock';
var LOCK = (function () { try { return JSON.parse(LS.getItem(LOCK_KEY) || 'null') || {}; } catch (e) { return {}; } })();
function lockOn() { return !!(LOCK.on && LOCK.hash); }
function saveLock() { try { LS.setItem(LOCK_KEY, JSON.stringify(LOCK)); } catch (e) { } }
function b64(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))); }
function unb64(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
function pinHash(pin, salt) {
  var enc = new TextEncoder();
  return crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']).then(function (k) {
    return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(salt), iterations: 150000, hash: 'SHA-256' }, k, 256);
  }).then(b64);
}
function bioAvailable() {
  return window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
    ? PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(function () { return false; }) : Promise.resolve(false);
}
function bioRegister() {
  return navigator.credentials.create({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: '20bucks' },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: '20bucks', displayName: '20bucks' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000
  } }).then(function (c) { return b64(c.rawId); });
}
function bioUnlock() {
  return navigator.credentials.get({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: unb64(LOCK.bio) }], userVerification: 'required', timeout: 60000
  } });
}
var lockEntry = '', lockFails = 0, lockWaitUntil = 0;
function renderLock(msg) {
  var n = LOCK.len || 4;
  $('#app').innerHTML = '<div class="lock" role="dialog" aria-label="App locked"><div class="lock-in">' +
    '<div class="lock-mark" aria-hidden="true">' + LOCK_ICON + '</div><h1>20bucks</h1>' +
    '<p id="lockmsg" class="' + (msg && msg.bad ? 'bad' : '') + '" aria-live="polite">' + esc(msg ? msg.text : 'Enter your PIN') + '</p>' +
    '<div class="pins" aria-hidden="true">' + Array.from({ length: n }, function (x, i) { return '<i class="' + (i < lockEntry.length ? 'on' : '') + '"></i>'; }).join('') + '</div>' +
    '<div class="pad">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', LOCK.bio ? 'bio' : '', '0', 'del'].map(function (k) {
      if (!k) return '<span></span>';
      if (k === 'bio') return '<button data-lk="bio" aria-label="Unlock with Face ID or fingerprint">' + BIO_ICON + '</button>';
      if (k === 'del') return '<button data-lk="del" aria-label="Delete">\u232b</button>';
      return '<button data-lk="' + k + '">' + k + '</button>';
    }).join('') + '</div>' +
    '<button class="linkbtn lock-forgot" data-lk="forgot">Forgot your PIN?</button></div></div>';
}
function lockPress(k) {
  if (Date.now() < lockWaitUntil) { renderLock({ text: 'Too many tries. Wait ' + Math.ceil((lockWaitUntil - Date.now()) / 1000) + ' seconds.', bad: true }); return; }
  if (k === 'bio') { bioUnlock().then(unlockNow, function () { renderLock({ text: 'Use your PIN instead' }); }); return; }
  if (k === 'forgot') {
    if (store.mode === 'cloud' || store.mode === 'cloud-offline') {
      if (confirm('Sign out to remove the lock? Your data is safe in your account; sign back in to get it, then set a new PIN.')) {
        LOCK = {}; saveLock(); UI.locked = false;
        // same as signing out in Settings: undo history, sync bookkeeping and restore points hold this account's data
        try { [LS_KEY, 'ledger-dirty', BASE_KEY, HIST.KEY, RP_KEY].forEach(function (k) { LS.removeItem(k); }); } catch (e) { }
        store.sb.auth.signOut().then(function () { location.reload(); });
      }
    } else renderLock({ text: 'This device\u2019s data isn\u2019t synced, so the lock can\u2019t be reset without the PIN.', bad: true });
    return;
  }
  if (k === 'del') lockEntry = lockEntry.slice(0, -1);
  else if (lockEntry.length < (LOCK.len || 4)) lockEntry += k;
  renderLock();
  if (lockEntry.length === (LOCK.len || 4)) {
    var tried = lockEntry; lockEntry = '';
    pinHash(tried, LOCK.salt).then(function (h) {
      if (h === LOCK.hash) { lockFails = 0; unlockNow(); return; }
      lockFails++; if (lockFails >= 5) { lockWaitUntil = Date.now() + 30000; lockFails = 0; }
      renderLock({ text: lockWaitUntil > Date.now() ? 'Too many tries. Wait 30 seconds.' : 'Wrong PIN. Try again.', bad: true });
      var p = document.querySelector('.pins'); if (p) { p.classList.remove('shake'); void p.offsetWidth; p.classList.add('shake'); }
    });
  }
}
function unlockNow() { UI.locked = false; lockEntry = ''; render.html = null; render.key = null; render(); }
function lockNow() { if (!lockOn()) return; UI.locked = true; lockEntry = ''; if (dlg && dlg.open) closeSheet(); render(); }
function isLocked() { return lockOn() && UI.locked; } // the keypad only listens while the lock screen is up
document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-lk]'); if (b && isLocked()) { e.stopPropagation(); lockPress(b.dataset.lk); } }, true);
document.addEventListener('keydown', function (e) {
  if (!isLocked()) return;
  if (/^[0-9]$/.test(e.key)) { e.preventDefault(); lockPress(e.key); } else if (e.key === 'Backspace') { e.preventDefault(); lockPress('del'); }
}, true);
document.addEventListener('visibilitychange', function () {
  if (!lockOn()) return;
  if (document.visibilityState === 'hidden') { lockNow.away = Date.now(); if (!LOCK.after) lockNow(); }
  else if (lockNow.away && Date.now() - lockNow.away >= (LOCK.after || 0) * 60000) lockNow();
});
var LOCK_ICON = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>';
var BIO_ICON = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M9 9.5v1M15 9.5v1M12 9v4h-1M9.5 15.5c1.4 1.2 3.6 1.2 5 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// Settings: turn the lock on or off on this device
function lockSheet() {
  var on = lockOn();
  var body = '<p style="margin-top:0">Asks for a PIN when the app opens on <b>this device</b>. Each phone or laptop has its own setting.</p>' +
    '<div class="seg" id="lkon"><button data-v="1" aria-pressed="' + on + '">On</button><button data-v="0" aria-pressed="' + !on + '">Off</button></div><div id="lkbody"></div>';
  openSheet('App lock', body, function (el) {
    var step = on ? 'settings' : 'off', first = '';
    function draw() {
      var box = $('#lkbody', el), h = '';
      if (step === 'off') h = '<p class="note">The app opens straight away on this device.</p>';
      if (step === 'new' || step === 'confirm' || step === 'disable') {
        h = '<label class="f" for="lkpin">' + (step === 'new' ? 'Choose a PIN (4 to 6 digits)' : step === 'confirm' ? 'Enter it again' : 'Enter your PIN to turn the lock off') + '</label>' +
          '<input class="t lkpin" id="lkpin" type="password" inputmode="numeric" autocomplete="off" maxlength="6" pattern="[0-9]*">' +
          '<p class="fielderr" id="lkerr" hidden></p><div class="actions"><button class="btn" id="lkgo">' + (step === 'disable' ? 'Turn off' : step === 'new' ? 'Next' : 'Turn on') + '</button></div>';
      }
      if (step === 'settings') {
        h = '<label class="f">Lock again after the app has been in the background for</label><div class="seg" id="lkafter">' +
          [[0, 'Right away'], [1, '1 minute'], [5, '5 minutes']].map(function (x) { return '<button data-a="' + x[0] + '" aria-pressed="' + ((LOCK.after || 0) === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
          '<div id="lkbio"></div><div class="actions"><button class="btn ghost" id="lkchange">Change PIN</button><button class="btn" id="lklock">Lock now</button></div>';
      }
      box.innerHTML = h;
      var pin = $('#lkpin', el); if (pin) { setTimeout(function () { pin.focus(); }, 50); pin.addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#lkgo', el).click(); }); }
      if (step === 'settings') bioAvailable().then(function (ok) {
        var bb = $('#lkbio', el); if (!bb || !ok) return;
        bb.innerHTML = '<label class="f">Face ID, fingerprint or Windows Hello</label><div class="seg" id="lkbioseg"><button data-b="1" aria-pressed="' + !!LOCK.bio + '">Use it</button><button data-b="0" aria-pressed="' + !LOCK.bio + '">PIN only</button></div>';
      });
    }
    function err(t) { var e = $('#lkerr', el); e.textContent = t; e.hidden = false; }
    el.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('#lkon [data-v]'))) {
        var want = b.dataset.v === '1';
        if (want && !lockOn()) step = 'new'; else if (!want && lockOn()) step = 'disable'; else step = lockOn() ? 'settings' : 'off';
        el.querySelectorAll('#lkon button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); draw(); return;
      }
      if ((b = e.target.closest('#lkafter [data-a]'))) { LOCK.after = +b.dataset.a; saveLock(); draw(); return; }
      if ((b = e.target.closest('#lkbioseg [data-b]'))) {
        if (b.dataset.b === '1') bioRegister().then(function (id) { LOCK.bio = id; saveLock(); toast('Face ID or fingerprint is on'); draw(); }, function () { toast('Couldn\u2019t set it up on this device'); });
        else { delete LOCK.bio; saveLock(); draw(); }
        return;
      }
      if (e.target.closest('#lkchange')) { step = 'new'; draw(); return; }
      if (e.target.closest('#lklock')) { closeSheet(); lockNow(); return; }
      if (e.target.closest('#lkgo')) {
        var v = $('#lkpin', el).value.trim();
        if (step === 'new') { if (!/^[0-9]{4,6}$/.test(v)) return err('Use 4 to 6 digits.'); first = v; step = 'confirm'; draw(); return; }
        if (step === 'confirm') {
          if (v !== first) { step = 'new'; draw(); return err('The two PINs didn\u2019t match. Choose it again.'); }
          var salt = b64(crypto.getRandomValues(new Uint8Array(16)));
          pinHash(v, salt).then(function (h) { LOCK = Object.assign({ after: 1 }, LOCK, { on: true, salt: salt, hash: h, len: v.length }); saveLock(); step = 'settings'; toast('App lock is on'); draw(); render(); });
          return;
        }
        if (step === 'disable') {
          pinHash(v, LOCK.salt).then(function (h) {
            if (h !== LOCK.hash) return err('That isn\u2019t your PIN.');
            LOCK = {}; saveLock(); step = 'off'; toast('App lock is off'); draw(); render();
          });
        }
      }
    }, { signal: sheetScope.signal });
    draw();
  });
}
// Who the AI's answers come from, by the model that last answered; DeepSeek is the default
// before anything has answered (the ledger-ai function's default since 1.8.0).
function aiVendor(model) {
  if (model && /claude/i.test(model)) return 'Anthropic';
  if (model && /^(mistral|magistral|ministral|codestral|devstral|pixtral|open-mi)/i.test(model)) return 'Mistral AI';
  return 'DeepSeek, whose servers are in China,';
}
function aiSheet() {
  var ai = S.meta.ai || {}, on = aiOn(), cloud = store.mode === 'cloud';
  var who = ai.model ? esc(ai.model) : 'the AI';
  var body = '<p style="margin-top:0">Once a week, new entries are sent to ' + who + ' to spot likely mistakes; anything it finds waits in Suggestions for you to approve. You can also ask it about your spending in the Ask tab, or ask it to log or fix entries; it shows each change and only makes it when you tap Apply.</p>' +
    '<p>What it sees: the weekly review sends the new entries’ dates, amounts, categories and notes, with your usual amount and category for notes you’ve used before. A question in Ask sends a summary of every month and the entries it looks up to answer, and it can look up any of your history: every transaction with its notes, wallets and tags, who you split bills with, people balances, investment and poker entries, PayLater bills and balance counts. Your email isn’t sent. It goes to ' + aiVendor(ai.model) + ' through a Supabase function that holds the API key.</p>' +
    (store.mode === 'demo' ? '<p class="note">The AI assistant isn’t part of the demo: it needs an account.</p>' : !cloud ? (store.mode === 'cloud-offline' ? '<p class="neg">You\u2019re offline. Ask works again when you\u2019re back online.</p>' : '<p class="neg">This needs sync: sign in to your account first.</p>') : '') +
    '<div class="seg" id="aion"><button data-on="1" aria-pressed="' + on + '">On</button><button data-on="0" aria-pressed="' + !on + '">Off</button></div>' +
    (on ? '<div class="kv" style="margin-top:12px"><span>Last review</span><span>' + (ai.lastRun ? dayYear(ai.lastRun) : 'Not yet') + '</span>' +
      (ai.err ? '<span>Problem</span><span class="neg" style="white-space:normal">' + esc(ai.err) + '</span>' : '') + '</div>' +
      '<div class="actions"><button class="btn ghost" id="airun"' + (cloud ? '' : ' disabled') + '>Review new entries now</button></div>' +
      '<div class="actions"><button class="btn" id="aiopen">Open Ask</button></div>' : '');
  openSheet('AI assistant', body, function (el) {
    $('#aion', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-on]'); if (!b) return;
      S.meta.ai = Object.assign({}, S.meta.ai || {}, { on: b.dataset.on === '1' }); mark('meta'); aiSheet(); render();
    });
    var run = $('#airun', el); if (run) run.addEventListener('click', function () {
      run.disabled = true; run.textContent = 'Reviewing\u2026';
      aiReview().then(function (n) { aiSheet(); toast(n ? n + ' new suggestion' + (n > 1 ? 's' : '') + ', see Suggestions' : 'Nothing new looks wrong'); }, function (e) { aiSheet(); toast(String(e.message || e)); });
    });
    var op = $('#aiopen', el); if (op) op.addEventListener('click', function () { closeSheet(); goTab('ask'); render(); window.scrollTo(0, 0); });
  });
}
// ---------- rendering ----------
var ICON = {
  ask: '<span class="ms" aria-hidden="true"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi"><path d="M112 32c6 44 26 64 70 70-44 6-64 26-70 70-6-44-26-64-70-70 44-6 64-26 70-70Z" fill="none" stroke="currentColor" stroke-width="16" stroke-linejoin="round"/><path d="M196 148c3 20 12 29 32 32-20 3-29 12-32 32-3-20-12-29-32-32 20-3 29-12 32-32Z"/></svg></span>',
  home: '<span class="ms" aria-hidden="true"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi pi-line"><path d="M128,24a8,8,0,0,0-8,8V88a8,8,0,0,0,8,8,32,32,0,1,1-27.72,16,8,8,0,0,0-2.93-10.93l-48.5-28A8,8,0,0,0,37.92,76,104,104,0,1,0,128,24ZM48.09,91.1,83,111.26A48.09,48.09,0,0,0,80,128c0,1.53.08,3,.22,4.52L41.28,143A88.16,88.16,0,0,1,48.09,91.1Zm-2.67,67.31,39-10.44A48.1,48.1,0,0,0,120,175.32v40.31A88.2,88.2,0,0,1,45.42,158.41ZM136,215.63V175.32a48,48,0,0,0,0-94.65V40.36a88,88,0,0,1,0,175.27Z"/></svg><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi pi-fill"><path d="M120,161.94v65.34a4,4,0,0,1-4.46,4,104.28,104.28,0,0,1-84-64.5,4,4,0,0,1,2.69-5.34L97.32,144.5a4,4,0,0,1,4.35,1.66,32.25,32.25,0,0,0,15.59,12A4,4,0,0,1,120,161.94ZM128.06,24A8,8,0,0,0,120,32V88a7.94,7.94,0,0,0,7.87,8,32,32,0,0,1,10.86,62.15,4,4,0,0,0-2.73,3.79v65.34a4,4,0,0,0,4.45,4A104,104,0,0,0,128.06,24Zm-32,101.49a32,32,0,0,1,4.15-13.42l0-.07a8,8,0,0,0-.57-8.87A8.36,8.36,0,0,0,97.18,101L48.85,73.06A8,8,0,0,0,37.92,76,104.12,104.12,0,0,0,25,142.68,4,4,0,0,0,30,146L93.22,129A3.94,3.94,0,0,0,96.1,125.49Z"/></svg></span>', list: '<span class="ms" aria-hidden="true"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi pi-line"><path d="M72,104a8,8,0,0,1,8-8h96a8,8,0,0,1,0,16H80A8,8,0,0,1,72,104Zm8,40h96a8,8,0,0,0,0-16H80a8,8,0,0,0,0,16ZM232,56V208a8,8,0,0,1-11.58,7.15L192,200.94l-28.42,14.21a8,8,0,0,1-7.16,0L128,200.94,99.58,215.15a8,8,0,0,1-7.16,0L64,200.94,35.58,215.15A8,8,0,0,1,24,208V56A16,16,0,0,1,40,40H216A16,16,0,0,1,232,56Zm-16,0H40V195.06l20.42-10.22a8,8,0,0,1,7.16,0L96,199.06l28.42-14.22a8,8,0,0,1,7.16,0L160,199.06l28.42-14.22a8,8,0,0,1,7.16,0L216,195.06Z"/></svg><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi pi-fill"><path d="M216,40H40A16,16,0,0,0,24,56V208a8,8,0,0,0,11.58,7.15L64,200.94l28.42,14.21a8,8,0,0,0,7.16,0L128,200.94l28.42,14.21a8,8,0,0,0,7.16,0L192,200.94l28.42,14.21A8,8,0,0,0,232,208V56A16,16,0,0,0,216,40ZM176,144H80a8,8,0,0,1,0-16h96a8,8,0,0,1,0,16Zm0-32H80a8,8,0,0,1,0-16h96a8,8,0,0,1,0,16Z"/></svg></span>',
  pnl: '<span class="ms" aria-hidden="true"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi pi-line"><path d="M240,56v64a8,8,0,0,1-16,0V75.31l-82.34,82.35a8,8,0,0,1-11.32,0L96,123.31,29.66,189.66a8,8,0,0,1-11.32-11.32l72-72a8,8,0,0,1,11.32,0L136,140.69,212.69,64H168a8,8,0,0,1,0-16h64A8,8,0,0,1,240,56Z"/></svg><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi pi-fill"><path d="M240,56v64a8,8,0,0,1-13.66,5.66L200,99.31l-58.34,58.35a8,8,0,0,1-11.32,0L96,123.31,29.66,189.66a8,8,0,0,1-11.32-11.32l72-72a8,8,0,0,1,11.32,0L136,140.69,188.69,88,162.34,61.66A8,8,0,0,1,168,48h64A8,8,0,0,1,240,56Z"/></svg></span>', ins: '<span class="ms" aria-hidden="true"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi pi-line"><path d="M232,208a8,8,0,0,1-8,8H32a8,8,0,0,1-8-8V48a8,8,0,0,1,16,0V156.69l50.34-50.35a8,8,0,0,1,11.32,0L128,132.69,180.69,80H160a8,8,0,0,1,0-16h40a8,8,0,0,1,8,8v40a8,8,0,0,1-16,0V91.31l-58.34,58.35a8,8,0,0,1-11.32,0L96,123.31l-56,56V200H224A8,8,0,0,1,232,208Z"/></svg><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi pi-fill"><path d="M216,40H40A16,16,0,0,0,24,56V200a16,16,0,0,0,16,16H216a16,16,0,0,0,16-16V56A16,16,0,0,0,216,40ZM200,192H56a8,8,0,0,1-8-8V72a8,8,0,0,1,16,0v76.69l34.34-34.35a8,8,0,0,1,11.32,0L128,132.69,172.69,88H144a8,8,0,0,1,0-16h48a8,8,0,0,1,8,8v48a8,8,0,0,1-16,0V99.31l-50.34,50.35a8,8,0,0,1-11.32,0L104,131.31l-40,40V176H200a8,8,0,0,1,0,16Z"/></svg></span>',
  more: '<span class="ms" aria-hidden="true"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi pi-line"><path d="M140,128a12,12,0,1,1-12-12A12,12,0,0,1,140,128Zm56-12a12,12,0,1,0,12,12A12,12,0,0,0,196,116ZM60,116a12,12,0,1,0,12,12A12,12,0,0,0,60,116Z"/></svg></span>',
  history: '<span class="ms" aria-hidden="true"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi pi-line"><path d="M136,80v43.47l36.12,21.67a8,8,0,0,1-8.24,13.72l-40-24A8,8,0,0,1,120,128V80a8,8,0,0,1,16,0Zm-8-48A95.44,95.44,0,0,0,60.08,60.15C52.81,67.51,46.35,74.59,40,82V64a8,8,0,0,0-16,0v40a8,8,0,0,0,8,8H72a8,8,0,0,0,0-16H49c7.15-8.42,14.27-16.35,22.39-24.57a80,80,0,1,1,1.66,114.75,8,8,0,1,0-11,11.64A96,96,0,1,0,128,32Z"/></svg></span>'
};

var GICON = {
  book: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v16" /> <path d="M20.001 19A2 2 0 0022 17V5a2 2 0 00-1.999-2L16 3.002A5 5 0 0012 5a5 5 0 00-4-2H4a2 2 0 00-2 2v12a2 2 0 001.999 2H8a5 5 0 014 2 5 5 0 014-2z" /></svg></span>',
  sparkles: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" /> <path d="M20 2v4" /> <path d="M22 4h-4" /> <circle cx="4" cy="20" r="2" /></svg></span>',
  plus: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14" /> <path d="M12 5v14" /></svg></span>',
  wallet: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" /> <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" /></svg></span>',
  tags: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13.172 2a2 2 0 0 1 1.414.586l6.71 6.71a2.4 2.4 0 0 1 0 3.408l-4.592 4.592a2.4 2.4 0 0 1-3.408 0l-6.71-6.71A2 2 0 0 1 6 9.172V3a1 1 0 0 1 1-1z" /> <path d="M2 7v6.172a2 2 0 0 0 .586 1.414l6.71 6.71a2.4 2.4 0 0 0 3.191.193" /> <circle cx="10.5" cy="6.5" r=".5" fill="currentColor" /></svg></span>',
  piggy: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 17h3v2a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1v-3a3.16 3.16 0 0 0 2-2h1a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1h-1a5 5 0 0 0-2-4V3a4 4 0 0 0-3.2 1.6l-.3.4H11a6 6 0 0 0-6 6v1a5 5 0 0 0 2 4v3a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1z" /> <path d="M16 10h.01" /> <path d="M2 8v1a2 2 0 0 0 2 2h1" /></svg></span>',
  repeat: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4" /> <path d="M3 11v-1a4 4 0 0 1 4-4h14" /> <path d="m7 22-4-4 4-4" /> <path d="M21 13v1a4 4 0 0 1-4 4H3" /></svg></span>',
  landmark: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 18v-7" /> <path d="M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949z" /> <path d="M14 18v-7" /> <path d="M18 18v-7" /> <path d="M3 22h18" /> <path d="M6 18v-7" /></svg></span>',
  scale: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18" /> <path d="m19 8 3 8a5 5 0 0 1-6 0zV7" /> <path d="M3 7h1a17 17 0 0 0 8-2 17 17 0 0 0 8 2h1" /> <path d="m5 8 3 8a5 5 0 0 1-6 0zV7" /> <path d="M7 21h10" /></svg></span>',
  clip: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="8" height="4" x="8" y="2" rx="1" ry="1" /> <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /> <path d="m9 14 2 2 4-4" /></svg></span>',
  fileup: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" /> <path d="M14 2v5a1 1 0 0 0 1 1h5" /> <path d="M12 12v6" /> <path d="m15 15-3-3-3 3" /></svg></span>',
  upload: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12" /> <path d="m17 8-5-5-5 5" /> <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /></svg></span>',
  table: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18" /> <rect width="18" height="18" x="3" y="3" rx="2" /> <path d="M3 9h18" /> <path d="M3 15h18" /></svg></span>',
  chart: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 7h6v6" /> <path d="m22 7-8.5 8.5-5-5L2 17" /></svg></span>',
  bulb: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" /> <path d="M9 18h6" /> <path d="M10 22h4" /></svg></span>',
  ask: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719" /></svg></span>',
  chat: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg></span>',
  lock: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2" /> <path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg></span>',
  download: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3" /> <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /> <path d="m7 10 5 5 5-5" /></svg></span>',
  rotate: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /> <path d="M3 3v5h5" /></svg></span>',
  shield: '<span class="gicon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" /></svg></span>'
};

function avatar(cat) { var m = String(cat || '').match(/^(\p{Extended_Pictographic}\uFE0F?)/u); return m ? m[1] : String(cat || '?').charAt(0).toUpperCase(); }
function nav() {
  function b(id, label, ic) { return '<button data-tab="' + id + '"' + (UI.tab === id ? ' aria-current="page"' : '') + '>' + ICON[ic] + label + '</button>'; }
  return '<nav class="tabs" data-glass><div class="in">' + b('home', 'Month', 'home') + b('activity', 'Activity', 'list') +
    '<button class="add" data-act="add-tx" aria-label="Add transaction"><span class="ms" aria-hidden="true"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi pi-line"><path d="M224,128a8,8,0,0,1-8,8H136v80a8,8,0,0,1-16,0V136H40a8,8,0,0,1,0-16h80V40a8,8,0,0,1,16,0v80h80A8,8,0,0,1,224,128Z"/></svg></span></button>' + b('insights', 'Insights', 'ins') + b('ask', 'Ask', 'ask') + b('pnl', 'Accounts', 'pnl') + '</div></nav>';
}
function hdRight() {
  return '<div class="hr"><button class="sync" id="sync" data-act="sync"></button>' + (HIST.list.length ? '<button class="icon sm" data-act="history" aria-label="Change history">' + ICON.history + '</button>' : '') + (UI.tab === 'more' ? '' : '<button class="icon" data-tab="more" aria-label="Settings" title="Settings">' + ICON.more + '</button>') + '</div>';
}
function monthSwitch() {
  return '<div class="monthsw"><button data-act="prev" aria-label="Previous month">‹</button><span>' + monthLabel(UI.month) +
    '</span><button data-act="next" aria-label="Next month">›</button></div>';
}
var SEGS = ['var(--seg1)', 'var(--seg2)', 'var(--seg3)', 'var(--seg4)', 'var(--seg5)'];

// Where this month is heading, from the pace so far. Only meaningful mid-month.
function paceLine(m, st, avg) {
  if (m !== monthOf(today())) return '';
  var day = +today().slice(8, 10), dim = new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
  if (day < 5 || day >= dim) return '';
  var mp = Money.monthPace(S.tx, m, S.meta.cats, personTag(), day, dim, st.net), proj = mp.proj, usual = mp.usual; // after paybacks
  var pct = Math.min(100, day / dim * 100);
  return '<div class="pace"><div class="pbar"><i style="width:' + pct + '%"></i></div><span>Day ' + day + ' of ' + dim + '. On pace for <b>' + money(proj, 0) + '</b>' +
    (usual > 0 ? ', against your usual ' + money(usual, 0) : '') + '</span></div>';
}
function frequentNotes() {
  var since = addDays(today(), -60), g = bag();
  allTx().forEach(function (t) {
    if (t.t !== 'exp' || !t.note || t.d < since || t.split || t.propOf) return;
    var k = t.note.trim().toLowerCase(), o = g[k] || (g[k] = { n: 0, t: t });
    o.n++; if (t.d > o.t.d) o.t = t;
  });
  return Object.keys(g).map(function (k) { return g[k]; }).filter(function (o) { return o.n > 1; })
    .sort(function (a, b) { return b.n - a.n; }).slice(0, 6);
}
function heroToggle() {
  var mode = UI.homeMode || 'spend';
  return '<div class="hero-tog" role="tablist">' + [['spend', 'Spent'], ['earn', 'Earned']].map(function (x) {
    return '<button role="tab" data-hm="' + x[0] + '" aria-selected="' + (mode === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>';
}
function incomeBy(m) { return Money.incomeBy(S.tx[m] || [], S.meta.cats); }
function earnHero(m, quick) {
  var cur = incomeBy(m), prev = [1, 2, 3].map(function (k) { return incomeBy(addMonth(m, -k)); }).filter(function (x) { return x.total > 0; });
  // compare work income only: gifts and bonuses are one-offs and would distort "usual"
  var usual = prev.length ? r2(sum(prev, function (x) { return x.work; }) / prev.length) : null;
  var avgBy = bag(); prev.forEach(function (x) { Object.keys(x.by).forEach(function (c) { avgBy[c] = (avgBy[c] || 0) + x.by[c] / prev.length; }); });
  var cats = Object.keys(cur.by).sort(function (a, b) { return cur.by[b] - cur.by[a]; });
  var h = '<div class="hero earn">' + heroToggle() + '<div class="lbl">Earned in ' + monthLabel(m, true) + '</div>' +
    heroBig(cur.total) +
    '<div class="sub">' + money(cur.work, 0) + ' from work, ' + money(cur.other, 0) + ' gifts and bonuses</div>';
  if (usual != null) {
    var pct = usual > 0 ? Math.min(100, cur.work / usual * 100) : 0;
    h += '<div class="pace"><div class="pbar"><i style="width:' + pct + '%"></i></div><span>Work income ' + (cur.work >= usual ? '<b>' + money(cur.work - usual, 0) + ' above</b> your usual ' + money(usual, 0) : money(usual - cur.work, 0) + ' below your usual <b>' + money(usual, 0) + '</b>') + '</span></div>';
  }
  if (cats.length) h += '<div class="tape" role="img" aria-label="Income by source">' + cats.map(function (c, k) { return '<i style="width:' + (cur.by[c] / cur.total * 100) + '%;background:' + SEGS[Math.min(k, 4)] + '"></i>'; }).join('') + '</div>';
  h += '</div>' + quick;
  if (cats.length) {
    h += '<div class="panel legend-wrap"><ul class="legend">' + cats.map(function (c, k) {
      var d = prev.length ? cur.by[c] - (avgBy[c] || 0) : null; if (d != null && Math.abs(d) < 0.5) d = null;
      var cls = d == null ? 'flat' : d > 5 ? 'down' : d < -5 ? 'up' : 'flat';
      return '<li class="catrow" data-catgo="' + esc(c) + '" role="button" tabindex="0"><span class="sw" style="--c:' + SEGS[Math.min(k, 4)] + '" aria-hidden="true">' + esc(avatar(c)) + '</span><span>' + esc(plain(c)) + '</span><span class="delta ' + cls + '">' + (d == null ? '' : (d > 0 ? '+' : '\u2212') + '$' + Math.abs(Math.round(d))) + '</span><span class="amt">' + money(cur.by[c], 0) + '</span></li>';
    }).join('') + '</ul></div>';
    if (prev.length) h += '<p class="note" style="margin:-4px 4px 14px">Tags compare with your average for the previous ' + (prev.length === 1 ? 'month' : prev.length + ' months') + '. Paybacks from friends are left out: they reduce spending instead.</p>';
  } else h += '<div class="panel"><div class="empty" style="padding:14px">No income logged in ' + monthLabel(m) + ' yet.</div></div>';
  return h;
}
// The one number that answers "how much do I have": your wallets minus what you owe,
// moved by everything logged since your last count and revalued at live rates. It is
// recomputed on every render, so it moves as you log. Until the first count there is
// no honest total, so the card asks for the count instead.
function haveCard() {
  var A = accountBalances();
  if (A.expected == null) {
    return '<section class="blk"><div class="panel" style="padding:14px 16px">' +
      '<p style="margin:0 0 6px"><b>How much do I have?</b></p>' +
      '<p class="note" style="margin:0 0 12px">Count your balances once — banks, cash, wallets, and what you owe on PayLater. This then shows your total, live as you log.</p>' +
      '<button class="btn sm" data-act="check">Count my balances</button></div></section>';
  }
  var owed = r2(sum(A.liabs, function (l) { return l.now; }));
  var sub = 'Across ' + A.accs.length + ' wallet' + (A.accs.length === 1 ? '' : 's') +
    (owed > 0.005 ? ', minus ' + money(owed) + ' owed on PayLater' : '');
  if (hasForeign() && RATES.at) sub += ' · US$ & crypto at live rates (' + agoLabel(Math.min(Date.parse(RATES.usdAt || RATES.at), Date.parse(RATES.coinsAt || RATES.at))) + ')';
  return '<section class="blk"><div class="panel"><button class="row" data-tab="pnl" data-acct="bal">' +
    '<div class="l"><b>You have now</b><span>' + esc(sub) + '</span></div>' +
    '<div class="r have-r">' + money(A.expected, 0) + '</div>' +
    '</button></div></section>';
}
function renderHome() {
  var m = UI.month, st = monthStats(m), avg = priorAvg(m);
  var freq = m === monthOf(today()) ? frequentNotes() : [];
  var quick = '';
  if (freq.length) quick = '<section class="blk quick"><h2>Log again</h2><div class="chips">' + freq.map(function (o, i) {
    return '<button class="chip qa" data-quick="' + i + '"><span aria-hidden="true">' + esc(avatar(o.t.cat)) + '</span>' + esc(o.t.note.length > 22 ? o.t.note.slice(0, 21) + '\u2026' : o.t.note) + '<em>' + money(o.t.amt) + '</em></button>';
  }).join('') + '</div></section>';
  var cats = Object.keys(st.byCat).sort(function (a, b) { return st.byCat[b] - st.byCat[a]; });
  var h = '<header class="top">' + monthSwitch() + '' + hdRight() + '</header>' + '<h1 class="sr">Month</h1>';
  if (!allTx().length && !S.ledger.length) {
    return h + '<div class="empty"><p>Nothing logged yet. Add your first spend, or bring in what you already have.</p>' +
      '<div class="actions wrap-btns"><button class="btn sm" data-act="add-tx">Add your first spend</button><button class="btn sm ghost" data-act="stmt">Import a bank or Grab statement</button><button class="btn sm ghost" data-act="import">Import from Money Manager</button></div></div>';
  }
  if (store.mode === 'demo') h += '<div class="banner demo"><b>This is the demo, with made-up money</b><span>Change anything you like; it stays in this tab and is gone when you close it.</span><button class="chip sm" data-act="demo-exit">Sign in to start your own</button></div>';
  var dup = doubleCounts();
  if (dup.length) h += '<button class="banner" data-act="dupes"><b>' + dup.length + ' repayment' + (dup.length > 1 ? 's look' : ' looks') + ' recorded twice</b><span>Once as income and once against a balance. Tap to keep one.</span></button>';
  if (store.mode === 'error') h += '<button class="banner err" data-act="sync"><b>Your changes aren\u2019t syncing</b><span>They\u2019re safe on this device. Tap to see what\u2019s wrong and fix it.</span></button>';
  if (S.inbox.length) h += '<button class="banner" data-act="inbox"><b>' + S.inbox.length + ' statement rows to review</b><span>Tag shared rides and add them</span></button>';
  var sgN = allDoubts().length;
  if (sgN) h += '<button class="banner" data-act="suggest"><b>' + (sgN === 1 ? '1 entry looks' : sgN + ' entries look') + ' like a slip</b><span>Review the suggestions. Nothing changes until you approve.</span></button>';
  h += haveCard() + wrappedLink();
  if (UI.homeMode === 'earn') h += earnHero(m, quick);
  else {
  h += '<div class="hero">' + heroToggle() + '<div class="lbl">Spent in ' + monthLabel(m, true) + ', after paybacks</div>' +
    heroBig(st.net) +
    '<div class="sub">' + money(st.spend, 0) + ' out, ' + money(st.reimb, 0) + ' paid back by friends</div>' + paceLine(m, st, avg);
  if (cats.length) {
    // tape: person-tagged share drawn as its own hatched segment
    var tape = '', i = 0;
    var rest = {}; cats.forEach(function (c) { rest[c] = st.byCat[c]; });
    var PT = personTag();
    (S.tx[m] || []).forEach(function (t) { if (PT && t.t === 'exp' && (t.tags || []).indexOf(PT) > -1) rest[t.cat] -= ea(t); });
    if (st.person > 0) tape += '<i class="al" style="width:' + (st.person / st.spend * 100) + '%" title="' + esc(PT) + '"></i>';
    cats.forEach(function (c, k) { if (rest[c] > 0.005) tape += '<i style="width:' + (rest[c] / st.spend * 100) + '%;background:' + SEGS[Math.min(k, 4)] + '"></i>'; });
    h += '<div class="tape" role="img" aria-label="Spending by category">' + tape + '</div>';
    h += '</div>' + quick + '<div class="panel legend-wrap"><ul class="legend">';
    if (st.person > 0) h += '<li class="tagrow" data-lensgo="' + esc(PT) + '" role="button" tabindex="0"><span class="sw" style="background:var(--rose-soft);--c:var(--rose)"><span class="ms" style="font-size:20px;color:var(--rose)" aria-hidden="true"><svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" class="pi pi-fill"><path d="M240,102c0,70-103.79,126.66-108.21,129a8,8,0,0,1-7.58,0C119.79,228.66,16,172,16,102A62.07,62.07,0,0,1,78,40c20.65,0,38.73,8.88,50,23.89C139.27,48.88,157.35,40,178,40A62.07,62.07,0,0,1,240,102Z"/></svg></span></span><span>With ' + esc(PT) + ' <span class="note" style="display:inline;margin:0">all categories</span></span><span></span><span class="amt" style="color:var(--rose)">' + money(st.person, 0) + '</span></li>';
    (S.meta.tags || []).forEach(function (g) {
      var v = st.byTag[g] || 0; if (g === PT || v < 0.005) return;
      h += '<li class="tagrow" data-lensgo="' + esc(g) + '" role="button" tabindex="0"><span class="sw" style="background:var(--accent-soft);--c:var(--accent)"><span style="font-size:19px;color:var(--accent);display:inline-flex">' + TAG_ICON + '</span></span><span>' + esc(g) + ' <span class="note" style="display:inline;margin:0">all categories</span></span><span></span><span class="amt">' + money(v, 0) + '</span></li>';
    });
    var dayNow = +today().slice(8, 10), byNow = m === monthOf(today()) ? Math.min(1, dayNow / new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate()) : 1;
    // mid-month, compare with what the earlier months had spent by this same day, not a share of their whole month
    var avgNow = avg && byNow < 1 ? Money.priorAvg(S.tx, m, S.meta.cats, personTag(), dayNow) : avg;
    cats.slice(0, 7).forEach(function (c, k) {
      var d = avgNow ? st.byCat[c] - (avgNow[c] || 0) : null, cls = d == null ? 'flat' : d > 5 ? 'up' : d < -5 ? 'down' : 'flat';
      var dl = d == null || cls === 'flat' ? 'About usual' : money(Math.abs(Math.round(d)), 0) + (d > 0 ? ' more' : ' less') + ' than usual' + (byNow < 1 ? ' by now' : '');
      h += '<li class="catrow" data-catgo="' + esc(c) + '" role="button" tabindex="0"><span class="sw" style="--c:' + SEGS[Math.min(k, 4)] + '" aria-hidden="true">' + esc(avatar(c)) + '</span><span>' + esc(c.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '')) + '</span><span class="delta ' + cls + '">' +
        (d == null ? '' : '<span aria-hidden="true">' + (Math.round(d) === 0 ? '' : d > 0 ? '+' : '−') + '$' + Math.abs(Math.round(d)) + '</span><span class="sr">' + dl + '</span>') + '</span><span class="amt">' + money(st.byCat[c], 0) + '</span></li>';
    });
    if (cats.length > 7) h += '<li><span class="sw">+</span><span class="note" style="margin:0">' + (cats.length - 7) + ' more categories</span><span></span><span class="amt">' + money(sum(cats.slice(7), function (c) { return st.byCat[c]; }), 0) + '</span></li>';
    h += '</ul>';
    h += '</ul>';
    if (avg) h += '<p class="note" style="margin:8px 2px 2px">' + (byNow < 1
      ? 'Coloured tags compare with what you usually spend by day ' + dayNow + ', from the previous ' + (avg.__n === 1 ? 'month' : avg.__n + ' months') + '.'
      : 'Coloured tags compare with your average month over the previous ' + (avg.__n === 1 ? 'month' : avg.__n + ' months') + '.') + '</p>';
    h += '</div>';
  } else h += '</div>';
  }
  h += '<div class="strip"><div data-hm="earn" role="button" tabindex="0"><b>' + money(st.earned, 0) + '</b><span>Earned \u203a</span></div><div><b>' + money(st.other, 0) +
    '</b><span>Gifts &amp; bonuses</span></div><div><b class="' + tone(st.saved) + '">' + signed(st.saved, 0) + '</b><span>' + (st.saved >= 0 ? 'Kept' : 'Overspent') + ': earned and gifts, minus spending</span></div></div>';

  // budgets
  if (S.meta.budgets.length) {
    h += '<section class="blk"><h2>Budgets <button data-act="budgets">Edit</button></h2><div class="panel">';
    S.meta.budgets.forEach(function (b) {
      var spent = b.key.indexOf('tag:') === 0 ? tagSpend(m, b.key.slice(4)) : (st.byCat[b.key.slice(4)] || 0);
      var pct = b.amt ? spent / b.amt : 0;
      h += '<div class="row" style="display:block"><div style="display:flex;justify-content:space-between"><span>' + (b.key.indexOf('tag:') === 0 ? 'With ' : '') + esc(b.key.slice(4)) +
        '</span><span class="num">' + money(spent, 0) + ' <span class="note" style="display:inline">of ' + money(b.amt, 0) + '</span></span></div>' +
        '<div class="bar"><i class="' + (pct > 1 ? 'over' : '') + '" style="width:' + Math.min(100, pct * 100) + '%"></i></div></div>';
    });
    h += '</div></section>';
  } else {
    h += '<section class="blk"><h2>Budgets</h2><div class="panel"><div class="empty" style="padding:14px">Set monthly limits for the categories that move, like food or transport.<br><button class="btn sm" data-act="budgets">Set budgets</button></div></div></section>';
  }

  // trading this month + prop fees watch
  var MT = Money.monthTrading(S.ledger, S.meta, m);
  var propFees = MT.propFees, propPay = MT.propPay, poker = MT.poker, brIn = MT.brIn, brOut = MT.brOut, hasTrading = MT.has;
  var plTx = (S.tx[m] || []).filter(function (t) { return t.t === 'exp' && t.pm === 'later'; });
  var plOwed = laterOwed(), plNext = nextPayment(), plMonth = r2(sum(plTx, function (t) { return t.amt; }));
  var hasLater = plOwed > 0 || plMonth > 0;
  if (hasTrading || hasLater) {
    // one line each; the detail lives on Accounts
    // "poker" only for someone who keeps a poker venue
    var tName = hasPoker() ? 'Trading and poker' : 'Trading';
    h += '<section class="blk"><h2>' + (hasTrading && hasLater ? 'Trading and PayLater' : hasTrading ? tName : 'PayLater') + '</h2><div class="panel">';
    if (hasTrading) {
      var tradeNet = MT.net, allOut = st.net + propFees + Math.max(0, -poker) + brIn - brOut;
      var tbits = [];
      if (propFees || propPay) tbits.push('prop fees ' + money(propFees, 0) + ', payouts ' + money(propPay, 0));
      if (poker) tbits.push('poker ' + signed(poker, 0));
      if (brIn || brOut) tbits.push(money(brIn, 0) + ' moved to investments');
      tbits.push('all money out ' + money(allOut, 0));
      h += '<button class="row" data-tab="pnl" data-acct="inv"><div class="l"><b>' + tName + ' in ' + monthLabel(m, true) + '</b><span>' + tbits.join(', ') + '</span></div><div class="r ' + tone(tradeNet) + '">' + signed(tradeNet) + '</div></button>';
    }
    if (hasLater) {
      var lbits = [];
      if (plNext) lbits.push('next ' + money(plNext.amt) + ' on ' + dayLabel(plNext.d)); else if (plOwed > 0) lbits.push('no plan set yet');
      if (plMonth) lbits.push(money(plMonth) + ' charged in ' + monthLabel(m, true));
      h += '<button class="row" data-tab="pnl" data-acct="bills"><div class="l"><b>PayLater owed</b><span>' + lbits.join(', ') + '</span></div><div class="r">' + money(plOwed) + '</div></button>';
    }
    h += '</div></section>';
  }
  var lcx = lastCheck(), due = checkDue();
  if (due) {
    var late = due <= today(), dname = WEEKDAYS[new Date(due + 'T00:00:00').getDay()];
    h += '<button class="banner' + (late ? '' : ' quiet') + '" data-act="check"><b>' + (!lcx ? 'Count your balances to get started' : late ? (due === today() ? 'Balance check due today' : 'Balance check due since ' + dayLabel(due)) : 'Next balance check ' + (addDays(today(), 1) === due ? 'tomorrow' : dname + ', ' + dayLabel(due).replace(/^\w+, /, ''))) + '</b>' +
      '<span>' + (lcx ? 'Last counted ' + countLabel(lcx) + '. ' : '') + (late ? 'Takes a minute: count each wallet and what you owe.' : checkPlanLabel() + '.') + '</span></button>';
  }
  // trend
  var months = []; for (var k = 8; k >= 0; k--) months.push(addMonth(m, -k));
  var vals = months.map(function (mm) { return monthStats(mm).net; }), al = months.map(function (mm) { return monthStats(mm).person; });
  var mx = Math.max.apply(null, vals.concat([1]));
  var W = 340, H = 120, bw = W / months.length, svg = '';
  months.forEach(function (mm, i) {
    var hgt = Math.max(0, vals[i]) / mx * (H - 26), ha = Math.min(al[i], Math.max(0, vals[i])) / mx * (H - 26), x = i * bw + 6, w = bw - 12;
    svg += '<rect x="' + x + '" y="' + (H - 16 - hgt) + '" width="' + w + '" height="' + hgt + '" rx="2" fill="' + (mm === m ? 'var(--accent)' : 'var(--seg4)') + '"/>';
    if (ha > 0) svg += '<rect x="' + x + '" y="' + (H - 16 - hgt) + '" width="' + w + '" height="' + ha + '" rx="2" fill="var(--rose)"/>';
    svg += '<text x="' + (x + w / 2) + '" y="' + (H - 3) + '" text-anchor="middle">' + monthLabel(mm, true) + '</text>';
  });
  h += '<section class="blk trend"><h2>Last 9 months</h2><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Monthly spending after paybacks">' + svg + '</svg>' +
    '<p class="note">' + (personTag() ? 'Pink shows the part spent with ' + esc(personTag()) + '.' : 'Pink marks spending tagged with a person you track.') + '</p></section>';
  return h;
}

function plain(c) { return String(c || '').replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, ''); }
function txRow(t) {
  var sign = t.t === 'exp' ? '\u2212' : t.t === 'inc' ? '+' : '\u00b1';
  var tags = (t.tags || []).map(function (g) { return '<span class="tag">' + esc(g) + '</span>'; }).join('');
  var title = t.note ? t.note : plain(t.cat);
  var sub = t.note ? plain(t.cat) : '';
  if (t.sub) sub = sub ? sub + ' \u00b7 ' + t.sub : t.sub;
  if (t.pm === 'later') { var pn = provOf(t); sub = sub ? sub + ' \u00b7 ' + pn : pn; }
  else if (t.acct && t.acct !== wallets()[0] && t.t !== 'xfer') sub = sub ? sub + ' \u00b7 ' + t.acct : t.acct;
  if (t.split && t.split.mine === 0) sub = 'Bought for ' + t.split.person + ', none of it yours';
  if (t.calc && isSum(t.calc)) { var np = sumParts(t.calc).length; sub = (sub ? sub + ' \u00b7 ' : '') + (np > 1 && !/[*/()]/.test(t.calc) ? np + ' items: ' + sumParts(t.calc).join(' + ') : t.calc); }
  if (t._inst) sub = 'Instalment ' + t._inst + ' of ' + money(t._full) + (sub ? ' \u00b7 ' + sub : '');
  else if (t.inst && t.inst.n > 1) sub = (sub ? sub + ' \u00b7 ' : '') + t.inst.n + ' instalments of ' + money(r2((t.amt + (t.inst.fee || 0)) / t.inst.n)) + (t.inst.fee ? ' incl. ' + money(t.inst.fee) + ' interest' : '');
  return '<button class="row" data-edit-tx="' + esc(t.id) + '"><span class="av' + (personTag() && (t.tags || []).indexOf(personTag()) > -1 ? ' al' : '') + '" aria-hidden="true">' + esc(avatar(t.cat)) + '</span>' +
    '<div class="l"><b>' + esc(title) + tags + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div>' +
    (t.split && t.split.mine === 0
      ? '<div class="r mut">' + money(t.amt) + '<span>paid out, owed back</span></div></button>'
      : '<div class="r ' + (t.t === 'inc' ? 'pos' : '') + '">' + sign + money(ea(t)) +
        (t.split && t.split.mine !== t.amt ? '<span>your share of ' + money(t.amt) + '</span>' : '') + '</div></button>');
}
function movementRows() {
  // Money that moved without being spending or income: investments, loans and PayLater bills.
  var out = [];
  S.ledger.forEach(function (e) {
    if (venueType(e.venue) === 'prop' && (e.f === 'in' || e.f === 'out') && (!e.who || e.who === 'me')) return; // shown as spending / income
    var ty = venueType(e.venue), lab = (FLOW_LABELS[ty] || FLOW_LABELS.broker).filter(function (x) { return x[0] === e.f; })[0];
    out.push({ d: e.d, kind: 'inv', sortAmt: e.amt, wal: [e.acct],
      title: (lab ? lab[1] : e.f) + ' \u00b7 ' + e.venue, sub: (e.acct ? (e.f === 'out' ? e.venue + ' \u2192 ' + e.acct : e.f === 'in' ? e.acct + ' \u2192 ' + e.venue : '') + '. ' : '') + (e.who && e.who !== 'me' ? e.who + '\u2019s money' : venueType(e.venue) === 'prop' ? 'Prop firm' : venueType(e.venue) === 'poker' ? 'Poker' : 'Investment') + (e.note ? ', ' + e.note : ''),

      right: (e.f === 'bal' ? '' : e.f === 'in' ? '\u2192 ' : '\u2190 ') + money(e.amt), av: e.f === 'in' ? '\u2197' : e.f === 'out' ? '\u2199' : '=', attr: 'data-venue="' + esc(e.venue) + '"',
      text: e.venue + ' ' + (e.note || '') + ' ' + (e.who || '') + ' ' + (e.acct || '') });
  });
  S.debts.forEach(function (x) {
    if (x.txId || x.ledgerId) return; // already shown on its transaction or ledger entry
    var what = x.k === 'settle' ? 'Settled up with ' + x.person
      : /settled/i.test(x.note || '') ? 'Settled up with ' + x.person
      : /written off/i.test(x.note || '') ? 'Difference written off, ' + x.person
      : /part payment/i.test(x.note || '') ? x.person + ' part-paid you'
      : x.k === 'held' ? (x.amt < 0 ? x.person + ' gave you money to hold' : 'Invested ' + x.person + '\u2019s money')
      : x.k === 'returned' ? 'Gave ' + x.person + '\u2019s money back'
      : x.k === 'lent' ? 'Lent to ' + x.person
      : x.k === 'repaid' ? x.person + ' paid you back'
      : x.k === 'borrowed' ? 'Borrowed from ' + x.person
      : x.k === 'paid' ? 'Paid ' + x.person + ' back'
      : x.amt > 0 ? x.person + ' owes you more' : 'You owe ' + x.person + ' more';
    out.push({ d: x.d, kind: 'ppl', wal: [], title: what, sub: x.k === 'settle'
        ? money(x.paid) + (Math.abs(x.diff || 0) < 0.005 ? ', settled exactly' : x.diff > 0 ? ', ' + money(x.diff) + ' short, added to spending' : ', ' + money(-x.diff) + ' extra, kept as a gain') + (x.acct ? ', ' + (x.amt < 0 ? 'into ' : 'from ') + x.acct : '')
        : x.k === 'part' ? money(x.paid) + ' part payment, the rest stays owing' + (x.acct ? ', into ' + x.acct : '')
        : (x.note && !/settled|written off|part payment/i.test(x.note) ? x.note : (x.amt > 0 ? 'Balance moved your way' : 'Balance moved their way')),
      right: (x.amt > 0 ? '\u2212' : '+') + money(Math.abs(x.amt)), cls: x.amt > 0 ? '' : 'pos', av: '\u21c4', attr: 'data-person="' + esc(x.person) + '"',
      text: x.person + ' ' + (x.note || '') });
  });
  allTx().forEach(function (t) {
    if (t.t !== 'xfer') return;
    out.push({ d: t.d, kind: 'xfer', wal: [t.from, t.to], title: t.note || 'Transfer between my accounts',
      sub: (t.from || '?') + ' \u2192 ' + (t.to || '?'), right: money(t.amt), av: '\u21c4',
      attr: 'data-edit-xfer="' + esc(t.id) + '"', text: (t.note || '') + ' ' + (t.from || '') + ' ' + (t.to || '') });
  });
  var lumps = bag();
  S.bills.forEach(function (b) {
    (b.payments || []).forEach(function (pm) {
      if (!pm.payId) return;
      var L = lumps[pm.payId] = lumps[pm.payId] || { d: pm.d, amt: 0, note: pm.note, bills: [] };
      L.amt = r2(L.amt + pm.amt); L.d = pm.d; L.prov = billProv(b); L.from = pm.from || L.from; L.bills.push(periodLabel(b.from));
    });
  });
  Object.keys(lumps).forEach(function (k) {
    var L = lumps[k];
    out.push({ d: L.d, kind: 'bill', wal: [L.from, L.prov], title: 'Paid ' + L.prov, sub: (L.from ? L.from + ' \u2192 ' + L.prov + '. ' : '') + 'Covers ' + L.bills.join(' and ') + (L.bills.length > 1 ? ' bills' : ' bill') + (L.note && !/payment$/i.test(L.note) ? '. ' + L.note : ''),
      right: '\u2212' + money(L.amt), av: '\uD83D\uDCB3', attr: 'data-lump="' + esc(k) + '"', text: 'paylater ' + (L.note || '') });
  });
  S.bills.forEach(function (b) {
    (b.payments || []).forEach(function (pm) {
      if (pm.payId) return;
      out.push({ d: pm.d, kind: 'bill', wal: [pm.from, billProv(b)], title: 'Paid ' + billProv(b), sub: (pm.from ? pm.from + ' \u2192 ' + billProv(b) + '. ' : '') + (pm.note || periodLabel(b.from) + ' bill'), right: money(pm.amt), av: '\u2713',
        attr: 'data-plopen="' + esc(billProv(b)) + '"', text: 'paylater ' + billProv(b) + ' ' + (pm.note || '') });
    });
  });
  return out;
}
function moveRow(r) {
  return '<button class="row" ' + r.attr + '><span class="av mv">' + r.av + '</span><div class="l"><b>' + esc(r.title) + '</b><span>' + esc(r.sub) + '</span></div>' +
    '<div class="r ' + (r.cls || 'mut') + '">' + r.right + '</div></button>';
}
// Category and subcategory filtering lives behind one button, so the chip row stays short.
function rangeLabel() {
  if (!UI.fd1) return '';
  if (UI.fd1 === UI.fd2) return dayLabel(UI.fd1);
  var a = dayLabel(UI.fd1), b = dayLabel(UI.fd2);
  return a + ' \u2013 ' + b;
}
function catPill() {
  var h = '<button class="chip' + (UI.fcat || UI.fwal || UI.fd1 ? '' : '') + '" data-act="filters">Filter \u25be</button>';
  function pill(label, clear) { return '<span class="pill"><button class="chip on" data-act="filters">' + label + '</button><button class="chip x" data-act="' + clear + '" aria-label="Remove">\u2715</button></span>'; }
  if (UI.fd1) h += pill(esc(rangeLabel()), 'clrdate');
  if (UI.fwal) h += pill(esc(UI.fwal), 'clrwal');
  if (UI.fcat) h += pill(esc(plain(UI.fcat)) + (UI.fsub ? ' \u203a ' + esc(UI.fsub) : ''), 'catclear');
  return h;
}
function filterSheet() {
  var t0 = today(), mStart = t0.slice(0, 8) + '01', lastM = addMonth(monthOf(t0), -1);
  var presets = [['Today', t0, t0], ['Yesterday', addDays(t0, -1), addDays(t0, -1)], ['Last 7 days', addDays(t0, -6), t0],
    ['This month', mStart, t0], ['Last month', lastM + '-01', addDays(mStart, -1)]];
  var scope = UI.all ? allTx() : (S.tx[UI.month] || []);
  var counts = {};
  scope.forEach(function (t) { if (t.t === 'xfer') return; var w = t.pm === 'later' ? provOf(t) : t.acct; if (w) counts[w] = (counts[w] || 0) + 1; });
  var ws = wallets().concat(providers().map(function (p) { return p.name; }));
  var body = '<label class="f" style="margin-top:0">Dates</label><div class="wrap" id="fdp">' + presets.map(function (p, i) {
      return '<button class="chip" data-pre="' + i + '" aria-pressed="' + (UI.fd1 === p[1] && UI.fd2 === p[2]) + '">' + p[0] + '</button>'; }).join('') + '</div>' +
    '<div style="display:flex;gap:8px;margin-top:8px;align-items:center"><input class="t" type="date" id="fd1" value="' + (UI.fd1 || '') + '" aria-label="From">' +
    '<span class="note" style="margin:0">to</span><input class="t" type="date" id="fd2" value="' + (UI.fd2 || '') + '" aria-label="To"></div>' +
    '<label class="f">Wallet or PayLater</label><div class="wrap" id="fw">' + ws.map(function (w) {
      return '<button class="chip" data-fw="' + esc(w) + '" aria-pressed="' + (UI.fwal === w) + '">' + esc(w) + (counts[w] ? ' <em class="cnt">' + counts[w] + '</em>' : '') + '</button>'; }).join('') + '</div>' +
    '<label class="f">Category</label><button class="row" id="fcatbtn"><div class="l"><b>' + (UI.fcat ? esc(plain(UI.fcat)) + (UI.fsub ? ' \u203a ' + esc(UI.fsub) : '') : 'Any category') + '</b><span>Drill down into subcategories</span></div><div class="r">\u203a</div></button>' +
    '<div class="actions"><button class="btn ghost" id="fclr">Clear all</button><button class="btn" id="fgo">Show results</button></div>';
  openSheet('Filter', body, function (el) {
    var d1 = UI.fd1 || '', d2 = UI.fd2 || '', wal = UI.fwal || '';
    $('#fdp', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-pre]'); if (!b) return; var p = presets[+b.dataset.pre];
      d1 = p[1]; d2 = p[2]; $('#fd1', el).value = d1; $('#fd2', el).value = d2;
      el.querySelectorAll('#fdp .chip').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
    });
    ['fd1', 'fd2'].forEach(function (id) { $('#' + id, el).addEventListener('change', function () { d1 = $('#fd1', el).value; d2 = $('#fd2', el).value || d1; el.querySelectorAll('#fdp .chip').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); }); }); });
    $('#fw', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-fw]'); if (!b) return; wal = wal === b.dataset.fw ? '' : b.dataset.fw;
      el.querySelectorAll('#fw .chip').forEach(function (x) { x.setAttribute('aria-pressed', x.dataset.fw === wal); });
    });
    function apply() {
      if (d1 && !d2) d2 = d1; if (d2 && !d1) d1 = d2; if (d1 && d2 && d1 > d2) { var tmp = d1; d1 = d2; d2 = tmp; }
      UI.fd1 = d1; UI.fd2 = d2; UI.fwal = wal;
    }
    $('#fcatbtn', el).addEventListener('click', function () { apply(); catFilterSheet(UI.fcat || null); });
    $('#fclr', el).addEventListener('click', function () { UI.fd1 = UI.fd2 = UI.fwal = UI.fcat = UI.fsub = ''; closeSheet(); render(); });
    $('#fgo', el).addEventListener('click', function () { apply(); closeSheet(); render(); });
  });
}
function catFilterSheet(openCat) {
  var scope = UI.all ? allTx() : (S.tx[UI.month] || []);
  var cats = bag();
  scope.forEach(function (t) {
    if (t.t !== 'exp' && t.t !== 'inc') return;
    var c = cats[t.cat] = cats[t.cat] || { n: 0, amt: 0, subs: bag() };
    c.n++; c.amt += ea(t);
    var sb = cleanSub(t.sub) || '(no subcategory)';
    var o = c.subs[sb] = c.subs[sb] || { n: 0, amt: 0 }; o.n++; o.amt += ea(t);
  });
  var where = UI.all ? 'across all months' : 'in ' + monthLabel(UI.month);
  var body;
  if (openCat && cats[openCat]) {
    var c = cats[openCat], subs = Object.keys(c.subs).sort(function (a, b) { return c.subs[b].amt - c.subs[a].amt; });
    body = '<button class="row" data-back="1"><div class="l"><b>\u2039 All categories</b></div></button>' +
      '<div class="panel" style="margin-top:8px"><button class="row" data-pick=""><span class="av" aria-hidden="true">' + esc(avatar(openCat)) + '</span><div class="l"><b>All of ' + esc(plain(openCat)) + '</b><span>' + c.n + ' transactions</span></div><div class="r">' + money(c.amt) + '</div></button>' +
      subs.map(function (x) {
        return '<button class="row" data-pick="' + esc(x) + '"><div class="l"><b>' + esc(x) + '</b><span>' + c.subs[x].n + ' transaction' + (c.subs[x].n === 1 ? '' : 's') + '</span></div><div class="r">' + money(c.subs[x].amt) + '</div></button>';
      }).join('') + '</div>';
  } else {
    var names = Object.keys(cats).sort(function (a, b) { return cats[b].amt - cats[a].amt; });
    body = '<p class="note" style="margin-top:0">Pick a category, then a subcategory if you want to narrow it further. Counts are ' + where + '.</p>' +
      (names.length ? '<div class="panel">' + names.map(function (n) {
        var ns = Object.keys(cats[n].subs).filter(function (x) { return x !== '(no subcategory)'; }).length;
        return '<button class="row" data-open="' + esc(n) + '"><span class="av" aria-hidden="true">' + esc(avatar(n)) + '</span><div class="l"><b>' + esc(plain(n)) + '</b><span>' + cats[n].n + ' transactions' + (ns ? ', ' + ns + ' subcategor' + (ns === 1 ? 'y' : 'ies') : '') + '</span></div><div class="r">' + money(cats[n].amt) + '<span>\u203a</span></div></button>';
      }).join('') + '</div>' : '<div class="empty">Nothing ' + where + '.</div>');
  }
  openSheet(openCat ? plain(openCat) : 'Filter by category', body, function (el) {
    el.querySelectorAll('[data-open]').forEach(function (b) { b.addEventListener('click', function () { catFilterSheet(b.dataset.open); }); });
    var bk = el.querySelector('[data-back]'); if (bk) bk.addEventListener('click', function () { catFilterSheet(); });
    el.querySelectorAll('[data-pick]').forEach(function (b) {
      b.addEventListener('click', function () { UI.fcat = openCat; UI.fsub = b.dataset.pick || ''; closeSheet(); render(); });
    });
  });
}
// A search that is really an amount: "29.40", "$29.4", ">50", "<=10", "20-30".
function priceQuery(q) {
  var t = String(q || '').replace(/[\s,$]/g, ''), m;
  if (!t || !/\d/.test(t)) return null;
  if ((m = t.match(/^(>=|<=|>|<)(\d+(?:\.\d+)?)$/))) {
    var v = +m[2], op = m[1];
    return { label: (op[0] === '>' ? 'over ' : 'under ') + money(v), test: function (a) { return op === '>' ? a > v : op === '<' ? a < v : op === '>=' ? a >= v - 0.005 : a <= v + 0.005; } };
  }
  if ((m = t.match(/^(\d+(?:\.\d+)?)(?:-|to)(\d+(?:\.\d+)?)$/i))) {
    var lo = Math.min(+m[1], +m[2]), hi = Math.max(+m[1], +m[2]);
    return { label: 'between ' + money(lo) + ' and ' + money(hi), test: function (a) { return a >= lo - 0.005 && a <= hi + 0.005; } };
  }
  // a decimal or a $ sign means money; a plain whole number also matches text (a bus route, a year)
  if ((m = t.match(/^(\d+(?:\.\d{1,2})?)$/)) && (/\./.test(t) || /\$/.test(q) || true)) {
    var x = +m[1];
    return { label: 'of ' + money(x), exact: true, loose: !/\.|\$/.test(q), test: function (a) { return Math.abs(a - x) < 0.005; } };
  }
  return null;
}
// A search that is really a date: "12 sep", "sep 12", "12/9", "12/9/2026", "2026-09-12".
function searchDate(q) {
  q = String(q || '').trim(); if (q.length < 3 || !/\d/.test(q) || !/^[\d\s\/.\-a-z,]+$/i.test(q)) return null;
  var d = parseDateAny(q), m;
  var mons = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  function thisOrLastYear(mo, da) { var y = +today().slice(0, 4), x = ymd(y, mo, da); return x > today() ? ymd(y - 1, mo, da) : x; }
  if (!d && (m = q.match(/^(\d{1,2})\/(\d{1,2})$/)) && +m[2] <= 12) d = thisOrLastYear(+m[2], +m[1]);
  if (/^\$?\d+\.\d{1,2}$/.test(q)) return null; // "29.40" is an amount
  if (!d && (m = q.match(/^([a-z]{3,4})[a-z]*\.?\s+(\d{1,2})$/i)) && mons[m[1].toLowerCase()]) d = thisOrLastYear(mons[m[1].toLowerCase()], +m[2]);
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}
function renderActivity() {
  // a date typed into search, like "12 sep" or "12/9", searches that day across all months
  var qDate = searchDate(UI.q), qPrice = qDate ? null : priceQuery(UI.q);
  var d1 = qDate || UI.fd1, d2 = qDate || UI.fd2, ranged = !!d1;
  var m = UI.month, tx = ((UI.all || ranged || qPrice) ? allTx().slice() : (S.tx[m] || []).slice()).filter(function (t) { return t.t !== 'xfer' && (!ranged || (t.d >= d1 && t.d <= d2)); });
  var movs = movementRows().filter(function (r) { return ranged ? (r.d >= d1 && r.d <= d2) : (UI.all || qPrice || monthOf(r.d) === m); });
  var h = '<header class="top">' + monthSwitch() + '' + hdRight() + '</header>' + '<h1 class="sr">Activity</h1>';
  var chips = [['all', 'All'], ['exp', 'Spending'], ['inc', 'Income'], ['mov', 'Movements']];
  S.meta.tags.forEach(function (t) { chips.push(['tag:' + t, t]); });

  // a category filter (from Month, or Filter) is said up front, not hidden at the end of the chip row
  if (UI.fcat) h += '<div class="filterhead"><h2>' + esc(plain(UI.fcat)) + (UI.fsub ? ' \u203a ' + esc(UI.fsub) : '') + ' <span>' + (UI.all ? 'all time' : 'in ' + monthLabel(UI.month)) + '</span></h2><button class="chip" data-act="catclear">Show all</button></div>';
  h += '<div class="chips">' + chips.map(function (c) { return '<button class="chip' + (c[0].indexOf('tag:') === 0 && isPersonTag(c[1]) ? ' rose' : '') + '" data-filter="' + esc(c[0]) + '" aria-pressed="' + (UI.filter === c[0] && !(c[0] === 'all' && UI.fcat)) + '">' + esc(c[1]) + '</button>'; }).join('') + catPill() + '</div>';
  h += '<div class="searchrow" style="display:flex;gap:8px;align-items:center"><input class="search" type="search" placeholder="Search words, dates or amounts" aria-label="Search words, a date like 12 sep, or an amount like $29.40" value="' + esc(UI.q) + '" id="q" style="flex:1">' +
    '<button class="chip" data-act="allmonths" aria-pressed="' + UI.all + '" style="margin-bottom:12px">All time</button></div>';
  var f = UI.filter, q = UI.q.toLowerCase();
  tx = f === 'mov' ? [] : tx.filter(function (t) {
    if (f === 'exp' && t.t !== 'exp') return false;
    if (f === 'inc' && t.t !== 'inc') return false;
    if (f.indexOf('tag:') === 0 && (t.tags || []).indexOf(f.slice(4)) < 0) return false;
    if (f.indexOf('cat:') === 0 && t.cat !== f.slice(4)) return false;
    if (UI.fcat && t.cat !== UI.fcat) return false;
    if (UI.fwal && (t.pm === 'later' ? provOf(t) : t.acct) !== UI.fwal) return false;
    if (UI.fsub && (cleanSub(t.sub) || '(no subcategory)') !== UI.fsub) return false;
    if (qPrice) {
      var hit = qPrice.test(t.amt) || qPrice.test(ea(t));
      if (!hit && !(qPrice.loose && ((t.note || '') + ' ' + (t.sub || '')).toLowerCase().indexOf(q) > -1)) return false;
    } else if (q && !qDate && ((t.note || '') + ' ' + t.cat + ' ' + (t.sub || '') + ' ' + (t.acct || '')).toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
  var movAll = movs.length;
  movs = (!UI.fcat && (f === 'all' || f === 'mov')) ? movs.filter(function (r) {
    if (UI.fwal && (r.wal || []).indexOf(UI.fwal) < 0) return false;
    if (qPrice) { var ra = Math.abs(parseFloat(String(r.right || '').replace(/[^0-9.]/g, ''))); return qPrice.test(ra) || (qPrice.loose && r.text.toLowerCase().indexOf(q) > -1); }
    return !q || qDate || r.text.toLowerCase().indexOf(q) > -1;
  }) : [];
  var items = tx.map(function (t) { return { d: t.d, tx: t }; }).concat(movs.map(function (r) { return { d: r.d, mv: r }; }))
    .sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
  var tot = sum(tx, function (t) { return t.t === 'exp' ? ea(t) : 0; });
  h += '<div class="note" style="margin:0 2px 4px">' + tx.length + ' transaction' + (tx.length === 1 ? '' : 's') + (movs.length ? ', ' + movs.length + ' movement' + (movs.length === 1 ? '' : 's') : '') +
    (qDate ? ' on ' + dayYear(qDate) : qPrice ? ' ' + qPrice.label + (ranged ? ', ' + rangeLabel() : ' across all months') : ranged ? ', ' + rangeLabel() : UI.all ? ' across all months' : '') + ', ' + money(tot) + ' spent</div>';
  if (movAll && !movs.length && !UI.fcat && (f === 'exp' || f === 'inc' || f.indexOf('tag:') === 0 || f.indexOf('cat:') === 0))
    h += '<button class="banner quiet hint" data-act="showmov"><b>' + movAll + ' repayment' + (movAll === 1 ? '' : 's') + ' and transfer' + (movAll === 1 ? '' : 's') + ' hidden by this filter</b><span>PayLater payments, loans and moves between accounts. Tap to show them</span></button>';
  if (!items.length) return h + '<div class="empty">Nothing matches. Tap + to add something.</div>';
  var day = null, html = '';
  items.forEach(function (it) {
    if (it.d !== day) {
      if (day) html += '</div>';
      day = it.d;
      var ds = sum(tx.filter(function (x) { return x.d === day && x.t === 'exp'; }), ea);
      html += '<div class="day"><span>' + dayLabel(day) + '</span><span>' + (ds ? money(ds) : '') + '</span></div><div class="panel">';
    }
    html += it.tx ? txRow(it.tx) : moveRow(it.mv);
  });
  return h + html + '</div>';
}
function pnlBody() {
  var g = venuesByType();
  var h = '';
  var all = [].concat(g.broker, g.crypto, g.prop, g.poker).filter(function (v) { return v.p.pnl != null && !v.p.open; });
  var grand = sum(all, function (v) { return v.p.pnl; });
  var outThere = sum([].concat(g.broker, g.crypto), function (v) { return v.p.outThere || 0; });
  if (all.length) {
    h += '<div class="hero"><div class="lbl">' + (cashBasis() ? 'Realised so far, money back minus money in' : 'Net across everything with a known result') + '</div><div class="big ' + tone(grand) + '" style="font-size:44px">' + signed(grand, 0) + '</div>' +
      '<div class="sub">' + [['broker', 'Brokers'], ['prop', 'Prop firms'], ['poker', 'Poker'], ['crypto', 'Crypto']].filter(function (k) { return g[k[0]].length; }).map(function (k) {
        var t = sum(g[k[0]].filter(function (v) { return v.p.pnl != null && !v.p.open; }), function (v) { return v.p.pnl; }); return k[1] + ' ' + signed(t, 0);
      }).join(', ') + (outThere > 0 ? '. ' + money(outThere, 0) + ' still invested, not counted either way' : '') + '</div></div>';
  }
  function group(title, list, kind) {
    if (!list.length) return '';
    var known = list.filter(function (v) { return v.p.pnl != null && !v.p.open; }), tot = sum(known, function (v) { return v.p.pnl; });
    var stillOut = sum(list, function (v) { return v.p.outThere || 0; });
    var closedN = list.filter(function (v) { return isClosed(v.name); }).length;
    var s = '<section class="blk"><h2>' + title + '<span class="note" style="margin:0">' + (list.length - closedN) + ' in use' + (closedN ? ', ' + closedN + ' closed' : '') + '</span></h2><div class="panel" style="padding-top:10px">';
    s += '<div class="pl-big ' + tone(tot) + '">' + signed(tot, 0) + '</div>' +
      '<div class="note" style="margin:0 0 4px">' + (kind === 'prop' ? 'Fees against payouts' : kind === 'poker' ? 'Across all sessions' : 'Realised: money returned minus money put in') +
      (stillOut > 0 ? ', plus ' + money(stillOut, 0) + ' still invested' : '') + '</div>';
    if (kind === 'prop') {
      var fees = sum(list, function (v) { return v.p.inn; }), pays = sum(list, function (v) { return v.p.out; }), n = sum(list, function (v) { return S.ledger.filter(function (e) { return e.venue === v.name && e.f === 'in'; }).length; });
      s += '<div class="kv"><span>Fees paid (' + plural(n, 'purchase') + ')</span><span>' + money(fees) + '</span><span>Payouts received</span><span>' + money(pays) + '</span>' +
        '<span>Payout per $1 of fees</span><span>$' + (fees ? (pays / fees).toFixed(2) : '0.00') + '</span></div>';
    } else if (kind === 'poker') {
      var es = S.ledger.filter(function (e) { return venueType(e.venue) === 'poker'; });
      var wins = es.filter(function (e) { return e.f === 'out'; }).length;
      s += '<div class="kv"><span>Sessions logged</span><span>' + es.length + '</span><span>Winning sessions</span><span>' + wins + '</span></div>';
    } else if (cashBasis()) {
      var dep = sum(list, function (v) { return v.p.inn; }), wd = sum(list, function (v) { return v.p.out; });
      s += '<div class="kv"><span>Money put in</span><span>' + money(dep) + '</span><span>Money taken out</span><span>' + money(wd) + '</span>' +
        '<span>Still invested</span><span>' + money(stillOut) + '</span></div>' +
        '<p class="note" style="margin-top:0">Only money that has come back counts as a result. What sits in an account is not part of your money until you withdraw it. If an account held money before you started tracking, log that as a balance dated before your first deposit so it counts as money put in.</p>';
    } else {
      var miss = list.length - known.length;
      s += '<div class="kv"><span>Deposited</span><span>' + money(sum(list, function (v) { return v.p.inn; })) + '</span><span>Withdrawn</span><span>' + money(sum(list, function (v) { return v.p.out; })) + '</span></div>';
      if (miss) s += '<p class="warn">' + miss + ' account' + (miss > 1 ? 's need' : ' needs') + ' a current balance before P&amp;L can be worked out.</p>';
    }
    function rank(v) { return v.p.pnl == null ? -1e12 : v.p.pnl; }
    list.sort(function (a, b) { var ca = isClosed(a.name), cb = isClosed(b.name); if (ca !== cb) return ca ? 1 : -1; return rank(b) - rank(a); });
    var openRows = '', closedRows = '', closedTot = 0;
    list.forEach(function (v) {
      var p = v.p, sub, cl = isClosed(v.name);
      if (kind === 'prop') sub = money(p.inn) + ' fees, ' + money(p.out) + ' payouts';
      else if (kind === 'poker') sub = p.n + ' sessions';
      else if (p.cash) sub = 'In ' + money(p.inn, 0) + ', out ' + money(p.out, 0) + (p.open ? '. ' + money(p.outThere, 0) + ' still invested' : '') + (p.paper != null ? '. Paper value ' + money(p.paper, 0) + ', not counted' : '');
      else sub = p.bal == null || (cl && p.bal === 0)
        ? 'In ' + money(p.inn, 0) + ', out ' + money(p.out, 0) + (cl ? '' : '. Add balance')
        : 'Balance ' + money(p.bal, 0) + (p.opening != null ? ', from ' + money(p.opening, 0) + ' opening' : '') + (p.stale && !cl ? '. Balance out of date' : '');
      var pk = Object.keys(p.partners || {}).filter(function (n) { return Math.abs(p.partners[n]) > 0.01; });
      if (pk.length) sub += '. Plus ' + pk.map(function (n) { return money(p.partners[n], 0) + ' of ' + esc(n) + "\u2019s"; }).join(', ');
      if (cl) sub = 'Closed' + (p.last ? ', last used ' + monthLabel(monthOf(p.last), true) + ' ' + p.last.slice(0, 4) : '') + '. ' + sub;
      var row = '<button class="row' + (cl ? ' closed' : '') + '" data-venue="' + esc(v.name) + '"><div class="l"><b>' + esc(v.name) + '</b><span>' + sub + '</span></div><div class="r ' +
        (p.pnl == null || p.open ? '' : tone(p.pnl)) + '">' + (p.open ? money(p.outThere, 0) + '<span>invested</span>' : p.pnl == null ? '–' : signed(p.pnl, 0)) + '</div></button>';
      if (cl) { closedRows += row; closedTot += (p.pnl || 0); } else openRows += row;
    });
    s += openRows;
    if (closedRows) {
      s += '<details class="fold"' + (UI.folds[kind + title] ? ' open' : '') + ' data-fold="' + esc(kind + title) + '">' +
        '<summary>' + closedN + ' closed account' + (closedN > 1 ? 's' : '') + ', ' + signed(closedTot, 0) + '</summary>' + closedRows + '</details>';
    }
    return s + '</div></section>';
  }
  var body = group(cashBasis() ? 'Brokers, cash basis' : 'Brokers', g.broker, 'broker') + group('Prop firms', g.prop, 'prop') + group('Poker', g.poker, 'poker') + group('Crypto', g.crypto, 'broker');
  if (!body) body = '<div class="empty"><p>No accounts yet. Log a deposit, prop firm fee or poker session to start.</p><div class="actions wrap-btns"><button class="btn sm" data-act="add-ledger">Log an entry</button></div></div>';
  return h + '<div style="display:flex;gap:8px;margin-bottom:16px"><button class="btn sm" data-act="add-ledger">Log an entry</button></div>' + body +
    '<p class="note">Tap an account to change its group or mark it closed. Closed accounts stay in their group and in the totals, greyed out at the bottom.</p>' +
    (cashBasis()
      ? '<p class="note">Investments are counted the way trading results are: money taken out minus money put in. Balances you log are shown as paper value only and are never added to your money. Change this under \u22ef \u2192 Investment accounting.</p>'
      : '<p class="note">Broker P&amp;L is current balance minus opening balance, plus withdrawals, minus deposits. Balances count as part of your money.</p>');
}


// The parts of the app you use, rather than settings: investments, PayLater,
// people, subscriptions and the balance check all live on the Accounts tab.
function peopleSection() {
  var h = '';
  var ppl = Money.personBalances(S.debts);
  var names = Object.keys(ppl).sort(function (a, b) { return Math.abs(ppl[b]) - Math.abs(ppl[a]); });
  var open = names.filter(function (n) { return Math.abs(ppl[n]) > 0.005; });
  var owedToMe = sum(open.filter(function (n) { return ppl[n] > 0; }), function (n) { return ppl[n]; }), iOwe = -sum(open.filter(function (n) { return ppl[n] < 0; }), function (n) { return ppl[n]; });
  h += '<section class="blk"><h2>People and shared money <button data-act="add-debt">Add</button></h2><div class="panel">';
  h += '<div class="kv" style="padding-top:8px"><span>Owed to you</span><span class="pos">' + money(owedToMe) + '</span><span>You owe</span><span class="neg">' + money(iOwe) + '</span></div>';
  if (!open.length) h += '<div class="note" style="padding:0 0 10px">Everyone is square.</div>';
  open.forEach(function (n) {
    var held = S.debts.some(function (d) { return d.person === n && (d.k === 'held' || d.k === 'returned'); });
    h += '<button class="row" data-person="' + esc(n) + '"><div class="l"><b>' + esc(n) + '</b><span>' + (ppl[n] > 0 ? 'Owes you' : held ? 'Their money you are holding' : 'You owe') + '</span></div><div class="r ' + tone(ppl[n]) + '">' + money(Math.abs(ppl[n])) + '</div></button>';
  });
  var square = names.filter(function (n) { return Math.abs(ppl[n]) <= 0.005; });
  if (square.length) {
    h += '<details class="fold"' + (UI.folds.square ? ' open' : '') + ' data-fold="square"><summary>' + square.length + ' settled up</summary>' +
      square.map(function (n) {
        var last = S.debts.filter(function (d) { return d.person === n; }).sort(function (a, b) { return a.d < b.d ? 1 : -1; })[0];
        return '<button class="row" data-person="' + esc(n) + '"><div class="l"><b>' + esc(n) + '</b><span>Square' + (last ? ', last ' + dayLabel(last.d) : '') + '</span></div><div class="r mut">$0.00</div></button>';
      }).join('') + '</details>';
  }
  h += '</div></section>';
  return h;
}
function subsSection() {
  var h = '';
  var subs = S.meta.subs.filter(function (s) { return s.active !== false; }).sort(function (a, b) { return (a.next || '9') < (b.next || '9') ? -1 : 1; });
  h += '<section class="blk"><h2>Subscriptions <button data-act="add-sub">Add</button></h2><div class="panel">';
  h += '<div class="kv" style="padding-top:8px"><span>Per month, the subscriptions tracked here</span><span>' + money(sum(subs, monthlyEquiv)) + '</span><span>Per year</span><span>' + money(sum(subs, monthlyEquiv) * 12, 0) + '</span></div>';
  subs.forEach(function (s) {
    var days = s.next ? Math.round((new Date(s.next + 'T00:00:00') - new Date(today() + 'T00:00:00')) / 864e5) : null;
    var when = days == null ? 'No renewal date' : days < 0 ? 'Renewal date passed' : days === 0 ? 'Renews today' : 'Renews in ' + days + ' day' + (days === 1 ? '' : 's');
    h += '<button class="row" data-sub="' + esc(s.id) + '"><div class="l"><b>' + esc(s.name) + '</b><span>' + when + '</span></div><div class="r">' + money(s.amt) + '<span>' + cycleLabel(s.cycle) + '</span></div></button>';
  });
  var due = subs.filter(function (x) { return x.next && x.next <= today(); });
  if (due.length) {
    h += '<div class="note" style="padding:10px 0 2px">Due now. Logging one adds the expense and moves the renewal date on.</div>';
    due.forEach(function (x) {
      h += '<div class="row"><div class="l"><b>' + esc(x.name) + '</b><span>Renewed ' + dayLabel(x.next) + '</span></div><div class="r">' + money(x.amt) + ' <button class="chip sm" data-paysub="' + esc(x.id) + '">Log it</button></div></div>';
    });
  }
  var sugg = subSuggestions();
  if (sugg.length) {
    h += '<div class="note" style="padding:10px 0 4px">Found in your history. Tap one to track it.</div>';
    sugg.slice(0, 8).forEach(function (s) {
      h += '<button class="row" data-sugg="' + esc(s.note) + '"><div class="l"><b>' + esc(s.note) + '</b><span>Paid ' + s.count + ' time' + (s.count > 1 ? 's' : '') + ', last on ' + dayLabel(s.last) + '</span></div><div class="r">' + money(s.amt) + '<span>last</span></div></button>';
    });
  }
  h += '</div></section>';
  return h;
}
function payLaterSection() {
  var provs = providers(), total = laterOwed();
  var h = '<section class="blk"><h2>PayLater<span class="note" style="margin:0">' + money(total) + ' owed in total</span></h2><div class="panel">';
  provs.forEach(function (p) {
    var o = laterOwed(p.name), nx = nextPayment(p.name);
    h += '<button class="row" data-plopen="' + esc(p.name) + '"><span class="av">\uD83D\uDCB3</span><div class="l"><b>' + esc(p.name) + '</b><span>' +
      (o > 0 ? (nx ? 'Next ' + money(nx.amt) + ' on ' + dayLabel(nx.d) : 'No payment plan set') : 'Nothing owed') + '</span></div><div class="r' + (o > 0 ? '' : ' mut') + '">' + money(o) + '</div></button>';
  });
  h += '</div><p class="note">Add another provider from inside PayLater. Any account you marked as money owed in the balance check, with PayLater in its name, shows up here automatically.</p></section>';
  return h;
}
// When the next count is due: the chosen weekday after your last count (Sunday unless changed).
function checkDue() {
  var every = S.meta.checkEvery || 'week', day = S.meta.checkDay == null ? 0 : +S.meta.checkDay, lc = lastCheck();
  if (every === 'off') return null;
  if (!lc) return today();
  var d = addDays(lc.d, 1); while (new Date(d + 'T00:00:00').getDay() !== day) d = addDays(d, 1);
  return every === 'fortnight' ? addDays(d, 7) : d;
}
var WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function checkPlanLabel() {
  var every = S.meta.checkEvery || 'week', day = WEEKDAYS[S.meta.checkDay == null ? 0 : +S.meta.checkDay];
  return every === 'off' ? 'Off' : (every === 'fortnight' ? 'Every other ' : 'Every ') + day;
}
function checkPlanSheet() {
  var every = S.meta.checkEvery || 'week', day = S.meta.checkDay == null ? 0 : +S.meta.checkDay;
  var body = '<label class="f" style="margin-top:0">How often</label><div class="seg" id="cpe">' + [['week', 'Weekly'], ['fortnight', 'Every 2 weeks'], ['off', 'Off']].map(function (x) {
      return '<button data-e="' + x[0] + '" aria-pressed="' + (every === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
    '<label class="f">On</label><div class="wrap" id="cpd">' + WEEKDAYS.map(function (w, i) { return '<button class="chip" data-d="' + i + '" aria-pressed="' + (day === i) + '">' + w.slice(0, 3) + '</button>'; }).join('') + '</div>' +
    '<p class="note">The Month screen shows a reminder from that day until you count. Counting is what keeps every wallet and PayLater figure honest.</p>' +
    '<div class="actions"><button class="btn" id="cps">Save</button></div>';
  openSheet('Balance check reminder', body, function (el) {
    $('#cpe', el).addEventListener('click', function (e) { var b = e.target.closest('[data-e]'); if (!b) return; every = b.dataset.e; el.querySelectorAll('#cpe button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); });
    $('#cpd', el).addEventListener('click', function (e) { var b = e.target.closest('[data-d]'); if (!b) return; day = +b.dataset.d; el.querySelectorAll('#cpd .chip').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); });
    $('#cps', el).addEventListener('click', function () { S.meta.checkEvery = every; S.meta.checkDay = day; mark('meta'); closeSheet(); render(); toast('Reminder: ' + checkPlanLabel()); });
  });
}
function balanceSection() {
  var h = '';
  var lc = lastCheck();
  h += '<section class="blk"><h2>Balance check</h2><div class="panel">' +
    '<button class="row" data-act="check"><div class="l"><b>Count your balances now</b><span>' + (lc ? 'Last done ' + countLabel(lc) + ', total ' + money(lc.total, 0) : 'Count what you have and find missed spending') + '</span></div><div class="r">›</div></button></div>' +
    '<button class="row" data-act="checkplan"><div class="l"><b>Reminder</b><span>' + checkPlanLabel() + '</span></div><div class="r">\u203a</div></button></div>' +
    '<p class="note">Any gap between what you have and what your logs say is either spending you forgot or money you did not record.</p></section>';
  return h;
}
function renderAccounts() {
  if (UI.acct === 'later' || UI.acct === 'subs') UI.acct = 'bills';
  if (UI.acct === 'ppl') UI.acct = 'bal';
  var tabs = [['bal', 'Balances'], ['bills', 'Bills'], ['inv', 'Invest']];
  var h = '<header class="top"><h1>Accounts</h1>' + hdRight() + '</header>' +
    '<div class="seg" id="acctseg">' + tabs.map(function (t) {
      return '<button data-acct="' + t[0] + '" aria-pressed="' + (UI.acct === t[0]) + '">' + t[1] + '</button>';
    }).join('') + '</div>';
  if (UI.acct === 'bal') return h + balancesSection() + peopleSection();
  if (UI.acct === 'bills') return h + payLaterSection() + subsSection();
  return h + pnlBody();
}
function renderMore() {
  var h = '<header class="top"><h1>Settings</h1>' + hdRight() + '</header>';
  h += '<section class="blk"><h2>Help</h2><div class="panel">' +
    '<button class="row" data-act="help">' + GICON.book + '<div class="l"><b>Guide and welcome tour</b><span>How everything works, step by step</span></div><div class="r">›</div></button>' +
    '<button class="row" data-act="feedback">' + GICON.chat + '<div class="l"><b>Send feedback</b><span>A bug, an idea, anything</span></div><div class="r">›</div></button>' +
    '</div></section>';
  h += '<section class="blk"><h2>Import and export</h2><div class="panel">' +
    '<button class="row" data-act="stmt"><div class="l"><b>Grab or bank statement</b><span>Excel, CSV, PDF or pasted text, including PayLater</span></div><div class="r">›</div></button>' +
    (S.inbox.length ? '<button class="row" data-act="inbox"><div class="l"><b>Review imported rows</b><span>' + S.inbox.length + ' waiting</span></div><div class="r">›</div></button>' : '') +
    '<button class="row" data-act="import"><div class="l"><b>Money Manager export</b><span>Replaces anything imported from it before</span></div><div class="r">›</div></button>' +
    (S.meta.rules.length ? '<div class="row"><div class="l"><b>Auto-tag rules</b><span>' + S.meta.rules.map(function (r) { return '"' + esc(r.match) + '" → ' + esc(r.tag); }).join(', ') + '</span></div><button class="btn sm ghost" data-act="clear-rules">Clear</button></div>' : '') +
    '<button class="row" data-act="cleanup"><div class="l"><b>Clean up in a spreadsheet</b><span>Export to CSV, edit in Excel or Sheets, bring it back</span></div><div class="r">\u203a</div></button>' +
    '</div></section>';
  h += '<section class="blk"><h2>Checks</h2><div class="panel">' +
    '<button class="row" data-act="suggest"><div class="l"><b>Suggestions</b><span>' + (function () { var n = allDoubts().length; return n ? n + ' entr' + (n > 1 ? 'ies look' : 'y looks') + ' like a slip' : 'Nothing looks off'; })() + '</span></div><div class="r">\u203a</div></button>' +
    '<button class="row" data-act="health"><div class="l"><b>Data health</b><span>' + (function () { var n = auditData().length; return n ? n + ' thing' + (n > 1 ? 's' : '') + ' to check' : 'Everything is consistent'; })() + '</span></div><div class="r">\u203a</div></button>' +
    '<button class="row" data-act="ai"><div class="l"><b>AI assistant</b><span>' + (aiOn() ? 'On' + (S.meta.ai.lastRun ? ', last review ' + dayLabel(S.meta.ai.lastRun) : '') : 'Off. Weekly check for mistakes, and questions about your money') + '</span></div><div class="r">\u203a</div></button>' +
    '</div></section>';
  h += '<section class="blk"><h2>Preferences</h2><div class="panel">' +
    '<button class="row" data-act="budgets"><div class="l"><b>Budgets</b><span>' + S.meta.budgets.length + ' set</span></div><div class="r">›</div></button>' +
    '<button class="row" data-act="cats"><div class="l"><b>Categories and tags</b><span>' + S.meta.cats.length + ' categories, ' + S.meta.tags.length + ' tags</span></div><div class="r">›</div></button>' +
    '<button class="row" data-act="basis"><div class="l"><b>Investment accounting</b><span>' + (cashBasis() ? 'Cash basis, balances not counted' : 'Balances count as your money') + '</span></div><div class="r">\u203a</div></button>' +
    '<button class="row" data-act="applock"><div class="l"><b>App lock</b><span>' + (lockOn() ? 'On for this device' + (LOCK.bio ? ', with Face ID or fingerprint' : ', with a PIN') : 'Off. Ask for a PIN when the app opens') + '</span></div><div class="r">\u203a</div></button>' +
    '<button class="row" data-act="theme"><div class="l"><b>Appearance</b><span>' + ({ light: 'Light', dark: 'Dark' }[localTheme()] || 'Match device') + '</span></div><div class="r">›</div></button>' +
    (isStandalone() ? '' : '<button class="row" data-act="install"><div class="l"><b>Install on your phone</b><span>Home screen icon, full screen, works offline</span></div><div class="r">\u203a</div></button>') +
    '</div></section>';
  // the one place that can replace everything sits last, and says so
  h += '<section class="blk"><h2>Your data</h2><div class="panel">' +
    '<button class="row" data-act="sync"><div class="l"><b>Sync status</b><span>' +
    (store.mode === 'cloud' ? 'Synced to your account' : store.mode === 'demo' ? 'Demo: kept in this tab only' : store.mode === 'error' ? 'Not syncing: ' + esc(store.err || 'unknown problem') : store.mode === 'cloud-offline' ? 'Offline, changes are waiting' : 'Saved in this browser only') +
    '</span></div><div class="r">\u203a</div></button>' +
    '<button class="row" data-act="export"><div class="l"><b>Download a backup</b><span>' + esc(backupAge()) + '</span></div><div class="r">›</div></button>' +
    '<button class="row caution" data-act="restore"><div class="l"><b>Restore a backup</b><span>Replaces everything you have now. What you have now is kept as a restore point first.</span></div><div class="r">\u203a</div></button>' +
    (store.mode === 'cloud' || store.mode === 'cloud-offline' ? '<button class="row" data-act="gsignin"><div class="l"><b>Google sign-in</b><span>' + esc(store.google || 'Email code only') + '</span></div><div class="r">›</div></button>' : '') +
    (store.mode === 'demo' ? '<button class="row" data-act="demo-exit"><div class="l"><b>Leave the demo</b><span>Throw the made-up data away and sign in</span></div><div class="r">›</div></button>' : '') +
    (store.mode === 'cloud' || store.mode === 'cloud-offline' ? '<button class="row" data-act="signout"><div class="l"><b>Sign out</b><span>' + esc(store.email || '') + '</span></div><div class="r">›</div></button>' +
      '<button class="row caution" data-act="delete-account"><div class="l"><b>Delete my account</b><span>Erases your data in the cloud and on this device. No undo.</span></div><div class="r">›</div></button>' : '') +
    '</div></section>';
  h += '<p class="note">' + (store.mode === 'cloud' ? 'Synced to your account. A copy is kept on this phone so it works offline.' : store.mode === 'cloud-offline' ? 'You are offline. Changes are safe on this phone and sync when you are back online.' : store.mode === 'error' ? 'Changes are safe on this phone but are not syncing right now. Tap Sync status for details.' : store.mode === 'demo' ? 'The demo’s data is made up and kept in this browser tab only. Nothing is sent anywhere.' : 'Saved in this browser only.') + '</p>';
  // quiet on purpose: the release log is there for anyone curious, never pushed at you
  h += '<button class="wn-link" data-act="whatsnew">' + esc(appVersion() ? 'v' + appVersion() + ' · What’s new' : 'What’s new') + '</button>';
  return h;
}
function appVersion() { var m = document.querySelector('meta[name=app-version]'); return m ? m.content : ''; }
function whatsNewSheet() {
  var log = window.WHATS_NEW || [];
  var body = '<p class="note" style="margin-top:0">What has changed in 20bucks, newest first.</p>' + log.map(function (r) {
    var when = new Date(r.d + 'T00:00:00').toLocaleDateString('en-SG', { day: 'numeric', month: 'short', year: 'numeric' });
    return '<section class="wn"><p class="wn-meta">' + esc(when) + (r.v ? ' · v' + esc(r.v) : '') + '</p><h4>' + esc(r.title) + '</h4><ul>' +
      r.items.map(function (it) { return '<li>' + esc(it) + '</li>'; }).join('') + '</ul></section>';
  }).join('');
  openSheet('What’s new', body);
}
function cycleLabel(c) { return { 1: 'monthly', 3: 'quarterly', 6: 'every 6 months', 12: 'yearly' }[c] || 'every ' + c + ' months'; }
function subSuggestions() {
  var have = bag(); S.meta.subs.forEach(function (s) { have[s.name.toLowerCase()] = 1; });
  var g = bag();
  allTx().forEach(function (t) {
    if (t.t !== 'exp' || t.cat !== '🗓 Subscriptions' || !t.note) return;
    var k = t.note.trim(); if (have[k.toLowerCase()]) return;
    var o = g[k] || (g[k] = { note: k, count: 0, last: '', amt: 0 }); o.count++; if (t.d > o.last) { o.last = t.d; o.amt = t.amt; }
  });
  return Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return b.count - a.count || (a.last < b.last ? 1 : -1); });
}
function localTheme() { try { return LS.getItem('ledger-theme') || ''; } catch (e) { return ''; } }
function applyTheme() { var t = localTheme(); if (t) document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme'); }

function render() {
  if (isLocked() || store.mode === 'auth' || store.mode === 'connecting') {
    var recap = $('dialog.wr[open]');
    if (recap) recap.close();
  }
  if (isLocked()) { renderLock(); return; }
  // 'boot': the session check is still in flight, so there is nothing to show yet.
  // A signed-out open goes straight to the login page — the splash is earned only
  // once the person taps sign-in, or a returning session starts loading its data.
  if (store.mode === 'boot') return;
  if (!HIST.ready) { histSnap(); HIST.ready = true; }
  if (store.mode === 'connecting') { $('#app').innerHTML = renderConnecting(); return; }
  if (store.mode === 'auth') { $('#app').innerHTML = renderLogin(); wireLogin(); return; }
  var v, failed = null;
  try {
    v = UI.tab === 'activity' ? renderActivity() : UI.tab === 'pnl' ? renderAccounts() : UI.tab === 'more' ? renderMore() : UI.tab === 'insights' ? renderInsights() : UI.tab === 'ask' ? renderAsk() : renderHome();
  } catch (err) {
    // one broken screen must not lock you out of the rest of the app or your data
    failed = err; if (window.console) console.error(err);
    v = '<section class="blk"><div class="panel" style="padding:16px"><b>This screen couldn\'t load.</b>' +
      '<p class="note" style="margin:8px 0 12px">Your data is safe. Try another tab, or download a backup first if you want to be careful.</p>' +
      '<p class="note" style="margin:0 0 12px;word-break:break-word">' + esc(err && err.message || err) + '</p>' +
      '<div class="actions"><button class="btn ghost" data-act="export">Download backup</button><button class="btn" data-tab="home">Go to Month</button></div></div></section>';
  }
  // Startup redraws several times (saved copy, cloud data, sync, rates, the AI check). Only
  // arriving somewhere new replays entrance animations; a redraw that changes nothing is skipped.
  // (a chat switch on Ask is not an arrival: askPatch swaps the thread and keeps the message box)
  var viewKey = [UI.tab, UI.month, UI.insView, UI.acct].join('|'), arrive = viewKey !== render.key, html = v + nav();
  var syncText = store.mode === 'cloud' ? 'Synced' : store.mode === 'demo' ? 'Demo' : store.mode === 'local' ? 'On this device' : store.mode === 'cloud-offline' ? 'Offline, will sync' : store.mode === 'error' ? 'Sync problem' : '';
  render.key = viewKey; render.arrive = arrive;
  if (!arrive && html === render.html && !failed) { setSync(syncText); return; }
  if (!arrive && !failed && UI.tab === 'ask' && askPatch(v)) { render.html = html; setSync(syncText); askAfter(); return; }
  render.html = html;
  $('#app').innerHTML = '<main class="tab-' + UI.tab + (arrive ? ' arrive' : '') + '">' + v + '</main>' + nav();
  if (failed) { setSync(store.mode === 'cloud' ? 'Synced' : ''); return; }
  setSync(syncText);
  if (wrapPending) {
    wrapPending = false;
    if (Money.wrappedYear(today())) openWrapped(false);
    else toast('Wrapped returns in December.');
  }
  document.querySelectorAll('[data-fold]').forEach(function (d) {
    d.addEventListener('toggle', function () { UI.folds[d.dataset.fold] = d.open; });
  });
  if (UI.tab === 'insights') drawInsights();
  if (UI.tab === 'ask') { wireAsk(); askAfter(); } else if (wireAsk.off) { wireAsk.off(); wireAsk.off = null; }
  var cu = arrive && document.querySelector('[data-count]');
  if (cu && window.requestAnimationFrame && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
    var target = +cu.dataset.count, t0 = performance.now();
    (function step(now) { var k = Math.min(1, (now - t0) / 550), e = 1 - Math.pow(1 - k, 3); cu.textContent = Math.round(target * e).toLocaleString('en-SG'); if (k < 1) requestAnimationFrame(step); })(t0);
  }
  var q = $('#q'); if (q) q.addEventListener('input', function () { UI.q = q.value; var pos = q.selectionStart; render(); var q2 = $('#q'); q2.focus(); q2.setSelectionRange(pos, pos); });
  maybeFirstRun();
}

// ---------- sheets ----------
var dlg;
// Every sheet shares one <dialog>. Listeners a sheet adds to it while it is being set up
// belong to that sheet only: they end when the next sheet opens or this one closes,
// instead of piling up and acting on old data (or saving twice).
var sheetScope = null;
function scopeSheetListeners() {
  var add = dlg.addEventListener;
  dlg.addEventListener = function (type, fn, opts) {
    if (sheetScope) opts = Object.assign({}, typeof opts === 'object' ? opts : { capture: !!opts }, { signal: sheetScope.signal });
    return add.call(dlg, type, fn, opts);
  };
  // close fires a moment after closing; by then another sheet may have opened in its place, so leave that one's listeners alone
  add.call(dlg, 'close', function () { if (sheetScope && !dlg.open) { sheetScope.abort(); sheetScope = null; } });
}
function openSheet(title, body, onReady) {
  if (sheetScope) sheetScope.abort();
  var tb = $('#toast'); if (tb && tb.parentNode === dlg) document.body.appendChild(tb); // keep it out of the content being replaced
  dlg.innerHTML = '<div class="hd"><h3>' + esc(title) + '</h3><button data-close>Close</button></div><div class="bd">' + body + '</div>';
  dlg.setAttribute('aria-label', title);
  delete dlg.dataset.dirty;
  if (!dlg.open) { try { history.pushState({ sheet: 1, tab: UI.tab }, ''); } catch (e) { } dlg.showModal(); }
  sheetScope = new AbortController();
  if (onReady) onReady(dlg);
}
function closeSheet() { if (dlg.open) dlg.close(); }

// ---------- help guide and first-run tour ----------
function guideRow(ic, title, sub) {
  return '<div class="row">' + GICON[ic] + '<div class="l"><b>' + esc(title) + '</b><span style="white-space:normal">' + esc(sub) + '</span></div></div>';
}
function renderHelp() {
  var h = '<p class="note" style="margin-top:0">Everything here works offline. Your data is saved to your account, and no other account can see it.</p>';
  h += '<section class="blk"><h2>Getting started</h2><div class="panel">' +
    ((window.LEDGER_CONFIG || {}).googleClientId ? guideRow('sparkles', 'Sign in with Google or email', 'Tap Continue with Google, or get a one-time code by email. No password either way. Each new code replaces the previous one, so use the latest email.') : guideRow('sparkles', 'Sign in with your email', 'A one-time code arrives by email — no password. Each new code replaces the previous one, so use the latest email.')) +
    guideRow('plus', 'Add your first entry', 'Tap the + button, choose income or spending, and pick a category. Type a short note if you want. That is the whole habit.') +
    guideRow('wallet', 'Wallets and PayLater', 'Add each wallet (cash, bank, card) when you log an entry. PayLater providers track what you owe until you pay it back.') +
    '</div></section>';
  h += '<section class="blk"><h2>Make it yours</h2><div class="panel">' +
    guideRow('tags', 'Categories, notes and tags', 'Settings → Categories and tags. Tag entries with people to split bills, or with projects. Repeated notes can become auto-tag rules.') +
    guideRow('piggy', 'Budgets', 'Settings → Budgets sets a monthly cap per category. The Month screen shows how close you are.') +
    guideRow('repeat', 'Subscriptions', 'Log recurring charges under the Subscriptions category; the app suggests the ones you forgot to record.') +
    '</div></section>';
  h += '<section class="blk"><h2>Money beyond spending</h2><div class="panel">' +
    guideRow('landmark', 'Investments — Accounts tab', 'Prop firm, broker and poker results are logged as entries. Pick cash or accrual basis in Settings → Investment accounting.') +
    guideRow('scale', 'Debts', 'Money you owe or are owed, with due dates and reminders.') +
    guideRow('clip', 'Balance checks', 'Count your wallets now and then. The app compares the total with your entries and flags the difference. Set a reminder so it happens weekly.') +
    '</div></section>';
  h += '<section class="blk"><h2>Bring in old data</h2><div class="panel">' +
    guideRow('fileup', 'Grab or bank statement', 'Settings → Grab or bank statement reads Excel, CSV, PDF or pasted text, including PayLater. Imported rows wait for your review before they count.') +
    guideRow('upload', 'Money Manager export', 'Settings → Money Manager export reads your old .xlsx and replaces anything imported from it before.') +
    guideRow('table', 'Clean up in a spreadsheet', 'Export to CSV, fix things in Excel or Sheets, then bring the file back.') +
    '</div></section>';
  h += '<section class="blk"><h2>See the picture</h2><div class="panel">' +
    guideRow('chart', 'Month and Activity', 'Month shows this month at a glance. Activity lists every entry with filters by category, wallet and date.') +
    guideRow('bulb', 'Insights', 'Trends, biggest categories, saving rate and pace — switch views at the top of the tab.') +
    guideRow('ask', 'Ask — AI assistant', 'Off until you turn it on in Settings → AI assistant. Ask questions about your money, or let it review new entries weekly. Questions send your data to the AI model; the weekly review sends the new entries, the type of each category, and your usual patterns for those notes and categories from your older entries.') +
    '</div></section>';
  h += '<section class="blk"><h2>Keep it safe</h2><div class="panel">' +
    guideRow('lock', 'App lock', 'Settings → App lock asks for a PIN — or Face ID on phones that have it — every time the app opens.') +
    guideRow('download', 'Backup', 'Settings → Download a backup saves everything as one file. Do it after a big import.') +
    guideRow('rotate', 'Restore', 'Restore a backup replaces everything you have now — but the current state is kept as a restore point first.') +
    guideRow('shield', 'Privacy', 'Your data is saved to your account and each account sees only its own. Signing out wipes the copy on the phone. The AI key stays on the server, never in this app.') +
    '</div></section>';
  h += '<div class="actions"><button class="btn ghost" data-act="tour">Replay the welcome tour</button></div>';
  return h;
}
function helpSheet() { openSheet('Help and guide', renderHelp()); }
var TOUR = [
  { ic: 'sparkles', t: 'Welcome to 20bucks', s: 'Everything you add is saved to your account, and only you can see it.' },
  { ic: 'plus', t: 'Log every entry with +', s: 'Tap the + button for income or spending: amount, category, a short note, tags for people or projects, and the wallet it came from. Two minutes a day is enough.' },
  { ic: 'chart', t: 'Watch it add up', s: 'Month shows this month at a glance and Insights draws the trends. Ask answers questions in plain language. It is off until you turn it on in Settings.' },
  { ic: 'lock', t: 'Lock the door', s: 'Settings → App lock turns on a PIN or Face ID, and Settings → Download a backup keeps a copy of everything as one file. Both take a minute.' }
];
function tourSheet(i) {
  i = i || 0;
  var st = TOUR[i], last = i === TOUR.length - 1;
  var body = '<div class="tour">' +
    '<div class="tour-ic">' + GICON[st.ic] + '</div>' +
    '<h4>' + esc(st.t) + '</h4>' +
    '<p class="note">' + esc(st.s) + '</p>' +
    '<div class="tour-dots">' + TOUR.map(function (_, k) { return '<i' + (k === i ? ' class="on"' : '') + '></i>'; }).join('') + '</div>' +
    '<div class="actions">' +
    (i > 0 ? '<button class="btn ghost" data-tback>Back</button>' : '<button class="btn ghost" data-tskip>Skip tour</button>') +
    '<button class="btn" data-tnext>' + (last ? 'Done' : 'Next') + '</button>' +
    '</div></div>';
  openSheet(i === 0 ? 'Welcome' : 'Getting started, step ' + (i + 1) + ' of ' + TOUR.length, body, function (el) {
    var nx = el.querySelector('[data-tnext]'), bk = el.querySelector('[data-tback]'), sk = el.querySelector('[data-tskip]');
    if (nx) nx.addEventListener('click', function () { if (last) closeSheet(); else tourSheet(i + 1); });
    if (bk) bk.addEventListener('click', function () { tourSheet(i - 1); });
    if (sk) sk.addEventListener('click', function () { closeSheet(); });
  });
}
// Shown once per device, after the first real screen — never over the lock or login screen.
function maybeFirstRun() {
  // startup draws once while still 'connecting', before we know you're signed out; wait until you're in
  if (store.mode !== 'cloud' && store.mode !== 'cloud-offline' && store.mode !== 'local') return;
  var seen = false;
  try { seen = !!LS.getItem('ledger-seen-help'); } catch (e) { }
  if (seen) return;
  try { LS.setItem('ledger-seen-help', '1'); } catch (e) { }
  tourSheet(0);
}

// Notes you have written before, most used and most recent first.
function noteIndex() {
  var g = bag();
  allTx().forEach(function (t) {
    var n = (t.note || '').trim(); if (n.length < 2) return;
    var k = n.toLowerCase(), o = g[k] || (g[k] = { note: n, n: 0, last: '', tx: t });
    o.n++; if (t.d > o.last) { o.last = t.d; o.note = n; o.tx = t; }
  });
  return Object.keys(g).map(function (k) { return g[k]; });
}
function noteSuggest(q, cat, type) {
  q = (q || '').trim().toLowerCase();
  var list = noteIndex().filter(function (o) { return o.tx.t === type; });
  if (q) list = list.filter(function (o) { return o.note.toLowerCase().indexOf(q) > -1 && o.note.toLowerCase() !== q; });
  else if (cat) list = list.filter(function (o) { return o.tx.cat === cat; });
  return list.sort(function (a, b) {
    if (q) {
      var ap = a.note.toLowerCase().indexOf(q) === 0, bp = b.note.toLowerCase().indexOf(q) === 0;
      if (ap !== bp) return ap ? -1 : 1;
    }
    return b.n - a.n || (a.last < b.last ? 1 : -1);
  }).slice(0, 6);
}
// Your wallets plus PayLater providers, as one choice. Only what you have created is shown.
function wallets() {
  var w = S.meta.accounts.filter(function (a) { return !a.liability; }).map(function (a) { return a.name; });
  if (!w.length) { S.meta.accounts.push({ name: 'Cash', liability: false }); w = ['Cash']; } // something to pay with
  return w;
}
function defWallet() { var w = wallets(); return w.indexOf(S.meta.lastAcct) > -1 ? S.meta.lastAcct : w[0]; }
function ensureWallet(n) { if (n && !S.meta.accounts.some(function (a) { return a.name === n; })) { S.meta.accounts.push({ name: n, liability: false }); mark('meta'); } }
function payChips(t) {
  var cur = t.pm === 'later' ? 'later:' + provOf(t) : 'acct:' + (t.acct || defWallet());
  var h = wallets().map(function (w) { return '<button class="chip" data-pay="acct:' + esc(w) + '" aria-pressed="' + (cur === 'acct:' + w) + '">' + esc(w) + '</button>'; }).join('');
  if (t.t !== 'inc') h += providers().map(function (p) { return '<button class="chip pl" data-pay="later:' + esc(p.name) + '" aria-pressed="' + (cur === 'later:' + p.name) + '">' + esc(p.name) + '</button>'; }).join('');
  return h + '<button class="chip" data-pay="new">+ Wallet</button>';
}
function txSheet(existing, asNew) {
  if (existing && existing.propOf && !asNew) {
    var src = S.ledger.filter(function (e) { return e.id === existing.propOf; })[0];
    if (src) { ledgerSheet({ entry: src }); return; }
  }
  if (asNew) { var seed = existing; existing = null; }
  var t = existing ? JSON.parse(JSON.stringify(existing)) : asNew ? seed : { id: uid(), d: today(), t: 'exp', amt: 0, cat: '', sub: '', note: '', tags: [], src: 'app' };
  t.sub = cleanSub(t.sub);
  if (!existing && t.pm !== 'later' && !t.acct) t.acct = defWallet();
  var moreOpen = !!((existing || asNew) && (t.sub || (t.tags || []).length || t.split || (existing && t.d !== today())));
  function subChips() {
    if (!t.cat) return '<p class="note" style="margin:0">Pick a category first.</p>';
    var ss = subsFor(t.cat);
    if (!ss.length) return '<p class="note" style="margin:0">No subcategories saved for this category yet.</p>';
    return ss.map(function (x) { return '<button class="chip" data-subpick="' + esc(x) + '" aria-pressed="' + (t.sub === x) + '">' + esc(x) + '</button>'; }).join('');
  }
  var showAllCats = true; // every category visible, as before
  function catChips() {
    var all = S.meta.cats.filter(function (c) { return c.type === t.t; }).map(function (c) { return c.name; }), list = all;
    if (!showAllCats && all.length > 8) {
      // the six you have used most in the last four months, plus whatever is already picked
      var since = addDays(today(), -120), n = bag();
      allTx().forEach(function (x) { if (x.t === t.t && x.d >= since && x.cat) n[x.cat] = (n[x.cat] || 0) + 1; });
      list = all.slice().sort(function (a, b) { return (n[b] || 0) - (n[a] || 0) || all.indexOf(a) - all.indexOf(b); }).slice(0, 6);
      if (t.cat && list.indexOf(t.cat) < 0) list.push(t.cat);
    }
    return list.map(function (c) { return '<button class="chip" data-cat="' + esc(c) + '" aria-pressed="' + (t.cat === c) + '">' + esc(c) + '</button>'; }).join('') +
      (list.length < all.length ? '<button class="chip ghost" data-catmore>More (' + (all.length - list.length) + ')</button>' : '');
  }
  function tagChips() {
    return S.meta.tags.map(function (g) { var pp = isPersonTag(g); return '<button class="chip' + (pp ? ' rose' : '') + '" data-tag="' + esc(g) + '" aria-pressed="' + (t.tags.indexOf(g) > -1) + '">' + (pp ? 'With ' : '') + esc(g) + '</button>'; }).join('');
  }
  var body = '<div class="seg" id="tt"><button data-t="exp" aria-pressed="' + (t.t === 'exp') + '">Expense</button><button data-t="inc" aria-pressed="' + (t.t === 'inc') + '">Income</button>' +
    (existing ? '' : '<button data-t="move" aria-pressed="false">Move money</button>') +
    (t.t === 'adj' ? '<button data-t="adj" aria-pressed="true">Adjustment</button>' : '') + '</div>' +
    calcField('amt', t.calc || (t.amt ? t.amt : '')) +
    '<div class="fromusd" id="fromusd"><button type="button" class="linkbtn" id="fromusdgo">Convert from US$</button></div>' +
    '<label class="f" id="catl">Category</label><div class="wrap" id="cats" role="group" aria-labelledby="catl">' + catChips() + '</div>' +
    '<label class="f" for="sub">Subcategory</label><input class="t" id="sub" value="' + esc(t.sub || '') + '" placeholder="e.g. Grab, drinks, with friends" autocomplete="off">' +
    '<div class="wrap" id="subchips" style="margin-top:7px">' + subChips() + '</div>' +
    '<label class="f" id="tagl">Tags</label><div class="wrap" id="tags" role="group" aria-labelledby="tagl">' + tagChips() + '</div>' +
    '<label class="f">Did you pay for other people?</label><div class="seg" id="sp"><button data-sp="0" aria-pressed="' + !t.split + '">Just me</button><button data-sp="1" aria-pressed="' + !!t.split + '">I paid for others</button></div>' +
    '<div id="spbox"' + (t.split ? '' : ' hidden') + '><label class="f" for="mine">My share</label><input class="t" id="mine" inputmode="decimal" value="' + (t.split ? t.split.mine : '') + '" placeholder="e.g. 30">' +
    '<div class="wrap" style="margin-top:7px"><button class="chip" id="mine0">None of it is mine</button><button class="chip" id="minehalf">Half</button></div>' +
    '<label class="f">Who owes you the rest</label><div class="wrap" id="spwho"></div>' +
    '<p class="note" id="spmsg"></p></div>' +
    '<label class="f" id="pml">' + (t.t === 'inc' ? 'Received into' : 'Paid with') + '</label><div class="wrap" id="pm" role="group" aria-labelledby="pml">' + payChips(t) + '</div>' +
    '<div id="instbox"' + (t.pm === 'later' ? '' : ' hidden') + '><label class="f">How it gets paid</label><div class="seg" id="instn">' +
      [1, 3, 4, 6, 12].map(function (n) { return '<button data-in="' + n + '" aria-pressed="' + (((t.inst && t.inst.n) || 1) === n) + '">' + (n === 1 ? 'Next month' : n + ' months') + '</button>'; }).join('') +
      '<button data-in="custom" aria-pressed="' + (t.inst && [1, 3, 4, 6, 12].indexOf(t.inst.n) < 0) + '">Custom</button></div>' +
      '<div id="instcbox"' + (t.inst && [1, 3, 4, 6, 12].indexOf(t.inst.n) < 0 ? '' : ' hidden') + ' style="display:flex;gap:8px;align-items:center;margin:8px 0 4px"><input class="t" id="instc" inputmode="numeric" style="max-width:110px" value="' + (t.inst && [1, 3, 4, 6, 12].indexOf(t.inst.n) < 0 ? t.inst.n : '') + '" placeholder="e.g. 8" aria-label="Number of months"><span class="note" style="margin:0">months</span></div>' +
      '<div class="seg" id="insts"' + (t.inst && t.inst.n > 1 ? '' : ' hidden') + '><button data-is="0" aria-pressed="' + !(t.inst && t.inst.start) + '">First in this bill</button><button data-is="1" aria-pressed="' + !!(t.inst && t.inst.start) + '">First in next bill</button></div>' +
      '<div id="instfeebox"' + (t.inst && t.inst.n > 1 ? '' : ' hidden') + '><label class="f" for="instfee">Interest or fee on this plan, in total</label>' +
      '<input class="t" id="instfee" inputmode="decimal" value="' + (t.inst && t.inst.fee ? t.inst.fee : '') + '" placeholder="0.00 if it is interest-free"></div>' +
      '<p class="note" id="instmsg" style="margin-top:0"></p></div>' +
    '<label class="f" for="note">What was it?</label><input class="t" id="note" value="' + esc(t.note) + '" placeholder="e.g. Chicken rice, Grab home" autocomplete="off" enterkeyhint="done">' +
    '<div class="wrap" id="nsug" style="margin-top:7px"></div>' +
    '<label class="f" for="dt">Date</label><input class="t" type="date" id="dt" value="' + t.d + '">' +
    '<div class="actions sticky">' + (existing ? '<button class="btn danger" id="del">Delete</button>' : '') + '<button class="btn" id="save">' + (existing ? 'Save changes' : 'Add') + '</button></div>';
  openSheet(existing ? 'Edit transaction' : 'New transaction', body, function (el) {
    // anything typed or picked from here on makes closing ask first
    el.addEventListener('input', function () { dlg.dataset.dirty = '1'; });
    el.addEventListener('click', function (e) { if (e.target.closest('.chip,.seg button')) dlg.dataset.dirty = '1'; });
    if (!existing) setTimeout(function () { $('#amt', el).focus(); }, 50);
    wireCalc(el, 'amt', function () { if (typeof drawInst === 'function') { try { drawInst(); drawWho(); } catch (x) { } } });
    $('#tt', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-t]'); if (!b) return;
      if (b.dataset.t === 'move') { closeSheet(); moveSheet(); return; }
      t.t = b.dataset.t; t.cat = '';
      if (t.t === 'inc' && t.pm === 'later') { delete t.pm; delete t.plp; delete t.inst; t.acct = defWallet(); }
      $('#pml', el).textContent = t.t === 'inc' ? 'Received into' : 'Paid with'; $('#pm', el).innerHTML = payChips(t); $('#instbox', el).hidden = t.pm !== 'later';
      el.querySelectorAll('#tt button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
      $('#cats', el).innerHTML = catChips();
    });
    // opening More details brings its fields into view instead of leaving them under the Add bar
    var tm = $('#txmore', el); if (tm) tm.addEventListener('toggle', function () { if (this.open) this.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
    $('#fromusdgo', el).addEventListener('click', function () {
      var box = $('#fromusd', el);
      box.innerHTML = '<span>US$</span><input class="t" id="usdin" inputmode="decimal" placeholder="0.00" aria-label="Amount in US$"><span id="usdout" class="note"></span>';
      var inp = $('#usdin', el); inp.focus();
      function go() {
        var u = calcVal(inp.value), r = usdRate();
        if (!r) { $('#usdout', el).textContent = 'Loading today\u2019s rate\u2026'; refreshRates(true).then(function () { if (usdRate()) go(); else $('#usdout', el).textContent = 'Rate unavailable offline'; }); return; }
        $('#usdout', el).textContent = u > 0 ? '= ' + money(u * r) + ' at ' + (+r).toFixed(4) : 'US$1 = S$' + (+r).toFixed(4);
        if (u > 0) { var a = $('#amt', el); a.value = r2(u * r); a.dispatchEvent(new Event('input', { bubbles: true })); }
      }
      inp.addEventListener('input', go); go();
    });
    function drawMore() {
      if (!$('#moresum', el) || !$('#dt', el)) return; // sheet already closed or replaced
      var bits = [], d = $('#dt', el).value || today();
      if (d !== today()) bits.push(dayLabel(d));
      if (t.sub) bits.push(t.sub);
      (t.tags || []).forEach(function (g) { bits.push(isPersonTag(g) ? 'with ' + g : g); });
      if (!$('#spbox', el).hidden) bits.push('split' + (spWho ? ' with ' + spWho : ''));
      $('#moresum', el).textContent = bits.length ? bits.join(' \u00b7 ') : 'Today. Subcategory, tags, split';
    }
    el.addEventListener('click', function () { setTimeout(drawMore, 0); });
    el.addEventListener('input', function () { setTimeout(drawMore, 0); });
    el.addEventListener('change', function () { setTimeout(drawMore, 0); });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing && e.target && (e.target.id === 'amt' || e.target.id === 'note')) { e.preventDefault(); $('#save', el).click(); }
    });
    $('#cats', el).addEventListener('click', function (e) {
      if (e.target.closest('[data-catmore]')) { showAllCats = true; $('#cats', el).innerHTML = catChips(); return; }
      var b = e.target.closest('[data-cat]'); if (!b) return; t.cat = b.dataset.cat;
      el.querySelectorAll('#cats .chip').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
      var pt = personTag(); if (t.cat === '💝 Dates' && pt && t.tags.indexOf(pt) < 0) { t.tags.push(pt); $('#tags', el).innerHTML = tagChips(); }
      $('#subchips', el).innerHTML = subChips();
      drawSug();
    });
    $('#tags', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-tag]'); if (!b) return; var g = b.dataset.tag, i = t.tags.indexOf(g);
      if (i > -1) t.tags.splice(i, 1); else t.tags.push(g); b.setAttribute('aria-pressed', i < 0);
    });
    $('#subchips', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-subpick]'); if (!b) return;
      t.sub = b.dataset.subpick; $('#sub', el).value = t.sub; $('#subchips', el).innerHTML = subChips();
    });
    $('#sub', el).addEventListener('input', function () { t.sub = cleanSub(this.value); });
    function drawInst() {
      var n = (t.inst && t.inst.n) || 1, a = calcVal($('#amt', el).value);
      $('#insts', el).hidden = n < 2; $('#instfeebox', el).hidden = n < 2;
      var fee = calcVal(($('#instfee', el) || {}).value); if (!(fee > 0)) fee = 0;
      var custom = n > 1 && [3, 4, 6, 12].indexOf(n) < 0 || UI.instCustom;
      el.querySelectorAll('#instn button').forEach(function (x) { x.setAttribute('aria-pressed', x.dataset.in === 'custom' ? !!custom : (!custom && +x.dataset.in === n)); });
      $('#instcbox', el).hidden = !custom;
      el.querySelectorAll('#insts button').forEach(function (x) { x.setAttribute('aria-pressed', +x.dataset.is === ((t.inst && t.inst.start) || 0)); });
      $('#instmsg', el).textContent = n < 2 ? 'Paid in full with the next ' + provOf(t) + ' bill, like a ride.' : (a > 0 ? n + ' monthly instalments of ' + money(r2((a + fee) / n)) + (fee ? ', including ' + money(fee) + ' interest (' + (fee / a * 100).toFixed(1) + '% on top)' : '') + '. ' : '') +
        'The full amount counts as spending today and is owed to ' + provOf(t) + ' straight away; each bill then asks for one instalment.';
    }
    UI.instCustom = !!(t.inst && [1, 3, 4, 6, 12].indexOf(t.inst.n) < 0);
    $('#instc', el).addEventListener('input', function () {
      var v = parseInt(this.value, 10); if (v >= 2 && v <= 60) t.inst = { n: v, start: (t.inst && t.inst.start) || 0, fee: t.inst && t.inst.fee }; drawInst();
    });
    $('#instn', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-in]'); if (!b) return;
      if (b.dataset.in === 'custom') { UI.instCustom = true; drawInst(); $('#instc', el).focus(); return; }
      UI.instCustom = false; var n = +b.dataset.in;
      if (n < 2) delete t.inst; else t.inst = { n: n, start: (t.inst && t.inst.start) || 0 };
      drawInst();
    });
    $('#insts', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-is]'); if (!b || !t.inst) return; t.inst.start = +b.dataset.is; drawInst();
    });
    el.addEventListener('input', function (e) { if (e.target.id === 'amt' || e.target.id === 'instfee') drawInst(); });
    drawInst();
    var spWho = t.split ? t.split.person : '';
    function whoList() {
      var ps = {}; S.debts.forEach(function (d) { ps[d.person] = 1; });
      if (spWho) ps[spWho] = 1;
      return Object.keys(ps);
    }
    function drawWho() {
      var box = $('#spwho', el); if (!box) return;
      box.innerHTML = whoList().map(function (n) { return '<button class="chip" data-spw="' + esc(n) + '" aria-pressed="' + (spWho === n) + '">' + esc(n) + '</button>'; }).join('') +
        '<button class="chip" data-spw="__new">Someone else\u2026</button>';
      var mine = parseFloat(($('#mine', el) || {}).value), full = calcVal($('#amt', el).value);
      $('#spmsg', el).textContent = !(full > 0) ? 'Enter the total you paid above, and your share here.'
        : mine === 0 ? 'None of this is your spending. The full ' + money(full) + ' is owed to you by ' + (spWho || 'them') + '.'
        : (mine > 0 && full > mine) ? money(full - mine) + ' goes to ' + (spWho || 'them') + ' as money owed to you, and only ' + money(mine) + ' counts as your spending.'
        : 'Enter the total you paid above, and your share here.';
    }
    $('#sp', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-sp]'); if (!b) return;
      var on = b.dataset.sp === '1';
      el.querySelectorAll('#sp button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
      $('#spbox', el).hidden = !on; if (!on) t.split = null; drawWho();
    });
    el.addEventListener('input', function (e) { if (e.target.id === 'mine' || e.target.id === 'amt') drawWho(); });
    $('#mine0', el).addEventListener('click', function () { $('#mine', el).value = '0'; drawWho(); });
    $('#minehalf', el).addEventListener('click', function () {
      var full = calcVal($('#amt', el).value); if (full > 0) $('#mine', el).value = r2(full / 2); drawWho();
    });
    $('#spwho', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-spw]'); if (!b) return;
      if (b.dataset.spw === '__new') { var n = (prompt('Who owes you the rest?') || '').trim(); if (!n) return; spWho = n; }
      else spWho = b.dataset.spw;
      drawWho();
    });
    drawWho();
    setTimeout(drawMore, 0);
    var noteEl = $('#note', el), sug = $('#nsug', el);
    function drawSug() {
      var list = noteSuggest(noteEl.value, t.cat, t.t);
      sug.innerHTML = list.map(function (o, i) {
        return '<button class="chip" data-sug="' + i + '">' + esc(o.note.length > 28 ? o.note.slice(0, 27) + '…' : o.note) + '</button>';
      }).join('');
      sug.querySelectorAll('[data-sug]').forEach(function (b) {
        b.addEventListener('click', function () {
          var o = list[+b.dataset.sug];
          noteEl.value = o.note;
          if (!t.cat) {
            // borrow only the category: who paid and who you were with are today's facts, not last time's
            t.cat = o.tx.cat; t.sub = cleanSub(o.tx.sub);
            $('#cats', el).innerHTML = catChips();
            $('#sub', el).value = t.sub; $('#subchips', el).innerHTML = subChips();
            clearNeed();
            var cats = $('#cats', el); cats.classList.remove('filled'); void cats.offsetWidth; cats.classList.add('filled');
            var fl = $('#fromlast', el);
            if (!fl) { fl = document.createElement('p'); fl.id = 'fromlast'; fl.className = 'fromlast'; sug.parentNode.insertBefore(fl, sug.nextSibling); }
            fl.innerHTML = 'Category from last time: <b>' + esc(plain(t.cat)) + '</b>' + (t.sub ? ' \u00b7 ' + esc(t.sub) : '') + ' <button type="button" class="linkbtn" id="fromlastx">Undo</button>';
            $('#fromlastx', el).addEventListener('click', function () {
              t.cat = ''; t.sub = ''; $('#cats', el).innerHTML = catChips(); $('#sub', el).value = ''; $('#subchips', el).innerHTML = subChips(); fl.remove(); drawSug();
            });
          }
          drawSug();
        });
      });
    }
    noteEl.addEventListener('input', drawSug);
    drawSug();
    $('#pm', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-pay]'); if (!b) return; var v = b.dataset.pay;
      if (v === 'new') { var n = (prompt('Name the wallet or account, e.g. YouTrip, PayLah, UOB') || '').trim(); if (!n) return; ensureWallet(n); v = 'acct:' + n; }
      if (v.indexOf('later:') === 0) { t.pm = 'later'; t.plp = v.slice(6); delete t.acct; }
      else { delete t.pm; delete t.plp; delete t.inst; t.acct = v.slice(5); }
      $('#pm', el).innerHTML = payChips(t);
      $('#instbox', el).hidden = t.pm !== 'later'; drawInst();
    });
    var okSig = '';
    // what's missing is said next to the field, in view, not in a message elsewhere
    function need(box, label, msg, focusEl) {
      clearNeed();
      box.classList.add('need'); if (label) label.classList.add('need');
      var p = document.createElement('p'); p.className = 'fielderr'; p.setAttribute('role', 'alert'); p.textContent = msg;
      box.parentNode.insertBefore(p, box.nextSibling);
      box.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (focusEl) focusEl.focus({ preventScroll: true });
    }
    function clearNeed() {
      el.querySelectorAll('.need').forEach(function (x) { x.classList.remove('need'); });
      el.querySelectorAll('.fielderr').forEach(function (x) { x.remove(); });
    }
    el.addEventListener('click', function (e) { if (e.target.closest('[data-cat],[data-spw]')) { clearNeed(); var fl = $('#fromlast', el); if (fl && e.target.closest('[data-cat]')) fl.remove(); } });
    el.addEventListener('input', function (e) { if (e.target.id === 'amt') clearNeed(); });
    $('#save', el).addEventListener('click', function () {
      var a = calcVal($('#amt', el).value);
      if (!(a > 0)) { need($('#amt', el).closest('.amt-in'), null, 'Enter an amount to save this.', $('#amt', el)); return; }
      if (!t.cat) { need($('#cats', el), $('#catl', el), 'Pick a category to save this.', $('#cats .chip', el)); return; }
      t.amt = r2(a); t.note = $('#note', el).value.trim(); t.d = $('#dt', el).value || today();
      t.sub = cleanSub($('#sub', el).value);
      if (t.pm === 'later') delete t.acct; else { t.acct = t.acct || defWallet(); ensureWallet(t.acct); S.meta.lastAcct = t.acct; }
      var ex = exprOf($('#amt', el)); if (ex) t.calc = ex.replace(/\s+/g, ''); else delete t.calc;
      // looks like a slip? say so once before saving; tapping again saves it as it is
      var doubts = txDoubts(t, noteHabits(), true);
      if (allTx().some(function (x) { return x.id !== t.id && (!existing || x.id !== existing.id) && x.t === t.t && x.d === t.d && Math.abs(x.amt - t.amt) < 0.005 && noteKey(x.note || x.cat) === noteKey(t.note || t.cat); }))
        doubts.push({ kind: 'dup', msg: 'You already logged ' + money(t.amt) + (t.note ? ' for ' + t.note : '') + ' on this day.' });
      var sig = doubts.map(function (d) { return d.msg; }).join('|');
      if (doubts.length && okSig !== sig) {
        okSig = sig;
        var w = $('#savewarn', el), acts = $('#save', el).parentNode;
        if (!w) { w = document.createElement('div'); w.id = 'savewarn'; w.className = 'savewarn'; w.setAttribute('role', 'alert'); acts.parentNode.insertBefore(w, acts); }
        w.innerHTML = doubts.map(function (d) { return '<p>' + esc(d.msg) + '</p>'; }).join('') +
          doubts.filter(function (d) { return d.fix && d.fix.amt; }).map(function (d) { return '<button class="chip sm" data-useamt="' + d.fix.amt + '">Use ' + money(d.fix.amt) + '</button>'; }).join('');
        w.querySelectorAll('[data-useamt]').forEach(function (b) {
          b.addEventListener('click', function () { var inp = $('#amt', el); inp.value = b.dataset.useamt; inp.dispatchEvent(new Event('input', { bubbles: true })); okSig = ''; w.remove(); $('#save', el).textContent = existing ? 'Save changes' : 'Add'; });
        });
        $('#save', el).textContent = existing ? 'Save anyway' : 'Add anyway';
        if (w.scrollIntoView) w.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }
      (function () {
        var rt = ruleTags(t), had = existing ? (existing.tags || []) : [];
        t.untag = (t.untag || []).filter(function (g) { return t.tags.indexOf(g) < 0; });
        rt.forEach(function (g) {
          if (t.tags.indexOf(g) > -1) return;
          if (had.indexOf(g) > -1) t.untag.push(g);          // you took it off: keep it off
          else if (t.untag.indexOf(g) < 0) t.tags.push(g);    // new match: tag it
        });
        if (!t.untag.length) delete t.untag;
      })();
      if (t.inst && t.inst.n > 1) { var ifee = calcVal($('#instfee', el).value); if (ifee > 0) t.inst.fee = r2(ifee); else delete t.inst.fee; }
      var mineV = parseFloat(($('#mine', el) || {}).value);
      if (!$('#spbox', el).hidden && mineV >= 0 && mineV < t.amt) {
        if (!spWho) { var tmo = $('#txmore', el); if (tmo) tmo.open = true; need($('#spwho', el), null, 'Say who owes you the rest.', $('#spwho .chip', el)); return; }
        t.split = { mine: r2(mineV), person: spWho };
      } else t.split = null;
      if (existing) removeTx(existing);
      syncSplitDebt(t);
      syncInstFee(t);
      var m = monthOf(t.d); (S.tx[m] = S.tx[m] || []).push(t);
      rememberSub(t.cat, t.sub); mark('meta'); markMonth(m);
      closeSheet(); render();
      var said = [money(t.amt) + (t.note ? ' ' + t.note : ''), plain(t.cat), t.pm === 'later' ? provOf(t) : t.acct]
        .concat((t.tags || []).map(function (g) { return isPersonTag(g) ? 'with ' + g : g; })).filter(Boolean);
      toastUndo((existing ? 'Saved ' : 'Added ') + said.join(' \u00b7 '));
    });
    if (existing) $('#del', el).addEventListener('click', function () { snapshot(); removeTx(existing); closeSheet(); render(); toastUndo('Transaction deleted'); });
  });
}
function accountNames() {
  var ns = S.meta.accounts.map(function (a) { return a.name; });
  ['from', 'to'].forEach(function (k) { allTx().forEach(function (t) { if (t.t === 'xfer' && t[k] && ns.indexOf(t[k]) < 0) ns.push(t[k]); }); });
  S.ledger.forEach(function (e) { if (e.acct && ns.indexOf(e.acct) < 0) ns.push(e.acct); });
  return ns;
}
function acctSelect(id, chosen, blank, spendable) {
  var ns = accountNames();
  if (spendable) ns = ns.filter(function (n) { var a = S.meta.accounts.filter(function (x) { return x.name === n; })[0]; return !(a && a.liability); });
  return '<select class="t" id="' + id + '"><option value="">' + esc(blank || 'Not tracked') + '</option>' +
    ns.map(function (n) { return '<option' + (n === chosen ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') +
    '<option value="__new">New account\u2026</option></select>';
}
function wireAcct(el, id, onPick) {
  var sel = $('#' + id, el);
  sel.addEventListener('change', function () {
    if (sel.value === '__new') {
      var n = (prompt('Name the account, e.g. DBS, Cash, GrabPay') || '').trim();
      if (!n) { sel.value = ''; if (onPick) onPick(''); return; }
      if (!S.meta.accounts.some(function (a) { return a.name === n; })) { S.meta.accounts.push({ name: n, liability: false }); mark('meta'); }
      sel.innerHTML = acctSelect(id, n).replace(/^<select[^>]*>/, '').replace(/<\/select>$/, '');
      sel.value = n;
    }
    if (onPick) onPick(sel.value);
  });
  return sel;
}
// A move between your own accounts changes nothing overall, but the history is
// useless without knowing where the money went, so it is recorded with both ends.
function xferSheet(existing) {
  var t = existing ? Object.assign({}, existing) : { id: uid(), d: today(), t: 'xfer', amt: 0, from: '', to: '', note: '', src: 'app' };
  var body = calcField('amt', t.amt || '') +
    '<label class="f" for="xf">Out of</label>' + acctSelect('xf', t.from, 'Choose an account') +
    '<label class="f" for="xt">In to</label>' + acctSelect('xt', t.to, 'Choose an account') +
    '<label class="f" for="xn">Note</label><input class="t" id="xn" value="' + esc(t.note) + '" placeholder="e.g. ATM withdrawal, wallet top up">' +
    '<label class="f" for="xd">Date</label><input class="t" type="date" id="xd" value="' + t.d + '">' +
    '<p class="note">Not spending and not income. It only shows in your history and in the balance check.</p>' +
    '<div class="actions">' + (existing ? '<button class="btn danger" id="xdel">Delete</button>' : '') + '<button class="btn" id="xs">Save</button></div>';
  openSheet(existing ? 'Edit transfer' : 'Move between my accounts', body, function (el) {
    wireAcct(el, 'xf'); wireAcct(el, 'xt'); wireCalc(el, 'amt');
    $('#xs', el).addEventListener('click', function () {
      var a = calcVal($('#amt', el).value);
      if (!(a > 0)) { toast('Enter an amount'); return; }
      var f = $('#xf', el).value, to = $('#xt', el).value;
      if (!f || !to) { toast('Pick both accounts'); return; }
      if (f === to) { toast('Pick two different accounts'); return; }
      if (existing) removeTx(existing);
      t.amt = r2(a); t.from = f; t.to = to; t.note = $('#xn', el).value.trim(); t.d = $('#xd', el).value || today();
      var m = monthOf(t.d); (S.tx[m] = S.tx[m] || []).push(t); markMonth(m);
      closeSheet(); render(); toast('Transfer recorded');
    });
    var dl = $('#xdel', el); if (dl) dl.addEventListener('click', function () { removeTx(existing); closeSheet(); render(); toastUndo('Transfer deleted'); });
  });
}

// ---------- amount calculator ----------
// Amount fields accept sums like 12.50+8.90+3, so one entry can bundle several
// purchases. Evaluated with a tiny parser (numbers and + - x / only), never eval().
function calcVal(str) {
  var s = String(str == null ? '' : str).replace(/[,\s$]/g, '').replace(/[x\u00d7]/gi, '*').replace(/\u00f7/g, '/').replace(/[\u2212\u2013]/g, '-');
  if (!s) return NaN;
  if (!/^[0-9.+\-*/()]+$/.test(s)) return NaN;
  var i = 0;
  function num() {
    var m = /^\d*\.?\d+|^\d+\.?/.exec(s.slice(i)); if (!m) throw 0;
    i += m[0].length; return parseFloat(m[0]);
  }
  function factor() {
    if (s[i] === '-') { i++; return -factor(); }
    if (s[i] === '+') { i++; return factor(); }
    if (s[i] === '(') { i++; var v = expr(); if (s[i] !== ')') throw 0; i++; return v; }
    return num();
  }
  function term() { var v = factor(); while (s[i] === '*' || s[i] === '/') { var o = s[i++], r = factor(); v = o === '*' ? v * r : v / r; } return v; }
  function expr() { var v = term(); while (s[i] === '+' || s[i] === '-') { var o = s[i++], r = term(); v = o === '+' ? v + r : v - r; } return v; }
  try { var v = expr(); if (i !== s.length || !isFinite(v)) return NaN; return r2(v); } catch (e) { return NaN; }
}
function isSum(str) { return /\d\s*[+\-*/x\u00d7\u00f7]\s*[\d(]/.test(String(str || '')); }
function sumParts(str) { return String(str || '').split(/\+/).map(function (x) { return x.trim(); }).filter(Boolean); }
function calcField(id, value, label) {
  return '<div class="amt-in calc-in"><span>$</span><input id="' + id + '" inputmode="decimal" autocomplete="off" placeholder="0.00" value="' + esc(value == null ? '' : value) + '" aria-label="' + (label || 'Amount') + '">' +
    '<button type="button" class="calcbtn" data-calc="' + id + '" aria-label="Open calculator" aria-expanded="false">+\u2212<br>\u00d7\u00f7</button></div>' +
    '<div class="calcsum" id="' + id + '-sum"></div>' +
    '<div class="calcpad" id="' + id + '-pad" hidden>' +
      ['7', '8', '9', '\u00f7', '4', '5', '6', '\u00d7', '1', '2', '3', '\u2212', '.', '0', '\u232b', '+', 'C', '(', ')', '='].map(function (k) {
        return '<button type="button" data-key="' + k + '" class="' + (/[\u00f7\u00d7\u2212+=]/.test(k) ? 'op' : k === 'C' || k === '\u232b' ? 'fn' : '') + (k === '=' ? ' eq' : '') + '">' + k + '</button>';
      }).join('') + '</div>';
}
function wireCalc(el, id, onChange) {
  var inp = $('#' + id, el), pad = $('#' + id + '-pad', el), sumEl = $('#' + id + '-sum', el), btn = el.querySelector('[data-calc="' + id + '"]');
  if (!inp) return;
  function show() {
    var v = inp.value, n = calcVal(v);
    // long sums shrink to fit, and the end stays visible as you add to it
    inp.style.fontSize = v.length > 16 ? '22px' : v.length > 10 ? '30px' : '';
    inp.scrollLeft = inp.scrollWidth;
    if (isSum(v)) {
      var parts = sumParts(v);
      sumEl.innerHTML = isNaN(n) ? '<span class="neg">Not a valid sum yet</span>'
        : '<b>= ' + money(n) + '</b>' + (parts.length > 1 && !/[*/x\u00d7\u00f7()\-]/.test(v.replace(/^-/, '')) ? '<span>' + parts.length + ' items bundled</span>' : '');
    } else sumEl.innerHTML = '';
    if (onChange) onChange();
  }
  btn.addEventListener('click', function () {
    var open = pad.hidden; pad.hidden = !open; btn.setAttribute('aria-expanded', open);
    inp.readOnly = open; // keeps the phone keyboard away while the keypad is open
    if (!open) inp.focus();
  });
  pad.addEventListener('click', function (e) {
    var b = e.target.closest('[data-key]'); if (!b) return; var k = b.dataset.key, v = inp.value;
    if (k === 'C') v = '';
    else if (k === '\u232b') v = v.slice(0, -1);
    else if (k === '=') { var n = calcVal(v); if (!isNaN(n)) { inp.dataset.expr = isSum(v) ? v : ''; v = String(n); } }
    else v += { '\u00f7': '/', '\u00d7': '*', '\u2212': '-' }[k] || k;
    inp.value = v; show();
  });
  inp.addEventListener('input', function () { inp.dataset.expr = ''; show(); });
  show();
}
// The sum you typed, if any, so it can be kept with the transaction for context.
function exprOf(inp) { return isSum(inp.value) ? inp.value : (inp.dataset.expr || ''); }

// Moving money is not spending. It either goes into an investment account, or it just
// shifts between your own bank, wallet and cash, which needs no record at all.
function moveSheet() {
  var body = '<p style="margin-top:0">Which kind of move is it?</p><div class="panel">' +
    '<button class="row" data-mv="inv"><div class="l"><b>To or from an investment account</b><span>Broker, crypto, prop firm or poker</span></div><div class="r">\u203a</div></button>' +
    '<button class="row" data-mv="own"><div class="l"><b>Between my own accounts</b><span>Bank to cash, wallet top-up, recorded with both ends</span></div><div class="r">\u203a</div></button>' +
    '<button class="row" data-mv="ppl"><div class="l"><b>Someone gave me money, or I gave them some</b><span>Loans, shared costs, money you hold for someone</span></div><div class="r">\u203a</div></button>' +
    providers().map(function (p) {
      var o = laterOwed(p.name);
      return '<button class="row" data-mv="bill" data-mvp="' + esc(p.name) + '"><div class="l"><b>Pay ' + esc(p.name) + '</b><span>' + (o > 0 ? money(o) + ' owed. Goes against its bills, never counted as spending' : 'Nothing owed right now') + '</span></div><div class="r">\u203a</div></button>';
    }).join('') + '</div>';
  openSheet('Move money', body, function (el) {
    el.querySelectorAll('[data-mv]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.dataset.mv;
        if (k === 'inv') ledgerSheet();
        else if (k === 'ppl') debtSheet();
        else if (k === 'bill') bulkPaySheet(b.dataset.mvp);
        else xferSheet();
      });
    });
  });
}
// Keep the People ledger in step with a split: the part you covered is owed to you.
// Interest on an instalment plan is real spending, so it gets its own Finance fees line,
// dated with the purchase. It is not billed on its own: the instalments already include it.
function syncInstFee(t) {
  allTx().filter(function (x) { return x.feeOf === t.id; }).forEach(function (x) {
    var m = monthOf(x.d); S.tx[m] = (S.tx[m] || []).filter(function (y) { return y.id !== x.id; }); if (!S.tx[m].length) delete S.tx[m]; markMonth(m);
  });
  if (t.pm === 'later' && t.inst && t.inst.fee > 0) {
    var f = { id: uid(), feeOf: t.id, d: t.d, t: 'exp', amt: t.inst.fee, cat: FEE_CAT(), sub: 'Interest', note: 'Interest on ' + (t.note || plain(t.cat)) + ', ' + provOf(t), tags: [], src: 'app' };
    var m = monthOf(f.d); (S.tx[m] = S.tx[m] || []).push(f); markMonth(m);
  }
}
function syncSplitDebt(t) {
  S.debts = S.debts.filter(function (d) { return d.txId !== t.id; });
  if (t.split && t.amt > t.split.mine) {
    S.debts.push({ id: uid(), txId: t.id, d: t.d, person: t.split.person, amt: r2(t.amt - t.split.mine), note: (t.note || t.cat) + ', their share', src: 'app' });
  }
  mark('debts');
}
function removeTx(t) {
  if (!t.feeOf) allTx().filter(function (x) { return x.feeOf === t.id; }).forEach(function (x) {
    var fm = monthOf(x.d); S.tx[fm] = (S.tx[fm] || []).filter(function (y) { return y.id !== x.id; }); if (!S.tx[fm].length) delete S.tx[fm]; markMonth(fm);
  });
  if (S.debts.some(function (d) { return d.txId === t.id; })) { S.debts = S.debts.filter(function (d) { return d.txId !== t.id; }); mark('debts'); }
  var m = monthOf(t.d), a = S.tx[m] || [];
  for (var i = 0; i < a.length; i++) if (a[i].id === t.id) { a.splice(i, 1); break; }
  if (!a.length) delete S.tx[m];
  markMonth(m);
}
function findTx(id) { var a = allTx(); for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }

var FLOW_LABELS = {
  broker: [['in', 'Deposit'], ['out', 'Withdrawal'], ['bal', 'Balance']],
  crypto: [['in', 'Deposit'], ['out', 'Withdrawal'], ['bal', 'Balance']],
  prop: [['in', 'Fee or eval'], ['out', 'Payout']],
  poker: [['in', 'Lost'], ['out', 'Won']]
};
function ledgerSheet(opts) {
  opts = opts || {};
  var e = opts.entry ? Object.assign({}, opts.entry) : { id: uid(), d: today(), venue: opts.venue || '', f: '', amt: 0, note: '', src: 'app' };
  var names = Object.keys(venuesByType()).reduce(function (a, k) { return a.concat(venuesByType()[k].map(function (v) { return v.name; })); }, []).sort();
  var newType = 'broker';
  function flows() {
    var ty = e.venue ? venueType(e.venue) : newType;
    if (!FLOW_LABELS[ty].some(function (x) { return x[0] === e.f; })) e.f = FLOW_LABELS[ty][0][0];
    return FLOW_LABELS[ty].map(function (x) { return '<button data-f="' + x[0] + '" aria-pressed="' + (e.f === x[0]) + '">' + x[1] + '</button>'; }).join('');
  }
  function people() {
    var ps = {}; S.debts.forEach(function (d) { ps[d.person] = 1; });
    S.ledger.forEach(function (x) { if (x.who && x.who !== 'me') ps[x.who] = 1; });
    return Object.keys(ps);
  }
  function whoChips() {
    return '<button class="chip" data-who="me" aria-pressed="' + (!e.who || e.who === 'me') + '">Mine</button>' +
      people().map(function (n) { return '<button class="chip" data-who="' + esc(n) + '" aria-pressed="' + (e.who === n) + '">' + esc(n) + '</button>'; }).join('') +
      '<button class="chip" data-who="__new">Someone else\u2026</button>';
  }
  var body = '<label class="f" for="ven">Account</label><select class="t" id="ven">' + (names.length ? '' : '<option value="">Choose…</option>') +
    names.map(function (n) { return '<option' + (n === e.venue ? ' selected' : '') + '>' + esc(n) + '</option>'; }).join('') + '<option value="__new">New account…</option></select>' +
    '<div id="newv" hidden><label class="f" for="nvn">Name</label><input class="t" id="nvn" placeholder="e.g. Topstep">' +
    '<label class="f">Type</label><div class="seg" id="nvt"><button data-ty="broker" aria-pressed="true">Broker</button><button data-ty="prop" aria-pressed="false">Prop firm</button><button data-ty="poker" aria-pressed="false">Poker</button><button data-ty="crypto" aria-pressed="false">Crypto</button></div></div>' +
    '<label class="f">What happened</label><div class="seg" id="fl">' + flows() + '</div>' +
    calcField('amt', e.amt || '') +
    '<label class="f" id="acctlbl" for="acct">Money came from</label>' + acctSelect('acct', e.acct) +
    '<label class="f">Whose money</label><div class="wrap" id="who">' + whoChips() + '</div>' +
    '<div id="offbox" hidden><label style="display:flex;gap:9px;align-items:center;font-size:.85rem;margin-top:10px"><input type="checkbox" id="offset" checked> <span id="offlbl"></span></label></div>' +
    '<div id="fkbox"><label class="f">Kind of fee</label><div class="seg" id="fk">' + ['Evaluation', 'Funded', 'Other'].map(function (k) { return '<button data-fk="' + k + '" aria-pressed="' + (feeKind(e) === k) + '">' + k + '</button>'; }).join('') + '</div>' +
      '<p class="note" style="margin-top:6px">Counts as spending under Prop firms, in this subcategory. Payouts count as income.</p></div>' +
    '<label class="f" for="note">Note</label><input class="t" id="note" value="' + esc(e.note) + '">' +
    '<label class="f" for="dt">Date</label><input class="t" type="date" id="dt" value="' + e.d + '">' +
    '<div class="actions">' + (opts.entry ? '<button class="btn danger" id="del">Delete</button>' : '') + '<button class="btn" id="save">' + (opts.entry ? 'Save changes' : 'Log it') + '</button></div>';
  openSheet(opts.entry ? 'Edit entry' : 'Log an entry', body, function (el) {
    if (!e.venue && names.length) e.venue = names[0];
    wireCalc(el, 'amt');
    var sel = $('#ven', el);
    if (!names.length) { sel.value = '__new'; $('#newv', el).hidden = false; e.venue = ''; $('#fl', el).innerHTML = flows(); }
    sel.addEventListener('change', function () {
      var isNew = sel.value === '__new'; $('#newv', el).hidden = !isNew; e.venue = isNew ? '' : sel.value; $('#fl', el).innerHTML = flows();
    });
    $('#nvt', el).addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-ty]'); if (!b) return; newType = b.dataset.ty;
      el.querySelectorAll('#nvt button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); $('#fl', el).innerHTML = flows();
    });
    $('#who', el).addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-who]'); if (!b) return;
      if (b.dataset.who === '__new') { var n = (prompt('Whose money is this?') || '').trim(); if (!n) return; e.who = n; }
      else e.who = b.dataset.who;
      $('#who', el).innerHTML = whoChips(); drawOffset();
    });
    function heldBal(n) { return r2(sum(S.debts.filter(function (d) { return d.person === n; }), function (d) { return d.amt; })); }
    wireAcct(el, 'acct');
    function acctLabel() {
      var l = $('#acctlbl', el); if (!l) return;
      l.textContent = e.f === 'out' ? 'Money went in to' : e.f === 'bal' ? 'Account (not needed for a balance)' : 'Money came from';
    }
    function drawOffset() {
      var box = $('#offbox', el); if (!box) return;
      var on = e.who && e.who !== 'me';
      box.hidden = !on;
      if (on) {
        var bal = heldBal(e.who);
        $('#offlbl', el).textContent = e.f === 'out'
          ? 'Their share comes back to me, so I owe ' + e.who + ' this again'
          : 'This uses money ' + e.who + ' already gave me' + (bal < -0.005 ? ' (holding ' + money(-bal) + ')' : '');
      }
    }
    drawOffset(); acctLabel();
    function drawFk() { var box = $('#fkbox', el); if (box) box.hidden = !(e.venue && venueType(e.venue) === 'prop' && e.f === 'in'); }
    drawFk(); el.addEventListener('change', drawFk); el.addEventListener('click', function () { setTimeout(drawFk, 0); });
    $('#fk', el).addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-fk]'); if (!b) return; e.feeType = b.dataset.fk;
      el.querySelectorAll('#fk button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
    });
    $('#fl', el).addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-f]'); if (!b) return; e.f = b.dataset.f; el.querySelectorAll('#fl button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); drawOffset(); acctLabel();
    });
    $('#save', el).addEventListener('click', function () {
      var a = calcVal($('#amt', el).value);
      if (!(a >= 0) || (e.f !== 'bal' && !(a > 0))) { toast('Enter an amount'); return; }
      if (sel.value === '__new') {
        var nm = $('#nvn', el).value.trim(); if (!nm) { toast('Name the account'); return; }
        venueSet(nm, { name: nm, type: newType }); mark('meta'); e.venue = nm;
      }
      if (!e.venue) { toast('Choose an account'); return; }
      e.amt = r2(a); e.note = $('#note', el).value.trim(); e.d = $('#dt', el).value || today();
      e.acct = $('#acct', el).value === '__new' ? '' : $('#acct', el).value;
      S.ledger = S.ledger.filter(function (x) { return x.id !== e.id; }); S.ledger.push(e); mark('ledger');
      // Their capital moves from "money I am holding" to "their share of this account",
      // so it must not be counted as a debt as well.
      S.debts = S.debts.filter(function (d) { return d.ledgerId !== e.id; });
      if (e.who && e.who !== 'me' && e.f !== 'bal' && $('#offset', el) && $('#offset', el).checked) {
        S.debts.push({ id: uid(), ledgerId: e.id, d: e.d, person: e.who, amt: e.f === 'in' ? r2(e.amt) : r2(-e.amt),
          note: (e.f === 'in' ? 'Invested into ' + e.venue + ' for them' : 'Their share withdrawn from ' + e.venue), k: 'held', src: 'app' });
      }
      mark('debts');
      closeSheet(); render(); toast('Logged');
    });
    if (opts.entry) $('#del', el).addEventListener('click', function () { snapshot(); S.ledger = S.ledger.filter(function (x) { return x.id !== e.id; }); S.debts = S.debts.filter(function (d) { return d.ledgerId !== e.id; }); mark('debts'); mark('ledger'); closeSheet(); render(); toastUndo('Entry deleted'); });
  });
}
function venueSheet(v) {
  var p = venuePnl(v), ty = p.type;
  var es = S.ledger.filter(function (e) { return e.venue === v; }).sort(function (a, b) { return a.d < b.d ? 1 : -1; });
  var lab = {}; FLOW_LABELS[ty].forEach(function (x) { lab[x[0]] = x[1]; });
  var body = '<div class="pl-big ' + (p.pnl == null ? '' : tone(p.pnl)) + '">' + (p.pnl == null ? 'Needs a balance' : signed(p.pnl)) + '</div>' +
    '<div class="actions" style="margin:12px 0 8px"><button class="btn sm" id="addv">Log an entry</button>' + ((ty === 'broker' || ty === 'crypto') ? '<button class="btn sm ghost" id="balv">Update balance</button>' : '') + '</div><div class="panel">';
  es.forEach(function (e) {
    body += '<button class="row" data-le="' + esc(e.id) + '"><div class="l"><b>' + (lab[e.f] || e.f) + (e.who && e.who !== 'me' ? ' \u00b7 ' + esc(e.who) + "\u2019s money" : '') + '</b><span>' + dayLabel(e.d) + (e.note ? ', ' + esc(e.note) : '') + '</span></div><div class="r">' + money(e.amt) + '</div></button>';
  });
  body += '</div>';
  body += '<label class="f" style="margin-top:18px">Group</label><div class="seg" id="vty">' + [['broker', 'Broker'], ['prop', 'Prop firm'], ['poker', 'Poker'], ['crypto', 'Crypto']].map(function (x) { return '<button data-ty="' + x[0] + '" aria-pressed="' + (ty === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>' +
    '<label class="f">Status</label><div class="seg" id="vcl"><button data-cl="0" aria-pressed="' + !isClosed(v) + '">Still using</button><button data-cl="1" aria-pressed="' + isClosed(v) + '">Closed</button></div>';
  openSheet(v, body, function (el) {
    function vm() { return venueMeta(v) || venueMeta(v, { name: v, type: ty }); }
    $('#vty', el).addEventListener('click', function (e) { var b = e.target.closest('[data-ty]'); if (!b) return; vm().type = b.dataset.ty; mark('meta'); render(); venueSheet(v); });
    $('#vcl', el).addEventListener('click', function (e) { var b = e.target.closest('[data-cl]'); if (!b) return; vm().closed = b.dataset.cl === '1'; mark('meta'); render(); venueSheet(v); });
    $('#addv', el).addEventListener('click', function () { ledgerSheet({ venue: v }); });
    var bv = $('#balv', el); if (bv) bv.addEventListener('click', function () { ledgerSheet({ venue: v, entry: { id: uid(), d: today(), venue: v, f: 'bal', amt: 0, note: '', src: 'app' } }); });
    el.querySelectorAll('[data-le]').forEach(function (b) { b.addEventListener('click', function () { var x = S.ledger.filter(function (e) { return e.id === b.dataset.le; })[0]; if (x) ledgerSheet({ entry: x }); }); });
  });
}

// sign is the change to what they owe you; the label says what happens to your money
var DEBT_ACTS = [
  ['lent', 'I lent them', 1, 'out'], ['repaid', 'They paid me back', -1, 'in'],
  ['borrowed', 'I borrowed', -1, 'in'], ['paid', 'I paid them back', 1, 'out'],
  ['held', 'They gave me money to invest or hold', -1, 'in'], ['returned', 'I gave their money back', 1, 'out']];
function walletChips(id, chosen) {
  return '<div class="wrap" id="' + id + '">' + wallets().map(function (w) { return '<button class="chip" data-w="' + esc(w) + '" aria-pressed="' + (w === chosen) + '">' + esc(w) + '</button>'; }).join('') + '</div>';
}
function wireWalletChips(el, id, set) {
  $('#' + id, el).addEventListener('click', function (e) {
    var b = e.target.closest('[data-w]'); if (!b) return; set(b.dataset.w);
    el.querySelectorAll('#' + id + ' .chip').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
  });
}
function debtSheet(person) {
  var act = 'lent', ppl = {}; S.debts.forEach(function (d) { ppl[d.person] = 1; });
  var hist = person ? S.debts.filter(function (d) { return d.person === person; }).sort(function (a, b) { return a.d < b.d ? 1 : -1; }) : [];
  var body = '<label class="f" for="per">Person</label><input class="t" id="per" list="pl" value="' + esc(person || '') + '"><datalist id="pl">' + Object.keys(ppl).map(function (p) { return '<option value="' + esc(p) + '">'; }).join('') + '</datalist>' +
    '<label class="f">What happened</label><div class="wrap" id="da">' + DEBT_ACTS.map(function (a) { return '<button class="chip" data-a="' + a[0] + '" aria-pressed="' + (a[0] === act) + '">' + a[1] + ' \u00b7 ' + (a[3] === 'out' ? 'money out' : 'money in') + '</button>'; }).join('') + '</div>' +
    '<div class="amt-in" style="margin-top:12px"><span>$</span><input id="amt" inputmode="decimal" placeholder="0.00" aria-label="Amount"></div>' +
    '<label class="f" id="dwl">Paid from</label>' + walletChips('dwal', defWallet()) +
    '<label class="f" for="note">Note</label><input class="t" id="note">' +
    '<label class="f" for="dt">Date</label><input class="t" type="date" id="dt" value="' + today() + '">' +
    '<div class="actions"><button class="btn" id="save">Save</button></div>';
  if (person) {
    var bal = r2(sum(S.debts.filter(function (d) { return d.person === person; }), function (d) { return d.amt; }));
    if (Math.abs(bal) > 0.005) {
      body = '<div class="kv" style="margin-top:0"><span>' + (bal > 0 ? esc(person) + ' owes you' : 'You owe ' + esc(person)) + '</span><span>' + money(Math.abs(bal)) + '</span></div>' +
        '<div class="actions" style="margin:6px 0 18px"><button class="btn ghost" id="settle">Settle up</button></div>' + body;
    }
  }
  if (hist.length) {
    body += '<label class="f" style="margin-top:20px">History (tap to delete, you can undo)</label><div class="panel">' + hist.map(function (d) {
      var lbl = d.k === 'settle' ? 'Settled up' : d.k === 'part' ? 'Part payment' : d.note || (d.amt > 0 ? 'They owe more' : 'They owe less');
      return '<button class="row" data-dd="' + esc(d.id) + '"><div class="l"><b>' + esc(lbl) + '</b><span>' + dayLabel(d.d) + ', money ' + (d.amt > 0 ? 'out of' : 'in to') + ' your account</span></div>' +
        '<div class="r ' + (d.amt > 0 ? '' : 'pos') + '">' + (d.amt > 0 ? '\u2212' : '+') + money(Math.abs(d.amt)) + '</div></button>';
    }).join('') + '</div><p class="note">Amounts show what happened to your money. Money you lend or pay out is a minus; money coming back is a plus. The balance at the top is what is still between you.</p>';
  }
  openSheet(person || 'Money between friends', body, function (el) {
    var dw = defWallet();
    wireWalletChips(el, 'dwal', function (w) { dw = w; });
    function dLabel() { var a = DEBT_ACTS.filter(function (x) { return x[0] === act; })[0]; $('#dwl', el).textContent = a[3] === 'out' ? 'Paid from' : 'Received into'; }
    dLabel();
    $('#da', el).addEventListener('click', function (e) { var b = e.target.closest('[data-a]'); if (!b) return; act = b.dataset.a; dLabel(); el.querySelectorAll('#da .chip').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); });
    var stl = $('#settle', el);
    if (stl) stl.addEventListener('click', function () { settleSheet(person); });
    $('#save', el).addEventListener('click', function () {
      var p = $('#per', el).value.trim(), a = calcVal($('#amt', el).value);
      if (!p) { toast('Add a name'); return; } if (!(a > 0)) { toast('Enter an amount'); return; }
      var sgn = DEBT_ACTS.filter(function (x) { return x[0] === act; })[0][2];
      S.debts.push({ id: uid(), d: $('#dt', el).value || today(), person: p, amt: r2(a * sgn), note: $('#note', el).value.trim(), k: act, acct: dw, src: 'app' }); S.meta.lastAcct = dw; mark('debts');
      closeSheet(); render(); toast('Saved');
    });
    el.querySelectorAll('[data-dd]').forEach(function (b) { b.addEventListener('click', function () { snapshot(); S.debts = S.debts.filter(function (d) { return d.id !== b.dataset.dd; }); mark('debts'); closeSheet(); render(); toastUndo('Entry deleted'); }); });
  });
}

// Real life: people pay back a round number, or a bit off. Settle the balance in one go
// and put the difference where it belongs instead of leaving a stray few dollars forever.
function settleSheet(person) {
  var bal = r2(sum(S.debts.filter(function (d) { return d.person === person; }), function (d) { return d.amt; }));
  var body = '<div class="kv" style="margin-top:0"><span>Balance</span><span>' + (bal > 0 ? esc(person) + ' owes you ' : 'You owe ' + esc(person) + ' ') + money(Math.abs(bal)) + '</span></div>' +
    '<label class="f">Amount actually ' + (bal > 0 ? 'received' : 'paid') + '</label><div class="amt-in"><span>$</span><input id="sa" inputmode="decimal" value="' + Math.abs(bal) + '" aria-label="Amount"></div>' +
    '<label class="f">' + (bal > 0 ? 'Received into' : 'Paid from') + '</label>' + walletChips('swal', defWallet()) +
    '<label class="f" for="sd">Date</label><input class="t" type="date" id="sd" value="' + today() + '">' +
    '<label class="f">If it does not cover the balance</label><div class="seg" id="sm"><button data-sm="close" aria-pressed="true">Call it settled</button><button data-sm="part" aria-pressed="false">Leave the rest owing</button></div>' +
    '<p class="note" id="smsg"></p><div class="actions"><button class="btn" id="sgo">Record it</button></div>';
  openSheet('Settle up with ' + person, body, function (el) {
    var mode = 'close', sw = defWallet();
    wireWalletChips(el, 'swal', function (w) { sw = w; });
    $('#sm', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-sm]'); if (!b) return; mode = b.dataset.sm;
      el.querySelectorAll('#sm button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); msg();
    });
    function msg() {
      var a = parseFloat($('#sa', el).value), diff = r2(Math.abs(bal) - (isNaN(a) ? 0 : a));
      if (mode === 'part' && Math.abs(diff) > 0.005) {
        $('#smsg', el).textContent = money(Math.abs(diff)) + (diff > 0 ? ' stays on the balance for later.' : ' extra, so the balance flips the other way.');
        return;
      }
      $('#smsg', el).textContent = Math.abs(diff) < 0.005 ? 'Settles exactly. Nothing left over.'
        : bal > 0
          ? (diff > 0 ? money(diff) + ' short. The shortfall is added to your spending and the balance is cleared.' : money(-diff) + ' extra. It is recorded as a small gain and the balance is cleared.')
          : (diff > 0 ? money(diff) + ' less than you owed. The saving is recorded as a small gain.' : money(-diff) + ' more than you owed, so the extra counts as spending.');
    }
    var near = allTx().filter(function (t) {
      return t.t === 'inc' && incKind(t.cat) === 'reimb' && Math.abs(new Date(t.d) - new Date(today())) / 864e5 <= 14 &&
        ((t.note || '').toLowerCase().indexOf(person.toLowerCase()) > -1 || Math.abs(t.amt - Math.abs(bal)) <= 2);
    });
    if (near.length) {
      var w = document.createElement('p'); w.className = 'warn';
      w.textContent = 'You already logged ' + money(near[0].amt) + ' as a payback on ' + dayLabel(near[0].d) + '. If that was this repayment, delete it rather than recording it here as well.';
      $('#smsg', el).parentNode.insertBefore(w, $('#smsg', el));
    }
    $('#sa', el).addEventListener('input', msg); msg();
    $('#sgo', el).addEventListener('click', function () {
      var a = parseFloat($('#sa', el).value), d = $('#sd', el).value || today();
      if (isNaN(a) || a < 0) { toast('Enter an amount'); return; }
      var paid = r2(a), diff = r2(Math.abs(bal) - paid);
      if (mode === 'part') {
        S.debts.push({ id: uid(), d: d, person: person, amt: bal > 0 ? -paid : paid, note: 'Part payment', k: 'part', paid: paid, acct: sw, src: 'app' }); S.meta.lastAcct = sw;
        mark('debts'); closeSheet(); render(); toast('Recorded'); return;
      }
      // one entry clears the balance, whatever was actually paid
      S.debts.push({ id: uid(), d: d, person: person, amt: -bal, note: 'Settled up', k: 'settle', paid: paid, diff: diff, acct: sw, src: 'app' }); S.meta.lastAcct = sw;
      if (Math.abs(diff) > 0.005) {
        var short = (bal > 0 && diff > 0) || (bal < 0 && diff < 0);
        var m = monthOf(d), amt = Math.abs(diff);
        if (short) {
          var c = '📦 Other'; if (!catObj(c)) S.meta.cats.push({ name: c, type: 'exp' });
          (S.tx[m] = S.tx[m] || []).push({ id: uid(), d: d, t: 'exp', amt: amt, cat: c, sub: '', note: 'Shortfall settling up with ' + person, tags: [], acct: sw, src: 'app' });
        } else {
          (S.tx[m] = S.tx[m] || []).push({ id: uid(), d: d, t: 'adj', amt: amt, cat: '🔧 Adjustment', sub: '', note: 'Extra from settling up with ' + person, tags: [], acct: sw, src: 'app' });
        }
        markMonth(m); mark('meta');
      }
      mark('debts'); closeSheet(); render(); toast('Settled with ' + person);
    });
  });
}
function subSheet(existing, prefill) {
  var s = existing ? Object.assign({}, existing) : Object.assign({ id: uid(), name: '', amt: 0, cycle: 1, next: '', active: true }, prefill || {});
  var body = '<label class="f" for="sn">Name</label><input class="t" id="sn" value="' + esc(s.name) + '">' +
    '<div class="amt-in" style="margin-top:12px"><span>$</span><input id="amt" inputmode="decimal" placeholder="0.00" value="' + (s.amt || '') + '" aria-label="Amount per charge"></div>' +
    '<label class="f">Charged</label><div class="seg" id="cy">' + [[1, 'Monthly'], [3, 'Quarterly'], [6, '6 months'], [12, 'Yearly']].map(function (c) { return '<button data-c="' + c[0] + '" aria-pressed="' + (s.cycle === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div>' +
    '<label class="f" for="nx">Next renewal</label><input class="t" type="date" id="nx" value="' + (s.next || '') + '">' +
    '<div class="actions">' + (existing ? '<button class="btn danger" id="del">Remove</button>' : '') + '<button class="btn" id="save">Save</button></div>';
  openSheet(existing ? 'Edit subscription' : 'Track a subscription', body, function (el) {
    $('#cy', el).addEventListener('click', function (e) { var b = e.target.closest('[data-c]'); if (!b) return; s.cycle = +b.dataset.c; el.querySelectorAll('#cy button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); });
    $('#save', el).addEventListener('click', function () {
      var nx = $('#nx', el).value; if (nx !== s.next) delete s.day; // a date picked by hand sets the renewal day afresh
      s.name = $('#sn', el).value.trim(); s.amt = r2(calcVal($('#amt', el).value)); s.next = nx;
      if (!s.name || !(s.amt > 0)) { toast('Add a name and amount'); return; }
      S.meta.subs = S.meta.subs.filter(function (x) { return x.id !== s.id; }); S.meta.subs.push(s); mark('meta'); closeSheet(); render();
    });
    if (existing) $('#del', el).addEventListener('click', function () { S.meta.subs = S.meta.subs.filter(function (x) { return x.id !== s.id; }); mark('meta'); closeSheet(); render(); toastUndo('Stopped tracking ' + s.name); });
  });
}

function budgetSheet() {
  var keys = S.meta.tags.map(function (t) { return 'tag:' + t; }).concat(S.meta.cats.filter(function (c) { return c.type === 'exp'; }).map(function (c) { return 'cat:' + c.name; }));
  var cur = {}; S.meta.budgets.forEach(function (b) { cur[b.key] = b.amt; });
  var avg = priorAvg(addMonth(monthOf(today()), 1)) || {};
  var body = '<p class="note" style="margin-top:0">Monthly limits. Leave blank for no limit. The hint is your 3-month average.</p><div class="panel">' + keys.map(function (k) {
    var hint = k.indexOf('tag:') === 0 ? (function () { var s = 0, n = 0; for (var i = 0; i < 3; i++) { var m = addMonth(monthOf(today()), -i); if (S.tx[m]) { s += tagSpend(m, k.slice(4)); n++; } } return n ? s / n : 0; })() : (avg[k.slice(4)] || 0);
    return '<div class="row"><div class="l"><b>' + (k.indexOf('tag:') === 0 ? 'With ' : '') + esc(k.slice(4)) + '</b><span>avg ' + money(hint, 0) + '</span></div>' +
      '<input class="t" style="width:110px;text-align:right" inputmode="decimal" data-bk="' + esc(k) + '" value="' + (cur[k] || '') + '" placeholder="–"></div>';
  }).join('') + '</div><div class="actions"><button class="btn" id="save">Save budgets</button></div>';
  openSheet('Budgets', body, function (el) {
    $('#save', el).addEventListener('click', function () {
      var b = []; el.querySelectorAll('[data-bk]').forEach(function (i) { var v = parseFloat(i.value); if (v > 0) b.push({ key: i.dataset.bk, amt: r2(v) }); });
      S.meta.budgets = b; mark('meta'); closeSheet(); render(); toast('Budgets saved');
    });
  });
}

var EMOJI = ['🍜','🍔','🍣','☕','🧋','🍺','🛒','🚖','🚇','⛽','✈️','🏠','💡','📱','🗓','🎬','🎮','🎟','🏋️','⚽','💊','🏥','💇','🧴','🧥','👟','🎁','💝','❤️','🤝','👬','✝️','📚','📖','🎓','💳','🏦','💹','🪖','🌐','🛠','🐶','🌱','❓','📦','🔧'];
function catUse(name) {
  var n = 0, amt = 0;
  allTx().forEach(function (t) { if (t.cat === name) { n++; amt += t.amt; } });
  return { n: n, amt: r2(amt) };
}
function subUse(cat, sub) { return allTx().filter(function (t) { return t.cat === cat && cleanSub(t.sub) === sub; }).length; }
// Renaming has to carry everything with it: the transactions, the budget, the
// remembered subcategories, and any imported rows still waiting for review.
function renameCat(oldName, newName) {
  newName = String(newName || '').trim();
  if (!newName || newName === oldName) return false;
  var merging = !!catObj(newName);
  Object.keys(S.tx).forEach(function (m) {
    var hit = false;
    S.tx[m].forEach(function (t) { if (t.cat === oldName) { t.cat = newName; hit = true; } });
    if (hit) markMonth(m);
  });
  S.inbox.forEach(function (r) { if (r.cat === oldName) r.cat = newName; });
  S.meta.budgets.forEach(function (b) { if (b.key === 'cat:' + oldName) b.key = 'cat:' + newName; });
  if (subList(oldName)) {
    var keep = (subList(newName) || []).slice();
    subList(oldName).forEach(function (x) { if (keep.indexOf(x) < 0) keep.push(x); });
    setSubs(newName, keep.sort(function (a, b) { return a.localeCompare(b); }));
    delete S.meta.subcats[oldName];
  }
  var old = catObj(oldName);
  if (merging) S.meta.cats = S.meta.cats.filter(function (c) { return c.name !== oldName; });
  else if (old) old.name = newName;
  mark('meta'); mark('inbox');
  return merging ? 'merged' : true;
}
function renameSub(cat, oldSub, newSub) {
  newSub = cleanSub(newSub);
  Object.keys(S.tx).forEach(function (m) {
    var hit = false;
    S.tx[m].forEach(function (t) { if (t.cat === cat && cleanSub(t.sub) === oldSub) { t.sub = newSub; hit = true; } });
    if (hit) markMonth(m);
  });
  removeKnownSub(cat, oldSub);
  if (newSub) rememberSub(cat, newSub);
  mark('meta');
}
function catEditSheet(name) {
  var c = catObj(name); if (!c) return;
  var use = catUse(name), icon = avatar(name), label = plain(name);
  var KL = { earned: 'Earned', other: 'Gift or bonus', reimb: 'Payback' };
  var body = '<div class="kv" style="margin-top:0"><span>Used by</span><span>' + use.n + ' transaction' + (use.n === 1 ? '' : 's') + '</span>' +
    '<span>Total</span><span>' + money(use.amt, 0) + '</span></div>' +
    '<label class="f">Icon</label><div class="wrap" id="emo">' + EMOJI.map(function (e) {
      return '<button class="chip emo" data-emo="' + e + '" aria-pressed="' + (e === icon) + '">' + e + '</button>';
    }).join('') + '</div>' +
    '<label class="f" for="cnm">Name</label><div style="display:flex;gap:8px"><input class="t" id="cico" style="width:64px;text-align:center" value="' + esc(icon) + '" aria-label="Icon"><input class="t" id="cnm" value="' + esc(label) + '"></div>' +
    (c.type === 'inc' ? '<label class="f" for="ckind">Counts as</label><select class="t" id="ckind">' + Object.keys(KL).map(function (k) { return '<option value="' + k + '"' + (c.kind === k ? ' selected' : '') + '>' + KL[k] + '</option>'; }).join('') + '</select>' : '') +
    '<label class="f">Subcategories</label><div class="panel" id="subs">' + (function () {
      var ss = subsFor(name);
      if (!ss.length) return '<div class="note" style="padding:10px 0">None yet. Anything you type in the subcategory box on a transaction is remembered here.</div>';
      return ss.map(function (x) {
        return '<div class="row"><div class="l"><b>' + esc(x) + '</b><span>' + subUse(name, x) + ' transaction' + (subUse(name, x) === 1 ? '' : 's') + '</span></div>' +
          '<div style="display:flex;gap:6px"><button class="chip sm" data-rensub="' + esc(x) + '">Rename</button><button class="chip sm" data-rmsub="' + esc(x) + '">Remove</button></div></div>';
      }).join('');
    })() + '</div>' +
    '<div style="display:flex;gap:8px;margin-top:10px"><input class="t" id="nsb" placeholder="Add a subcategory"><button class="btn sm ghost" id="asb">Add</button></div>' +
    '<div class="actions">' + (use.n ? '' : '<button class="btn danger" id="cdel">Delete</button>') + '<button class="btn" id="csave">Save</button></div>' +
    (use.n ? '<p class="note">Renaming moves all ' + use.n + ' transactions with it. Rename it to an existing category to merge the two.</p>' : '');
  openSheet('Edit ' + label, body, function (el) {
    $('#emo', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-emo]'); if (!b) return;
      $('#cico', el).value = b.dataset.emo;
      el.querySelectorAll('#emo .chip').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
    });
    $('#asb', el).addEventListener('click', function () {
      var v = cleanSub($('#nsb', el).value); if (!v) return;
      rememberSub(name, v); mark('meta'); closeSheet(); catEditSheet(name);
    });
    el.querySelectorAll('[data-rensub]').forEach(function (b) {
      b.addEventListener('click', function () {
        var v = (prompt('Rename subcategory', b.dataset.rensub) || '').trim();
        if (!v || v === b.dataset.rensub) return;
        renameSub(name, b.dataset.rensub, v); closeSheet(); render(); catEditSheet(name);
      });
    });
    el.querySelectorAll('[data-rmsub]').forEach(function (b) {
      b.addEventListener('click', function () {
        var used = subUse(name, b.dataset.rmsub);
        if (used && !confirm('Clear this subcategory from ' + used + ' transaction' + (used === 1 ? '' : 's') + '?')) return;
        renameSub(name, b.dataset.rmsub, ''); closeSheet(); render(); catEditSheet(name);
      });
    });
    var del = $('#cdel', el);
    if (del) del.addEventListener('click', function () {
      S.meta.cats = S.meta.cats.filter(function (x) { return x.name !== name; });
      delete S.meta.subcats[name];
      S.meta.budgets = S.meta.budgets.filter(function (b) { return b.key !== 'cat:' + name; });
      mark('meta'); closeSheet(); render(); catSheet();
    });
    $('#csave', el).addEventListener('click', function () {
      var ic = $('#cico', el).value.trim(), nm = $('#cnm', el).value.trim();
      if (!nm) { toast('Give it a name'); return; }
      var full = (ic ? ic + ' ' : '') + nm;
      var k = $('#ckind', el); if (k) { c.kind = k.value; mark('meta'); }
      var r = renameCat(name, full);
      closeSheet(); render(); toast(r === 'merged' ? 'Merged into ' + nm : 'Saved'); catSheet();
    });
  });
}
function catSheet() {
  function catRows(type) {
    return S.meta.cats.filter(function (c) { return c.type === type; }).map(function (c) {
      var u = catUse(c.name), ss = subsFor(c.name).length;
      return '<button class="row" data-editcat="' + esc(c.name) + '"><span class="av" aria-hidden="true">' + esc(avatar(c.name)) + '</span><div class="l"><b>' + esc(plain(c.name)) + '</b><span>' +
        u.n + ' transaction' + (u.n === 1 ? '' : 's') + (ss ? ', ' + ss + ' subcategor' + (ss === 1 ? 'y' : 'ies') : '') +
        (type === 'inc' ? ', counts as ' + ({ earned: 'earned', other: 'gift or bonus', reimb: 'payback' }[c.kind] || 'other') : '') +
        '</span></div><div class="r mut">' + money(u.amt, 0) + '</div></button>';
    }).join('');
  }
  var body = '<label class="f" style="margin-top:0">Tags work across categories</label><div class="wrap">' + S.meta.tags.map(function (t) { return '<button class="chip" data-tagsheet="' + esc(t) + '">' + esc(t) + ' <span aria-hidden="true">\u203a</span></button>'; }).join('') + '</div>' +
    '<div style="display:flex;gap:8px;margin-top:8px"><input class="t" id="nt" placeholder="New tag, e.g. Holiday"><button class="btn sm ghost" id="at">Add</button></div>' +
    '<label class="f" style="margin-top:20px">Spending categories</label><div class="panel">' + catRows('exp') + '</div>' +
    '<label class="f" style="margin-top:20px">Income categories</label><div class="panel">' + catRows('inc') + '</div>' +
    '<p class="note">Tap any category to change its icon or name, manage its subcategories, or merge it into another. Paybacks are subtracted from spending rather than counted as income.</p>' +
    '<label class="f" style="margin-top:18px">Add a category</label><div class="seg" id="nct"><button data-t="exp" aria-pressed="true">Spending</button><button data-t="inc" aria-pressed="false">Income</button></div>' +
    '<div style="display:flex;gap:8px"><input class="t" id="nci" style="width:64px;text-align:center" placeholder="🏋️" aria-label="Icon"><input class="t" id="nc" placeholder="e.g. Gym"><button class="btn sm" id="ac">Add</button></div>';
  openSheet('Categories and tags', body, function (el) {
    var nct = 'exp';
    $('#nct', el).addEventListener('click', function (e) { var b = e.target.closest('[data-t]'); if (!b) return; nct = b.dataset.t; el.querySelectorAll('#nct button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); });
    $('#at', el).addEventListener('click', function () { var v = $('#nt', el).value.trim(); if (v && S.meta.tags.indexOf(v) < 0) { S.meta.tags.push(v); mark('meta'); closeSheet(); render(); catSheet(); } });
    $('#ac', el).addEventListener('click', function () {
      var ic = $('#nci', el).value.trim(), nm = $('#nc', el).value.trim(); if (!nm) return;
      var full = (ic ? ic + ' ' : '') + nm;
      if (!catObj(full)) { S.meta.cats.push({ name: full, type: nct, kind: nct === 'inc' ? 'earned' : undefined }); mark('meta'); closeSheet(); render(); catSheet(); }
    });
    el.querySelectorAll('[data-editcat]').forEach(function (b) { b.addEventListener('click', function () { catEditSheet(b.dataset.editcat); }); });
  });
}

function importSheet() {
  var body = '<p style="margin-top:0">In Money Manager, export to Excel, then choose the file here. Anything imported before is replaced; entries you added in this app stay.</p>' +
    '<input type="file" id="file" accept=".xlsx,.xls" class="t"><div id="imp"></div>';
  openSheet('Import from Money Manager', body, function (el) {
    needXlsx().catch(function () { });
    $('#file', el).addEventListener('change', function () {
      var f = this.files[0], inp = this; if (!f) return;
      if (!window.XLSX) {
        $('#imp', el).innerHTML = '<p class="note">Loading the spreadsheet reader…</p>';
        needXlsx().then(function () { inp.dispatchEvent(new Event('change')); }, function () { $('#imp', el).innerHTML = '<p class="neg">The spreadsheet reader did not load. Check your connection and try again.</p>'; });
        return;
      }
      var rd = new FileReader();
      rd.onload = function () {
        var res = null;
        var wb;
        try {
          wb = XLSX.read(new Uint8Array(rd.result), { type: 'array', cellDates: false });
          // try every sheet, keep whichever yields the most rows
          wb.SheetNames.forEach(function (nm) {
            var rows = XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, raw: true, defval: '' });
            var r = MM.map(rows, XLSX, personTag());
            if (!res || (r.tx.length + r.ledger.length) > (res.tx.length + res.ledger.length)) res = r;
          });
        } catch (err) { $('#imp', el).innerHTML = '<p class="neg">This file could not be read. Export again from Money Manager as .xlsx and retry.</p>'; return; }
        if (!res || (!res.tx.length && !res.ledger.length)) {
          $('#imp', el).innerHTML = '<p class="neg">No rows could be read from this file.</p><p class="note">Sheets found: ' + esc(wb.SheetNames.join(', ')) +
            '.<br>Column headings found: ' + esc((res && res.headers.length ? res.headers.join(', ') : 'none')) +
            '.<br>The reader needs a date column, an amount column and an Income/Expense column. Send the file to Claude and it can be fitted to your export.</p>'; return;
        }
        var mpt = personTag(); var al = mpt ? sum(res.tx.filter(function (t) { return t.tags.indexOf(mpt) > -1; }), function (t) { return t.amt; }) : 0;
        $('#imp', el).innerHTML = '<div class="kv" style="margin-top:14px"><span>Transactions</span><span>' + res.tx.length + '</span><span>Trading and poker entries</span><span>' + res.ledger.length +
          '</span><span>Friend loans and paybacks</span><span>' + res.debts.length + '</span><span>' + (mpt ? 'Tagged with ' + esc(mpt) : 'Tagged rows') + '</span><span>' + money(al, 0) + '</span></div>' +
          '<div class="actions"><button class="btn" id="go">Import</button></div>';
        $('#go', el).addEventListener('click', function () { applyImport(res); closeSheet(); goTab('home'); render(); toast('Imported ' + res.tx.length + ' transactions'); });
      };
      rd.readAsArrayBuffer(f);
    });
  });
}
function applyImport(res) {
  var old = Object.keys(S.tx);
  Object.keys(S.tx).forEach(function (m) { S.tx[m] = S.tx[m].filter(function (t) { return t.src !== 'mm'; }); if (!S.tx[m].length) delete S.tx[m]; });
  res.tx.forEach(function (t) { t.sub = cleanSub(t.sub); var m = monthOf(t.d); (S.tx[m] = S.tx[m] || []).push(t); rememberSub(t.cat, t.sub); });
  S.ledger = S.ledger.filter(function (e) { return e.src !== 'mm'; }).concat(res.ledger);
  S.debts = S.debts.filter(function (e) { return e.src !== 'mm'; }).concat(res.debts);
  Object.keys(res.cats).forEach(function (k) { if (!catObj(k)) S.meta.cats.push(res.cats[k]); });
  // an own property even for a name like "__proto__", so it is stored as a venue, never as a prototype
  Object.keys(res.venues).forEach(function (k) { if (!Object.prototype.hasOwnProperty.call(S.meta.venues, k)) Object.defineProperty(S.meta.venues, k, { value: res.venues[k], enumerable: true, writable: true, configurable: true }); });
  mark('meta'); mark('ledger'); mark('debts');
  old.concat(Object.keys(S.tx)).forEach(markMonth);
  var months = Object.keys(S.tx).sort(); if (months.length) UI.month = months[months.length - 1];
}

var deferredInstall = null;
window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredInstall = e; render(); });
function isStandalone() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
function installChecks() {
  var out = [];
  out.push({ k: 'Served over HTTPS', ok: location.protocol === 'https:' || location.hostname === 'localhost', fix: 'Open 20bucks.ethantam.dev, not a local file.' });
  out.push({ k: 'Opened in Chrome or Safari itself', ok: !/(FBAN|FBAV|Instagram|Line\/|Twitter|WebView|wv\))/i.test(navigator.userAgent), fix: 'Browsers inside other apps cannot install. Open the link in Chrome or Safari.' });
  var manifest = document.querySelector('link[rel="manifest"]');
  out.push({ k: 'Manifest linked', ok: !!manifest, fix: 'manifest.webmanifest is missing from the site.' });
  return Promise.all([
    manifest ? fetch(manifest.href).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }) : Promise.resolve(null),
    navigator.serviceWorker ? navigator.serviceWorker.getRegistration().catch(function () { return null; }) : Promise.resolve(null),
    fetch('icons/icon-192.png', { method: 'HEAD' }).then(function (r) { return r.ok; }).catch(function () { return false; })
  ]).then(function (r) {
    var mf = r[0], reg = r[1], icon = r[2];
    out.push({ k: 'Manifest loads and is valid', ok: !!mf, fix: 'The file did not load or is not valid JSON. Re-upload manifest.webmanifest.' });
    out.push({ k: 'Icons reachable', ok: icon, fix: 'The icons folder is missing from the site. Upload icons/icon-192.png and icon-512.png.' });
    out.push({ k: 'Service worker registered', ok: !!reg, fix: 'sw.js did not register. Check it sits next to index.html.' });
    out.push({ k: 'Service worker active', ok: !!(reg && (reg.active || navigator.serviceWorker.controller)), fix: 'Reload the page once more, then try again.' });
    out.push({ k: 'Chrome offered the install prompt', ok: !!deferredInstall, fix: 'Chrome sometimes waits until you have used the site briefly. Reload, tap around for 30 seconds, then reopen this screen.' });
    return out;
  }).catch(function () { return out; });
}
function installSheet() {
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  var body = deferredInstall
    ? '<p style="margin-top:0">Install the app so it opens from your home screen, full screen and offline.</p><div class="actions"><button class="btn" id="doinst">Install</button></div>'
    : ios
      ? '<p style="margin-top:0">On iPhone, install it from Safari:</p><ol style="padding-left:20px;line-height:1.9"><li>Open this page in <b>Safari</b>, not inside another app.</li><li>Tap <b>Share</b> at the bottom.</li><li>Choose <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol><p class="note">On iPhone that is the install. It then opens full screen with no address bar.</p>'
      : '<p style="margin-top:0">In Chrome, open the <b>\u22ee</b> menu and choose <b>Install app</b>. If it only offers <b>Add to Home screen</b> as a shortcut, something below is failing.</p>';
  body += '<label class="f">Installability check</label><div class="panel" id="ichk"><div class="empty" style="padding:14px">Checking\u2026</div></div>';
  openSheet('Install on your phone', body, function (el) {
    var b = $('#doinst', el);
    if (b) b.addEventListener('click', function () {
      var p = deferredInstall; deferredInstall = null; closeSheet();
      p.prompt(); p.userChoice.then(function (r) { toast(r.outcome === 'accepted' ? 'Installing' : 'Maybe later'); render(); });
    });
    installChecks().then(function (list) {
      var box = $('#ichk', el); if (!box) return;
      box.innerHTML = list.map(function (c) {
        return '<div class="row"><div class="l"><b>' + (c.ok ? '\u2713 ' : '\u2717 ') + esc(c.k) + '</b>' + (c.ok ? '' : '<span>' + esc(c.fix) + '</span>') + '</div></div>';
      }).join('');
      var bad = list.filter(function (c) { return !c.ok; });
      if (!bad.length && !deferredInstall) box.innerHTML += '<div class="row"><div class="l"><span>Everything passes. Chrome may still be waiting on its engagement rule: use the site for a minute, then check the \u22ee menu again.</span></div></div>';
    });
  });
}
function csvCell(v) { var x = String(v == null ? '' : v); return /[",\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }
// Saving a file is unreliable inside installed phone apps, so try the routes in order:
// the Claude viewer's own download, the phone's share sheet (Save to Files, Drive,
// WhatsApp...), a normal browser download, and finally a copyable text box.
function isTouch() { return (navigator.maxTouchPoints || 0) > 0 && matchMedia('(pointer: coarse)').matches; }
function download(name, text, type) {
  type = type || 'text/csv;charset=utf-8';
  if (window.claude && window.claude.use) {
    return window.claude.use('downloads').then(function (d) {
      if (!d) return viaShareOrLink(name, text, type);
      return d.save({ filename: name, data: text }).then(function () { toast('Saved ' + name); }, function () { toast('Download cancelled'); });
    }, function () { return viaShareOrLink(name, text, type); });
  }
  return viaShareOrLink(name, text, type);
}
function viaShareOrLink(name, text, type) {
  var file = null;
  try { file = new File([text], name, { type: type }); } catch (e) { }
  if (file && isTouch() && navigator.canShare && navigator.canShare({ files: [file] })) {
    return navigator.share({ files: [file], title: name }).then(function () { toast('Shared ' + name); }, function (e) {
      if (e && e.name === 'AbortError') return; // you closed the share sheet
      viaLink(name, text, type);
    });
  }
  viaLink(name, text, type);
  return Promise.resolve();
}
function viaLink(name, text, type) {
  try {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('Downloading ' + name);
    // if nothing happened (some in-app browsers), offer the text itself after a moment
    if (isTouch()) setTimeout(function () { if (!document.hidden) copySheet(name, text, true); }, 1800);
  } catch (e) { copySheet(name, text); }
}
function copySheet(name, text, soft) {
  var body = '<p style="margin-top:0">' + (soft ? 'If the download did not start, copy this instead and paste it into a note or email to yourself. ' : 'Your browser blocked the download. ') +
    'To restore, save it as a file ending in <b>' + esc(name.slice(name.lastIndexOf('.'))) + '</b>.</p>' +
    '<textarea class="t" id="cp" rows="8" readonly style="font-size:12px;font-family:ui-monospace,monospace">' + esc(text.length > 200000 ? text.slice(0, 200000) + '\n\u2026' : text) + '</textarea>' +
    '<div class="actions"><button class="btn" id="cpy">Copy all</button></div>';
  openSheet(name, body, function (el) {
    $('#cpy', el).addEventListener('click', function () {
      var done = function () { toast('Copied ' + Math.round(text.length / 1024) + ' KB'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { $('#cp', el).select(); document.execCommand('copy'); done(); });
      else { $('#cp', el).select(); document.execCommand('copy'); done(); }
    });
  });
}
// When this device last saved a backup, so Settings can say how old the newest one is.
function backupAge() {
  var d = ''; try { d = LS.getItem('ledger-last-backup') || ''; } catch (e) { }
  if (!d) return 'JSON of everything, including bills and loans';
  var n = Math.round((new Date(today() + 'T00:00:00') - new Date(d + 'T00:00:00')) / 864e5);
  return 'Last one ' + (n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago') + ' on this device';
}
function exportData() {
  try { LS.setItem('ledger-last-backup', today()); } catch (e) { }
  var snap = JSON.parse(JSON.stringify(S));
  snap.exported = new Date().toISOString(); snap.app = 'ledger'; snap.v = SCHEMA;
  download('ledger-backup-' + today() + '.json', JSON.stringify(snap), 'application/json');
}
var TX_COLS = ['id', 'date', 'type', 'amount', 'category', 'subcategory', 'note', 'tags', 'paid with', 'from', 'to', 'instalments'];
var INV_COLS = ['id', 'date', 'account', 'group', 'action', 'amount', 'note'];
function exportCsv(kind) {
  var rows;
  if (kind === 'inv') {
    rows = [['ID', 'Date', 'Account', 'Group', 'Action', 'Amount', 'Note']];
    S.ledger.slice().sort(function (a, b) { return a.d < b.d ? -1 : 1; }).forEach(function (e) {
      rows.push([e.id, e.d, e.venue, venueType(e.venue), e.f === 'in' ? 'In' : e.f === 'out' ? 'Out' : 'Balance', e.amt, e.note || '']);
    });
    download('ledger-investments-' + today() + '.csv', rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n'));
  } else {
    rows = [['ID', 'Date', 'Type', 'Amount', 'Category', 'Subcategory', 'Note', 'Tags', 'Paid with', 'From', 'To', 'Instalments']];
    allTx().sort(function (a, b) { return a.d < b.d ? -1 : 1; }).forEach(function (t) {
      rows.push([t.id, t.d, t.t === 'exp' ? 'Expense' : t.t === 'inc' ? 'Income' : t.t === 'xfer' ? 'Transfer' : 'Adjustment', t.amt, t.cat || '', t.sub || '', t.note || '', (t.tags || []).join('; '), t.pm === 'later' ? provOf(t) : (t.acct || ''), t.from || '', t.to || '', t.inst && t.inst.n > 1 ? t.inst.n + (t.inst.start ? ' from next bill' : '') : '']);
    });
    download('ledger-transactions-' + today() + '.csv', rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n'));
  }
  toast('CSV downloaded');
}
function csvParse(text) {
  var rows = [], row = [], cur = '', q = false;
  text = text.replace(/^\uFEFF/, '');
  for (var i = 0; i < text.length; i++) {
    var c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = ''; if (row.some(function (x) { return x !== ''; })) rows.push(row); row = [];
    } else cur += c;
  }
  row.push(cur); if (row.some(function (x) { return x !== ''; })) rows.push(row);
  return rows;
}
function clean0(v) { return String(v == null ? '' : v).trim(); }
// Read back a CSV that came out of this app, after cleaning it in Excel or Sheets.
function csvDiff(rows) {
  var head = (rows[0] || []).map(function (h) { return clean0(h).toLowerCase(); });
  var isInv = head.indexOf('account') > -1 && head.indexOf('action') > -1;
  var idx = {}; (isInv ? INV_COLS : TX_COLS).forEach(function (c) { idx[c] = head.indexOf(c); });
  if (idx.date < 0 || idx.amount < 0) return null;
  var out = { isInv: isInv, add: [], upd: [], del: [], bad: 0, seen: {} };
  rows.slice(1).forEach(function (r) {
    var get = function (c) { return idx[c] > -1 ? clean0(r[idx[c]]) : ''; };
    var d = parseDateAny(get('date')), amt = parseFloat(String(get('amount')).replace(/[^0-9.\-]/g, ''));
    if (!d || isNaN(amt) || !(Math.abs(amt) > 0)) { out.bad++; return; }
    var id = get('id');
    if (isInv) {
      var act = get('action').toLowerCase();
      var e = { id: id || uid(), d: d, venue: get('account') || 'Unknown', f: act.indexOf('bal') === 0 ? 'bal' : act.indexOf('out') === 0 ? 'out' : 'in', amt: r2(Math.abs(amt)), note: get('note'), src: 'csv', group: get('group').toLowerCase() };
      if (id && S.ledger.some(function (x) { return x.id === id; })) { out.upd.push(e); out.seen[id] = 1; } else out.add.push(e);
    } else {
      var ty = get('type').toLowerCase();
      var t = {
        id: id || uid(), d: d, t: ty.indexOf('inc') === 0 ? 'inc' : ty.indexOf('adj') === 0 ? 'adj' : ty.indexOf('tra') === 0 ? 'xfer' : 'exp', amt: r2(Math.abs(amt)),
        cat: get('category') || '\u{1F4E6} Other', sub: get('subcategory'), note: get('note'),
        tags: get('tags').split(/[;,]/).map(function (x) { return x.trim(); }).filter(Boolean), src: 'csv'
      };
      var pw = get('paid with');
      var isProv = pw && (providers().some(function (p) { return p.name.toLowerCase() === pw.toLowerCase(); }) || /pay ?later|spaylater|atome/i.test(pw));
      if (isProv) { t.pm = 'later'; t.plp = /^paylater$/i.test(pw) ? GRAB : pw; }
      else if (t.t === 'exp' || t.t === 'inc') t.acct = pw && !/^cash or bank$/i.test(pw) ? pw : 'Cash';
      if (t.t === 'xfer') { t.from = get('from'); t.to = get('to'); t.cat = ''; }
      var ins = parseInt(get('instalments'), 10);
      if (t.pm === 'later' && ins > 1) t.inst = { n: ins, start: /next/i.test(get('instalments')) ? 1 : 0 };
      var old = id && findTx(id);
      if (old) {
        // Change only what the sheet holds. Splits, fee links, PayLater details and anything
        // else the CSV has no column for stay as they were.
        var u = JSON.parse(JSON.stringify(old));
        u.d = t.d; u.amt = t.amt;
        if (idx.type > -1) u.t = t.t;
        if (idx.note > -1) u.note = t.note;
        if (idx.tags > -1) u.tags = t.tags;
        if (idx.category > -1) u.cat = t.cat;
        if (idx.subcategory > -1) u.sub = t.sub;
        if (idx['paid with'] > -1 && pw) { delete u.pm; delete u.plp; delete u.acct; if (t.pm) { u.pm = t.pm; u.plp = t.plp; } else if (t.acct) u.acct = t.acct; }
        if (t.t === 'xfer') { if (t.from) u.from = t.from; if (t.to) u.to = t.to; u.cat = ''; }
        if (idx.instalments > -1 && u.pm === 'later') {
          if (ins > 1) u.inst = Object.assign({}, u.inst || {}, { n: ins, start: /next/i.test(get('instalments')) ? 1 : 0 });
          else if (u.inst && u.inst.n > 1) u.inst.n = 1;
        }
        out.upd.push(u); out.seen[id] = 1;
      } else out.add.push(t);
    }
  });
  (isInv ? S.ledger : allTx()).forEach(function (x) { if (!out.seen[x.id]) out.del.push(x); });
  return out;
}
function csvImportSheet() {
  var body = '<p style="margin-top:0">Export a CSV, clean it in Excel or Sheets, then bring it back here. Keep the ID column: rows keep their identity, so your edits land on the right transaction and anything you deleted in the sheet can be deleted here too.</p>' +
    '<div class="wrap"><button class="chip" data-act="csv">Export transactions</button><button class="chip" data-act="csvinv">Export investments</button></div>' +
    '<label class="f">Cleaned file</label><input type="file" id="cf" accept=".csv,text/csv" class="t"><div id="cres"></div>';
  openSheet('Clean up in a spreadsheet', body, function (el) {
    $('#cf', el).addEventListener('change', function () {
      var f = this.files[0]; if (!f) return; var rd = new FileReader();
      rd.onload = function () {
        var diff;
        try { diff = csvDiff(csvParse(rd.result)); } catch (e) { diff = null; }
        if (!diff) { $('#cres', el).innerHTML = '<p class="neg">That file does not look like a ledger CSV. It needs at least the Date and Amount columns from the export.</p>'; return; }
        $('#cres', el).innerHTML = '<div class="kv" style="margin-top:14px"><span>Rows updated</span><span>' + diff.upd.length + '</span>' +
          '<span>Rows added</span><span>' + diff.add.length + '</span><span>Missing from the file</span><span>' + diff.del.length + '</span>' +
          (diff.bad ? '<span>Rows skipped, no valid date or amount</span><span>' + diff.bad + '</span>' : '') + '</div>' +
          (diff.del.length ? '<label style="display:flex;gap:8px;align-items:center;font-size:.85rem;margin-top:10px"><input type="checkbox" id="dodel"> Delete the ' + diff.del.length + ' ' + (diff.isInv ? 'entries' : 'transactions') + ' missing from the file</label>' : '') +
          '<p class="note">' + (diff.isInv ? 'Investment entries' : 'Transactions') + ' only. Bills, loans and settings are untouched.</p>' +
          '<div class="actions"><button class="btn" id="capply">Apply</button></div>';
        $('#capply', el).addEventListener('click', function () {
          var del = $('#dodel', el) && $('#dodel', el).checked;
          if (diff.isInv) {
            var keep = {}; diff.upd.forEach(function (e) { keep[e.id] = e; });
            S.ledger = S.ledger.filter(function (x) { return !(del && diff.del.some(function (y) { return y.id === x.id; })); })
              .map(function (x) { return keep[x.id] ? Object.assign({}, x, keep[x.id]) : x; });
            diff.add.forEach(function (e) { S.ledger.push(e); });
            S.ledger.forEach(function (e) {
              if (e.group) { venueMeta(e.venue, { name: e.venue, type: /prop|poker|crypto/.test(e.group) ? e.group : 'broker' }); delete e.group; }
            });
            mark('ledger'); mark('meta');
          } else {
            // take updated rows out of their month without removeTx, which would also delete
            // the People balance of a split and the fee rows of an instalment purchase
            var oldOf = {};
            diff.upd.forEach(function (t) {
              var old = findTx(t.id); if (!old) return; oldOf[t.id] = old;
              var om = monthOf(old.d); S.tx[om] = (S.tx[om] || []).filter(function (y) { return y.id !== t.id; }); if (!S.tx[om].length) delete S.tx[om]; markMonth(om);
            });
            if (del) diff.del.forEach(function (t) { removeTx(t); });
            diff.upd.concat(diff.add).forEach(function (t) {
              t.sub = cleanSub(t.sub);
              if (!catObj(t.cat)) S.meta.cats.push({ name: t.cat, type: t.t === 'inc' ? 'inc' : 'exp', kind: t.t === 'inc' ? 'other' : undefined });
              (t.tags || []).forEach(function (g) { if (S.meta.tags.indexOf(g) < 0) S.meta.tags.push(g); });
              rememberSub(t.cat, t.sub);
              var m = monthOf(t.d); (S.tx[m] = S.tx[m] || []).push(t); markMonth(m);
              var was = oldOf[t.id];
              if (t.split && was && (was.amt !== t.amt || was.d !== t.d)) { t.split.mine = Math.min(t.split.mine, t.amt); syncSplitDebt(t); }
            });
            mark('meta');
          }
          closeSheet(); render(); toast('Applied ' + (diff.upd.length + diff.add.length) + ' rows');
        });
      };
      rd.readAsText(f);
    });
  });
}
// Restore points: a full copy of your data taken just before each restore, kept separately
// from the change history (which only holds the last 40 changes), so a restore can always
// be reversed, even much later. The last three are kept on this device.
var RP_KEY = 'ledger-restore-points-v1';
function restorePoints() { try { return JSON.parse(LS.getItem(RP_KEY) || '[]'); } catch (e) { return []; } }
function saveRestorePoint(label) {
  var list = restorePoints();
  list.unshift({ t: Date.now(), label: label, n: allTx().length, data: JSON.stringify(S) });
  for (var k = 3; k > 0; k--) { try { LS.setItem(RP_KEY, JSON.stringify(list.slice(0, k))); return true; } catch (e) { } }
  return false;
}
function restoreSheet() {
  var pts = restorePoints();
  var body = '<p style="margin-top:0">Choose a ledger backup file, or paste its contents. It replaces everything in the app. What you have now is saved first as a restore point, so you can always come back to it.</p>' +
    '<input type="file" id="rf" accept=".json,application/json,text/plain" class="t">' +
    '<label class="f" for="rt">Or paste a backup</label><textarea class="t" id="rt" rows="4" placeholder="{&quot;meta&quot;: ..."></textarea>' +
    '<div class="actions"><button class="btn ghost" id="rgo">Restore pasted backup</button></div><p class="neg" id="rerr"></p>' +
    (pts.length ? '<label class="f" style="margin-top:18px">Go back to how things were</label><div class="panel">' + pts.map(function (p, i) {
      var dt = new Date(p.t);
      return '<div class="row"><div class="l"><b>' + esc(p.label) + '</b><span>' + dayLabel(ymdOf(dt)) + ' ' + dt.toTimeString().slice(0, 5) + ', ' + p.n + ' transaction' + (p.n === 1 ? '' : 's') + '</span></div><button class="chip sm" data-rp="' + i + '">Go back</button></div>';
    }).join('') + '</div><p class="note">Restore points are kept on this device. Going back also saves what you have now, so it can be undone too.</p>' : '');
  function apply(text, el, label) {
    try {
      var o = JSON.parse(text); if (!o || !o.meta || !o.tx) throw 0;
      saveRestorePoint(label || 'Before restoring a backup');
      delete o.exported; delete o.app;
      var before = Object.keys(S.tx);
      S = o; normalize(); markAll();
      // months the backup doesn't have must be removed from the cloud too, or a fresh sign-in brings them back
      before.forEach(function (m) { if (!S.tx[m]) markMonth(m); }); closeSheet(); UI.month = monthOf(today()); render();
      toastUndo('Backup restored, ' + allTx().length + ' transactions');
    } catch (e) { $('#rerr', el).textContent = 'That is not a ledger backup.'; }
  }
  openSheet('Restore a backup', body, function (el) {
    $('#rf', el).addEventListener('change', function () {
      var f = this.files[0]; if (!f) return; var rd = new FileReader();
      rd.onload = function () { apply(rd.result, el, 'Before restoring ' + f.name); };
      rd.readAsText(f);
    });
    $('#rgo', el).addEventListener('click', function () { apply($('#rt', el).value.trim(), el); });
    el.querySelectorAll('[data-rp]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = restorePoints()[+b.dataset.rp]; if (!p) return;
        if (!confirm('Go back to your data from ' + new Date(p.t).toLocaleString('en-SG') + '? What you have now is kept as a restore point.')) return;
        apply(p.data, el, 'Before going back to an earlier point');
      });
    });
  });
}
function syncSheet() {
  var pending = Object.keys(store.dirty).length;
  var state = store.mode === 'cloud' ? 'Everything is saved to your account.'
    : store.mode === 'cloud-offline' ? 'Your phone cannot reach the cloud right now. Changes are safe on this device and go up when the connection returns.'
    : store.mode === 'error' ? 'The cloud refused the last save. Your data is safe on this device, but nothing new is reaching your account until this is fixed.'
    : store.mode === 'auth' ? 'You are signed out.'
    : store.mode === 'demo' ? 'This is the demo. Its made-up data stays in this browser tab and is never sent anywhere.'
    : 'Syncing isn\u2019t set up here, so data is kept in this browser only.';
  var body = '<p style="margin-top:0">' + state + '</p>' +
    '<div class="kv"><span>State</span><span>' + ({ cloud: 'Synced', 'cloud-offline': 'Offline', error: 'Sync problem', local: 'This device only', auth: 'Signed out', demo: 'Demo' }[store.mode] || store.mode) + '</span>' +
    '<span>Changes waiting to upload</span><span>' + pending + '</span>' +
    '<span>Connection</span><span>' + (navigator.onLine === false ? 'No network' : 'Network available') + '</span></div>';
  if (store.err) body += '<p class="warn">' + esc(syncMain()) + '</p>' +
    '<details class="fold"><summary>Details</summary><div class="panel" style="padding:12px 14px"><div style="font-size:13px;word-break:break-word">' + esc(store.err) + '</div></div>' +
    '<p class="note">' + esc(syncHint(store.err)) + '</p></details>';
  body += store.mode === 'demo' ? '<div class="actions"><button class="btn" data-act="demo-exit">Leave the demo</button></div>' : '<div class="actions"><button class="btn ghost" id="sbk">Download a backup</button><button class="btn" id="sretry">Try again now</button></div>' +
    '<p class="note">Your data always stays on this device as well, so nothing is lost while sync is broken.</p>';
  openSheet('Sync status', body, function (el) {
    if (store.mode === 'demo') return;
    $('#sbk', el).addEventListener('click', function () { exportData(); });
    $('#sretry', el).addEventListener('click', function () {
      store.err = null; setSync('Checking\u2026'); closeSheet();
      if (store.mode === 'cloud') { flush(); } else { store.mode = 'connecting'; connect(); }
      setTimeout(function () { toast(store.mode === 'cloud' ? 'Synced' : store.mode === 'error' ? 'Still failing' : 'Trying\u2026'); }, 1500);
    });
  });
}
// Settings -> Delete my account: the delete_my_account() function in supabase/migrations removes every row of
// yours in the database and then the sign-in itself. Typing DELETE is the confirmation; there is no undo.
function deleteAccountSheet() {
  if (!store.sb || (store.mode !== 'cloud' && store.mode !== 'cloud-offline')) { openSheet('Delete my account', '<p>Sign in first, then you can delete the account.</p>'); return; }
  var body = '<p style="margin-top:0">This erases <b>' + esc(store.email || 'your account') + '</b> and everything in it: every entry, budget, chat and setting, in the cloud and on this device. It cannot be undone, so download a backup first if you want to keep a copy.</p>' +
    '<label class="f" for="delconf">Type DELETE to confirm</label><input class="t" id="delconf" autocomplete="off" autocapitalize="characters" spellcheck="false">' +
    '<p class="neg" id="delerr" role="alert"></p>' +
    '<div class="actions"><button class="btn ghost" data-act="export">Download a backup</button><button class="btn danger" id="delgo" disabled>Delete my account</button></div>';
  openSheet('Delete my account', body, function (el) {
    var inp = $('#delconf', el), go = $('#delgo', el), err = $('#delerr', el);
    inp.addEventListener('input', function () { go.disabled = inp.value.trim() !== 'DELETE'; });
    go.addEventListener('click', function () {
      if (inp.value.trim() !== 'DELETE') return;
      go.disabled = true; go.textContent = 'Deleting…'; err.textContent = '';
      store.sb.rpc('delete_my_account').then(function (r) {
        if (r.error) { go.disabled = false; go.textContent = 'Delete my account'; err.textContent = isNetworkErr(r.error) ? 'Could not reach the server. Check your connection and try again.' : 'Could not delete the account: ' + errText(r.error) + '. Try again, or email contact@ethantam.dev.'; return; }
        // the sign-in is gone on the server; drop the session and every copy kept on this device
        return Promise.resolve(store.sb.auth.signOut({ scope: 'local' })).catch(function () { }).then(function () {
          try { window.localStorage.clear(); } catch (e) { }
          try { [LS_KEY, 'ledger-dirty', BASE_KEY, HIST.KEY, RP_KEY, 'ledger-uid'].forEach(function (k) { LS.removeItem(k); }); } catch (e) { }
          store.dirty = {}; store.base = {}; store.uid = null; store.email = null; HIST.list = []; HIST.shadow = {}; HIST.ready = false;
          S = { meta: freshMeta(), ledger: [], debts: [], tx: {}, inbox: [], checks: [], bills: [], chats: [] };
          store.mode = 'auth'; closeSheet(); render(); toast('Your account and its data are deleted.');
        });
      }).catch(function () { go.disabled = false; go.textContent = 'Delete my account'; err.textContent = 'Could not reach the server. Check your connection and try again.'; });
    });
  });
}
function googleSheet() {
  var gid = (window.LEDGER_CONFIG || {}).googleClientId;
  if (!gid || !store.sb) { openSheet('Google sign-in', '<p>Google sign-in isn\u2019t switched on for this app.</p>'); return; }
  var body;
  if (store.google) {
    body = '<p>Connected to <b>' + esc(store.google) + '</b>. The Google button and your email code both open this same account.</p>' +
      '<div class="actions"><button class="btn danger" id="gunlink">Disconnect Google</button></div>' +
      '<p class="note">Disconnecting turns off one-tap sign-in. Your email code keeps working, and nothing in your data changes.</p>';
  } else {
    body = '<p>Optional. Connect Google to open this account with one tap on any device \u2014 the same account, the same data. Your email code keeps working too.</p>' +
      '<div id="gconn" class="gbtn"></div>' +
      '<p class="note">The Google account should use <b>' + esc(store.email || 'the same email as this account') + '</b>, so it connects to the right account.</p>';
  }
  openSheet('Google sign-in', body, function (el) {
    var conn = $('#gconn', el);
    if (conn) {
      conn.addEventListener('pointerdown', function () {
        showSplash('Opening Google…');
      });
      GoogleSignIn.mount(conn, gid, function (idToken, nonce) {
        setSplashText('Connecting…');
        var payload = null;
        try { payload = JSON.parse(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { }
        var gmail = payload && payload.email;
        if (gmail && store.email && gmail.toLowerCase() !== store.email.toLowerCase()) {
          hideSplash();
          toast('That Google account (' + gmail + ') doesn\u2019t match this account\u2019s email (' + store.email + '). Use the Google account with the same email.');
          return;
        }
        // The vendored supabase-js linkIdentity only does the redirect flow, which
        // needs a Google client secret. With the emails matching and verified,
        // Supabase's automatic linking attaches the identity via the same
        // pop-up sign-in, so the account gains Google without a secret.
        store.sb.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce: nonce }).then(function (r) {
          if (r.error) {
            hideSplash();
            if (/provider is not enabled|unsupported provider/i.test(r.error.message)) { toast('Google sign-in isn\u2019t switched on yet.'); return; }
            if (/verified|verification/i.test(r.error.message)) { toast('Your email isn\u2019t verified yet. Verify it first, then connect Google.'); return; }
            toast(otpErr(r.error) || r.error.message); return;
          }
          var linked = (r.data && r.data.user && r.data.user.identities || []).some(function (i) { return i.provider === 'google'; });
          if (!linked) { hideSplash(); toast('Google didn\u2019t connect \u2014 the emails must match.'); return; }
          store.google = gmail || store.google;
          hideSplash();
          toast('Google connected');
          closeSheet(); render();
        }).catch(function () { hideSplash(); toast('Could not connect Google. Try again.'); });
      }, {}).catch(function () { hideSplash(); toast('Could not load Google sign-in.'); });
    }
    var un = $('#gunlink', el);
    if (un) un.addEventListener('click', function () {
      store.sb.auth.getUserIdentities().then(function (r) {
        if (r.error) { toast(r.error.message); return; }
        var g = (r.data.identities || []).filter(function (i) { return i.provider === 'google'; })[0];
        if (!g) { store.google = null; closeSheet(); render(); return; }
        var others = (r.data.identities || []).filter(function (i) { return i.provider !== 'google'; });
        // Email-code accounts in 20bucks have no password identity, so Google
        // being the only identity is normal: the email code still signs in,
        // because Supabase keeps the email as a magic-link/OTP way in.
        if (!others.length && !confirm('Google is the only identity on this account. Your email code will still work. Disconnect anyway?')) return;
        store.sb.auth.unlinkIdentity({ identity: g }).then(function (r2) {
          if (r2.error) { toast(r2.error.message); return; }
          store.google = null; toast('Google disconnected'); closeSheet(); render();
        });
      });
    });
  });
}

function basisSheet() {
  var body = '<div class="seg" id="bs"><button data-b="cash" aria-pressed="' + cashBasis() + '">Cash basis</button><button data-b="balance" aria-pressed="' + !cashBasis() + '">Count balances</button></div>' +
    '<p style="margin-top:4px"><b>Cash basis</b> treats brokers like your prop firm and poker accounts. Money you put in is money gone, money you take out is money back, and the gain or loss is the difference. Anything still in the account is paper value: shown for reference, never added to your money.</p>' +
    '<p><b>Count balances</b> treats what is in your accounts as capital you own, and works out profit as balance minus opening balance, adjusted for deposits and withdrawals. It needs a current balance for each account.</p>' +
    '<p class="note">Either way, deposits and withdrawals are never counted as spending or income, and balance checks only cover money you can actually reach.</p>';
  openSheet('Investment accounting', body, function (el) {
    $('#bs', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-b]'); if (!b) return;
      S.meta.basis = b.dataset.b; mark('meta'); closeSheet(); render(); toast('Saved');
    });
  });
}
function themeSheet() {
  var cur = localTheme();
  openSheet('Appearance', '<div class="seg" id="th">' + [['', 'Match device'], ['light', 'Light'], ['dark', 'Dark']].map(function (t) { return '<button data-th="' + t[0] + '" aria-pressed="' + (cur === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div>', function (el) {
    $('#th', el).addEventListener('click', function (e) { var b = e.target.closest('[data-th]'); if (!b) return; try { if (b.dataset.th) LS.setItem('ledger-theme', b.dataset.th); else LS.removeItem('ledger-theme'); } catch (x) { } applyTheme(); closeSheet(); render(); });
  });
}

// ---------- balance checks ----------
// The ledger as js/money.js reads it: every transaction, investment entries, People entries, PayLater bills.
function moneyData() { return { tx: allTx(), ledger: S.ledger, debts: S.debts, bills: S.bills }; }
// Net change to your money after count c, up to today (money.js flowsSince).
function flowsSince(c) { return Money.flowsSince(c, moneyData(), today()); }
// Each account's balance = what you counted last time + everything since that names it. "Since"
// means after the moment of the count: an entry dated the count day but logged later is after it.
// Money that moved without naming an account is shown separately, so the total still
// agrees with the balance check.
function accountBalances() {
  var lc = lastCheck(), since = lc ? lc.d : null, lines = (lc && lc.lines) || {};
  var accs = wallets(), bal = bag(), touched = bag();
  accs.forEach(function (n) { bal[n] = lines[n] != null ? +lines[n] : null; });
  var noWallet = 0, noWalletN = 0, people = 0;
  if (lc) walletMoves(lc).forEach(function (m) {
    if (m.acct) { bal[m.acct] = r2((bal[m.acct] || 0) + m.amt); touched[m.acct] = 1; }
    else if (m.kind === 'debt') people += m.amt;
    else if (!m.skip) { noWallet += m.amt; noWalletN++; }
  });
  // what you owe on each PayLater line: your count, moved by purchases, fees and payments since
  var liabNames = {};
  S.meta.accounts.forEach(function (a) { if (a.liability) liabNames[a.name] = 1; });
  providers().forEach(function (p) { if (laterOwed(p.name) > 0.005 || lines[p.name] != null) liabNames[p.name] = 1; });
  var liabs = Object.keys(liabNames).map(function (n) {
    var counted = lines[n] != null ? +lines[n] : null, delta = 0;
    if (since) {
      allTx().forEach(function (t) { if (t.t === 'exp' && t.pm === 'later' && provOf(t) === n && afterCount(lc, t)) delta += t.amt + ((t.inst && t.inst.fee) || 0); });
      S.bills.filter(function (b) { return billProv(b) === n; }).forEach(function (b) {
        (b.feeTxs || []).concat(b.feeTx ? [b.feeTx] : []).forEach(function (id) { var f = findTx(id); if (f && afterCount(lc, f)) delta += f.amt; });
        (b.payments || []).forEach(function (p) { if (afterCount(lc, p)) delta -= p.amt; });
      });
    }
    var bills = laterOwed(n), now = counted != null ? r2(Math.max(0, counted + delta)) : bills;
    // not in the last count: it wasn't in that total, so only its change since then counts
    return { name: n, now: now, bills: bills, counted: counted, math: counted != null ? now : r2(delta) };
  }).filter(function (l) { return l.now > 0.005 || l.counted != null; });
  // balances you counted in wallets that have since been removed
  var gone = r2(sum(Object.keys(lines).filter(function (n) { return accs.indexOf(n) < 0 && !liabNames[n] && !S.meta.accounts.some(function (a) { return a.name === n; }); }), function (n) { return +lines[n] || 0; }));
  // US$ and crypto wallets: what they're worth now, at live rates; the change since the count is market moves
  var reval = 0, native = (lc && lc.native) || {};
  accs.forEach(function (n) {
    var a = acctOf(n); if (!a || !a.cur || a.cur === 'SGD') return;
    var book = bal[n] || 0, live = null;
    if (a.cur === 'USD' && usdRate() && native[n] && native[n].amt != null) live = r2(native[n].amt * usdRate() + (book - (+lines[n] || 0)));
    if (a.cur === 'CRYPTO') { var cv = coinsValue(a); if (!cv.missing.length) live = cv.value; }
    if (live != null) { if (lc) reval += live - book; bal[n] = live; }
  });
  reval = r2(reval);
  var total = lc ? flowsSince(lc) : 0, expected = lc ? r2(lc.total + total + reval) : null;
  var named = r2(sum(accs, function (n) { return bal[n] || 0; })), owed = r2(sum(liabs, function (l) { return l.math; }));
  var unassigned = lc ? r2(expected - (named + gone - owed)) : 0;
  return { since: since, lc: lc, bal: bal, touched: touched, unassigned: unassigned, expected: expected, owed: owed, accs: accs, liabs: liabs, gone: gone,
    noWallet: r2(noWallet), noWalletN: noWalletN, people: r2(people), reval: reval };
}
// ---------- wallet management ----------
// Every place a wallet's name is stored: purchases and income (acct), transfers (from/to),
// investment entries (acct), PayLater payments (from), and past balance counts (lines).
function walletUsage(n) {
  var u = { tx: 0, xfer: 0, inv: 0, pay: 0 };
  allTx().forEach(function (t) { if (t.t === 'xfer') { if (t.from === n || t.to === n) u.xfer++; } else if (t.acct === n) u.tx++; });
  S.ledger.forEach(function (e) { if (e.acct === n) u.inv++; });
  S.bills.forEach(function (b) { (b.payments || []).forEach(function (p) { if (p.from === n) u.pay++; }); });
  u.total = u.tx + u.xfer + u.inv + u.pay;
  return u;
}
// One PayLater provider spelled two ways ("GrabPay Later", "Grab PayLater") splits its
// bills and owed balance in two. Point everything at `to`, and fold same-period bills together.
function provKey(n) { return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
function moveProvider(from, to) {
  Object.keys(S.tx).forEach(function (m) {
    var hit = false;
    S.tx[m].forEach(function (t) { if (t.pm === 'later' && provOf(t) === from) { t.plp = to; hit = true; } });
    if (hit) markMonth(m);
  });
  S.bills.forEach(function (b) { if (billProv(b) === from) b.prov = to; });
  var byPeriod = {};
  S.bills = S.bills.filter(function (b) {
    var k = billProv(b) + '|' + b.from, keep = byPeriod[k];
    if (!keep) { byPeriod[k] = b; return true; }
    keep.payments = (keep.payments || []).concat(b.payments || []);
    keep.fee = r2((keep.fee || 0) + (b.fee || 0)); keep.n = Math.max(keep.n || 1, b.n || 1); keep.first = keep.first || b.first;
    keep.feeTxs = (keep.feeTxs || []).concat(b.feeTxs || []);
    return false;
  });
  S.checks.forEach(function (c) {
    if (c.lines && c.lines[from] != null) { c.lines[to] = r2((+c.lines[to] || 0) + +c.lines[from]); delete c.lines[from]; }
  });
  S.meta.plProviders = (S.meta.plProviders || []).filter(function (x) { return x.name !== from; });
  var hasTo = S.meta.accounts.some(function (a) { return a.name === to; });
  S.meta.accounts = S.meta.accounts.filter(function (a) { return !(a.name === from && hasTo); });
  S.meta.accounts.forEach(function (a) { if (a.name === from) a.name = to; });
  mark('bills'); mark('checks'); mark('meta');
}
// Point everything that names `from` at `to`. If `to` already exists this is a merge.
function moveWallet(from, to) {
  var months = {};
  Object.keys(S.tx).forEach(function (m) {
    S.tx[m].forEach(function (t) {
      if (t.acct === from) { t.acct = to; months[m] = 1; }
      if (t.from === from) { t.from = to; months[m] = 1; }
      if (t.to === from) { t.to = to; months[m] = 1; }
    });
  });
  // a transfer between the two wallets being merged is now a transfer to itself: drop it
  Object.keys(S.tx).forEach(function (m) {
    var before = S.tx[m].length;
    S.tx[m] = S.tx[m].filter(function (t) { return !(t.t === 'xfer' && t.from === t.to); });
    if (S.tx[m].length !== before) months[m] = 1;
    if (!S.tx[m].length) delete S.tx[m];
  });
  Object.keys(months).forEach(markMonth);
  S.ledger.forEach(function (e) { if (e.acct === from) e.acct = to; });
  S.bills.forEach(function (b) { (b.payments || []).forEach(function (p) { if (p.from === from) p.from = to; }); });
  S.checks.forEach(function (c) {
    if (c.lines && c.lines[from] != null) { c.lines[to] = r2((+c.lines[to] || 0) + +c.lines[from]); delete c.lines[from]; }
  });
  if (S.meta.lastAcct === from) S.meta.lastAcct = to;
  mark('ledger'); mark('bills'); mark('checks'); mark('meta');
}
function renameWallet(from, to) {
  to = String(to || '').trim(); if (!to || to === from) return false;
  var exists = S.meta.accounts.some(function (a) { return a.name === to && !a.liability; });
  moveWallet(from, to);
  if (exists) S.meta.accounts = S.meta.accounts.filter(function (a) { return a.name !== from; });
  else S.meta.accounts.forEach(function (a) { if (a.name === from) a.name = to; });
  mark('meta');
  return exists ? 'merged' : 'renamed';
}
function deleteWallet(n, into) {
  if (into) { moveWallet(n, into); }
  else {
    // no destination: purchases and investment entries simply lose the wallet; anything
    // that cannot exist without one (transfers, PayLater payments) blocks this path
    var months = {};
    Object.keys(S.tx).forEach(function (m) { S.tx[m].forEach(function (t) { if (t.acct === n) { delete t.acct; months[m] = 1; } }); });
    Object.keys(months).forEach(markMonth);
    S.ledger.forEach(function (e) { if (e.acct === n) delete e.acct; });
    S.checks.forEach(function (c) { if (c.lines) delete c.lines[n]; });
    if (S.meta.lastAcct === n) delete S.meta.lastAcct;
    mark('ledger'); mark('checks');
  }
  S.meta.accounts = S.meta.accounts.filter(function (a) { return a.name !== n; });
  mark('meta');
}
// ---------- wallet page ----------
// Everything that moved money in or out of one wallet, as signed amounts.
function walletFlows(n) {
  return Money.walletFlows(moneyData(), n).map(function (f) {
    var t = f.ref;
    if (f.src === 'xfer-out' || f.src === 'xfer-in') return { d: f.d, ref: t, amt: f.amt, title: t.note || 'Transfer', sub: f.src === 'xfer-out' ? 'To ' + t.to : 'From ' + t.from, attr: 'data-edit-xfer="' + esc(t.id) + '"', av: '\u21c4', kind: 'xfer' };
    if (f.src === 'tx') return { d: f.d, ref: t, amt: f.amt, title: t.note || plain(t.cat), sub: plain(t.cat) + (t.sub ? ' \u00b7 ' + t.sub : ''), attr: 'data-edit-tx="' + esc(t.id) + '"', av: avatar(t.cat), kind: t.t };
    if (f.src === 'inv') return { d: f.d, ref: t, amt: f.amt, title: t.venue + (t.f === 'out' ? ' withdrawal' : ' deposit'), sub: t.note || 'Investment', attr: 'data-venue="' + esc(t.venue) + '"', av: '\u2197', kind: 'inv' };
    if (f.src === 'debt') return { d: f.d, ref: t, amt: f.amt, title: t.k === 'settle' ? 'Settled up with ' + t.person : t.amt > 0 ? (t.k === 'paid' ? 'Paid ' + t.person + ' back' : 'Lent to ' + t.person) : t.person + ' paid you', sub: t.note || 'People', attr: 'data-person="' + esc(t.person) + '"', av: '\u21c4', kind: 'xfer' };
    return { d: f.d, ref: t, amt: f.amt, title: 'Paid ' + f.prov, sub: 'PayLater bill', attr: 'data-lump="' + esc(f.k) + '"', av: '\uD83D\uDCB3', kind: 'bill' };
  });
}
// Balance on any day, anchored to your last count of this wallet. Without a count we can
// only show how much it went up or down, so the numbers are relative (money.js walletModel).
function walletModel(n) { return Money.walletModel(walletFlows(n), checksSorted(), n, today()); }
function walletPage(n, range) {
  range = range || UI.wrange || 90; UI.wrange = range;
  var M = walletModel(n), t0 = today();
  var start = range === 'all' ? (M.flows.length ? M.flows[M.flows.length - 1].d : t0) : addDays(t0, -(range - 1));
  if (M.anchorD && M.anchorD < start && range === 'all') start = M.anchorD;
  var inR = M.flows.filter(function (f) { return f.d >= start && f.d <= t0; });
  var inn = r2(sum(inR.filter(function (f) { return f.amt > 0; }), function (f) { return f.amt; })), outt = r2(-sum(inR.filter(function (f) { return f.amt < 0; }), function (f) { return f.amt; }));
  var rel = M.anchorD == null;
  var body = '<div class="wal-hero"><span>' + (rel ? 'Change since first entry' : 'Balance now') + '</span><b>' + (rel ? signed(M.now) : money(M.now)) + '</b>' +
    '<em>' + (rel ? 'Not counted yet. Count it once to see real balances.' : 'Counted ' + money(M.anchor) + ' on ' + countLabel(M.anchorC) + (M.flows.some(function (f) { return flowAfter(M.anchorC, f); }) ? ', updated since' : '')) + '</em></div>' +
    '<div class="seg wal-range" id="wr">' + [[30, '30 days'], [90, '90 days'], ['all', 'All']].map(function (r) { return '<button data-wr="' + r[0] + '" aria-pressed="' + (range === r[0]) + '">' + r[1] + '</button>'; }).join('') + '</div>' +
    '<div class="wal-chart"><canvas id="wch" aria-label="Balance over time"></canvas></div>' +
    '<div class="wal-stats"><div><b class="pos">+' + money(inn, 0) + '</b><span>In</span></div><div><b>\u2212' + money(outt, 0) + '</b><span>Out</span></div><div><b>' + inR.length + '</b><span>Entries</span></div></div>' +
    '<div class="actions" style="margin:4px 0 14px"><button class="btn sm ghost" id="wmanage">Rename or delete</button><button class="btn sm" data-act="check">Count now</button></div>';
  if (!inR.length) body += '<div class="empty">Nothing in this period. Choose ' + esc(n) + ' under "Paid with" when you log something.</div>';
  else {
    var run = M.now, lastDay = '', rows = '';
    // running balance after each entry, newest first
    var after = {}; var b0 = M.balOn(t0);
    M.flows.forEach(function (f, i) { after[i] = b0; b0 = r2(b0 - f.amt); });
    M.flows.forEach(function (f, i) {
      if (f.d < start || f.d > t0) return;
      if (f.d !== lastDay) { rows += '<div class="day">' + dayLabel(f.d) + '</div>'; lastDay = f.d; }
      rows += '<button class="row" ' + f.attr + '><span class="av' + (f.kind === 'xfer' || f.kind === 'bill' || f.kind === 'inv' ? ' mv' : '') + '">' + esc(f.av) + '</span><div class="l"><b>' + esc(f.title) + '</b><span>' + esc(f.sub) + '</span></div>' +
        '<div class="r ' + (f.amt > 0 ? 'pos' : '') + '">' + signed(f.amt) + '<span>' + (rel ? 'net ' + signed(after[i]) : 'bal ' + money(after[i])) + '</span></div></button>';
    });
    body += '<div class="panel wal-list">' + rows + '</div>';
  }
  body += countGapRows(n);
  openSheet(n, body, function (el) {
    el.closest('dialog') && el.closest('dialog').classList.add('tall');
    $('#wr', el).addEventListener('click', function (e) { var b = e.target.closest('[data-wr]'); if (!b) return; var v = b.dataset.wr === 'all' ? 'all' : +b.dataset.wr; walletPage(n, v); });
    $('#wmanage', el).addEventListener('click', function () { walletSheet(n); });
    el.addEventListener('click', function (e) { var b = e.target.closest('[data-cg]'); if (b) countGapSheet(S.checks.filter(function (c) { return c.id === b.dataset.cg; })[0], n); }, { signal: sheetScope.signal });
    drawWalletChart(el, M, start, t0, rel);
  });
}
// Vertical guide line where you touch or hover, so the tooltip is easy to read on a phone.
var CROSSHAIR = {
  id: 'crosshair',
  afterDatasetsDraw: function (chart) {
    var a = chart.tooltip && chart.tooltip.getActiveElements ? chart.tooltip.getActiveElements() : [];
    if (!a.length) return;
    var x = a[0].element.x, ctx = chart.ctx, top = chart.chartArea.top, bottom = chart.chartArea.bottom;
    ctx.save(); ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom);
    ctx.lineWidth = 1; ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim() || '#888';
    ctx.setLineDash([3, 3]); ctx.stroke(); ctx.restore();
  }
};
// Chart.js is ~200 KB and no page needs it until a chart is drawn: fetched on first use, not on load.
var CHART_JS = { state: 'idle', queue: [] };
function ensureChart(cb) {
  if (window.Chart || CHART_JS.state === 'failed') return cb();
  if (CHART_JS.state === 'loading') { CHART_JS.queue.push(cb); return; }
  CHART_JS.state = 'loading'; CHART_JS.queue.push(cb);
  var s = document.createElement('script');
  s.src = 'vendor/chart.umd.min.js';
  s.onload = function () { CHART_JS.state = 'ready'; CHART_JS.queue.splice(0).forEach(function (f) { f(); }); };
  s.onerror = function () { CHART_JS.state = 'failed'; CHART_JS.queue.splice(0).forEach(function (f) { f(); }); };
  document.head.appendChild(s);
}
function drawWalletChart(el, M, start, end, rel) {
  var cv = $('#wch', el); if (!cv) return;
  ensureChart(function () { if (!window.Chart) return;
  var days = [], d = start; while (d <= end && days.length < 800) { days.push(d); d = addDays(d, 1); }
  // every day is a point, so touching anywhere shows that exact day
  var cs = getComputedStyle(document.documentElement), ink = cs.getPropertyValue('--accent').trim() || '#2f5cff', muted = cs.getPropertyValue('--muted').trim() || '#888';
  var surface = cs.getPropertyValue('--surface').trim() || '#fff', text = cs.getPropertyValue('--ink').trim() || '#111';
  var vals = days.map(M.balOn);
  var moved = {}; M.flows.forEach(function (f) { moved[f.d] = (moved[f.d] || 0) + f.amt; });
  if (walletPage.chart) { try { walletPage.chart.destroy(); } catch (e) { } }
  walletPage.chart = new Chart(cv, {
    type: 'line',
    data: { labels: days.map(function (x) { return dayLabel(x).replace(/^\w+, /, ''); }),
      datasets: [{ data: vals, borderColor: ink, backgroundColor: ink + '22', fill: true, tension: .25, pointRadius: 0, pointHitRadius: 12,
        pointHoverRadius: 5, pointHoverBackgroundColor: ink, pointHoverBorderColor: surface, pointHoverBorderWidth: 2, borderWidth: 2 }] },
    options: { responsive: true, maintainAspectRatio: false, animation: { duration: 500 },
      interaction: { mode: 'index', intersect: false, axis: 'x' },
      plugins: { legend: { display: false },
        tooltip: { enabled: true, displayColors: false, backgroundColor: text, titleColor: surface, bodyColor: surface, padding: 10, cornerRadius: 10,
          titleFont: { weight: '600' }, bodyFont: { size: 13 },
          callbacks: {
            title: function (items) { var x = days[items[0].dataIndex]; return dayLabel(x) + ' ' + x.slice(0, 4); },
            label: function (c) { return (rel ? 'Change so far ' + signed(c.parsed.y) : 'Balance ' + money(c.parsed.y)); },
            afterLabel: function (c) { var mv = moved[days[c.dataIndex]]; return mv ? 'That day ' + signed(r2(mv)) : ''; }
          } } },
      scales: { x: { grid: { display: false }, ticks: { color: muted, maxTicksLimit: 5, maxRotation: 0, autoSkip: true } },
        y: { grid: { color: muted + '22' }, ticks: { color: muted, maxTicksLimit: 4, callback: function (v) { return '$' + Math.round(v); } } } } },
    plugins: [CROSSHAIR]
  });
  });
}
function walletSheet(n) {
  var u = walletUsage(n), others = wallets().filter(function (w) { return w !== n; });
  var used = [u.tx && u.tx + ' purchase' + (u.tx === 1 ? '' : 's') + ' or income', u.xfer && u.xfer + ' transfer' + (u.xfer === 1 ? '' : 's'),
    u.inv && u.inv + ' investment entr' + (u.inv === 1 ? 'y' : 'ies'), u.pay && u.pay + ' PayLater payment' + (u.pay === 1 ? '' : 's')].filter(Boolean);
  var body = '<div class="kv" style="margin-top:0"><span>Used by</span><span>' + (used.length ? used.join(', ') : 'nothing yet') + '</span></div>' +
    '<label class="f" for="wn">Name</label><div style="display:flex;gap:8px"><input class="t" id="wn" value="' + esc(n) + '"><button class="btn sm" id="wren">Rename</button></div>' +
    '<p class="note">Renaming updates everything above in one go. Rename it to another wallet\u2019s name to merge the two.</p>' +
    '<label class="f">Currency</label><div class="seg" id="wcur">' + [['SGD', 'S$'], ['USD', 'US$'], ['CRYPTO', 'Crypto']].map(function (c) { return '<button data-wc="' + c[0] + '" aria-pressed="' + (walletCur(n) === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div>' +
    '<div id="wcoins"></div><p class="note" id="wcurmsg"></p>' +
    '<label class="f" style="margin-top:22px">Delete this wallet</label>' +
    (others.length ? '<label class="f" for="winto" style="margin-top:4px">Move its ' + (u.total ? u.total + ' entries' : 'history') + ' to</label><select class="t" id="winto">' +
      others.map(function (w) { return '<option' + (w === defWallet() && w !== n ? ' selected' : '') + '>' + esc(w) + '</option>'; }).join('') +
      (u.xfer || u.pay ? '' : '<option value="">Nowhere, leave them without a wallet</option>') + '</select>' : '') +
    '<p class="note" id="wdmsg"></p>' +
    '<div class="actions"><button class="btn danger" id="wdel" style="flex:1">Delete ' + esc(n) + '</button></div>';
  openSheet(n, body, function (el) {
    var acc = acctOf(n), coins = JSON.parse(JSON.stringify((acc && acc.coins) || []));
    function drawCur() {
      var cur = walletCur(n);
      el.querySelectorAll('#wcur button').forEach(function (x) { x.setAttribute('aria-pressed', x.dataset.wc === cur); });
      $('#wcurmsg', el).textContent = cur === 'SGD' ? 'Counted and shown in S$, like everything you log.'
        : cur === 'USD' ? 'Counted in US$ at your balance checks and shown in S$ at today\u2019s rate. ' + ratesNote() + '.'
        : 'Add each coin and how much you hold; stablecoins like USDT count as US$1. Valued live in S$. ' + ratesNote() + '.';
      $('#wcoins', el).innerHTML = cur !== 'CRYPTO' ? '' : '<div class="panel coins">' + coins.map(function (c, i) {
        var pr = coinPrice(c.sym);
        return '<div class="row"><input class="t sym" data-ci="' + i + '" data-k="sym" value="' + esc(c.sym) + '" placeholder="BTC" aria-label="Coin">' +
          '<input class="t" data-ci="' + i + '" data-k="qty" inputmode="decimal" value="' + esc(c.qty) + '" placeholder="0.00" aria-label="Amount held">' +
          '<span class="cval">' + (pr != null && +c.qty ? money(c.qty * pr) : '') + '</span><button class="chip x" data-crm="' + i + '" aria-label="Remove">\u2715</button></div>';
      }).join('') + '</div><div class="actions"><button class="btn sm ghost" id="cadd">+ Add a coin</button><button class="btn sm" id="csave">Save coins</button></div>';
    }
    $('#wcur', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-wc]'); if (!b || !acc) return;
      acc.cur = b.dataset.wc; if (acc.cur === 'SGD') delete acc.cur; mark('meta'); drawCur(); render();
      refreshRates().then(function (ch) { if (ch) { drawCur(); render(); } });
    });
    el.addEventListener('input', function (e) { var i = e.target.dataset && e.target.dataset.ci; if (i == null) return; coins[+i][e.target.dataset.k] = e.target.dataset.k === 'sym' ? e.target.value.trim().toUpperCase() : e.target.value; });
    el.addEventListener('click', function (e) {
      if (e.target.closest('#cadd')) { coins.push({ sym: '', qty: '' }); drawCur(); var ins = el.querySelectorAll('.coins .sym'); if (ins.length) ins[ins.length - 1].focus(); return; }
      var rm = e.target.closest('[data-crm]'); if (rm) { coins.splice(+rm.dataset.crm, 1); drawCur(); return; }
      if (e.target.closest('#csave')) {
        acc.coins = coins.filter(function (c) { return c.sym && +c.qty > 0; }).map(function (c) { return { sym: c.sym.toUpperCase(), qty: +c.qty }; });
        coins = JSON.parse(JSON.stringify(acc.coins)); mark('meta');
        refreshRates(true).then(function () { drawCur(); render(); toast('Coins saved'); });
      }
    });
    drawCur();
    function msg() {
      var into = $('#winto', el) ? $('#winto', el).value : '';
      $('#wdmsg', el).textContent = !u.total ? 'Nothing uses it, so it simply goes.'
        : into ? 'Every entry moves to ' + into + ', and past balance counts for ' + n + ' are added into ' + into + '\u2019s, so your totals stay the same.'
        : 'Its purchases and investment entries keep their amounts but lose the wallet, so they show as "Not assigned" in Balances.';
    }
    var wi = $('#winto', el); if (wi) wi.addEventListener('change', msg); msg();
    $('#wren', el).addEventListener('click', function () {
      var to = $('#wn', el).value.trim();
      if (S.meta.accounts.some(function (a) { return a.name === to && a.liability; })) { toast('That name is a PayLater account'); return; }
      if (to !== n && wallets().indexOf(to) > -1 && !confirm('Merge ' + n + ' into ' + to + '? All its entries move across.')) return;
      snapshot(); var r = renameWallet(n, to); if (!r) return;
      closeSheet(); render(); toastUndo(r === 'merged' ? 'Merged into ' + to : 'Renamed to ' + to);
    });
    $('#wdel', el).addEventListener('click', function () {
      if (!others.length) { toast('Keep at least one wallet'); return; }
      var into = $('#winto', el) ? $('#winto', el).value : '';
      snapshot(); deleteWallet(n, into || null); closeSheet(); render(); toastUndo(n + ' deleted');
    });
  });
}

// ---------- currencies: wallets in US$ or crypto, valued live in S$ ----------
// Everything you log stays in S$ (you convert before logging). A wallet can instead be in
// US$ (counted in US$) or hold coins; those are valued at live rates, and the difference
// since your last count shows as market moves, so totals still reconcile.
var COIN_IDS = { BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', BNB: 'binancecoin', XRP: 'ripple', ADA: 'cardano', DOGE: 'dogecoin', TRX: 'tron', TON: 'the-open-network',
  AVAX: 'avalanche-2', DOT: 'polkadot', LINK: 'chainlink', LTC: 'litecoin', SUI: 'sui', ARB: 'arbitrum', OP: 'optimism', NEAR: 'near', ATOM: 'cosmos', HYPE: 'hyperliquid' };
var STABLES = { USDT: 1, USDC: 1, FDUSD: 1, DAI: 1, TUSD: 1, PYUSD: 1, USDE: 1, USDS: 1 }; // counted as US$1
var RATES = (function () { try { return JSON.parse(LS.getItem('ledger-rates') || 'null') || {}; } catch (e) { return {}; } })();
function usdRate() { return RATES.usd || null; } // S$ per US$
function coinPrice(sym) { sym = String(sym || '').toUpperCase(); if (STABLES[sym]) return usdRate(); return (RATES.coins && RATES.coins[sym]) || null; }
function acctOf(n) { return S.meta.accounts.filter(function (a) { return a.name === n; })[0] || null; }
function walletCur(n) { var a = acctOf(n); return (a && a.cur) || 'SGD'; }
function hasForeign() { return S.meta.accounts.some(function (a) { return a.cur && a.cur !== 'SGD'; }); }
function usd(n, dp) { return money(n, dp).replace('$', 'US$'); }
function qtyLabel(q) { return (+q).toLocaleString('en-SG', { maximumFractionDigits: 8 }); }
function coinsValue(a) {
  var v = 0, missing = [];
  (a.coins || []).forEach(function (c) { var pr = coinPrice(c.sym); if (pr == null) missing.push(c.sym); else v += (+c.qty || 0) * pr; });
  return { value: r2(v), missing: missing };
}
function coinsLabel(a) { return (a.coins || []).map(function (c) { return qtyLabel(c.qty) + ' ' + esc(String(c.sym).toUpperCase()); }).join(' \u00b7 ') || 'No coins added'; }
function ratesInit() { return window.AbortSignal && AbortSignal.timeout ? { signal: AbortSignal.timeout(15000) } : {}; }
function ratesNote() {
  if (!RATES.usd) return 'Live rates aren\u2019t loaded yet';
  var s = 'US$1 = S$' + (+RATES.usd).toFixed(4) + ', updated ' + chatWhen(RATES.usdAt || RATES.at);
  if (RATES.coinsAt && RATES.usdAt && Math.abs(Date.parse(RATES.usdAt) - Date.parse(RATES.coinsAt)) > 3600e3) s += '; coin prices ' + chatWhen(RATES.coinsAt);
  return s;
}
// US$ from open.er-api.com, coins from CoinGecko; both free and keyless. Cached, so offline uses the last rates.
function refreshRates(force) {
  if (!force && RATES.at && Date.now() - Date.parse(RATES.at) < 30 * 60e3) return Promise.resolve(false);
  var syms = { BTC: 1, ETH: 1, SOL: 1 };
  S.meta.accounts.forEach(function (a) { (a.coins || []).forEach(function (c) { syms[String(c.sym).toUpperCase()] = 1; }); });
  var ids = Object.keys(syms).map(function (x) { return COIN_IDS[x]; }).filter(Boolean);
  var fx = fetch('https://open.er-api.com/v6/latest/USD', ratesInit()).then(function (r) { return r.json(); }).then(function (j) { return j && j.rates && j.rates.SGD; });
  var cg = fetch('https://api.coingecko.com/api/v3/simple/price?ids=' + ids.join(',') + '&vs_currencies=sgd', ratesInit()).then(function (r) { return r.json(); });
  return Promise.all([fx.catch(function () { return null; }), cg.catch(function () { return null; })]).then(function (res) {
    if (!res[0] && !res[1]) return false;
    var coins = Object.assign({}, RATES.coins || {});
    if (res[1]) Object.keys(COIN_IDS).forEach(function (x) { var q = res[1][COIN_IDS[x]]; if (q && q.sgd) coins[x] = q.sgd; });
    var now = new Date().toISOString();
    // one clock per source: if only one of the two answered, the other keeps its own age
    RATES = { usd: res[0] || RATES.usd, coins: coins, at: now, usdAt: res[0] ? now : (RATES.usdAt || RATES.at), coinsAt: res[1] ? now : (RATES.coinsAt || RATES.at) };
    try { LS.setItem('ledger-rates', JSON.stringify(RATES)); } catch (e) { }
    return true;
  });
}
function ratesMaybe() {
  if (!hasForeign()) return;
  refreshRates().then(function (changed) { if (changed && (UI.tab === 'pnl' || UI.tab === 'home') && !(dlg && dlg.open)) render(); }).catch(function () { });
}
// Convert anything: S$, US$ or a coin you hold, into S$ and US$.
function convertSheet() {
  var opts = ['SGD', 'USD'].concat(Object.keys(RATES.coins || {})).concat(Object.keys(STABLES));
  S.meta.accounts.forEach(function (a) { (a.coins || []).forEach(function (c) { var x = String(c.sym).toUpperCase(); if (opts.indexOf(x) < 0) opts.push(x); }); });
  opts = opts.filter(function (x, i) { return opts.indexOf(x) === i; });
  var body = '<div class="conv"><div class="amt-in"><span id="cvsym">S$</span><input id="cva" inputmode="decimal" placeholder="0.00" aria-label="Amount"></div>' +
    '<label class="f" for="cvf">From</label><select class="t" id="cvf">' + opts.map(function (x) { return '<option value="' + x + '">' + (x === 'SGD' ? 'S$ Singapore dollar' : x === 'USD' ? 'US$ US dollar' : x) + '</option>'; }).join('') + '</select>' +
    '<div class="panel conv-out" id="cvo"></div><p class="note" id="cvn"></p><div class="actions"><button class="btn ghost" id="cvr">Refresh rates</button></div></div>';
  openSheet('Convert', body, function (el) {
    function sgdOf(a, from) { return from === 'SGD' ? a : from === 'USD' ? (usdRate() ? a * usdRate() : null) : (coinPrice(from) != null ? a * coinPrice(from) : null); }
    function draw() {
      var a = calcVal($('#cva', el).value), from = $('#cvf', el).value, sg = a > 0 ? sgdOf(a, from) : null;
      $('#cvsym', el).textContent = from === 'SGD' ? 'S$' : from === 'USD' ? 'US$' : from;
      $('#cvo', el).innerHTML = '<div class="kv"><span>In S$</span><span><b>' + (sg == null ? '\u2013' : money(sg)) + '</b></span><span>In US$</span><span><b>' + (sg == null || !usdRate() ? '\u2013' : usd(sg / usdRate())) + '</b></span>' +
        (from !== 'SGD' && from !== 'USD' && coinPrice(from) != null ? '<span>1 ' + from + '</span><span>' + money(coinPrice(from)) + '</span>' : '') + '</div>';
      $('#cvn', el).textContent = (coinPrice(from) == null && from !== 'SGD' && from !== 'USD') ? 'No live price for ' + from + ' yet. Try Refresh rates.' : ratesNote() + '.';
    }
    $('#cva', el).addEventListener('input', draw); $('#cvf', el).addEventListener('change', draw);
    $('#cvr', el).addEventListener('click', function () { var b = this; b.disabled = true; b.textContent = 'Refreshing\u2026'; refreshRates(true).then(function (ok) { b.disabled = false; b.textContent = 'Refresh rates'; if (!ok) toast('Couldn\u2019t reach the rate services. Check your connection.'); draw(); }); });
    draw(); setTimeout(function () { $('#cva', el).focus(); }, 50);
    if (!RATES.at) refreshRates(true).then(draw);
  });
}
// ---------- gap finder ----------
// When what a provider says you owe differs from what your ledger adds up to, look for the
// usual causes and try to explain the exact amount.
function gapCandidates(prov, gap) {
  var out = [];
  var mine = S.bills.filter(function (b) { return billProv(b) === prov; });
  var pays = []; mine.forEach(function (b) { (b.payments || []).forEach(function (p) { pays.push(p); }); });
  // 1. the same amount paid twice on one day
  var byKey = {};
  pays.forEach(function (p) { var k = p.d + '|' + p.amt; (byKey[k] = byKey[k] || []).push(p); });
  Object.keys(byKey).forEach(function (k) {
    var g = byKey[k]; if (g.length < 2) return;
    var plain = g.filter(function (p) { return !p.note || /payment$/i.test(p.note); })[0] || g[g.length - 1];
    out.push({ kind: 'dup', amt: plain.amt, title: 'Payment recorded twice?', sub: money(plain.amt) + ' paid ' + g.length + ' times on ' + dayLabel(plain.d) + (g.some(function (p) { return p.note && !/payment$/i.test(p.note); }) ? ', one labelled "' + g.filter(function (p) { return p.note && !/payment$/i.test(p.note); })[0].note + '"' : ''), act: 'Open payment', payId: plain.payId || plain.id });
  });
  // 2. instalments that cost more than the price: a fee that was never recorded
  var counts = {}; pays.forEach(function (p) { counts[p.amt] = (counts[p.amt] || 0) + 1; });
  allTx().forEach(function (t) {
    if (t.pm !== 'later' || provOf(t) !== prov || !t.inst || t.inst.n < 2 || t.inst.fee) return;
    Object.keys(counts).forEach(function (a) {
      a = +a; var tot = r2(a * t.inst.n), fee = r2(tot - t.amt);
      var words = (t.note || '').toLowerCase().split(/\W+/).filter(function (w) { return w.length > 3 && w !== 'grab' && w !== 'shopee'; });
      var named = pays.some(function (p) { return p.amt === a && p.note && words.some(function (w) { return p.note.toLowerCase().indexOf(w.slice(0, 5)) > -1; }); });
      if (fee > 0.5 && fee < t.amt * 0.4 && (named || counts[a] >= 2) && Math.abs(r2(t.amt / t.inst.n) - a) > 0.02)
        out.push({ kind: 'fee', amt: fee, title: 'Instalment fee not recorded?', sub: (t.note || plain(t.cat)) + ': ' + t.inst.n + ' \u00d7 ' + money(a) + ' = ' + money(tot) + ', but recorded as ' + money(t.amt), act: 'Record ' + money(fee) + ' fee', txId: t.id, fee: fee, strong: named });
    });
  });
  // keep the best fee guess per purchase
  var bestFee = {}; out.filter(function (c) { return c.kind === 'fee'; }).forEach(function (c) { if (!bestFee[c.txId] || (c.strong && !bestFee[c.txId].strong)) bestFee[c.txId] = c; });
  out = out.filter(function (c) { return c.kind !== 'fee' || bestFee[c.txId] === c; });
  // 3. recent purchases that look like this provider but were paid another way
  var key = prov.toLowerCase().replace(/s?pay ?later|pay/g, ' ').trim().split(/\s+/)[0] || prov.toLowerCase(), since = addDays(today(), -75);
  allTx().forEach(function (t) {
    if (t.t !== 'exp' || t.pm === 'later' || t.d < since) return;
    if (((t.note || '') + ' ' + (t.sub || '')).toLowerCase().indexOf(key) < 0 || /subscription|top ?up/i.test(t.note || '')) return;
    out.push({ kind: 'moved', amt: t.amt, title: (t.note || plain(t.cat)), sub: dayLabel(t.d) + ', recorded as ' + (t.acct || 'cash'), act: 'Move to ' + prov, txId: t.id });
  });
  // 4. an exact explanation: as many likely causes as possible, topped up with at most two
  //    purchases. Anything looser is too easy to hit by coincidence, so it is not offered.
  var strongC = out.filter(function (c) { return c.kind !== 'moved'; }), movedC = out.filter(function (c) { return c.kind === 'moved'; });
  var exact = null, subsets = [];
  for (var mask = 0; mask < (1 << Math.min(strongC.length, 10)); mask++) {
    var pick = strongC.filter(function (c, k) { return mask & (1 << k); });
    subsets.push(pick);
  }
  subsets.sort(function (a, b) { return b.length - a.length; });
  subsets.some(function (pick) {
    var left = r2(gap - sum(pick, function (c) { return c.amt; }));
    if (Math.abs(left) < 0.015) { if (pick.length) exact = pick; return !!pick.length; }
    for (var a = 0; a < movedC.length; a++) {
      if (Math.abs(movedC[a].amt - left) < 0.015) { exact = pick.concat([movedC[a]]); return true; }
      for (var b = a + 1; b < movedC.length; b++) if (Math.abs(movedC[a].amt + movedC[b].amt - left) < 0.015) { exact = pick.concat([movedC[a], movedC[b]]); return true; }
    }
    return false;
  });
  return { list: out, exact: exact };
}
function gapSheet(prov, gap) {
  var G = gapCandidates(prov, gap);
  var strong = G.list.filter(function (c) { return c.kind !== 'moved'; }), moved = G.list.filter(function (c) { return c.kind === 'moved'; });
  var explained = r2(sum(strong, function (c) { return c.amt; }));
  function row(c) {
    var ix = G.list.indexOf(c);
    return '<div class="row"><div class="l"><b>' + esc(c.title) + ' <span class="gapamt">+' + money(c.amt) + '</span></b><span style="white-space:normal">' + esc(c.sub) + '</span></div><button class="chip sm" data-gap="' + ix + '">' + esc(c.act) + '</button></div>';
  }
  var body = '<div class="kv" style="margin-top:0"><span>' + esc(prov) + ' says you owe</span><span>' + money(gap + laterOwed(prov)) + '</span><span>Your ledger adds up to</span><span>' + money(laterOwed(prov)) + '</span><span><b>Unexplained</b></span><span class="neg"><b>' + money(gap) + '</b></span></div>' +
    (G.exact ? '<div class="banner" style="margin:6px 0 14px"><b>' + G.exact.length + ' of these add up to exactly ' + money(gap) + '</b><span>' + G.exact.map(function (c) { return c.title + ' ' + money(c.amt); }).join(' + ') + '. Check these first: with many rides an exact match can be coincidence.</span></div>' : '') +
    (strong.length ? '<label class="f">Most likely</label><div class="panel">' + strong.map(row).join('') + '</div><p class="note">Together these account for ' + money(explained) + ' of the ' + money(gap) + '.' + (explained < gap - 0.01 ? ' The remaining ' + money(r2(gap - explained)) + ' is probably something not logged at all, or among the purchases below.' : '') + '</p>' : '') +
    (moved.length ? '<label class="f">Paid another way, but look like ' + esc(prov.split(' ')[0]) + '</label><div class="panel">' + moved.slice(0, 25).map(row).join('') + '</div>' : '') +
    (!G.list.length ? '<div class="empty">Nothing in the ledger explains it. Check the provider\u2019s app for a purchase, fee or late charge that was never logged, and add it here.</div>' : '') +
    '<p class="note">Nothing changes until you tap a button, and every change can be undone from the history.</p>';
  openSheet('Find the ' + money(gap) + ' on ' + prov, body, function (el) {
    el.querySelectorAll('[data-gap]').forEach(function (b) {
      b.addEventListener('click', function () {
        var c = G.list[+b.dataset.gap];
        if (c.kind === 'dup') { closeSheet(); lumpSheet(c.payId); return; }
        if (c.kind === 'fee') { var t = findTx(c.txId); if (t) { t.inst.fee = c.fee; syncInstFee(t); markMonth(monthOf(t.d)); toast('Fee of ' + money(c.fee) + ' recorded'); } }
        if (c.kind === 'moved') { var t2 = findTx(c.txId); if (t2) { t2.pm = 'later'; t2.plp = prov; delete t2.acct; markMonth(monthOf(t2.d)); toast('Moved to ' + prov); } }
        render(); var A = accountBalances(), l = A.liabs.filter(function (x) { return x.name === prov; })[0];
        closeSheet(); var ng = l ? r2(l.now - l.bills) : 0; if (Math.abs(ng) > 0.005) gapSheet(prov, ng); else toast('All explained');
      });
    });
  });
}
// Money that moved since your last count without naming a wallet, with a quick way to say which.
function unlinkedItems() {
  var lc = lastCheck(); if (!lc) return [];
  var ws = wallets(), out = [];
  allTx().forEach(function (t) {
    if (!afterCount(lc, t) || t.t === 'xfer' || t.pm === 'later' || t.feeOf || t.propOf || /Finance fees/.test(t.cat || '')) return;
    if (t.acct && ws.indexOf(t.acct) > -1) return;
    out.push({ kind: 'tx', ref: t, d: t.d, amt: t.t === 'exp' ? -t.amt : t.amt, title: t.note || plain(t.cat), sub: plain(t.cat) });
  });
  S.debts.forEach(function (x) {
    if (!afterCount(lc, x) || x.txId || x.ledgerId || (x.acct && ws.indexOf(x.acct) > -1)) return;
    out.push({ kind: 'debt', ref: x, d: x.d, amt: -x.amt, title: x.k === 'settle' ? 'Settled up with ' + x.person : x.amt > 0 ? 'Lent to ' + x.person : x.person + ' paid you', sub: 'People' });
  });
  S.ledger.forEach(function (e) {
    if (!afterCount(lc, e) || e.f === 'bal' || (e.acct && ws.indexOf(e.acct) > -1)) return;
    out.push({ kind: 'inv', ref: e, d: e.d, amt: e.f === 'out' ? e.amt : -e.amt, title: e.venue + (e.f === 'out' ? ' withdrawal' : ' deposit'), sub: 'Investments' });
  });
  return out.sort(function (a, b) { return a.d < b.d ? 1 : -1; });
}
function assignWallet(it, w) {
  it.ref.acct = w;
  if (it.kind === 'tx') markMonth(monthOf(it.ref.d)); else mark(it.kind === 'debt' ? 'debts' : 'ledger');
}
function unlinkedSheet() {
  var items = unlinkedItems(), ws = wallets(), dw = defWallet();
  var body = !items.length ? '<div class="empty">Everything since your last count is linked to a wallet.</div>' :
    '<p style="margin-top:0">These moved money since your last count without saying which wallet. Tap the wallet each one used, and it joins that wallet\u2019s balance.</p>' +
    '<div class="actions" style="margin:4px 0 12px"><button class="btn sm ghost" id="ulall">Put all ' + items.length + ' in ' + esc(dw) + '</button></div>' +
    '<div class="panel">' + items.map(function (it, i) {
      return '<div class="row ul-row"><div class="l"><b>' + esc(it.title) + '</b><span>' + dayLabel(it.d) + ', ' + esc(it.sub) + '</span>' +
        '<div class="wrap ul-w">' + ws.map(function (w) { return '<button class="chip sm" data-ul="' + i + '" data-w="' + esc(w) + '">' + esc(w) + '</button>'; }).join('') + '</div></div>' +
        '<div class="r ' + (it.amt > 0 ? 'pos' : '') + '">' + signed(it.amt) + '</div></div>';
    }).join('') + '</div>';
  openSheet('Not linked to a wallet', body, function (el) {
    el.querySelectorAll('[data-ul]').forEach(function (b) {
      b.addEventListener('click', function () { assignWallet(items[+b.dataset.ul], b.dataset.w); render(); unlinkedSheet(); toast('Linked to ' + b.dataset.w); });
    });
    var all = $('#ulall', el); if (all) all.addEventListener('click', function () { items.forEach(function (it) { assignWallet(it, dw); }); render(); unlinkedSheet(); toast('All linked to ' + dw); });
  });
}
function walletSub(n, b) {
  var a = acctOf(n); if (!a || !a.cur || a.cur === 'SGD') return '';
  if (a.cur === 'USD') return '<span>' + (b != null && usdRate() ? usd(b / usdRate()) : 'US$ wallet') + '</span>';
  return '<span>' + coinsLabel(a) + '</span>';
}

// Every entry that moves a wallet's money, after count a and up to count b (no b: up to now). On a
// count's own day the time decides: an entry logged after the count was saved comes after it.
// An entry that names no wallet, or one since removed, comes back with acct null.
function walletMoves(a, b) { return Money.walletMoves(moneyData(), wallets(), a, b, today()); }
function moveTitle(m) {
  var r = m.ref;
  if (m.kind === 'tx') return r.note || plain(r.cat);
  if (m.kind === 'inv') return r.venue + (r.f === 'out' ? ' withdrawal' : ' deposit');
  if (m.kind === 'debt') return r.k === 'settle' ? 'Settled up with ' + r.person : r.amt > 0 ? 'Lent to ' + r.person : r.person + ' paid you';
  return 'Entry';
}

// ---------- count gaps: each wallet, from one count to the next ----------
// A count that differs from what your logs say a wallet holds leaves a gap with a known wallet
// and a known stretch of days, which makes it findable. Gaps are worked out afresh from the
// counts and your logs, so each fix shrinks them straight away, and every count stays as a
// checkpoint your history can be tested against.
var GAP_MIN = 0.05;
function countGaps(c) {
  var cs = checksSorted(), i = cs.indexOf(c), p = i > 0 ? cs[i - 1] : null;
  if (!p) return null;
  var mv = walletMoves(p, c), pl = p.lines || {}, cl = c.lines || {}, pn = p.native || {}, cn = c.native || {};
  var list = wallets().map(function (n) {
    if (pl[n] == null || cl[n] == null) return null;
    var a = acctOf(n); if (a && a.cur === 'CRYPTO') return null; // its value moves with prices, so a difference isn't a gap
    var logs = r2(sum(mv.filter(function (m) { return m.acct === n; }), function (m) { return m.amt; })), gap;
    // US$ wallets: compare the US$ figures you entered, so exchange-rate moves don't show as gaps
    if (pn[n] && cn[n] && pn[n].amt != null && cn[n].amt != null) gap = r2((cn[n].amt - pn[n].amt) * (cn[n].rate || usdRate() || 1) - logs);
    else gap = r2(cl[n] - pl[n] - logs);
    return { name: n, prev: +pl[n], counted: +cl[n], logs: r2(+cl[n] - gap), gap: gap };
  }).filter(Boolean);
  return { prev: p, check: c, moves: mv, wallets: list, open: list.filter(function (w) { return Math.abs(w.gap) >= GAP_MIN; }) };
}
// Every stretch with a gap still open, oldest first. A later count starts the next stretch
// but doesn't explain an earlier one, so a gap stays here until an entry in its stretch does.
function openCountGaps() {
  var out = [];
  checksSorted().forEach(function (c) { var G = countGaps(c); if (G && G.open.length) out.push(G); });
  return out;
}
// Move an entry to another day, keeping its id and everything linked to it. `at` places it on a
// chosen side of a count made that day; without one the entry's own logging time decides.
function moveEntryDate(m, d, at) {
  var r = m.ref;
  function stamp() { if (at) r.at = at; else delete r.at; }
  if (m.kind !== 'tx') { r.d = d; stamp(); mark(m.kind === 'debt' ? 'debts' : 'ledger'); return; }
  var from = monthOf(r.d);
  S.tx[from] = (S.tx[from] || []).filter(function (x) { return x.id !== r.id; });
  if (!S.tx[from].length) delete S.tx[from];
  markMonth(from);
  r.d = d; stamp(); pushTx(r);
  S.debts.forEach(function (x) { if (x.txId === r.id) { x.d = d; mark('debts'); } });
}
// What could explain wallet n's gap. Each fix carries eff: how much of the gap it removes.
function gapFixes(G, n) {
  var w = G.wallets.filter(function (x) { return x.name === n; })[0], g = w.gap, T = 0.015, out = [];
  function helps(e) { return e * g > 0 && Math.abs(e) <= Math.abs(g) + T; }
  function gapOf(name) { return G.wallets.filter(function (x) { return x.name === name; })[0]; }
  G.moves.forEach(function (m) {
    if (m.skip || m.kind === 'xfer' || m.kind === 'bill') return;
    // 1. logged without a wallet
    if (!m.acct && helps(m.amt)) out.push({ kind: 'link', m: m, eff: m.amt, title: moveTitle(m), sub: dayLabel(m.d) + ', no wallet chosen', act: 'It was ' + n });
    // 2. logged on another wallet that is off the other way
    if (m.acct && m.acct !== n && helps(m.amt)) {
      var o = gapOf(m.acct);
      if (o && o.gap * m.amt < 0 && Math.abs(m.amt) <= Math.abs(o.gap) + T)
        out.push({ kind: 'move', m: m, eff: m.amt, title: moveTitle(m), sub: dayLabel(m.d) + ', logged on ' + m.acct + ' (which is ' + signed(o.gap) + ' off)', act: 'Move to ' + n });
    }
  });
  // 3. another wallet off by the same amount the other way: money moved between them unlogged
  G.wallets.forEach(function (o) {
    if (o.name === n || o.gap * g >= 0 || Math.abs(o.gap + g) > Math.max(0.5, Math.abs(g) * 0.02)) return;
    var from = g > 0 ? o.name : n, to = g > 0 ? n : o.name;
    out.push({ kind: 'xfer', eff: g, amt: Math.abs(g), from: from, to: to, title: 'Transfer not logged?', sub: o.name + ' is ' + signed(o.gap) + ' off: ' + money(Math.abs(g)) + ' probably moved from ' + from + ' to ' + to, act: 'Log transfer' });
  });
  // 4. the same entry logged twice
  var grp = {};
  G.moves.forEach(function (m) { if (m.acct === n && m.kind === 'tx') { var k = m.d + '|' + m.amt + '|' + m.ref.t; (grp[k] = grp[k] || []).push(m); } });
  Object.keys(grp).forEach(function (k) {
    var gm = grp[k], m = gm[gm.length - 1]; if (gm.length < 2 || !helps(-m.amt)) return;
    out.push({ kind: 'dup', m: m, eff: -m.amt, title: 'Logged twice?', sub: moveTitle(m) + ', ' + money(Math.abs(m.amt)) + ', ' + gm.length + ' times on ' + dayLabel(m.d), act: 'Remove one' });
  });
  // 5. an earlier "unaccounted" or "found" entry for this wallet that the real one now replaces
  G.moves.forEach(function (m) {
    if (m.acct !== n || m.kind !== 'tx' || !m.ref.gapOf) return;
    var e = -Math.sign(m.amt) * Math.min(Math.abs(m.amt), Math.abs(g)); if (!helps(e)) return;
    out.push({ kind: 'unacc', m: m, eff: r2(e), title: m.ref.note || plain(m.ref.cat), sub: dayLabel(m.d) + ', logged earlier for a gap', act: Math.abs(e) >= Math.abs(m.amt) - T ? 'Remove it' : 'Reduce by ' + money(Math.abs(e)) });
  });
  // 6. on the wrong side of a count: the stretch next door is off the other way on this wallet, and
  // one of its entries would clear both. An entry dated the count day itself sits on one side by the
  // time it was logged, so for it the fix is "it was before/after the count", not a new date.
  // Closest to the count first.
  var cs = checksSorted(), ci = cs.indexOf(G.check), sides = [];
  if (ci + 1 < cs.length) sides.push({ N: countGaps(cs[ci + 1]), to: G.check.d, after: true });
  if (G.prev.d < G.check.d) sides.push({ N: countGaps(G.prev), to: addDays(G.prev.d, 1), after: false });
  sides.forEach(function (s) {
    var o = s.N && gapOfIn(s.N, n); if (!o || Math.abs(o.gap) < GAP_MIN || o.gap * g >= 0) return;
    var ec = s.after ? G.check : G.prev, edge = ec.d, short = function (d) { return dayLabel(d).replace(/^\w+, /, ''); }, also = ', this also clears ' + signed(o.gap) + ' from ' + short(s.N.check.d);
    var ecLabel = short(edge) + (whenMade(ec) != null ? ' ' + timeLabel(whenMade(ec)) : '');
    function near(list, eff) {
      return list.filter(function (m) { return m.acct === n && !m.skip && m.kind !== 'xfer' && m.kind !== 'bill' && helps(eff(m)) && Math.abs(m.amt) <= Math.abs(o.gap) + T; })
        .sort(function (a, b) { return (Math.abs(new Date(a.d) - new Date(edge)) - Math.abs(new Date(b.d) - new Date(edge))) || (Math.abs(Math.abs(a.amt) - Math.abs(o.gap)) - Math.abs(Math.abs(b.amt) - Math.abs(o.gap))); }).slice(0, 5);
    }
    // same day as the count: flip which side of that moment the entry is on
    function flip(m, eff, dir, was) {
      var at = besideCount(ec, dir); if (!at) return false;
      out.push({ kind: 'side', m: m, eff: eff, at: at, dir: dir, title: moveTitle(m), act: 'It was ' + (dir > 0 ? 'after' : 'before') + ' the count',
        sub: 'Logged ' + was + ' your ' + ecLabel + ' count, on the same day. If it was really ' + (dir > 0 ? 'after' : 'before') + also });
      return true;
    }
    // in from next door: on the far side of the count, belongs in this stretch
    near(s.N.moves, function (m) { return m.amt; }).forEach(function (m) {
      if (m.d === edge && flip(m, m.amt, s.after ? -1 : 1, s.after ? 'after' : 'before')) return;
      out.push({ kind: 'date', m: m, eff: m.amt, to: s.to, at: s.after ? besideCount(G.check, -1) : null, title: moveTitle(m), act: 'Move to ' + dayLabel(s.to),
        sub: dayLabel(m.d) + (s.after ? ', after your ' + short(edge) + ' count. If it was before' : ', before your ' + short(edge) + ' count. If it was after') + also });
    });
    // out to next door: in this stretch, belongs on the far side of the count
    var away = s.after ? addDays(G.check.d, 1) : G.prev.d, canMove = !(s.after && away > s.N.check.d);
    near(G.moves, function (m) { return -m.amt; }).forEach(function (m) {
      if (m.d === edge && flip(m, -m.amt, s.after ? 1 : -1, s.after ? 'before' : 'after')) return;
      if (!canMove) return;
      out.push({ kind: 'date', m: m, eff: -m.amt, to: away, at: s.after ? null : besideCount(G.prev, -1), title: moveTitle(m), act: 'Move to ' + dayLabel(away),
        sub: dayLabel(m.d) + (s.after ? ', by your ' + short(edge) + ' count. If it was after' : ', after your ' + short(edge) + ' count. If it was before') + also });
    });
  });
  // the fewest fixes (up to three) that add up to exactly the gap
  var c = out.slice(0, 30), exact = null;
  for (var a = 0; a < c.length && !exact; a++) if (Math.abs(c[a].eff - g) < T) exact = [c[a]];
  for (a = 0; a < c.length && !exact; a++) for (var b = a + 1; b < c.length && !exact; b++)
    if (c[a].m !== c[b].m && Math.abs(c[a].eff + c[b].eff - g) < T) exact = [c[a], c[b]];
  for (a = 0; a < c.length && !exact; a++) for (b = a + 1; b < c.length && !exact; b++) for (var d = b + 1; d < c.length && !exact; d++)
    if (Math.abs(c[a].eff + c[b].eff + c[d].eff - g) < T) exact = [c[a], c[b], c[d]];
  return { w: w, list: out, exact: exact };
}
function gapOfIn(G, n) { return G.wallets.filter(function (x) { return x.name === n; })[0]; }
function markMove(m) { if (m.kind === 'tx') markMonth(monthOf(m.ref.d)); else mark(m.kind === 'debt' ? 'debts' : 'ledger'); }
function pushTx(t) { var m = monthOf(t.d); (S.tx[m] = S.tx[m] || []).push(t); markMonth(m); }
function applyGapFix(G, n, f) {
  if (f.kind === 'link' || f.kind === 'move') { f.m.ref.acct = n; markMove(f.m); return (f.kind === 'link' ? 'Linked to ' : 'Moved to ') + n; }
  if (f.kind === 'xfer') { pushTx(stampBefore({ id: uid(), d: G.check.d, t: 'xfer', amt: r2(f.amt), from: f.from, to: f.to, note: 'Found from a balance count', src: 'app', gapOf: G.check.id }, G.check)); return 'Transfer logged'; }
  if (f.kind === 'dup') { removeTx(f.m.ref); return 'Removed the copy'; }
  if (f.kind === 'date') { moveEntryDate(f.m, f.to, f.at); return 'Moved to ' + dayLabel(f.to); }
  if (f.kind === 'side') { f.m.ref.at = f.at; markMove(f.m); return 'Now counted as ' + (f.dir > 0 ? 'after' : 'before') + ' the count'; }
  if (f.kind === 'unacc') {
    var t = f.m.ref, left = r2(Math.abs(t.amt) - Math.abs(f.eff));
    if (left < 0.005) removeTx(t); else { t.amt = left; markMonth(monthOf(t.d)); }
    return 'Updated';
  }
  // the rest: accept it, on this wallet, so the next count starts clean
  var g = f.eff;
  if (g < 0 && !catObj('\u2753 Unaccounted')) { S.meta.cats.push({ name: '\u2753 Unaccounted', type: 'exp' }); mark('meta'); }
  pushTx(stampBefore(g < 0 ? { id: uid(), d: G.check.d, t: 'exp', amt: r2(-g), cat: '\u2753 Unaccounted', sub: '', note: 'Balance count gap', acct: n, tags: [], src: 'app', gapOf: G.check.id }
    : { id: uid(), d: G.check.d, t: 'adj', amt: r2(g), cat: '\ud83d\udd27 Adjustment', sub: '', note: 'Balance count: found money', acct: n, tags: [], src: 'app', gapOf: G.check.id }, G.check));
  return 'Logged ' + money(Math.abs(g)) + (g < 0 ? ' as unaccounted' : ' as found');
}
// days in the stretch with nothing spent from this wallet: where unlogged spending usually hides
function quietWalletDays(G, n) {
  var has = {}, out = []; G.moves.forEach(function (m) { if (m.acct === n && m.amt < 0) has[m.d] = 1; });
  for (var d = addDays(G.prev.d, 1); d <= G.check.d && out.length < 60; d = addDays(d, 1)) if (!has[d]) out.push(d);
  return out;
}
// One count's stretch (c), or with no c every stretch whose gap is still open, oldest first.
// fresh: the count just saved, so its gaps read apart from the ones carried over.
function countGapSheet(c, only, fresh) {
  var Gs = c ? [countGaps(c)].filter(Boolean) : openCountGaps();
  if (c && !Gs.length) return;
  var multi = !c, F = [], body = '', shown = 0;
  if (multi) {
    body += '<p class="note" style="margin-top:0">Each gap belongs to the stretch between two counts. A newer count doesn’t clear an older gap: it stays here until an entry explains it or you log it as unaccounted.</p>';
    if (fresh && !Gs.some(function (G) { return G.check.id === fresh; })) body += '<div class="banner quiet" style="margin:6px 0 12px"><b>Today’s count matches your logs</b><span>The gaps below are from earlier counts and are still open.</span></div>';
  }
  Gs.forEach(function (G, gi) {
    var open = G.open.filter(function (w) { return !only || w.name === only; }), cd = G.check.d;
    F[gi] = {};
    if (multi) {
      if (!open.length) return;
      body += '<label class="f">' + (G.check.id === fresh ? 'This count' : 'Carried over') + ': ' + dayLabel(G.prev.d) + ' → ' + dayLabel(cd) + '</label>';
    } else {
      body += '<p class="note" style="margin-top:0">From your count on ' + dayLabel(G.prev.d) + ' to the one on ' + dayLabel(cd) + '. Each wallet should have moved by exactly what you logged in between; anything else is a gap.</p>';
      if (!open.length) body += '<div class="empty">' + (only ? esc(only) + ' matches your logs for this stretch.' : 'Every wallet matches your logs for this stretch.') + '</div>';
    }
    open.forEach(function (w) {
      var R = F[gi][w.name] = gapFixes(G, w.name), id = esc(w.name), key = gi + '|';
      shown++;
      body += '<h3 class="gaph">' + id + ' <span class="' + (w.gap < 0 ? 'neg' : 'pos') + '">' + signed(w.gap) + '</span></h3>' +
        '<div class="kv" style="margin-top:0"><span>Counted ' + dayLabel(G.prev.d) + '</span><span>' + money(w.prev) + '</span><span>Logged in between</span><span>' + signed(r2(w.logs - w.prev)) + '</span>' +
        '<span>So it should hold</span><span>' + money(w.logs) + '</span><span>You counted ' + dayLabel(cd) + '</span><span>' + money(w.counted) + '</span></div>' +
        '<p class="note">' + (w.gap < 0 ? 'Less than your logs say: usually spending you didn’t log, or income logged here that went elsewhere.' : 'More than your logs say: usually income, a refund or a payback you didn’t log, or spending logged here that was paid another way.') + '</p>';
      if (R.exact) body += '<div class="banner" style="margin:6px 0 12px"><b>' + (R.exact.length === 1 ? 'This explains it exactly' : 'These ' + R.exact.length + ' add up to exactly ' + money(Math.abs(w.gap))) + '</b><span>' + R.exact.map(function (f) { return esc(f.title) + ' ' + money(Math.abs(f.eff)); }).join(' + ') + '</span></div>';
      if (R.list.length) body += '<div class="panel">' + R.list.slice(0, 20).map(function (f, k) {
        return '<div class="row"><div class="l"><b>' + esc(f.title) + ' <span class="gapamt">' + money(Math.abs(f.eff)) + '</span></b><span style="white-space:normal">' + esc(f.sub) + '</span></div><button class="chip sm" data-fix="' + key + k + '|' + id + '">' + esc(f.act) + '</button></div>';
      }).join('') + '</div>';
      else body += '<p class="note">Nothing in your logs matches it.</p>';
      if (w.gap < 0) { var q = quietWalletDays(G, w.name); if (q.length && q.length <= 45) body += '<p class="note">Days with nothing spent from ' + id + ': ' + q.slice(0, 10).map(dayLabel).join(', ') + (q.length > 10 ? ' and ' + (q.length - 10) + ' more' : '') + '.</p>'; }
      body += '<div class="actions wrap-btns" style="margin:8px 0 18px"><button class="btn sm' + (R.list.length ? ' ghost' : '') + '" data-fixlog="' + key + id + '">Log ' + money(Math.abs(w.gap)) + (w.gap < 0 ? ' as unaccounted' : ' as found') + '</button>' +
        (aiReady() ? '<button class="btn sm ghost" data-gapask="' + key + id + '">Ask the assistant</button>' : '') + '</div>';
    });
    if (!multi) {
      var fine = G.wallets.filter(function (w) { return Math.abs(w.gap) < GAP_MIN && (!only || w.name === only); }).map(function (w) { return w.name; });
      if (fine.length && open.length) body += '<p class="note">Matches your logs: ' + esc(fine.join(', ')) + '.</p>';
    }
  });
  if (multi && !shown) body += '<div class="empty">Every count matches your logs.</div>';
  // PayLater lines have their own finder, against your bills
  if (!c || c === lastCheck()) accountBalances().liabs.forEach(function (l) {
    var gp = r2(l.now - l.bills); if (l.counted == null || Math.abs(gp) < 0.01) return;
    body += '<button class="row gaprow" data-plgap="' + esc(l.name) + '" data-amt="' + gp + '"><span class="av warn">!</span><div class="l"><b>' + money(Math.abs(gp)) + ' unexplained on ' + esc(l.name) + '</b><span>Against your bills. Tap to find it</span></div><div class="r">›</div></button>';
  });
  body += '<p class="note">Nothing changes until you tap a button, and every change can be undone.</p>';
  openSheet(c ? (only ? only + ': count on ' + countLabel(c) : 'Gaps in your count') : 'Open gaps', body, function (el) {
    el.addEventListener('click', function (e) {
      var b, msg, n, G, p;
      // data-fix="stretch|fix|wallet"; data-fixlog and data-gapask="stretch|wallet"
      function parse(s, k) { p = s.split('|'); G = Gs[+p[0]]; n = p.slice(k).join('|'); }
      if ((b = e.target.closest('[data-fix]'))) { parse(b.dataset.fix, 2); msg = applyGapFix(G, n, F[+p[0]][n].list[+p[1]]); }
      else if ((b = e.target.closest('[data-fixlog]'))) { parse(b.dataset.fixlog, 1); msg = applyGapFix(G, n, { kind: 'rest', eff: gapOfIn(G, n).gap }); }
      else if ((b = e.target.closest('[data-plgap]'))) { gapSheet(b.dataset.plgap, +b.dataset.amt); return; }
      else if ((b = e.target.closest('[data-gapask]'))) {
        parse(b.dataset.gapask, 1); var x = gapOfIn(G, n);
        // the other open gaps on this wallet, with their dates: two opposite gaps either side
        // of one count usually mean an entry dated on the wrong side of it
        var more = openCountGaps().filter(function (H) { return H.check !== G.check; }).map(function (H) {
          var o = gapOfIn(H, n); return o && Math.abs(o.gap) >= GAP_MIN ? signed(o.gap) + ' between ' + countStamp(H.prev) + ' and ' + countStamp(H.check) : null;
        }).filter(Boolean).slice(-4);
        closeSheet(); goTab('ask'); UI.chatId = null; render(); window.scrollTo(0, 0);
        askSend('My ' + n + ' wallet: I counted ' + money(x.prev) + ' on ' + countStamp(G.prev) + ' and ' + money(x.counted) + ' on ' + countStamp(G.check) + '. My logs in between say it should be ' + money(x.logs) + ', so it is ' + signed(x.gap) + ' off.' +
          (more.length ? ' Also still open on ' + n + ': ' + more.join('; ') + '.' : '') +
          ' Using the dates and times of my counts and of what I logged on ' + n + ' around them (an entry dated a count day but logged after the count is after it, not inside it), what did I most likely miss, log on the wrong wallet, or put on the wrong side of a count?');
        return;
      } else return;
      render(); toastUndo(msg); countGapSheet(c, only, fresh);
    }, { signal: sheetScope.signal });
  });
}
function countGapRows(n) {
  // every count of this wallet, newest first, with its gap against the count before
  var cs = checksSorted(), rows = '';
  cs.slice().reverse().slice(0, 12).forEach(function (c) {
    if (!c.lines || c.lines[n] == null) return;
    var G = countGaps(c), w = G && G.wallets.filter(function (x) { return x.name === n; })[0];
    var off = w && Math.abs(w.gap) >= GAP_MIN;
    rows += '<button class="row" data-cg="' + esc(c.id) + '"' + (off ? '' : ' disabled') + '><div class="l"><b>' + countLabel(c) + '</b><span>' + (w ? (off ? 'Your logs said ' + money(w.logs) + '. Tap to find the difference' : 'Matched your logs') : 'First count of ' + esc(n)) + '</span></div>' +
      '<div class="r">' + money(+c.lines[n]) + (off ? '<span class="' + (w.gap < 0 ? 'neg' : 'pos') + '">' + signed(w.gap) + '</span>' : '') + '</div></button>';
  });
  return rows ? '<label class="f">Counts</label><div class="panel cg-list">' + rows + '</div>' : '';
}
function balancesSection() {
  var A = accountBalances(), h = '<section class="blk"><h2>Balances <button data-act="check">Count now</button></h2>';
  if (!A.lc) {
    return h + '<div class="panel" style="padding:14px 16px"><p style="margin:0 0 8px"><b>Start by counting what you have today.</b></p>' +
      '<p class="note" style="margin:0 0 12px">Enter the real balance of each place you keep money (bank, cash, GrabPay wallet) and what you owe on PayLater. That becomes the starting point. Nothing before it needs to be perfect.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" data-act="check">Set starting balances</button><button class="btn sm ghost" data-act="addwallet">+ Add a wallet</button><button class="btn sm ghost" data-act="checkplan">Reminder: ' + checkPlanLabel() + '</button></div></div>' +
      (wallets().length ? '<div class="panel" style="margin-top:12px">' + wallets().map(function (n) { return '<button class="row" data-wallet="' + esc(n) + '"><div class="l"><b>' + esc(n) + '</b><span>Not counted yet</span></div><div class="r">\u203a</div></button>'; }).join('') + '</div>' : '') + '</section>';
  }
  h += '<div class="panel">';
  A.accs.forEach(function (n) {
    var b = A.bal[n], counted = A.lc.lines && A.lc.lines[n] != null ? +A.lc.lines[n] : null;
    h += '<button class="row" data-wallet="' + esc(n) + '"><div class="l"><b>' + esc(n) + '</b><span>' + (counted == null ? 'Not counted yet' : 'Counted ' + money(counted) + ' on ' + countLabel(A.lc) + (A.touched[n] ? ', updated since' : '')) + '</span></div>' +
      '<div class="r">' + (b == null ? '\u2013' : money(b)) + walletSub(n, b) + '</div></button>';
  });
  // every gap still open, not only the latest count's: an older one carries over until explained
  var OG = openCountGaps(), og = [];
  OG.forEach(function (G) { G.open.forEach(function (w) { og.push(esc(w.name) + ' ' + signed(w.gap) + (G.check === A.lc ? '' : ' (to ' + dayLabel(G.check.d) + ')')); }); });
  if (og.length)
    h += '<button class="row gaprow" data-countgap="1"><span class="av warn">!</span><div class="l"><b>' + (OG.length === 1 && OG[0].check === A.lc ? 'Gaps from your count on ' + dayLabel(A.since) : 'Open gaps from your counts') + '</b><span>' + og.slice(0, 6).join(', ') + (og.length > 6 ? ' and ' + (og.length - 6) + ' more' : '') + '. Tap to find what\u2019s missing</span></div><div class="r">\u203a</div></button>';
  if (Math.abs(A.reval) > 0.005)
    h += '<div class="row"><div class="l"><b>Market moves</b><span>Change in your US$ and crypto wallets\u2019 value since ' + dayLabel(A.since) + ', at today\u2019s rates</span></div><div class="r ' + tone(A.reval) + '">' + signed(A.reval) + '</div></div>';
  if (Math.abs(A.gone) > 0.005)
    h += '<div class="row"><div class="l"><b>Wallets removed since your count</b><span>What you counted in them on ' + dayLabel(A.since) + '. Gone at your next count</span></div><div class="r">' + money(A.gone) + '</div></div>';
  if (Math.abs(A.unassigned) > 0.005) {
    var why = [];
    if (A.noWalletN) why.push(A.noWalletN + ' entr' + (A.noWalletN === 1 ? 'y' : 'ies') + ' with no wallet');
    if (Math.abs(A.people) > 0.005) why.push('loans and repayments ' + signed(A.people));
    h += '<button class="row" data-act="unlinked"><div class="l"><b>Not linked to a wallet</b><span>Since ' + dayLabel(A.since) + (why.length ? ': ' + why.join(', ') : '') + '. Tap to link them</span></div><div class="r ' + (A.unassigned < 0 ? 'neg' : 'pos') + '">' + signed(A.unassigned) + '</div></button>';
  }
  var lc0 = !!A.lc;
  A.liabs.forEach(function (l) {
    var diff = l.counted != null && Math.abs(l.now - l.bills) > 0.005, gp = r2(l.now - l.bills);
    h += '<button class="row" data-plopen="' + esc(l.name) + '"><div class="l"><b>' + esc(l.name) + '</b><span>' + (l.counted != null ? 'You counted ' + money(l.counted) + (diff ? ', your ledger adds up to ' + money(l.bills) : ', matches your ledger') : (lc0 ? 'From your bills. Not in your last count, so only changes since then affect the total' : 'From your bills')) + '</span></div><div class="r neg">\u2212' + money(l.now) + '</div></button>';
    if (diff) h += '<button class="row gaprow" data-gapfind="' + esc(l.name) + '" data-gapamt="' + gp + '"><span class="av warn">!</span><div class="l"><b>' + money(Math.abs(gp)) + ' unexplained on ' + esc(l.name) + '</b><span>' + (gp > 0 ? l.name + ' says you owe more than your ledger shows. Tap to find it' : 'Your ledger shows more owed than ' + l.name + ' does. Tap to look') + '</span></div><div class="r">Find \u203a</div></button>';
  });
  h += '<div class="row"><div class="l"><b>Expected total now</b><span>What a count today should come to</span></div><div class="r">' + money(A.expected) + '</div></div></div>' +
    '<div class="actions wrap-btns" style="margin:10px 0 0"><button class="btn sm ghost" data-act="addwallet">+ Add a wallet</button><button class="btn sm ghost" data-act="convert">Convert</button><button class="btn sm ghost" data-act="checkplan">Reminder: ' + checkPlanLabel() + '</button></div>' +
    (hasForeign() ? '<p class="note">' + ratesNote() + '.</p>' : '') +
    '<p class="note">Tap a wallet to see its balance over time and every entry. Each one starts from your last count and moves with anything since that uses it. Choosing a wallet under "Paid with" keeps it exact.</p></section>';
  return h;
}
function checksSorted() { return S.checks.slice().sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : (whenMade(a) || 0) - (whenMade(b) || 0); }); }
function lastCheck() { var c = checksSorted(); return c[c.length - 1] || null; }
function quietDays(n) {
  var has = {}; allTx().forEach(function (t) { if (t.t === 'exp') has[t.d] = 1; });
  var out = [], d = new Date(today() + 'T00:00:00');
  for (var i = 1; i <= n; i++) { d.setDate(d.getDate() - 1); var k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); if (!has[k]) out.push(k); }
  return out;
}
function checkSheet() {
  var prev = lastCheck(), vals = {}, expect = {};
  if (prev && prev.lines) vals = Object.assign({}, prev.lines);
  // each wallet starts at what your logs say it holds now: last count plus everything since
  if (prev) { var AB = accountBalances(); Object.keys(AB.bal).forEach(function (n) { if (AB.bal[n] != null) { expect[n] = AB.bal[n]; vals[n] = AB.bal[n]; } }); }
  function accRows() {
    if (!S.meta.accounts.length) return '<div class="note" style="padding:10px 0">Add each place you keep money you can spend: bank accounts, cash, GrabPay wallet. Add GrabPay Later as money you owe. Leave brokerage and prop firm accounts out, they are tracked separately.</div>';
    return S.meta.accounts.map(function (a) {
      var auto = plOwedBy[a.name];
      var ex = expect[a.name], cur = a.cur || 'SGD';
      if (!a.liability && cur === 'CRYPTO') {
        var cv = coinsValue(a);
        return '<div class="row"><div class="l"><b>' + esc(a.name) + '</b><span>' + coinsLabel(a) + (cv.missing.length ? '. No live price for ' + esc(cv.missing.join(', ')) : ', at live prices') + '. Change the coins on the wallet itself</span></div>' +
          '<input class="t" style="width:120px;text-align:right" data-acc="' + esc(a.name) + '" data-cur="CRYPTO" value="' + (cv.missing.length ? '' : cv.value) + '" readonly aria-label="' + esc(a.name) + ' value in S$"></div>';
      }
      if (!a.liability && cur === 'USD' && usdRate()) {
        var uv = vals[a.name] != null ? r2(vals[a.name] / usdRate()) : '';
        return '<div class="row"><div class="l"><b>' + esc(a.name) + ' <small class="cur">US$</small></b><span>' + (ex != null ? 'Your logs say ' + usd(ex / usdRate()) + '. Enter what it shows in US$' : 'Enter what it shows in US$') + '</span></div>' +
          '<input class="t" style="width:120px;text-align:right" inputmode="decimal" data-acc="' + esc(a.name) + '" data-cur="USD" value="' + uv + '" placeholder="US$ 0.00"></div>';
      }
      return '<div class="row"><div class="l"><b>' + esc(a.name) + '</b><span>' + (auto ? 'From your bills, ' + money(auto) : a.liability ? 'Amount you owe' : ex != null ? 'Your logs say ' + money(ex) + '. Change it if the real number differs' : 'Balance') + '</span></div>' +
        '<input class="t" style="width:120px;text-align:right" inputmode="decimal" data-acc="' + esc(a.name) + '" value="' + (vals[a.name] != null ? vals[a.name] : '') + '" placeholder="0.00"></div>';
    }).join('');
  }
  var qd = quietDays(30), owedPL = laterOwed(), carried = [];
  openCountGaps().forEach(function (G) { G.open.forEach(function (w) { carried.push(esc(w.name) + ' ' + signed(w.gap) + ' (' + dayLabel(G.prev.d) + ' to ' + dayLabel(G.check.d) + ')'); }); });
  // What you owe PayLater is already known from your bills, so it goes in by itself:
  // without it the check looks short by exactly that amount.
  var plOwedBy = {};
  providers().forEach(function (p) {
    var o = laterOwed(p.name);
    if (o <= 0.005) { if (vals[p.name] != null && S.meta.accounts.some(function (a) { return a.name === p.name && a.liability; })) vals[p.name] = 0; return; }
    plOwedBy[p.name] = o;
    var acc = S.meta.accounts.filter(function (a) { return a.name === p.name; })[0];
    if (!acc) { acc = { name: p.name, liability: true, auto: true }; S.meta.accounts.push(acc); mark('meta'); }
    acc.liability = true;
    vals[p.name] = o; // your bills are the authority on what you owe, not last time's figure
  });
  var body = '<p class="note" style="margin-top:0">Enter what you actually have right now. The app compares it with what your logs say you should have' + (prev ? ' since your last check on ' + countLabel(prev) : '') + '. The time is saved with the count, so anything you log later today counts as after it.</p>' +
    '<div class="panel" id="accs">' + accRows() + '</div>' +
    '<div style="display:flex;gap:8px;margin-top:10px"><input class="t" id="an" placeholder="e.g. DBS, Cash, GrabPay Later"><button class="btn sm ghost" id="aa">Add</button></div>' +
    '<label style="display:flex;gap:8px;align-items:center;font-size:.85rem;margin-top:8px"><input type="checkbox" id="al"> This is money I owe, like GrabPay Later</label>' +
    (owedPL > 0 ? '<p class="note">PayLater purchases count as spending on the day you make them, but the cash only leaves when you pay the bill. Entering what you owe keeps both sides right, so it is filled in for you.</p>' : '') +
    '<div id="calc" class="panel" style="margin-top:16px;padding:10px 14px"></div>' +
    (qd.length ? '<p class="note">Days in the last month with no spending logged: ' + qd.slice(0, 12).map(function (d) { return dayLabel(d); }).join(', ') + (qd.length > 12 ? ' and ' + (qd.length - 12) + ' more' : '') + '. A gap usually hides here.</p>' : '') +
    '<div class="actions" id="acts"></div>';
  openSheet('Balance check', body, function (el) {
    var nat = {};
    function readVals() {
      el.querySelectorAll('[data-acc]').forEach(function (i) {
        var v = parseFloat(i.value), n = i.dataset.acc;
        if (i.dataset.cur === 'USD') { nat[n] = isNaN(v) ? null : { cur: 'USD', amt: v }; vals[n] = isNaN(v) ? null : r2(v * usdRate()); }
        else vals[n] = isNaN(v) ? null : v;
      });
    }
    el.addEventListener('input', function (e) { if (e.target.dataset && e.target.dataset.acc) e.target.dataset.touched = '1'; });
    function total() { return sum(S.meta.accounts, function (a) { var v = vals[a.name] || 0; return a.liability ? -v : v; }); }
    function refresh() {
      readVals();
      var tot = total(), c = $('#calc', el), acts = $('#acts', el);
      // a PayLater figure that disagrees with the ledger is either a typo or something unlogged: say so now
      var warns = Object.keys(plOwedBy).filter(function (n) { return vals[n] != null && Math.abs(vals[n] - plOwedBy[n]) > 0.009; }).map(function (n) {
        return n + ': you entered ' + money(vals[n]) + ', the ledger says ' + money(plOwedBy[n]) + '. If that\u2019s what the ' + n.split(' ')[0] + ' app shows, it will appear as unexplained on Balances for you to find; otherwise fix the number.';
      });
      var wbox = $('#plwarn', el); if (!wbox) { wbox = document.createElement('p'); wbox.id = 'plwarn'; wbox.className = 'warn'; c.parentNode.insertBefore(wbox, c); }
      wbox.textContent = warns.join(' '); wbox.hidden = !warns.length;
      if (!prev) {
        c.innerHTML = '<div class="kv"><span>Total you have</span><span>' + money(tot) + '</span></div><p class="note">This first check sets your starting point. Next time, the app shows any gap.</p>';
        acts.innerHTML = '<button class="btn" id="sv" data-mode="none">Save starting point</button>';
      } else {
        var mm = accountBalances().reval, exp = prev.total + flowsSince(prev) + mm, diff = r2(tot - exp);
        c.innerHTML = '<div class="kv"><span>Last check</span><span>' + money(prev.total) + '</span><span>Change from your logs</span><span>' + signed(flowsSince(prev)) + '</span>' + (Math.abs(mm) > 0.005 ? '<span>Market moves (US$ and crypto)</span><span>' + signed(mm) + '</span>' : '') + '<span>Expected now</span><span>' + money(exp) + '</span><span>You actually have</span><span>' + money(tot) + '</span>' +
          '<span><b>Gap</b></span><span class="' + (Math.abs(diff) < 1 ? '' : diff < 0 ? 'neg' : 'pos') + '"><b>' + signed(diff) + '</b></span></div>' +
          (Math.abs(diff) < 1 ? '<p class="note">Everything is accounted for.</p>' : diff < 0 ? '<p class="note">You have less than expected: probably spending you did not log. Save, and the app looks for it wallet by wallet.</p>' : '<p class="note">You have more than expected: probably income, a refund or a payback you did not log. Save, and the app looks for it wallet by wallet.</p>');
        if (carried.length) c.innerHTML += '<p class="note">Still open from earlier counts: ' + carried.join(', ') + '. Saving this count won’t clear them. They stay on Balances until something you log explains them.</p>';
        acts.innerHTML = '<button class="btn" id="sv" data-mode="none">' + (Math.abs(diff) < 1 ? 'Save check' : 'Save and find the gap') + '</button>';
      }
    }
    refresh();
    el.addEventListener('input', function (e) { if (e.target.matches('[data-acc]')) refresh(); });
    $('#aa', el).addEventListener('click', function () {
      var n = $('#an', el).value.trim(); if (!n || S.meta.accounts.some(function (a) { return a.name === n; })) return;
      readVals(); S.meta.accounts.push({ name: n, liability: $('#al', el).checked }); mark('meta');
      $('#accs', el).innerHTML = accRows(); $('#an', el).value = ''; $('#al', el).checked = false; refresh();
    });
    $('#acts', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-mode]'); if (!b) return; readVals();
      var touched = [].some.call(el.querySelectorAll('[data-acc]'), function (i) { return i.dataset.touched; });
      if (prev && !touched && Object.keys(expect).length && !confirm('You haven\u2019t changed any of the expected figures. Save them as the real amounts you counted today?')) return;
      var tot = r2(total()), lines = {}; S.meta.accounts.forEach(function (a) { if (vals[a.name] != null) lines[a.name] = vals[a.name]; });
      var native = {}; Object.keys(nat).forEach(function (n) { if (nat[n]) native[n] = { cur: 'USD', amt: nat[n].amt, rate: usdRate() }; });
      // exp: what your logs said each wallet held, kept as a record next to what you counted
      var ck = { id: uid(), d: today(), at: new Date().toISOString(), total: tot, lines: lines, native: native, exp: expect };
      S.checks.push(ck); mark('checks');
      closeSheet(); render();
      // this count's gaps and any still open from earlier ones, which this count doesn't clear
      if (openCountGaps().length) countGapSheet(null, null, ck.id); else toast('Balance check saved');
    });
  });
}

// ---------- PayLater: every purchase and every payment kept as its own record ----------
// Grab bills a statement period of PayLater spending as one bill, payable in full the
// next month or split over 4, 8 or 12 monthly payments (8 and 12 carry a processing fee).
var PL_SPLITS = [1, 4, 8, 12];
var GRAB = Money.GRAB;
function provOf(t) { return Money.provOf(t); }
function billProv(b) { return Money.billProv(b); }
// Providers come from three places: ones you added, ones already used on a purchase or
// bill, and any account in the balance check that is clearly a buy-now-pay-later line.
function providers() {
  var out = [], seen = {};
  function add(n, cyc) { if (!n || seen[n]) return; seen[n] = 1; out.push({ name: n, cycle: cyc }); }
  (S.meta.plProviders || []).forEach(function (p) { add(p.name, p.cycle); });
  add(GRAB, S.meta.plCycle || 1);
  allTx().forEach(function (t) { if (t.pm === 'later') add(provOf(t)); });
  S.bills.forEach(function (b) { add(billProv(b)); });
  S.meta.accounts.forEach(function (a) { if (a.liability && /pay ?later|spaylater|atome|bnpl|instal/i.test(a.name)) add(a.name); });
  // the built-in default stays out of the way when it is unused and the same provider exists under its own spelling
  var gk = provKey(GRAB), twin = out.some(function (p) { return p.name !== GRAB && provKey(p.name) === gk; });
  if (twin && !allTx().some(function (t) { return t.pm === 'later' && provOf(t) === GRAB; }) && !S.bills.some(function (b) { return billProv(b) === GRAB; }))
    out = out.filter(function (p) { return p.name !== GRAB; });
  return out;
}
function provObj(name) { return providers().filter(function (p) { return p.name === name; })[0] || { name: name }; }
function cycleDay(prov) {
  var p = (S.meta.plProviders || []).filter(function (x) { return x.name === (prov || GRAB); })[0];
  var c = p && p.cycle ? p.cycle : (!prov || prov === GRAB ? S.meta.plCycle : 1);
  return Math.min(28, Math.max(1, c || 1));
}
function dayBefore(d) { var x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() - 1); return x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate()); }
function periodStart(d, prov) { return Money.periodStart(d, cycleDay(prov)); }
function periodEnd(from) { return Money.periodEnd(from); }
function periodLabel(from, prov) {
  var to = periodEnd(from);
  return +from.slice(8, 10) === 1 ? monthLabel(monthOf(from)) : dayLabel(from) + ' to ' + dayLabel(to);
}
// The bill maths is in js/money.js; these pass it every transaction, the bills and the provider's cycle day.
function instShares(t, prov) { return Money.instShares(t, cycleDay(prov)); }
function laterItems(from, prov) { prov = prov || GRAB; return Money.laterItems(allTx(), from, prov, cycleDay(prov)); }
function billFor(from, prov) { return Money.billFor(S.bills, from, prov); }
function billTotal(b) { return Money.billTotal(allTx(), b, cycleDay(billProv(b))); }
function billDue(b) { return Money.billDue(allTx(), b, cycleDay(billProv(b))); }
function billPaid(b) { return Money.billPaid(b); }
function billLeft(b) { return Money.billLeft(allTx(), b, cycleDay(billProv(b))); }
function billSchedule(b) { return Money.billSchedule(allTx(), b, cycleDay(billProv(b))); }
function periods(prov) { prov = prov || GRAB; return Money.laterPeriods(allTx(), S.bills, prov, cycleDay(prov)); }
// With no provider named, these add up every provider.
function laterOwed(prov) {
  if (!prov) return r2(sum(providers(), function (p) { return laterOwed(p.name); }));
  return Money.laterOwed(allTx(), S.bills, prov, cycleDay(prov));
}
function nextPayment(prov) {
  var out = null;
  S.bills.forEach(function (b) {
    if (prov && billProv(b) !== prov) return;
    billSchedule(b).forEach(function (s) { if (!s.paid && (!out || s.d < out.d)) out = { d: s.d, amt: r2(s.amt - s.part), from: b.from, prov: billProv(b) }; });
  });
  return out;
}
function upcoming(n, prov) {
  var out = [];
  for (var i = 0; i < n; i++) {
    var m = addMonth(monthOf(today()), i), amt = 0;
    S.bills.forEach(function (b) { if (prov && billProv(b) !== prov) return; billSchedule(b).forEach(function (s) { if (!s.paid && monthOf(s.d) === m) amt += s.amt - s.part; }); });
    out.push({ m: m, amt: r2(amt) });
  }
  return out;
}
// Payments are applied by date, not by the order you typed them in: all of a provider's
// payments are laid out oldest first and fill its bills oldest first. This reruns whenever
// payments or purchases change, so entering an earlier payment later still lands on the
// earlier bill, and the later one moves forward.
function reallocProv(prov) {
  var mine = S.bills.filter(function (b) { return billProv(b) === prov; });
  var groups = {}, order = 0;
  mine.forEach(function (b) {
    (b.payments || []).forEach(function (p) {
      var k = p.payId || p.id, g = groups[k];
      if (!g) g = groups[k] = { payId: k, d: p.d, amt: 0, from: p.from, note: p.note, n: order++ };
      g.amt = r2(g.amt + p.amt); if (p.d < g.d) g.d = p.d;
    });
  });
  var pays = Object.keys(groups).map(function (k) { return groups[k]; })
    .sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : a.n - b.n; });
  if (!pays.length) return false;
  var froms = periods(prov).slice().sort();
  var bills = froms.map(function (f) { return billFor(f, prov) || { id: uid(), from: f, prov: prov, n: 1, fee: 0, first: '', payments: [], _new: true }; });
  mine.forEach(function (b) { if (froms.indexOf(b.from) < 0) bills.push(b); }); // bills whose purchases were all removed keep their slot
  bills.sort(function (a, b) { return a.from < b.from ? -1 : 1; });
  var room = bills.map(function (b) { return Math.max(0, billDue(b)); }), out = bills.map(function () { return []; }), i = 0;
  pays.forEach(function (g) {
    var left = g.amt;
    while (left > 0.005) {
      while (i < bills.length - 1 && room[i] <= 0.005) i++;
      var take = i === bills.length - 1 ? left : Math.min(left, room[i]); // the newest bill takes any excess
      out[i].push({ id: uid(), payId: g.payId, d: g.d, amt: r2(take), from: g.from, note: g.note });
      room[i] = r2(room[i] - take); left = r2(left - take);
    }
  });
  function sig(list) { return JSON.stringify(list.map(function (b) { return [b.from, (b.payments || []).map(function (p) { return [p.payId || p.id, p.d, p.amt, p.from || '', p.note || '']; }).sort()]; })); }
  var before = sig(mine.slice().sort(function (a, b) { return a.from < b.from ? -1 : 1; }));
  var after = sig(bills.filter(function (b, k) { return !b._new || out[k].length; }).map(function (b, k) { return { from: b.from, payments: out[bills.indexOf(b)] }; }));
  if (before === after) return false;
  bills.forEach(function (b, k) {
    b.payments = out[k];
    if (b._new) { delete b._new; if (out[k].length) S.bills.push(b); }
  });
  return true;
}
function reallocAll() {
  if (reallocAll.busy) return false; reallocAll.busy = true;
  var changed = false;
  try { providers().forEach(function (p) { if (reallocProv(p.name)) changed = true; }); } finally { reallocAll.busy = false; }
  return changed;
}
function openBills(prov) {
  prov = prov || GRAB;
  return periods(prov).slice().sort().map(function (f) {
    var b = billFor(f, prov);
    if (!b) b = { id: uid(), from: f, prov: prov, n: 1, fee: 0, first: '', payments: [], _new: true };
    return b;
  }).filter(function (b) { return billLeft(b) > 0.005; });
}
function bulkPaySheet(prov) {
  prov = prov || UI.plp || GRAB;
  var bills = openBills(prov), owed = r2(sum(bills, billLeft));
  var body = '<div class="kv" style="margin-top:0"><span>Outstanding across ' + bills.length + ' bill' + (bills.length === 1 ? '' : 's') + '</span><span>' + money(owed) + '</span></div>' +
    '<div class="amt-in"><span>$</span><input id="bp" inputmode="decimal" value="' + (owed || '') + '" aria-label="Amount paid"></div>' +
    '<label class="f" for="bpd">Date paid</label><input class="t" type="date" id="bpd" value="' + today() + '">' +
    '<label class="f" for="bpf">Paid from</label>' + acctSelect('bpf', UI.plFrom || '', 'Choose an account', true) +
    '<label class="f" for="bpn">Note</label><input class="t" id="bpn" placeholder="optional">' +
    '<label class="f">How it will be applied</label><div class="panel" id="alloc"></div>' +
    '<div id="overbox" hidden><label class="f">The extra you paid</label><div class="seg" id="overm"><button data-om="fee" aria-pressed="true">It was a fee or interest</button><button data-om="skip" aria-pressed="false">Leave it out</button></div>' +
    '<p class="note" id="overmsg" style="margin-top:0"></p></div>' +
    '<p class="note">Oldest bill first. This records the money leaving your account; the purchases were already counted on the days you made them.</p>' +
    '<div class="actions"><button class="btn" id="bpgo">Record payment</button></div>';
  openSheet('Pay ' + prov, body, function (el) {
    function plan() {
      var left = parseFloat($('#bp', el).value); if (isNaN(left) || left < 0) left = 0;
      var out = [];
      bills.forEach(function (b) {
        var due = billLeft(b), take = Math.min(due, left);
        if (take > 0.005) { out.push({ b: b, amt: r2(take) }); left = r2(left - take); }
      });
      return { rows: out, over: r2(left) };
    }
    function draw() {
      var p = plan();
      $('#alloc', el).innerHTML = (p.rows.length ? p.rows.map(function (r) {
        return '<div class="row"><div class="l"><b>' + periodLabel(r.b.from, prov) + '</b><span>' + (billLeft(r.b) - r.amt < 0.005 ? 'Cleared' : money(r2(billLeft(r.b) - r.amt)) + ' left after this') + '</span></div><div class="r">' + money(r.amt) + '</div></div>';
      }).join('') : '<div class="empty" style="padding:14px">Nothing to apply it to.</div>') +
        (p.over > 0.005 ? '<div class="row"><div class="l"><b>More than your purchases explain</b><span>' + (overMode === 'fee' ? 'Recorded as a fee paid to ' + esc(prov) : 'Left out') + '</span></div><div class="r' + (overMode === 'fee' ? ' neg' : ' mut') + '">' + money(p.over) + '</div></div>' : '');
      $('#overbox', el).hidden = !(p.over > 0.005);
      $('#overmsg', el).textContent = overMode === 'fee'
        ? 'Counts as spending under Finance fees, so you can see what ' + prov + ' has charged you over time. Late charges and card handling fees usually explain it.'
        : 'Not recorded anywhere. Your balance check will then show this amount as a gap.';
    }
    wireAcct(el, 'bpf');
    var overMode = 'fee';
    $('#overm', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-om]'); if (!b) return; overMode = b.dataset.om;
      el.querySelectorAll('#overm button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); draw();
    });
    $('#bp', el).addEventListener('input', draw); draw();
    $('#bpgo', el).addEventListener('click', function () {
      var p = plan(), d = $('#bpd', el).value || today(), note = $('#bpn', el).value.trim(), payId = uid(), from = $('#bpf', el).value;
      if (from === '__new') from = '';
      UI.plFrom = from;
      if (!p.rows.length && !(p.over > 0.005 && overMode === 'fee')) { toast('Nothing to pay'); return; }
      var dp = payDateProblem(d, p.rows.map(function (r) { return r.b; }));
      if (dp && !confirm('The date ' + dayYear(d) + ' ' + dp + '. Save it anyway?')) return;
      p.rows.forEach(function (r) {
        if (r.b._new) { delete r.b._new; S.bills.push(r.b); }
        r.b.payments = r.b.payments || [];
        r.b.payments.push({ id: uid(), payId: payId, d: d, amt: r.amt, from: from, note: note || prov + ' payment' });
      });
      if (p.over > 0.005 && overMode === 'fee') {
        // attach the fee to the newest bill it could belong to, so that bill balances exactly
        var mine = S.bills.filter(function (b) { return billProv(b) === prov; }).sort(function (a, b) { return a.from < b.from ? 1 : -1; });
        var tb = p.rows.length ? p.rows[p.rows.length - 1].b : mine[0];
        if (!tb) { tb = { id: uid(), from: periodStart(d, prov), prov: prov, n: 1, fee: 0, first: '', payments: [] }; S.bills.push(tb); }
        if (tb._new) { delete tb._new; S.bills.push(tb); }
        var c = '\uD83D\uDCB3 Finance fees'; if (!catObj(c)) { S.meta.cats.push({ name: c, type: 'exp' }); mark('meta'); }
        var ft = { id: uid(), payId: payId, d: d, t: 'exp', amt: p.over, cat: c, sub: prov, note: 'Charged by ' + prov + ' beyond your purchases', tags: [], src: 'app' };
        var fm = monthOf(d); (S.tx[fm] = S.tx[fm] || []).push(ft); markMonth(fm);
        tb.fee = r2((tb.fee || 0) + p.over); tb.feeTxs = (tb.feeTxs || []).concat(ft.id);
        tb.payments = tb.payments || [];
        tb.payments.push({ id: uid(), payId: payId, d: d, amt: p.over, from: from, note: 'Fee or interest' });
      }
      mark('bills'); closeSheet(); render();
      toast('Recorded ' + money(sum(p.rows, function (r) { return r.amt; }) + (overMode === 'fee' ? p.over : 0)) + (p.over > 0.005 && overMode === 'fee' ? ', including ' + money(p.over) + ' in fees' : ''));
    });
  });
}
function FEE_CAT() { var c = '\uD83D\uDCB3 Finance fees'; if (!catObj(c)) { S.meta.cats.push({ name: c, type: 'exp' }); mark('meta'); } return c; }
function providerCharges(prov) {
  var out = [], seen = {};
  S.bills.filter(function (b) { return billProv(b) === prov; }).forEach(function (b) {
    var ids = (b.feeTxs || []).concat(b.feeTx ? [b.feeTx] : []), got = 0;
    ids.forEach(function (id) {
      var t = findTx(id); if (!t || seen[id]) return; seen[id] = 1; got += t.amt;
      out.push({ d: t.d, amt: t.amt, kind: t.sub && t.sub !== prov ? t.sub : 'Fee', label: t.note || 'Fee', from: b.from });
    });
    if ((b.fee || 0) - got > 0.005) out.push({ d: b.first || b.from, amt: r2(b.fee - got), kind: 'Fee', label: 'Fee on the ' + periodLabel(b.from) + ' bill', from: b.from });
  });
  allTx().forEach(function (t) {
    if (t.pm === 'later' && provOf(t) === prov && t.inst && t.inst.fee > 0)
      out.push({ d: t.d, amt: t.inst.fee, kind: 'Interest', label: 'Interest on ' + (t.note || plain(t.cat)) + ', ' + t.inst.n + ' instalments' });
  });
  return out.sort(function (a, b) { return a.d < b.d ? 1 : -1; });
}
function provPurchases(prov) { return r2(sum(allTx().filter(function (t) { return t.t === 'exp' && t.pm === 'later' && provOf(t) === prov; }), function (t) { return t.amt; })); }
// A charge seen on a statement: late fee, interest, processing fee. It is owed on
// that bill and counts as spending under Finance fees.
function feeSheet(prov, from) {
  var ps = periods(prov), kinds = ['Interest', 'Late fee', 'Processing fee', 'Other charge'], kind = 'Interest';
  // default to the bill for today's period; failing that, the oldest bill still open
  var nowP = periodStart(today(), prov), open = openBills(prov).map(function (b) { return b.from; });
  from = from || (ps.indexOf(nowP) > -1 ? nowP : open[0] || ps[ps.length - 1] || nowP);
  if (ps.indexOf(from) < 0) ps = [from].concat(ps);
  var body = calcField('famt', '') +
    '<label class="f">What it was</label><div class="wrap" id="fk">' + kinds.map(function (k) { return '<button class="chip" data-fk="' + k + '" aria-pressed="' + (k === kind) + '">' + k + '</button>'; }).join('') + '</div>' +
    '<label class="f" for="fbill">On which bill</label><select class="t" id="fbill">' + (ps.length ? ps : [from]).map(function (f) { return '<option value="' + f + '"' + (f === from ? ' selected' : '') + '>' + periodLabel(f, prov) + '</option>'; }).join('') + '</select>' +
    '<label class="f" for="fd">Date charged</label><input class="t" type="date" id="fd" value="' + today() + '">' +
    '<label class="f" for="fn">Note</label><input class="t" id="fn" placeholder="optional, e.g. 1.5% monthly interest">' +
    '<p class="note">Adds to what you owe on that bill and counts as spending under Finance fees, so it shows up in what ' + esc(prov) + ' has cost you.</p>' +
    '<div class="actions"><button class="btn" id="fgo">Add charge</button></div>';
  openSheet('Add a fee or interest', body, function (el) {
    wireCalc(el, 'famt');
    $('#fk', el).addEventListener('click', function (e) { var b = e.target.closest('[data-fk]'); if (!b) return; kind = b.dataset.fk; el.querySelectorAll('#fk .chip').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); });
    $('#fgo', el).addEventListener('click', function () {
      var a = calcVal($('#famt', el).value); if (!(a > 0)) { toast('Enter an amount'); return; }
      var f = $('#fbill', el).value, d = $('#fd', el).value || today();
      var b = billFor(f, prov); if (!b) { b = { id: uid(), from: f, prov: prov, n: 1, fee: 0, first: '', payments: [] }; S.bills.push(b); }
      var t = { id: uid(), d: d, t: 'exp', amt: r2(a), cat: FEE_CAT(), sub: kind, note: ($('#fn', el).value.trim() || kind + ', ' + prov), tags: [], src: 'app' };
      var m = monthOf(d); (S.tx[m] = S.tx[m] || []).push(t); markMonth(m);
      b.fee = r2((b.fee || 0) + t.amt); b.feeTxs = (b.feeTxs || []).concat(t.id);
      mark('bills'); closeSheet(); render(); payLaterSheet(prov); toast(kind + ' of ' + money(t.amt) + ' added');
    });
  });
}
function provFees(prov) { return r2(sum(S.bills.filter(function (b) { return billProv(b) === prov; }), function (b) { return b.fee || 0; })); }
function costSection(prov) {
  var ch = providerCharges(prov), tot = r2(sum(ch, function (c) { return c.amt; })), bought = provPurchases(prov);
  var h = '<label class="f">What ' + esc(prov) + ' has cost you</label><div class="panel cost">';
  h += '<div class="kv" style="margin:10px 0"><span>Bought on it</span><span>' + money(bought) + '</span>' +
    '<span>Fees and interest on top</span><span class="' + (tot > 0 ? 'neg' : '') + '">' + money(tot) + '</span>' +
    (bought > 0 && tot > 0 ? '<span>Extra cost</span><span class="neg">' + (tot / bought * 100).toFixed(1) + '% of what you bought</span>' : '') + '</div>';
  if (ch.length) {
    h += '<details class="fold"' + (UI.folds['cost' + prov] ? ' open' : '') + ' data-fold="cost' + esc(prov) + '"><summary>' + ch.length + ' charge' + (ch.length === 1 ? '' : 's') + '</summary>' +
      ch.map(function (c) { return '<div class="row"><div class="l"><b>' + esc(c.kind) + '</b><span>' + dayLabel(c.d) + ', ' + esc(c.label) + '</span></div><div class="r neg">' + money(c.amt) + '</div></div>'; }).join('') + '</details>';
  } else h += '<div class="note" style="padding:0 0 10px">No fees or interest recorded yet.</div>';
  return h + '<div class="actions" style="margin:6px 0 12px"><button class="btn sm ghost" id="addfee">Add a fee or interest</button></div></div>';
}
function lumpParts(payId) {
  var parts = [];
  S.bills.forEach(function (b) { (b.payments || []).forEach(function (p) { if (p.payId === payId) parts.push({ b: b, p: p }); }); });
  return parts;
}
// A date that cannot be right: after today, or before the bill period it pays for.
function dayYear(d) { return dayLabel(d) + ' ' + d.slice(0, 4); }
// Payments roll forward in date order, so an early payment landing on a later bill is normal.
// A date is only impossible if it is in the future or before anything was ever bought there.
function payDateProblem(d, bills) {
  if (d > addDays(today(), 1)) return 'is in the future';
  var prov = bills.length ? billProv(bills[0]) : null; if (!prov) return '';
  var first = periods(prov).slice().sort()[0];
  if (first && d < first) return 'is before your first ' + prov + ' purchase';
  return '';
}
function lumpSheet(payId) {
  var parts = lumpParts(payId); if (!parts.length) return;
  var p0 = parts[0].p, prov = billProv(parts[0].b), tot = r2(sum(parts, function (x) { return x.p.amt; }));
  var fee = allTx().filter(function (t) { return t.payId === payId; })[0];
  var body = '<div class="kv" style="margin-top:0"><span>Amount</span><span>' + money(tot) + '</span><span>Paid to</span><span>' + esc(prov) + '</span>' +
    '<span>Covers</span><span>' + parts.map(function (x) { return periodLabel(x.b.from, prov); }).join(', ') + '</span></div>' +
    '<label class="f" for="la">Amount paid</label><input class="t" id="la" inputmode="decimal" value="' + tot + '">' +
    '<label class="f" for="ld">Date paid</label><input class="t" type="date" id="ld" value="' + p0.d + '">' +
    '<p class="warn" id="lwarn"></p>' +
    '<label class="f" for="lf">Paid from</label>' + acctSelect('lf', p0.from || '', 'Choose an account', true) +
    '<label class="f" for="ln">Note</label><input class="t" id="ln" value="' + esc(p0.note || '') + '">' +
    '<p class="note">Payments are applied to bills in date order, oldest first, so changing the date or amount can move which bill this pays' + (fee ? '. The ' + money(fee.amt) + ' fee recorded with it moves with the date' : '') + '.</p>' +
    '<div class="actions"><button class="btn danger" id="ldel">Delete</button><button class="btn" id="lsave">Save</button></div>';
  openSheet('Payment to ' + prov, body, function (el) {
    wireAcct(el, 'lf');
    function check() { var pr = payDateProblem($('#ld', el).value, parts.map(function (x) { return x.b; })); $('#lwarn', el).textContent = pr ? 'This date ' + pr + '. Check the year.' : ''; }
    $('#ld', el).addEventListener('input', check); check();
    $('#lsave', el).addEventListener('click', function () {
      var d = $('#ld', el).value || p0.d, f = $('#lf', el).value; if (f === '__new') f = '';
      parts.forEach(function (x) { x.p.d = d; x.p.from = f; x.p.note = $('#ln', el).value.trim() || x.p.note; });
      var na = calcVal($('#la', el).value);
      if (na > 0 && Math.abs(na - tot) > 0.005) { // keep one part with the new total; the date order spreads it again
        parts.forEach(function (x, k) { if (k === 0) x.p.amt = r2(na); else x.b.payments = x.b.payments.filter(function (q) { return q !== x.p; }); });
      }
      if (fee && fee.d !== d) { removeTx(fee); fee.d = d; var m = monthOf(d); (S.tx[m] = S.tx[m] || []).push(fee); markMonth(m); }
      mark('bills'); closeSheet(); render(); toast('Payment updated');
    });
    $('#ldel', el).addEventListener('click', function () {
      snapshot();
      parts.forEach(function (x) { x.b.payments = x.b.payments.filter(function (q) { return q.payId !== payId; }); });
      if (fee) { parts.forEach(function (x) { x.b.fee = r2(Math.max(0, (x.b.fee || 0) - fee.amt)); x.b.feeTxs = (x.b.feeTxs || []).filter(function (id) { return id !== fee.id; }); }); removeTx(fee); }
      mark('bills'); closeSheet(); render(); toastUndo('Payment deleted');
    });
  });
}
function payLaterSheet(prov) {
  var provs = providers();
  prov = prov || UI.plp || (provs.filter(function (p) { return laterOwed(p.name) > 0; })[0] || provs[0]).name;
  UI.plp = prov;
  var owed = laterOwed(prov), nx = nextPayment(prov), up = upcoming(6, prov), ps = periods(prov);
  var body = '<div class="seg" id="plsel" style="overflow-x:auto">' + provs.map(function (p) {
      var o = laterOwed(p.name);
      return '<button data-prov="' + esc(p.name) + '" aria-pressed="' + (p.name === prov) + '">' + esc(p.name.replace(/ ?pay ?later/i, '') || p.name) + (o > 0 ? ' \u00b7 ' + money(o, 0) : '') + '</button>';
    }).join('') + '<button data-prov="__new" aria-pressed="false">+ Add</button></div>' +
    '<div class="kv"><span>Outstanding on ' + esc(prov) + '</span><span>' + money(owed) + '</span>' +
    '<span>Next payment</span><span>' + (nx ? money(nx.amt) + ' on ' + dayLabel(nx.d) : 'Nothing scheduled') + '</span>' +
    (provs.length > 1 ? '<span>All providers together</span><span>' + money(laterOwed()) + '</span>' : '') +
'</div>' + costSection(prov) +
    '<div class="actions" style="margin:10px 0 4px"><button class="btn' + (owed > 0 ? '' : ' ghost') + '" id="paynow">' + (owed > 0 ? 'Record a payment' : 'Record a payment or fee') + '</button></div>';
  if (up.some(function (u) { return u.amt > 0; })) {
    body += '<label class="f">Committed over the next 6 months</label><div class="panel">' + up.map(function (u) {
      return '<div class="row"><div class="l"><b>' + monthLabel(u.m) + '</b></div><div class="r">' + (u.amt ? money(u.amt) : '\u2013') + '</div></div>';
    }).join('') + '</div>';
  }
  body += '<label class="f">Bills by statement period</label><div class="panel">';
  if (!ps.length) body += '<div class="empty" style="padding:14px">Nothing charged to ' + esc(prov) + ' yet. When you add a purchase, choose it under "Paid with".</div>';
  ps.forEach(function (f) {
    var b = billFor(f, prov), items = laterItems(f, prov), tot = r2(sum(items, function (t) { return t.amt; }));
    var sub = b ? (b.n > 1 ? b.n + ' monthly payments, ' + money(billLeft(b)) + ' left' : (billLeft(b) <= 0.01 ? 'Settled' : 'Due ' + dayLabel(billSchedule(b)[0].d))) : items.length + ' purchase' + (items.length === 1 ? '' : 's') + ', no plan set';
    body += '<button class="row" data-bill="' + f + '"><div class="l"><b>' + periodLabel(f, prov) + '</b><span>' + sub + '</span></div><div class="r">' + money(b ? billDue(b) : tot) + '</div></button>';
  });
  body += '</div><label class="f" for="cyc">' + esc(prov) + ' statement period starts on day</label><input class="t" id="cyc" inputmode="numeric" value="' + cycleDay(prov) + '">' +
    '<p class="note">Each provider bills its own period, so purchases fall into the right bill. Purchases count as spending on the day you make them; paying a bill is never counted again.</p>';
  openSheet(prov, body, function (el) {
    $('#plsel', el).addEventListener('click', function (e) {
      var b = e.target.closest('[data-prov]'); if (!b) return;
      if (b.dataset.prov === '__new') {
        var n = (prompt('Provider name, e.g. Shopee PayLater, Atome') || '').trim(); if (!n) return;
        S.meta.plProviders = S.meta.plProviders || [];
        if (!S.meta.plProviders.some(function (x) { return x.name === n; })) S.meta.plProviders.push({ name: n, cycle: 1 });
        if (!S.meta.accounts.some(function (a) { return a.name === n; })) S.meta.accounts.push({ name: n, liability: true });
        mark('meta'); payLaterSheet(n); return;
      }
      payLaterSheet(b.dataset.prov);
    });
    el.querySelectorAll('[data-bill]').forEach(function (btn) { btn.addEventListener('click', function () { billSheet(btn.dataset.bill, prov); }); });
    var pn = $('#paynow', el); if (pn) pn.addEventListener('click', function () { bulkPaySheet(prov); });
    var af = $('#addfee', el); if (af) af.addEventListener('click', function () { feeSheet(prov); });
    el.querySelectorAll('[data-fold]').forEach(function (d) { d.addEventListener('toggle', function () { UI.folds[d.dataset.fold] = d.open; }); });
    $('#cyc', el).addEventListener('change', function () {
      var v = parseInt(this.value, 10); if (!(v >= 1 && v <= 28)) { this.value = cycleDay(prov); return; }
      S.meta.plProviders = S.meta.plProviders || [];
      var po = S.meta.plProviders.filter(function (x) { return x.name === prov; })[0];
      if (po) po.cycle = v; else S.meta.plProviders.push({ name: prov, cycle: v });
      if (prov === GRAB) S.meta.plCycle = v;
      mark('meta'); render(); payLaterSheet(prov);
    });
  });
}
function billSheet(from, prov) {
  prov = prov || GRAB;
  var b = billFor(from, prov);
  if (!b) { b = { id: uid(), from: from, prov: prov, n: 1, fee: 0, first: '', payments: [] }; S.bills.push(b); mark('bills'); }
  function save() { mark('bills'); render(); }
  function body() {
    var items = laterItems(from, prov), tot = billTotal(b), sch = billSchedule(b), paid = billPaid(b);
    var h = '<div class="kv"><span>Purchases in this period</span><span>' + money(tot) + ' over ' + items.length + ' items</span>' +
      (b.fee ? '<span>Processing fee</span><span>' + money(b.fee) + '</span>' : '') +
      '<span>Total to pay</span><span>' + money(billDue(b)) + '</span><span>Paid so far</span><span>' + money(paid) + '</span><span><b>Still to pay</b></span><span><b>' + money(billLeft(b)) + '</b></span></div>';
    if (b.stmt) {
      var diff = r2(b.stmt - tot);
      h += '<div class="kv"><span>Grab statement total</span><span>' + money(b.stmt) + '</span><span>Difference</span><span class="' + (Math.abs(diff) < 0.01 ? '' : 'neg') + '">' + signed(diff) + '</span></div>' +
        (Math.abs(diff) >= 0.01 ? '<p class="warn">' + (diff > 0 ? money(diff) + ' on the statement is not logged yet. Add the missing purchases so the detail stays complete.' : 'You have logged ' + money(-diff) + ' more than the statement. Check for a duplicate.') + '</p>' : '');
    }
    h += '<div class="actions" style="margin-top:14px"><button class="btn ghost" id="addi">Add a purchase</button><button class="btn" id="addp">Record a payment</button></div>';
    h += '<label class="f">Payments made</label><div class="panel">';
    h += (b.payments || []).length ? b.payments.slice().sort(function (x, y) { return x.d < y.d ? 1 : -1; }).map(function (p) {
      return '<button class="row" data-pmt="' + p.id + '"><div class="l"><b>' + esc(p.note || 'Payment') + '</b><span>' + dayLabel(p.d) + '</span></div><div class="r">' + money(p.amt) + '</div></button>';
    }).join('') : '<div class="empty" style="padding:14px">No payments recorded yet.</div>';
    h += '</div>';
    h += '<label class="f">Plan</label><div class="seg" id="pn">' + PL_SPLITS.map(function (n) {
      return '<button data-n="' + n + '" aria-pressed="' + ((b.n || 1) === n) + '">' + (n === 1 ? 'In full' : n + '×') + '</button>';
    }).join('') + '</div>';
    h += '<div class="panel">' + sch.map(function (x) {
      return '<div class="row"><div class="l"><b>' + (x.paid ? 'Covered' : 'Due') + ' ' + dayLabel(x.d) + '</b><span>Payment ' + (x.i + 1) + ' of ' + sch.length + (x.part > 0 && !x.paid ? ', ' + money(x.part) + ' paid' : '') + '</span></div><div class="r">' + money(x.amt) + '</div></div>';
    }).join('') + '</div>';
    h += '<label class="f" for="fee">Processing fee</label><input class="t" id="fee" inputmode="decimal" value="' + (b.fee || '') + '" placeholder="0.00">' +
      '<label class="f" for="fd">First payment due</label><input class="t" type="date" id="fd" value="' + (b.first || sch[0].d) + '">' +
      '<label class="f" for="stt">Statement total, to check against</label><input class="t" id="stt" inputmode="decimal" value="' + (b.stmt || '') + '" placeholder="optional">' +
      '<div class="actions"><button class="btn danger" id="delb">Delete bill</button><button class="btn" id="saveb">Save</button></div>';
    h += '<label class="f">Purchases in this bill</label><div class="panel">' + (items.length ? items.map(txRow).join('') : '<div class="empty" style="padding:14px">Nothing charged to PayLater in this period.</div>') + '</div>';
    return h;
  }
  function draw() {
    openSheet(prov + ', ' + periodLabel(from, prov), body(), function (el) {
      $('#pn', el).addEventListener('click', function (e) {
        var btn = e.target.closest('[data-n]'); if (!btn) return; b.n = +btn.dataset.n; save(); draw();
      });
      $('#saveb', el).addEventListener('click', function () {
        var f = parseFloat($('#fee', el).value), st = parseFloat($('#stt', el).value);
        var hadFee = b.fee || 0;
        b.fee = isNaN(f) ? 0 : r2(f); b.stmt = isNaN(st) ? null : r2(st); b.first = $('#fd', el).value || b.first;
        if (b.fee > 0 && b.fee !== hadFee) logFee(b);
        save(); draw(); toast('Saved');
      });
      $('#delb', el).addEventListener('click', function () {
        if (!confirm('Delete this bill and its payment records? The purchases themselves stay.')) return;
        (b.feeTxs || []).concat(b.feeTx ? [b.feeTx] : []).forEach(function (id) { var ft = findTx(id); if (ft) removeTx(ft); });
        S.bills = S.bills.filter(function (x) { return x.id !== b.id; }); save(); closeSheet(); payLaterSheet(prov);
      });
      $('#addp', el).addEventListener('click', function () { paymentSheet(b, null, draw); });
      $('#addi', el).addEventListener('click', function () {
        closeSheet();
        txSheet({ id: uid(), d: periodEnd(from) > today() ? today() : periodEnd(from), t: 'exp', amt: 0, cat: '', sub: '', note: '', tags: [], pm: 'later', plp: prov, src: 'app' }, true);
      });
      el.querySelectorAll('[data-pmt]').forEach(function (btn) {
        btn.addEventListener('click', function () { var pp = (b.payments || []).filter(function (p) { return p.id === btn.dataset.pmt; })[0]; if (pp) { closeSheet(); lumpSheet(pp.payId || pp.id); } });
      });
      el.querySelectorAll('[data-edit-tx]').forEach(function (btn) {
        btn.addEventListener('click', function (e) { e.stopPropagation(); var t = findTx(btn.dataset.editTx); if (t) txSheet(t); });
      });
    });
  }
  draw();
}
function logFee(b) {
  var c = '💳 Finance fees'; if (!catObj(c)) { S.meta.cats.push({ name: c, type: 'exp' }); mark('meta'); }
  if (b.feeTx) { var old = findTx(b.feeTx); if (old) removeTx(old); }
  var d = b.first || billSchedule(b)[0].d;
  var t = { id: uid(), d: d, t: 'exp', amt: b.fee, cat: c, sub: '', note: 'PayLater processing fee, ' + periodLabel(b.from) + ' bill', tags: [], src: 'app' };
  b.feeTx = t.id; var m = monthOf(d); (S.tx[m] = S.tx[m] || []).push(t); markMonth(m);
}
function paymentSheet(b, p, after) {
  var isNew = !p, sch = billSchedule(b), nx = null;
  sch.forEach(function (x) { if (!nx && !x.paid) nx = x; });
  p = p ? Object.assign({}, p) : { id: uid(), d: today(), amt: nx ? r2(nx.amt - nx.part) : billLeft(b), note: '' };
  if (!p.payId) p.payId = p.id;
  var body = '<div class="amt-in"><span>$</span><input id="pa" inputmode="decimal" value="' + (p.amt || '') + '" aria-label="Amount paid"></div>' +
    '<label class="f" for="pd">Date paid</label><input class="t" type="date" id="pd" value="' + p.d + '">' +
    '<label class="f" for="pfrom">Paid from</label>' + acctSelect('pfrom', p.from || UI.plFrom || '', 'Choose an account', true) +
    '<label class="f" for="pnote">Note</label><input class="t" id="pnote" value="' + esc(p.note) + '" placeholder="e.g. auto-deducted">' +
    '<p class="note">This records the money leaving your account. It is not counted as new spending, because the purchases were counted on the days you made them.</p>' +
    '<div class="actions">' + (isNew ? '' : '<button class="btn danger" id="pdel">Delete</button>') + '<button class="btn" id="psave">' + (isNew ? 'Record payment' : 'Save') + '</button></div>';
  openSheet(isNew ? 'Record a payment' : 'Edit payment', body, function (el) {
    wireAcct(el, 'pfrom');
    $('#psave', el).addEventListener('click', function () {
      var a = parseFloat($('#pa', el).value);
      if (!(a > 0)) { toast('Enter an amount'); return; }
      p.amt = r2(a); p.d = $('#pd', el).value || today(); p.note = $('#pnote', el).value.trim();
      var dp2 = payDateProblem(p.d, [b]); if (dp2 && !confirm('The date ' + dayYear(p.d) + ' ' + dp2 + '. Save it anyway?')) return;
      p.from = $('#pfrom', el).value === '__new' ? '' : $('#pfrom', el).value; UI.plFrom = p.from;
      b.payments = (b.payments || []).filter(function (x) { return x.id !== p.id; }); b.payments.push(p);
      mark('bills'); render(); closeSheet(); if (after) after(); toast('Payment recorded');
    });
    var dl = $('#pdel', el); if (dl) dl.addEventListener('click', function () {
      b.payments = b.payments.filter(function (x) { return x.id !== p.id; }); mark('bills'); render(); closeSheet(); if (after) after();
    });
  });
}
// ---------- statement import (Grab, bank) ----------
var MONEY_RE = /(?:S\$|SGD\s?|\$)?\s?(-?\d{1,3}(?:,\d{3})*\.\d{2}|-?\d+\.\d{2})(?!\d)/g;
function lastMoney(s) { var m, last = null; MONEY_RE.lastIndex = 0; while ((m = MONEY_RE.exec(s))) last = m; return last; }
function parseAmt(v) { if (typeof v === 'number') return Math.abs(v); var m = lastMoney(String(v)); if (m) return Math.abs(parseFloat(m[1].replace(/,/g, ''))); var n = parseFloat(String(v).replace(/[^\d.\-]/g, '')); return isNaN(n) ? null : Math.abs(n); }
function classify(desc) {
  var d = desc.toLowerCase();
  if (/paylater.*(repay|payment|bill)|repayment|top[- ]?up|payment received|thank you for your payment|opening balance|closing balance|^total|subtotal|amount due|minimum payment|statement/.test(d)) return 'skip';
  if (/refund|cashback|reversal|rebate/.test(d)) return 'refund';
  if (/grabfood|grabmart|food|\bmart\b|minimart|supermart|fairprice|cold storage|sheng siong|\bgiant\b|7-eleven|cheers|donki|restaurant|cafe|kitchen|deliver|mcdonald|kfc|burger|chicken|\brice\b|noodle|bubble tea|pizza|sushi|bakery|kopi|coffee/.test(d)) return 'food';
  if (/klook|ticket|cinema|golden village|\bgv\b|shaw|cathay|concert|event|attraction|experience|spa|massage|karaoke|bowling|escape room|museum|zoo|safari|universal|sentosa|gardens|staycation|hotel|agoda|booking\.com|trip\.com/.test(d)) return 'fun';
  if (/shopee|lazada|taobao|amazon|qoo10|uniqlo|zara|h&m|courts|challenger|best denki|apple|decathlon|ikea|watsons|guardian|sephora|store|shop|mall|retail/.test(d)) return 'buy';
  if (/grabcar|justgrab|grabshare|grabtaxi|taxi|ride|car\b|bike|hitch|transport|trip|premium|economy|standard|\bto\b|→|->/.test(d)) return 'ride';
  return 'other';
}
function applyRules(row) {
  var d = row.desc.toLowerCase();
  var pt = personTag(); if (pt && d.indexOf(pt.toLowerCase()) > -1 && row.tags.indexOf(pt) < 0) row.tags.push(pt);
  S.meta.rules.forEach(function (r) { if (r.match && d.indexOf(r.match.toLowerCase()) > -1 && row.tags.indexOf(r.tag) < 0) row.tags.push(r.tag); });
}
function makeRow(d, desc, amt, src) {
  desc = String(desc || '').replace(/\s+/g, ' ').trim();
  var k = classify(desc);
  var row = { id: uid(), d: d, desc: desc || 'Grab', amt: r2(amt), kind: k, tags: [], src: src || 'stmt',
    cat: { food: '🍜 Food', ride: '🚖 Transport', refund: '↩️ Paybacks', buy: '🧥 Shopping', fun: '🎟 Experiences' }[k] || '📦 Other', sub: k === 'food' ? 'Delivery' : k === 'ride' ? 'Grab' : '' };
  var im = desc.match(/\b(\d{1,2})\s*\/\s*(\d{1,2})\b(?![\/\d])/) || desc.match(/instal/i);
  if (im) row.instal = im[1] ? im[1] + ' of ' + im[2] : 'yes';
  row.dup = false; row.include = k !== 'skip' && k !== 'refund';
  applyRules(row);
  return row;
}
// Match imported rows against what is already logged. Each logged transaction can match one row only.
function rematch() {
  var win = (IB.win || 3) * 864e5, used = {}, ex = allTx().filter(function (t) { return t.t === 'exp' && t.src !== 'stmt-pending'; });
  S.inbox.slice().sort(function (a, b) { return a.d < b.d ? -1 : 1; }).forEach(function (r) {
    var best = null, bd = 1e15, rd = new Date(r.d);
    ex.forEach(function (t) {
      if (used[t.id] || Math.abs(t.amt - r.amt) >= 0.06) return;
      var dd = Math.abs(new Date(t.d) - rd); if (dd <= win && dd < bd) { best = t; bd = dd; }
    });
    var was = r.dup; r.dup = !!best; r.match = best ? (best.note || best.cat) + ', ' + dayLabel(best.d) : '';
    if (best) used[best.id] = 1;
    if (r.dup && !was) r.include = false;
    if (!r.dup && was && r.kind !== 'skip' && r.kind !== 'refund') r.include = true;
  });
}
function textToRows(text) {
  var rows = [], carry = { d: null, parts: [] };
  text.split(/\r?\n/).forEach(function (line) {
    line = line.replace(/\s+/g, ' ').trim(); if (!line) return;
    parseDateAny.fixed = null;
    var d = parseDateAny(line, true), fx = parseDateAny.fixed, m = lastMoney(line);
    if (m) {
      var amt = Math.abs(parseFloat(m[1].replace(/,/g, '')));
      var desc = line.replace(m[0], ' ');
      desc = desc.replace(/\b\d{1,2}[\s-]+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?([\s,-]+\d{4})?\b/ig, ' ').replace(/\d{4}-\d{1,2}-\d{1,2}|\b\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}\b/g, ' ').replace(/\b\d{1,2}:\d{2}\s?(am|pm)?\b/ig, ' ');
      var full = (carry.parts.join(' ') + ' ' + desc).trim();
      var dd = d || carry.d;
      if (dd && amt > 0) rows.push([dd, full, amt, d ? fx : carry.fx]);
      carry.parts = []; if (d) { carry.d = d; carry.fx = fx; }
    } else if (d) { carry.d = d; carry.fx = fx; carry.parts = [line.replace(/\d{1,2}[\s-]+[a-z]{3,4}\.?[\s,-]*\d{0,4}/i, '').trim()].filter(Boolean); }
    else { carry.parts.push(line); if (carry.parts.length > 3) carry.parts.shift(); }
  });
  return rows;
}
function tableToRows(rows) {
  var hi = -1, cd = -1, ca = -1, cdesc = [];
  for (var i = 0; i < Math.min(rows.length, 15) && hi < 0; i++) {
    var r = rows[i].map(function (x) { return String(x).toLowerCase(); }), d = -1, a = -1, ds = [];
    r.forEach(function (h, j) {
      // a date column is never the amount, even when called "Value date"
      if (/date|time/.test(h)) { if (d < 0) d = j; return; }
      if (a < 0 && /amount|total|fare|price|paid|debit|withdraw|sgd|value/.test(h) && !(/credit|deposit/.test(h) && !/debit|withdraw/.test(h))) a = j;
      else if (/desc|detail|merchant|service|pick|drop|destination|from|to\b|item|name|remark|type|booking|category|particular|ref/.test(h)) ds.push(j);
    });
    if (d > -1 && a > -1) { hi = i; cd = d; ca = a; cdesc = ds; }
  }
  if (hi < 0) return textToRows(rows.map(function (r) { return r.join('  '); }).join('\n'));
  var out = [];
  rows.slice(hi + 1).forEach(function (r) {
    parseDateAny.fixed = null;
    var d = parseDateAny(r[cd], true), fx = parseDateAny.fixed, a = parseAmt(r[ca]);
    if (!d || !(a > 0)) return;
    var desc = cdesc.map(function (j) { return String(r[j] == null ? '' : r[j]).trim(); }).filter(Boolean).join(' → ');
    out.push([d, desc, a, fx]);
  });
  return out;
}
// The spreadsheet reader is large and only needed for imports, so it loads when an import screen opens.
function needXlsx() { return window.XLSX ? Promise.resolve() : (needXlsx.p = needXlsx.p || loadScript('vendor/xlsx.full.min.js').catch(function (e) { needXlsx.p = null; throw e; })); }
function loadScript(src) { return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
function pdfText(buf) {
  var base = 'vendor/';
  return (window.pdfjsLib ? Promise.resolve() : loadScript(base + 'pdf.min.js')).then(function () {
    pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
    return pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise; // the CSP forbids eval; pdf.js has a path without it
  }).then(function (pdf) {
    var pages = []; for (var i = 1; i <= pdf.numPages; i++) pages.push(i);
    return Promise.all(pages.map(function (n) {
      return pdf.getPage(n).then(function (pg) { return pg.getTextContent(); }).then(function (tc) {
        var lines = {};
        tc.items.forEach(function (it) { var y = Math.round(it.transform[5] / 3); (lines[y] = lines[y] || []).push(it); });
        return Object.keys(lines).sort(function (a, b) { return b - a; }).map(function (y) { return lines[y].sort(function (a, b) { return a.transform[4] - b.transform[4]; }).map(function (i) { return i.str; }).join(' '); }).join('\n');
      });
    })).then(function (t) { return t.join('\n'); });
  });
}
function stmtSheet() {
  var body = '<p style="margin-top:0">Bring in rides and deliveries from Grab, including PayLater, or any bank or card statement. Each row lands in a review list first, so you can tag shared rides and skip anything already logged.</p>' +
    '<label class="f">Excel, CSV or PDF</label><input type="file" id="sf" accept=".xlsx,.xls,.csv,.pdf" class="t">' +
    '<label class="f">Or paste text copied from the Grab app or a statement</label><textarea class="t" id="st" rows="6" placeholder="12 Sep 2026  GrabCar to Bishan  S$18.40"></textarea>' +
    '<div class="actions"><button class="btn" id="sp">Read pasted text</button></div><div id="sres"></div>' +
    '<p class="note">PayLater repayments and top-ups are skipped automatically: the rides themselves are the spending, so counting the repayment too would double it.</p>';
  openSheet('Import Grab or bank statement', body, function (el) {
    function done(rows, label) {
      if (!rows.length) { $('#sres', el).innerHTML = '<p class="neg">No rows with both a date and an amount were found in ' + label + '. Try pasting the text instead, or send the file to Claude to tune the reader.</p>'; return; }
      var made = rows.map(function (r) {
        var row = makeRow(r[0], r[1], r[2]);
        if (r[3]) { row.warn = 'The statement says ' + r[3] + ', which doesn\u2019t exist, so it is set to ' + dayLabel(row.d) + '. Check it before adding.'; row.include = false; }
        return row;
      });
      S.inbox = S.inbox.concat(made); rematch(); mark('inbox'); inboxSheet(); render();
      toast(made.length + ' rows ready to review');
    }
    $('#sp', el).addEventListener('click', function () { done(textToRows($('#st', el).value), 'the pasted text'); });
    needXlsx().catch(function () { });
    $('#sf', el).addEventListener('change', function () {
      var f = this.files[0], inp = this; if (!f) return; $('#sres', el).innerHTML = '<p class="note">Reading ' + esc(f.name) + '…</p>';
      if (!/\.(pdf|csv)$/i.test(f.name) && !window.XLSX) {
        needXlsx().then(function () { inp.dispatchEvent(new Event('change')); }, function () { $('#sres', el).innerHTML = '<p class="neg">The spreadsheet reader did not load. Check your connection and try again.</p>'; });
        return;
      }
      var rd = new FileReader();
      rd.onload = function () {
        if (/\.pdf$/i.test(f.name)) {
          pdfText(new Uint8Array(rd.result)).then(function (t) { done(textToRows(t), 'this PDF'); }, function () { $('#sres', el).innerHTML = '<p class="neg">This PDF could not be read. Copy its text and paste it above.</p>'; });
          return;
        }
        if (/\.csv$/i.test(f.name)) {
          // read CSVs ourselves: the spreadsheet library takes 01/10/2026 as 10 January, US style
          try { done(tableToRows(csvParse(new TextDecoder('utf-8').decode(rd.result))), 'this file'); }
          catch (e) { $('#sres', el).innerHTML = '<p class="neg">This file could not be read. Try exporting it again as .xlsx or .csv.</p>'; }
          return;
        }
        try {
          var wb = XLSX.read(new Uint8Array(rd.result), { type: 'array' });
          var rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
          done(tableToRows(rows), 'this file');
        } catch (e) { $('#sres', el).innerHTML = '<p class="neg">This file could not be read. Try exporting it again as .xlsx or .csv.</p>'; }
      };
      rd.readAsArrayBuffer(f);
    });
  });
}
var IB = { f: 'all', sort: 'new', q: '', m: '', win: 3, later: true };
function inboxSheet() {
  var ipt = personTag();
  function shown() {
    var q = IB.q.toLowerCase();
    return S.inbox.filter(function (r) {
      if (IB.f === 'dup' && !r.dup) return false;
      if (IB.f === 'person' && (!ipt || r.tags.indexOf(ipt) < 0)) return false;
      if (['ride', 'food', 'buy', 'fun', 'other', 'skip', 'refund'].indexOf(IB.f) > -1 && r.kind !== IB.f) return false;
      if (IB.f === 'new' && r.dup) return false;
      if (IB.f === 'instal' && !r.instal) return false;
      if (IB.m && monthOf(r.d) !== IB.m) return false;
      if (q && r.desc.toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) { return IB.sort === 'big' ? b.amt - a.amt : IB.sort === 'old' ? (a.d < b.d ? -1 : 1) : (a.d < b.d ? 1 : -1); });
  }
  var KL = { ride: 'Ride', food: 'Food', buy: 'Purchase', fun: 'Experience', other: 'Other', skip: 'Skipped', refund: 'Refund' };
  function catOpts(r) { var ty = r.kind === 'refund' ? 'inc' : 'exp', cs = S.meta.cats.filter(function (c) { return c.type === ty; }).map(function (c) { return c.name; }); if (cs.indexOf(r.cat) < 0) cs.unshift(r.cat); return cs.map(function (c) { return '<option' + (c === r.cat ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join(''); }
  function list() {
    var rs = shown(), sel = S.inbox.filter(function (r) { return r.include; });
    var h = '<div class="note" style="margin:0 0 6px">' + rs.length + ' shown. ' + sel.length + ' selected, ' + money(sum(sel, function (r) { return r.amt; })) + (ipt ? '. With ' + esc(ipt) + ': ' + money(sum(sel.filter(function (r) { return r.tags.indexOf(ipt) > -1; }), function (r) { return r.amt; })) : '') + '</div><div class="panel">';
    if (!rs.length) h += '<div class="empty" style="padding:14px">Nothing matches this filter.</div>';
    rs.slice(0, 300).forEach(function (r) {
      h += '<div class="row irow' + (r.include ? '' : ' off') + '"><button class="ck" data-inc="' + r.id + '" aria-pressed="' + r.include + '" aria-label="Include">' + (r.include ? '✓' : '') + '</button>' +
        '<div class="l" style="flex:1"><b>' + esc(r.desc) + '</b><span>' + dayLabel(r.d) + ', ' + KL[r.kind] + (r.instal ? ', instalment ' + (r.instal === 'yes' ? '' : r.instal) : '') + '</span>' +
        (r.dup ? '<span class="match">Matches: ' + esc(r.match) + '</span>' : '') + (r.warn ? '<span class="neg" style="white-space:normal">' + esc(r.warn) + '</span>' : '') +
        '<select class="csel" data-cs="' + r.id + '" aria-label="Category">' + catOpts(r) + '</select></div>' +
        '<div class="r">' + money(r.amt) + (ipt ? '<button class="chip rose sm" data-al="' + r.id + '" aria-pressed="' + (r.tags.indexOf(ipt) > -1) + '">' + esc(ipt) + '</button>' : '') + '</div></div>';
    });
    if (rs.length > 300) h += '<div class="note" style="padding:8px 0">Showing the first 300. Narrow with search or a filter.</div>';
    return h + '</div>';
  }
  var chips = [['all', 'All'], ['new', 'Not yet logged'], ['dup', 'Already logged'], ['ride', 'Rides'], ['food', 'Food'], ['buy', 'Purchases'], ['fun', 'Experiences'], ['other', 'Other'], ['instal', 'Instalments'], ['skip', 'Skipped'], ['refund', 'Refunds']];
  if (ipt) chips.splice(9, 0, ['person', ipt]);
  function monthOpts() {
    var c = {}; S.inbox.forEach(function (r) { var m = monthOf(r.d); c[m] = (c[m] || 0) + 1; });
    return '<option value="">All months (' + S.inbox.length + ')</option>' + Object.keys(c).sort().reverse().map(function (m) { return '<option value="' + m + '"' + (IB.m === m ? ' selected' : '') + '>' + monthLabel(m) + ' (' + c[m] + ')</option>'; }).join('');
  }
  var expCats = S.meta.cats.filter(function (c) { return c.type === 'exp'; }).map(function (c) { return '<option>' + esc(c.name) + '</option>'; }).join('');
  var body = '<div class="chips" id="ibf">' + chips.map(function (c) { return '<button class="chip" data-ibf="' + c[0] + '" aria-pressed="' + (IB.f === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div>' +
    '<div style="display:flex;gap:8px"><input class="search" id="ibq" type="search" placeholder="Search, e.g. a street, shop or amount" value="' + esc(IB.q) + '" style="flex:1">' +
    '<select class="t" id="ibs" style="width:auto;margin-bottom:10px"><option value="new">Newest</option><option value="old">Oldest</option><option value="big">Largest</option></select></div>' +
    '<div style="display:flex;gap:8px;margin-bottom:10px"><select class="t" id="ibm" style="flex:1">' + monthOpts() + '</select>' +
    '<select class="t" id="ibw" style="width:auto" aria-label="Match window"><option value="1">Match ±1 day</option><option value="3">Match ±3 days</option><option value="7">Match ±7 days</option><option value="14">Match ±14 days</option></select></div>' +
    '<div style="display:flex;gap:8px;margin-bottom:8px;align-items:center"><button class="chip" id="plt" aria-pressed="' + (IB.later !== false) + '">Charged to</button>' +
    '<select class="t" id="plpsel" style="flex:1">' + providers().map(function (p) { return '<option' + ((IB.plp || GRAB) === p.name ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') + '</select></div>' +
    '<div class="wrap" style="margin-bottom:8px"><button class="chip" data-bulk="sel">Select shown</button><button class="chip" data-bulk="unsel">Deselect shown</button>' + (ipt ? '<button class="chip rose" data-bulk="tag">Tag shown ' + esc(ipt) + '</button><button class="chip" data-bulk="untag">Untag shown ' + esc(ipt) + '</button>' : '') + '<button class="chip" data-bulk="drop">Discard unselected shown</button></div>' +
    '<div style="display:flex;gap:8px;margin-bottom:10px"><select class="t" id="ibcat" style="flex:1"><option value="">Set category for shown…</option>' + expCats + '<option value="__new">New category…</option></select></div>' +
    '<div id="ibrule"></div><div id="ibl">' + list() + '</div>' +
    '<div class="actions"><button class="btn ghost" id="ibc">Clear list</button><button class="btn" id="iba">Add selected</button></div>';
  openSheet('Review imported rows', body, function (el) {
    $('#ibs', el).value = IB.sort; $('#ibw', el).value = String(IB.win);
    $('#plt', el).addEventListener('click', function () { IB.later = IB.later === false; this.setAttribute('aria-pressed', IB.later !== false); });
    $('#plpsel', el).addEventListener('change', function () { IB.plp = this.value; });
    function re() { $('#ibl', el).innerHTML = list(); $('#ibm', el).innerHTML = monthOpts(); ruleHint(); }
    $('#ibm', el).addEventListener('change', function () { IB.m = this.value; re(); });
    $('#ibw', el).addEventListener('change', function () { IB.win = +this.value; rematch(); mark('inbox'); re(); });
    $('#ibcat', el).addEventListener('change', function () {
      var c = this.value; this.value = ''; if (!c) return;
      if (c === '__new') { c = (prompt('New category name, e.g. 🎟 Experiences') || '').trim(); if (!c) return; if (!catObj(c)) { S.meta.cats.push({ name: c, type: 'exp' }); mark('meta'); } }
      shown().forEach(function (r) { if (r.kind !== 'refund') r.cat = c; }); mark('inbox'); re(); toast('Category set');
    });
    el.addEventListener('change', function (e) { var sl = e.target.closest('[data-cs]'); if (!sl) return; var r = S.inbox.filter(function (x) { return x.id === sl.dataset.cs; })[0]; if (r) { r.cat = sl.value; mark('inbox'); } });
    function ruleHint() {
      var q = IB.q.trim();
      $('#ibrule', el).innerHTML = ipt && q.length >= 3 ? '<button class="banner" id="mkrule" style="margin:0 0 10px"><b>Always tag rows containing "' + esc(q) + '" as ' + esc(ipt) + '</b><span>Applies to these rows and every future import</span></button>' : '';
      var b = $('#mkrule', el); if (b) b.addEventListener('click', function () {
        S.meta.rules.push({ match: q, tag: ipt }); mark('meta');
        S.inbox.forEach(applyRules); mark('inbox'); re(); toast('Rule saved');
      });
    }
    ruleHint();
    $('#ibf', el).addEventListener('click', function (e) { var b = e.target.closest('[data-ibf]'); if (!b) return; IB.f = b.dataset.ibf; el.querySelectorAll('#ibf .chip').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); re(); });
    $('#ibq', el).addEventListener('input', function () { IB.q = this.value; re(); });
    $('#ibs', el).addEventListener('change', function () { IB.sort = this.value; re(); });
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-inc],[data-al],[data-bulk]'); if (!b) return;
      if (b.dataset.inc) { var r = S.inbox.filter(function (x) { return x.id === b.dataset.inc; })[0]; if (r) r.include = !r.include; }
      else if (b.dataset.al) { var r2x = S.inbox.filter(function (x) { return x.id === b.dataset.al; })[0]; if (r2x && ipt) { var i = r2x.tags.indexOf(ipt); if (i > -1) r2x.tags.splice(i, 1); else r2x.tags.push(ipt); } }
      else {
        var k = b.dataset.bulk; shown().forEach(function (r) {
          if (k === 'sel') r.include = true; else if (k === 'unsel') r.include = false;
          else if (k === 'drop') { if (!r.include) r._drop = true; }
          else if (k === 'tag' && ipt && r.tags.indexOf(ipt) < 0) r.tags.push(ipt); else if (k === 'untag' && ipt) r.tags = r.tags.filter(function (t) { return t !== ipt; });
        });
      }
      if (b.dataset.bulk === 'drop') S.inbox = S.inbox.filter(function (r) { return !r._drop; });
      mark('inbox'); re();
    });
    $('#ibc', el).addEventListener('click', function () { if (!confirm('Remove all ' + S.inbox.length + ' rows from the review list?')) return; S.inbox = []; mark('inbox'); closeSheet(); render(); });
    $('#iba', el).addEventListener('click', function () {
      var sel = S.inbox.filter(function (r) { return r.include; }); if (!sel.length) { toast('Select at least one row'); return; }
      sel.forEach(function (r) {
        var t = { id: uid(), d: r.d, t: r.kind === 'refund' ? 'inc' : 'exp', amt: r.amt, cat: r.cat, sub: cleanSub(r.sub), note: r.desc.slice(0, 90), tags: r.tags.slice(), src: 'stmt' };
        rememberSub(t.cat, t.sub);
        if (IB.later !== false && t.t === 'exp') { t.pm = 'later'; t.plp = IB.plp || GRAB; }
        if (!catObj(t.cat)) S.meta.cats.push({ name: t.cat, type: t.t, kind: t.t === 'inc' ? 'reimb' : undefined });
        var m = monthOf(t.d); (S.tx[m] = S.tx[m] || []).push(t); markMonth(m);
      });
      S.inbox = S.inbox.filter(function (r) { return !r.include; }); mark('inbox');
      closeSheet(); render(); toast('Added ' + sel.length + ' transactions');
      if (S.inbox.length) setTimeout(function () { toast(S.inbox.length + ' rows left in review'); }, 2000);
    });
  });
}

// ---------- insights ----------
UI.range = 6;
var charts = [];
// Chart colours come from the app's own blue, in steps, with grey for 'Other' (the month card does the same)
var COVE_L = ['#2A55F5', '#173AA8', '#6E8CFF', '#A9BBFF', '#D0DAFF', '#D0DAFF', '#2A55F5', '#A7AEBB'];
var COVE_D = ['#6C8CFF', '#AFC1FF', '#4F6AD0', '#3A4D94', '#2B3A6E', '#2B3A6E', '#6C8CFF', '#5B6475'];
function isDark() { var t = document.documentElement.getAttribute('data-theme'); return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; }
function cssv(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
function dataMonths() {
  var ms = Object.keys(S.tx).sort(); if (!ms.length) return [];
  var end = ms[ms.length - 1], out = [];
  var n = UI.range === 0 ? 120 : UI.range;
  for (var k = n - 1; k >= 0; k--) { var m = addMonth(end, -k); if (m >= ms[0]) out.push(m); }
  return out;
}
function catColorMap() {
  var tot = bag(); allTx().forEach(function (t) { if (t.t === 'exp') tot[t.cat] = (tot[t.cat] || 0) + ea(t); });
  var order = Object.keys(tot).sort(function (a, b) { return tot[b] - tot[a]; }), pal = isDark() ? COVE_D : COVE_L, map = {};
  order.forEach(function (c, i) { map[c] = i < 5 ? pal[i] : pal[7]; });
  return { map: map, top: order.slice(0, 5) };
}
function normNote(n) { return (n || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/\b(w|with|for|to|at|and)\b.*$/, '').replace(/[0-9]+/g, '').replace(/\s+/g, ' ').trim(); }

// ---------- Insights: Trends, a tag lens, and the original Overview ----------
// ---------- 20bucks Wrapped ----------
function wrapArt() {
  // Fan the notes from a shared pivot behind the coin.
  var notes = ['#ff875a','#ffb7ec','#ceff5b','#faf1db','#ffb7ec'].map(function (fill, i) {
    return '<g transform="rotate(' + (i * 24 - 48) + ' 180 224)"><g class="wr-note" style="--turn:' + (48 - i * 24) + 'deg">' +
      '<rect x="129" y="22" width="102" height="200" rx="5" fill="' + fill + '"/>' +
      '<path fill="none" d="M150 32H210Q210 43 221 43V200H139V43Q150 43 150 32Z"/>' +
      '<circle cx="180" cy="123" r="33" fill="#292279"/><text x="180" y="77" fill="#191635" stroke="none" text-anchor="middle" font-size="37" font-weight="700">20</text></g></g>';
  }).join('');
  return '<svg class="wr-art" aria-hidden="true" viewBox="-12 0 384 268" stroke="#191635" stroke-width="3">' + notes +
    '<g transform="rotate(-12 180 190)" fill="#ffad39"><circle cx="180" cy="198" r="63"/><circle cx="180" cy="190" r="63" fill="#ffdf55"/>' +
    '<circle cx="180" cy="190" r="51" fill="none"/><path stroke-width="9" stroke-linecap="round" d="M165 170v13m29-13v13"/>' +
    '<path d="M150 197Q180 243 210 197" stroke-width="6" stroke-linecap="round" fill="none"/></g>' +
    '<path fill="#fff8df" d="M70 24Q71 52 96 54Q71 56 70 84Q68 56 44 54Q68 52 70 24ZM300 182Q303 219 336 221Q303 223 300 260Q297 223 264 221Q297 219 300 182Z"/></svg>';
}
function wrappedLink() {
  var end = today(), year = Money.wrappedYear(end);
  if (!year || !allTx().some(function (t) { return Money.wrappedExpense(t, end); })) return '';
  return '<button class="wr-link" data-wrapped>' + wrapArt() + '<span>20bucks Wrapped<small>See your ' + esc(year) + ' in spending</small></span>' + wrapArrow() + '</button>';
}
function wrapShare(box, code, stats) {
  var story = $('.wr-story', box), status = $('.wr-status', story), send = $('.wr-send', story);
  var download = $('.wr-download', story), copy = $('.wr-copy-link', story), output = $('.wr-output', story);
  var caption = WrapPoster.caption(), alive = function () { return box.open && story.contains(send); };
  var picker = $('.wr-picker', story), img = $('.wr-poster', story), selected = 0, revision = 0;
  var cards = [{ name: 'Personality' }, { name: 'Stats', facts: WrapPoster.highlights(stats) }];
  function fallback() {
    picker.parentElement.classList.remove('wr-native');
    send.hidden = true;
    download.hidden = false;
    copy.hidden = false;
  }
  copy.onclick = async function () {
    try {
      await navigator.clipboard.writeText(caption);
      status.textContent = 'Caption copied.';
    } catch (error) {
      output.hidden = false;
      output.value = caption;
      output.select();
    }
  };
  async function choose(delta) {
    selected = (selected + delta + cards.length) % cards.length;
    var card = cards[selected], request = ++revision;
    function current() { return alive() && request === revision; }
    $('b', picker).textContent = card.name;
    $('small', picker).textContent = (selected + 1) + ' / ' + cards.length;
    // Clear the previous action before rendering. A fast swipe must never send a stale file.
    send.hidden = download.hidden = copy.hidden = output.hidden = img.hidden = true;
    send.onclick = null;
    download.removeAttribute('href');
    status.textContent = card.url ? '' : 'Creating your card…';
    try {
      if (!card.pending) card.pending = WrapPoster.make(code, today(), card.facts);
      var poster = await card.pending;
      if (!current()) return;
      if (!card.url) card.url = URL.createObjectURL(poster.file);
      img.alt = poster.alt;
      img.src = card.url;
      await img.decode();
      if (!current()) return;
      img.hidden = false;
      download.href = card.url;
      download.download = poster.file.name;
      status.textContent = '';
      var data = { files: [poster.file], text: caption };
      if (!navigator.share || !navigator.canShare || !navigator.canShare(data)) { fallback(); return; }
      picker.parentElement.classList.add('wr-native');
      send.hidden = false;
      send.onclick = async function () {
        if (!current() || !Wrapped.readCard(code, today())) return;
        try { await navigator.share(data); }
        catch (error) { if (current() && error.name !== 'AbortError') fallback(); }
      };
    } catch (error) {
      if (!current()) return;
      card.pending = null;
      status.textContent = 'Image unavailable. Switch cards to retry.';
    }
  }
  picker.firstElementChild.onclick = function () { choose(-1); };
  picker.lastElementChild.onclick = function () { choose(1); };
  box.releasePoster = function () {
    revision++;
    cards.forEach(function (card) { if (card.url) URL.revokeObjectURL(card.url); });
    box.releasePoster = null;
  };
  choose(0);
  return choose;
}
function wrapFacts(s) {
  var facts = [];
  if (s.exact20) facts.push(['Right on the money', '$20.00', 'You hit exactly $20 ' + (s.exact20 === 1 ? 'once' : s.exact20 + ' times') + '. So close to the under-$20 club!']);
  if (s.repeats >= 4 && s.price !== 20) facts.push(['Your recurring guest star', money(s.price), 'You paid this price ' + s.repeats + ' times. Loyalty card, anyone?']);
  if (s.busiestCount >= 5) facts.push(['A workout for your wallet', dayLabel(s.busiest), 'You logged ' + s.busiestCount + ' purchases in a day. Water break?']);
  var weekends = s.weekdays[0] + s.weekdays[6];
  if (s.count >= 20 && weekends * 2 > s.count) facts.push(['Weekend mode', 'Sat + Sun', weekends + ' of ' + s.count + ' purchases on weekends.']);
  if (!facts.length && s.count >= 10) {
    var albums = Math.floor(s.count / 10);
    facts.push(['Your receipts, on tour', s.count + ' tracks', 'One song per purchase fills ' + albums + ' ten-track ' + (albums === 1 ? 'album.' : 'albums.')]);
  }
  return facts.slice(0, 2);
}
function wrapMusic(box) {
  var audio = new Audio(), button = $('.wr-sound', box), enabled = true;
  try { enabled = LS.getItem('ledger-wrapped-music') !== 'off'; } catch (e) {}
  audio.loop = true;
  function retry(event) {
    if (event.target.closest('.wr-head') || event.key === 'Escape') return;
    if (enabled && audio.paused && !audio.error) update();
  }
  box.addEventListener('click', retry);
  box.addEventListener('touchend', retry);
  box.addEventListener('keydown', retry);
  function update(event) {
    button.setAttribute('aria-pressed', String(enabled));
    button.setAttribute('aria-label', enabled ? 'Mute music' : 'Play music');
    button.title = button.getAttribute('aria-label');
    if (!enabled || (event && event.type === 'pagehide') || document.hidden || !box.open) { audio.pause(); return; }
    if (!audio.src) audio.src = 'js/wrapped.mp3';
    audio.play().catch(function (error) {
      if (error.name === 'AbortError' || error.name === 'NotAllowedError' || !box.open || !enabled) return;
      enabled = false;
      update();
      $('.wr-audio-status', box).textContent = 'Music unavailable';
    });
  }
  button.onclick = function () {
    $('.wr-audio-status', box).textContent = '';
    enabled = !enabled;
    try { LS.setItem('ledger-wrapped-music', enabled ? 'on' : 'off'); } catch (e) {}
    update();
  };
  document.addEventListener('visibilitychange', update);
  window.addEventListener('pagehide', update);
  box.addEventListener('close', function () {
    document.removeEventListener('visibilitychange', update);
    window.removeEventListener('pagehide', update);
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  });
  update();
}
function wrapBurst() {
  var strips = '';
  for (var i = 0; i < 24; i++) {
    strips += '<i style="--angle:' + i * 15 + 'deg;--reach:' + (110 + (i * 37) % 130) + 'px"></i>';
  }
  return '<div class="wr-burst" aria-hidden="true">' + strips + '</div>';
}
function wrapArrow() {
  return '<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>';
}
function wrapBars(values, labels) {
  var peak = Math.max.apply(null, values);
  return '<div class="wr-bars" aria-hidden="true">' + values.map(function (v, i) {
    return '<div><i style="height:' + (v / peak * 88) + '%" class="' + (v === peak ? 'peak' : '') + '"></i>' + labels[i] + '</div>';
  }).join('') + '</div>';
}
function wrapSlides(s, year, end, profile) {
  var count = function (n, word) { return n.toLocaleString('en-SG') + ' ' + word + (n === 1 ? '' : 's'); };
  var pct = function (n) { return n > 0 && n < 1 ? '<1%' : n > 99 && n < 100 ? '>99%' : Math.round(n) + '%'; };
  var slides = [];
  function add(theme, label, title, copy, art) {
    slides.push({ theme: theme, html: art + '<div class="wr-copy"><b>' + esc(label) + '</b><h2>' + esc(title) + '</h2><p>' + esc(copy) + '</p></div>' });
  }
  var through = year === end.slice(0, 4) ? ' through ' + dayLabel(end) : '';
  add('blue', year + through, '20bucks Wrapped', 'You logged ' + count(s.count, 'expense') + ' across ' + count(s.days, 'day') + '.', wrapArt());
  var ticket = '<div class="wr-ticket" aria-hidden="true"><strong>20bucks</strong><span>' + year + '</span><div></div></div>';
  add('pink', 'Your share, before paybacks', money(s.total), money(s.total / s.days) + ' per spending day.', ticket);
  var top = s.categories[0];
  var ranking = '<ol class="wr-rank">' + s.categories.slice(0, 3).map(function (c, i) {
    return '<li><span>' + (i + 1) + '. ' + esc(plain(c.name) || c.name) + '</span><strong>' + money(c.amount) + '</strong></li>';
  }).join('') + '</ol>';
  add('lime', s.categories[1] && s.categories[1].amount === top.amount ? 'Tied for first' : 'Your top category',
    plain(top.name) || top.name, pct(top.amount / s.total * 100) + ' of your spending.', ranking);
  function peakSlide(values, labels, theme, label, copy) {
    var max = Math.max.apply(null, values), winners = labels.filter(function (_, i) { return values[i] === max; });
    add(theme, label, winners.length === 1 ? winners[0] : winners.length + '-way tie',
      winners.length === 1 ? copy(max) : new Intl.ListFormat('en').format(winners) + ' tied at ' + (values.length === 7 ? count(max, 'purchase') : money(max)) + ' each.',
      wrapBars(values, labels.map(function (v) { return v[0]; })));
  }
  if (s.days > 1) peakSlide(s.weekdays, ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'],
    'orange', 'Most purchases', function (n) { return count(n, 'purchase'); });
  if (s.months.filter(Boolean).length > 1) peakSlide(s.months, MONTHS_FULL, 'blue', 'Highest spending',
    function (n) { return money(n); });
  var smallCopy = s.under20 ? s.under20.toLocaleString('en-SG') + ' of ' + count(s.count, 'purchase') + '.' : 'Every purchase cost you at least $20.';
  if (s.under20 > 1) smallCopy += ' ' + money(profile.smallTotal) + ' in total.';
  add('pink', 'Purchases under $20', pct(s.under20 / s.count * 100), smallCopy + ' Split bills count only your share.', wrapArt());
  wrapFacts(s).forEach(function (fact, i) {
    add(i ? 'orange' : 'lime', fact[0], fact[1], fact[2], '<div class="wr-stamp" aria-hidden="true">' + (i ? '!!' : '?!') + '</div>');
  });
  profile.traits.forEach(function (trait, i) {
    slides.push({ theme: i ? 'pink' : 'lime', reveal: true,
      html: Wrapped.avatar(trait.id) + '<div class="wr-copy wr-reveal"><b>' +
        (i ? 'Your runner-up' : 'Your money personality') + '</b><h2>' + Wrapped.names[trait.id] +
        '</h2><p>' + esc(trait.reason) + '</p></div>' });
  });
  slides.push({ theme: 'blue', reveal: true,
    html: '<div class="wr-awards"><h2>' + (profile.badges.length === 1 ? 'Your achievement' : 'Your achievements') + '</h2><ul>' +
      profile.badges.map(function (badge) {
        return '<li><svg aria-hidden="true" viewBox="0 0 60 68" stroke="#191635" stroke-width="3" stroke-linejoin="round">' +
          '<path d="M16 33L6 65L22 58L30 65L38 58L54 65L44 33" fill="#ff895f"/><circle cx="30" cy="27" r="24" fill="#ffdf55"/>' +
          '<path d="M30 10L35 21L47 23L38 31L40 43L30 37L20 43L22 31L13 23L25 21Z" fill="#fff9ea"/></svg>' +
          '<div><b>' + Wrapped.awards[badge.id] + '</b><p>' + esc(badge.reason) + '</p></div></li>';
      }).join('') + '</ul></div>' });
  slides.push({ theme: 'blue', html: '<div class="wr-sharing"><div class="wr-picker" role="group" aria-label="Choose a card">' +
    '<button aria-label="Previous card">' + wrapArrow() + '</button><span><b></b><small></small></span>' +
    '<button aria-label="Next card">' + wrapArrow() + '</button></div>' +
    '<div class="wr-preview"><img hidden class="wr-poster" alt=""></div>' +
    '<div class="wr-status" role="status">Creating your card…</div>' +
    '<button hidden class="wr-send">Share my card</button><a hidden class="wr-download">Save image</a>' +
    '<button hidden class="wr-copy-link">Copy caption &amp; invite link</button>' +
    '<input hidden readonly aria-label="Caption and invite link" class="wr-output"></div>' });
  return slides;
}
function openWrapped(animated) {
  var end = today(), year = Money.wrappedYear(end);
  if (!year || isLocked() || $('dialog.wr[open]')) return;
  var rows = allTx(), stats = Money.wrapped(rows, end);
  if (!stats) { toast('Log a purchase this year to see your Wrapped.'); return; }
  var profile = Wrapped.profile(rows, S.meta.cats, end, stats);
  var code = Wrapped.encode(profile, year, DEMO);
  var box = document.createElement('dialog'), slides, index, start, chooseCard;
  box.className = 'wr';
  box.setAttribute('aria-label', '20bucks Wrapped');
  box.innerHTML = '<div class="wr-progress" aria-hidden="true"></div><div class="wr-head"><strong>20bucks</strong>' +
    '<span class="wr-audio-status" role="status"></span><button class="wr-sound"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3Z"/><path class="wr-off" d="m16 9 6 6m0-6-6 6"/><path class="wr-on" d="M16 8q4 4 0 8m3-11q7 7 0 14"/></svg></button>' +
    '<button aria-label="Close Wrapped" autofocus><svg width="24" height="24" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 5l14 14M5 19L19 5"/></svg></button></div>' +
    '<div class="wr-story" aria-live="polite" aria-atomic="true"></div><div class="wr-controls"><button aria-label="Previous slide">' + wrapArrow() + '</button><button></button></div>';
  var story = $('.wr-story', box), back = $('.wr-controls button', box), next = back.nextElementSibling;
  function show(i, motion) {
    if (Money.wrappedYear(today()) !== year) { box.close(); return; }
    if (box.releasePoster) box.releasePoster();
    box.classList.toggle('wr-final', i === slides.length - 1);
    if (story.contains(document.activeElement)) next.focus();
    index = i;
    box.dataset.theme = slides[i].theme;
    box.classList.toggle('wr-motion', !!motion);
    $('.wr-progress', box).innerHTML = slides.map(function (_, j) { return '<i class="' + (j <= i ? 'seen' : '') + '"></i>'; }).join('');
    story.innerHTML = '<span class="sr">Slide ' + (i + 1) + ' of ' + slides.length + '</span>' + slides[i].html;
    chooseCard = i === slides.length - 1 ? wrapShare(box, code, stats) : null;
    back.innerHTML = wrapArrow() + (chooseCard ? 'Back' : '');
    if (motion && (i === 0 || slides[i].reveal || i === slides.length - 1)) story.insertAdjacentHTML('afterbegin', wrapBurst());
    if (!i && document.activeElement === back) next.focus();
    back.disabled = !i;
    next.innerHTML = chooseCard ? 'Replay' : (i ? 'Next' : 'Let’s go') + wrapArrow();
    box.scrollTop = 0;
  }
  $('.wr-head button:last-child', box).onclick = function () { box.close(); };
  box.onclose = function () { if (box.releasePoster) box.releasePoster(); box.remove(); };
  back.onclick = function (e) { show(index - 1, e.detail); };
  next.onclick = function (e) { show((index + 1) % slides.length, e.detail); };
  box.onkeydown = function (e) {
    e.stopPropagation();
    if (e.target.tagName === 'INPUT') return;
    if (chooseCard && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      chooseCard(e.key === 'ArrowLeft' ? -1 : 1);
      return;
    }
    if (e.key === 'ArrowRight' && index < slides.length - 1) show(index + 1, false);
    if (e.key === 'ArrowLeft' && index) show(index - 1, false);
  };
  story.ontouchstart = function (e) { start = e.touches.length === 1 && e.touches[0]; };
  story.ontouchend = function (e) {
    if (!start) return;
    var dx = start.clientX - e.changedTouches[0].clientX;
    if (Math.abs(dx) > Math.max(50, Math.abs(start.clientY - e.changedTouches[0].clientY))) {
      var dest = index + Math.sign(dx);
      if (chooseCard) chooseCard(Math.sign(dx));
      else if (slides[dest]) show(dest, true);
    }
    start = null;
  };
  document.body.appendChild(box);
  slides = wrapSlides(stats, year, end, profile);
  show(0, animated);
  box.showModal();
  wrapMusic(box);
}

function insTabs() {
  var tag = lensTag(), v = UI.insView || 'trends';
  return '<div class="ins-tabs" role="tablist" aria-label="Insights views">' + [['trends', 'Trends'], ['lens', tag ? (isPersonTag(tag) ? 'With ' + tag : tag) : 'Tags'], ['overview', 'Overview']].map(function (x) {
    return '<button role="tab" id="it-' + x[0] + '" data-insv="' + x[0] + '" aria-selected="' + (v === x[0]) + '" tabindex="' + (v === x[0] ? 0 : -1) + '">' + esc(x[1]) + '</button>';
  }).join('') + '</div>';
}
function renderInsights() {
  var h = '<header class="top"><h1>Insights</h1>' + hdRight() + '</header>' + wrappedLink() + insTabs();
  var v = UI.insView || 'trends';
  if (!allTx().length) return h + '<div class="empty"><p>Log or import some transactions to see insights.</p><div class="actions wrap-btns"><button class="btn sm" data-act="add-tx">Add your first spend</button><button class="btn sm ghost" data-act="stmt">Import a statement</button></div></div>';
  if (v === 'overview') return h + '<div role="tabpanel" class="ins-view ins-ov" aria-labelledby="it-overview">' + renderOverview() + '</div>';
  if (v === 'lens') return h + '<div role="tabpanel" class="ins-view ins-lens" aria-labelledby="it-lens">' + renderLens() + '</div>';
  return h + '<div role="tabpanel" class="ins-view ins-trends" aria-labelledby="it-trends">' + renderTrends() + '</div>';
}
function drawInsights() {
  charts.forEach(function (c) { c.destroy(); }); charts = [];
  var v = UI.insView || 'trends';
  ensureChart(function () {
    if (!window.Chart) { document.querySelectorAll('.cw, .tr-chart').forEach(function (w) { w.innerHTML = '<p class="note">Charts need a connection to load.</p>'; }); return; }
    Chart.defaults.font.family = '"Geist", system-ui, sans-serif'; Chart.defaults.font.size = 11; Chart.defaults.color = cssv('--muted');
    if (v === 'overview') drawOverview(); else if (v === 'lens') drawLens(); else drawTrendChart();
  });
}
var REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
var MONTHS_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// the months to chart: up to 12, ending this month
function trendMonths() {
  var end = monthOf(today()), first = null;
  allTx().forEach(function (t) { var m = monthOf(t.d); if (!first || m < first) first = m; });
  var out = [], m = end;
  for (var i = 0; i < 12; i++) { out.unshift(m); if (m <= (first || end)) break; m = addMonth(m, -1); }
  return out;
}
function monthProgress(m) {
  if (m !== monthOf(today())) return 1;
  var dim = new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
  return Math.max(1, +today().slice(8, 10)) / dim;
}
function trendKind() { return UI.trKind === 'inc' ? 'inc' : 'exp'; }
function inTrend(t) { return Money.inTrend(t, trendKind(), S.meta.cats); }
function trendAmt(t) { return Money.trendAmt(t); }
function trendData() { return Money.trendData(allTx(), trendMonths(), trendKind(), S.meta.cats, +today().slice(8, 10)); }
function firstActive(m) { for (var i = 0; i < m.length; i++) if (m[i] > 0.5) return i; return 0; }
// averages, the recent trend and the pace of the unfinished month, as numbers and as a sentence
function describeSeries(ms, m, e) {
  var P = ms.length - 1, prog = monthProgress(ms[P]), start = firstActive(m);
  var full = m.slice(start, prog < 1 ? P : P + 1), avg = full.length ? sum(full, function (v) { return v; }) / full.length : m[P] / prog;
  var end = prog < 1 ? P : P + 1;
  var last3 = m.slice(Math.max(start, end - 3), end), prev3 = m.slice(Math.max(start, end - 6), Math.max(start, end - 3));
  var l = last3.length ? sum(last3, function (v) { return v; }) / last3.length : 0, pv = prev3.length ? sum(prev3, function (v) { return v; }) / prev3.length : 0;
  var txt = '';
  if (prev3.length && pv > 1) {
    var ch = (l - pv) / pv * 100;
    txt = 'The last ' + last3.length + ' months averaged <b>' + money(l, 0) + '</b> a month, ' + (Math.abs(ch) < 5 ? 'about the same as' : '<span class="' + ((ch > 0) === (trendKind() === 'exp') ? 'neg' : 'pos') + '">' + Math.round(Math.abs(ch)) + '% ' + (ch > 0 ? 'more' : 'less') + '</span> than') + ' the ' + prev3.length + ' before.';
  } else txt = 'Only a little history so far, so the trend is still forming.';
  if (prog < 1) {
    var mName = MONTHS_FULL[+ms[P].slice(5) - 1];
    // income arrives in lumps and the first week says little, so only project spending, and only after day 7
    if (trendKind() === 'inc' || prog < 0.23) txt += ' ' + mName + ' so far: <b>' + money(m[P], 0) + '</b>.';
    else { var pace = Money.seriesPace(m, e, P, start, prog); txt += ' ' + mName + ' is on pace for <b>' + money(pace, 0) + '</b>' + (avg > 1 ? (pace > avg * 1.1 ? ', above your usual.' : pace < avg * 0.9 ? ', below your usual.' : ', close to your usual.') : '.'); }
  }
  if (full.length > 1) { var best = Math.max.apply(null, full), bi = start + full.indexOf(best); if (best > 1) txt += ' Biggest month: ' + MONTHS_FULL[+ms[bi].slice(5) - 1] + ' at ' + money(best, 0) + '.'; }
  return { avg: avg, text: txt, start: start, partial: prog < 1 ? P : -1 };
}
function sparkSvg(m) {
  var start = firstActive(m), pts = m.slice(start), max = Math.max.apply(null, pts.concat([1])), w = 84, h = 28, n = Math.max(pts.length - 1, 1);
  var xy = pts.map(function (v, i) { return [(i / n) * w, h - 3 - (v / max) * (h - 6)]; });
  var d = xy.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' '), last = xy[xy.length - 1];
  return '<svg viewBox="0 0 84 28" class="spark" aria-hidden="true"><path d="' + d + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="' + last[0] + '" cy="' + last[1] + '" r="2.6" fill="currentColor"/></svg>';
}
function histDate(t) { return '<span class="tr-hd">' + dayLabel(t.d) + '</span>'; }
function renderTrends() {
  var T = trendData(), K = trendKind(); UI.trend = T;
  var sw = '<div class="seg tr-kind" role="group" aria-label="Show spending or income">' + [['exp', 'Spending'], ['inc', 'Income']].map(function (x) {
    return '<button data-trkind="' + x[0] + '" aria-pressed="' + (K === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>';
  if (!T.cats.length) return sw + '<div class="empty">No ' + (K === 'inc' ? 'income' : 'spending') + ' logged yet.</div>';
  var ci = Math.min(UI.trCat || 0, T.cats.length - 1); UI.trCat = ci;
  var c = T.cats[ci], si = UI.trSub != null && c.subs[UI.trSub] ? UI.trSub : null;
  var ser = si == null ? { name: plain(c.name), m: c.m, e: c.e } : { name: c.subs[si].name, m: c.subs[si].m, e: c.subs[si].e };
  var d = describeSeries(T.months, ser.m, ser.e); UI.trDesc = d; UI.trSer = ser;
  var h = sw + '<div class="tr-rail" role="group" aria-label="Categories">' + T.cats.map(function (x, i) {
    return '<button class="chip tr-chip" data-trcat="' + i + '" aria-pressed="' + (i === ci) + '"><span aria-hidden="true">' + esc(avatar(x.name)) + '</span>' + esc(plain(x.name)) + ' <small>' + money(x.total, 0) + '</small></button>';
  }).join('') + '</div>';
  h += '<section class="panel tr-main">' + (si == null ? '' : '<button class="tr-crumb" data-trsub="-1" aria-label="Back to all of ' + esc(plain(c.name)) + '">' + esc(plain(c.name)) + ' \u203a ' + esc(ser.name) + ' <span aria-hidden="true">\u2715</span></button>') +
    '<h2 class="tr-title"><span aria-hidden="true">' + esc(avatar(c.name)) + ' </span>' + esc(ser.name) + '</h2>' +
    '<p class="tr-big"><span class="sr">' + money(d.avg, 0) + ' a month on average</span><span aria-hidden="true" data-countto="' + Math.round(d.avg) + '">' + money(d.avg, 0) + '</span><small aria-hidden="true">a month on average</small></p>' +
    '<p class="tr-insight">' + d.text + '</p>' +
    '<div class="tr-chart"><canvas id="trch" role="img" aria-label="' + esc(ser.name + ' by month: ' + T.months.map(function (m, i) { return monthLabel(m, true) + ' ' + money(ser.m[i], 0); }).join(', ')) + '"></canvas></div>' +
    '<div class="tr-legend' + (K === 'inc' ? ' inc' : '') + '"><span><b></b>Each month</span>' + (d.partial > -1 ? '<span><b class="partial"></b>This month so far</span>' : '') + '<span><i></i>Average</span></div>' +
    '<button class="linkbtn" data-trtable aria-expanded="' + !!UI.trTable + '">' + (UI.trTable ? 'Hide table' : 'Show as a table') + '</button>' +
    (UI.trTable ? '<table class="tr-table"><caption class="sr">' + esc(ser.name) + ' by month</caption><thead><tr><th>Month</th><th class="r">Spent</th><th class="r">vs average</th></tr></thead><tbody>' +
      T.months.map(function (m, i) { var dv = ser.m[i] - d.avg; return '<tr><td>' + monthLabel(m, true) + (i === d.partial ? ' (so far)' : '') + '</td><td class="r">' + money(ser.m[i]) + '</td><td class="r">' + (i < d.start ? '' : signed(dv, 0)) + '</td></tr>'; }).join('') + '</tbody></table>' : '') +
    '</section>';
  if (si == null) {
    h += '<section class="panel tr-subs"><h2 class="tr-h">' + (K === 'inc' ? 'What makes up ' + esc(plain(c.name).toLowerCase()) : 'Where ' + esc(plain(c.name).toLowerCase()) + ' money goes') + '</h2>';
    if (c.subs.length < 2 && (!c.subs[0] || c.subs[0].name === 'No subcategory')) h += '<p class="note">No subcategories here yet. Add one when you log a purchase and it appears here with its own trend.</p>';
    else h += '<div class="tr-list">' + c.subs.map(function (x, i) {
      var t = sum(x.m, function (v) { return v; }), pc = Math.round(t / c.total * 100), cur = x.m[x.m.length - 1];
      return '<button class="tr-item" data-trsub="' + i + '" aria-label="' + esc(x.name) + ', ' + money(t, 0) + ', ' + pc + ' percent. Open its trend"><span class="tr-t"><b>' + esc(x.name) + '</b><span>' + pc + '% of ' + esc(plain(c.name).toLowerCase()) + '</span></span>' + sparkSvg(x.m) +
        '<span class="tr-v">' + money(t, 0) + '<span>' + money(cur, 0) + ' this month</span></span></button>';
    }).join('') + '</div>';
    h += '</section>';
  }
  var top = si == null ? c.top : c.subs[si].top;
  h += '<section class="panel tr-often-p"><h2 class="tr-h">' + (si == null ? 'Most often' : 'Most often in ' + esc(ser.name)) + '</h2>' +
    (top.length ? '<div class="tr-often">' + top.map(function (o) { return '<div><p>' + esc(o.note) + ' <span>' + o.n + (o.n === 1 ? ' time' : ' times') + '</span></p><b>' + money(o.amt, 0) + '</b></div>'; }).join('') + '</div>' : '<p class="note">No notes on these entries yet.</p>') + '</section>';
  // every entry behind the chart: newest first, by month; a tapped bar narrows it to that month
  var inWin = {}; T.months.forEach(function (m) { inWin[m] = 1; });
  var rows = allTx().filter(function (t) {
    return inTrend(t) && t.cat === c.name && inWin[monthOf(t.d)] && (si == null || (cleanSub(t.sub) || 'No subcategory') === ser.name) && (!UI.trMonth || monthOf(t.d) === UI.trMonth);
  }).sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
  var limit = UI.trMonth ? rows.length : (UI.trHistN || 30), shown = rows.slice(0, limit), byM = {}, order = [];
  rows.forEach(function (t) { var m = monthOf(t.d); if (!byM[m]) { byM[m] = { n: 0, amt: 0 }; order.push(m); } byM[m].n++; byM[m].amt += trendAmt(t); });
  h += '<section class="panel tr-hist"><div class="tr-hist-h"><h2 class="tr-h">History</h2>' +
    (UI.trMonth ? '<button class="chip sm on" data-trmonth="" aria-label="Show all months">' + esc(monthLabel(UI.trMonth)) + ' <span aria-hidden="true">\u2715</span></button>' : '<span class="note" style="margin:0">Tap a bar to see one month</span>') + '</div>';
  if (!rows.length) h += '<p class="note">Nothing here yet.</p>';
  else {
    var lastM = '';
    h += '<div class="tr-hist-list">' + shown.map(function (t) {
      var m = monthOf(t.d), head = '';
      if (m !== lastM) { lastM = m; head = '<div class="tr-month"><span>' + esc(monthLabel(m)) + '</span><span>' + byM[m].n + (byM[m].n === 1 ? ' entry, ' : ' entries, ') + money(byM[m].amt) + '</span></div>'; }
      return head + txRow(t).replace('<button class="row"', '<button class="row tr-hrow"').replace('<div class="l">', '<div class="l">' + histDate(t));
    }).join('') + '</div>';
    if (rows.length > shown.length) h += '<button class="linkbtn" data-trmore>Show ' + Math.min(30, rows.length - shown.length) + ' more of ' + (rows.length - shown.length) + '</button>';
  }
  h += '</section>';
  return h;
}
function hatch(color) {
  var cv = document.createElement('canvas'); cv.width = cv.height = 8; var x = cv.getContext && cv.getContext('2d');
  if (!x) return color + '66'; // no canvas: a lighter solid still reads as "not finished"
  x.strokeStyle = color; x.lineWidth = 2; x.beginPath(); x.moveTo(0, 8); x.lineTo(8, 0); x.stroke();
  return x.createPattern(cv, 'repeat');
}
function tipStyle() { return { backgroundColor: cssv('--ink'), titleColor: cssv('--surface'), bodyColor: cssv('--surface'), padding: 10, cornerRadius: 10, displayColors: false, titleFont: { weight: '600' } }; }
function kfmt(v) { return '$' + (Math.abs(v) >= 1000 ? (Math.round(v / 100) / 10) + 'k' : Math.round(v)); }
function drawTrendChart() {
  countUps();
  var el = document.getElementById('trch'); if (!el || !UI.trend) return;
  var T = UI.trend, ser = UI.trSer, d = UI.trDesc, inc = trendKind() === 'inc', acc = cssv(inc ? '--gain' : '--accent'), mut = cssv('--muted');
  // start at the first month with spending (showing at least three months)
  var off = Math.max(0, Math.min(d.start, T.months.length - 3));
  var months = T.months.slice(off), vals = ser.m.slice(off), part = d.partial > -1 ? d.partial - off : -1, st = d.start - off;
  var tip = tipStyle();
  tip.callbacks = { title: function (it) { var i = it[0].dataIndex + off; return MONTHS_FULL[+T.months[i].slice(5) - 1] + ' ' + T.months[i].slice(0, 4) + (i === d.partial ? ' (so far)' : ''); },
    label: function (it) { return it.datasetIndex === 0 ? (inc ? 'Earned ' : 'Spent ') + money(it.parsed.y) : 'Average ' + money(it.parsed.y, 0); } };
  charts.push(new Chart(el, {
    data: { labels: months.map(function (m) { return monthLabel(m, true).slice(0, 3); }), datasets: [
      { type: 'bar', data: vals, backgroundColor: vals.map(function (v, i) { return i === part ? hatch(acc) : acc; }), borderColor: acc, borderWidth: vals.map(function (v, i) { return i === part ? 1.5 : 0; }), borderRadius: 6, maxBarThickness: 30, order: 2 },
      { type: 'line', data: vals.map(function (v, i) { return i < st ? null : Math.round(d.avg * 100) / 100; }), borderColor: mut, borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0, pointHoverRadius: 0, order: 1 }
    ] },
    options: { responsive: true, maintainAspectRatio: false, animation: (REDUCED || !render.arrive) ? false : { duration: 600, easing: 'easeOutQuart' }, transitions: { resize: { animation: { duration: 0 } } },
      interaction: { mode: 'index', intersect: false, axis: 'x' }, plugins: { legend: { display: false }, tooltip: tip },
      onClick: function (evt, els, chart) {
        var hit = chart.getElementsAtEventForMode(evt, 'index', { intersect: false }, false); if (!hit.length) return;
        var mo = months[hit[0].index]; UI.trMonth = UI.trMonth === mo ? '' : mo;
        // redraw after the chart has finished handling this tap (redrawing destroys the chart)
        setTimeout(function () { render(); var hl = document.querySelector('.tr-hist'); if (hl) hl.scrollIntoView({ block: 'start', behavior: REDUCED ? 'auto' : 'smooth' }); }, 0);
      },
      onHover: function (evt, els, chart) { chart.canvas.style.cursor = 'pointer'; },
      scales: { x: { grid: { display: false }, border: { display: false }, ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 10 } }, y: { grid: { color: cssv('--line') }, border: { display: false }, ticks: { maxTicksLimit: 4, callback: kfmt } } } }
  }));
}
// ----- a lens on one tag (the person tag by default) -----
function lensTag() {
  var tags = S.meta.tags || [], used = {};
  allTx().forEach(function (t) { (t.tags || []).forEach(function (g) { used[g] = (used[g] || 0) + 1; }); });
  var usable = tags.filter(function (g) { return used[g]; });
  if (UI.lensTag && usable.indexOf(UI.lensTag) > -1) return UI.lensTag;
  var pt = personTag(); return (pt && usable.indexOf(pt) > -1) ? pt : usable[0] || null;
}
function lensData(tag) { return Money.lensData(allTx(), trendMonths(), tag, S.meta.cats, S.ledger, S.debts); }
function renderLens() {
  var tag = lensTag();
  if (!tag) return '<div class="empty">Tag entries (for example with the person you were with) and this view shows what you spend together, when and on what.</div>';
  var L = lensData(tag); UI.lens = L; var P = isPersonTag(tag);
  var dOut = P ? ' days out' : ' days', aDay = P ? ' a day out' : ' a day';
  var tags = (S.meta.tags || []).filter(function (g) { return allTx().some(function (t) { return (t.tags || []).indexOf(g) > -1; }); });
  var h = tags.length > 1 ? '<div class="tr-rail" role="group" aria-label="Tags">' + tags.map(function (g) { return '<button class="chip tr-chip" data-lens="' + esc(g) + '" aria-pressed="' + (g === tag) + '">' + esc(g) + '</button>'; }).join('') + '</div>' : '';
  if (!L.items.length) return h + '<div class="empty">Nothing tagged ' + esc(tag) + ' in the last 12 months.</div>';
  var start = firstActive(L.m), shareBase = sum(L.all.slice(start), function (v) { return v; }), share = shareBase ? L.total / shareBase * 100 : 0;
  var perDay = L.total / Math.max(1, L.nDays), fd = new Date(L.first + 'T00:00:00');
  h += '<div class="ln-stats"><div class="ln-hero"><p>' + (P ? 'Spent together since ' : 'Spent on ' + esc(tag) + ' since ') + fd.getDate() + ' ' + MONTHS_FULL[fd.getMonth()].slice(0, 3) + '</p><b><span class="sr">' + money(L.total, 0) + '</span><span aria-hidden="true" data-countto="' + Math.round(L.total) + '">' + money(L.total, 0) + '</span></b><p>' + Math.round(share) + '% of everything you spent since then</p></div>' +
    '<div class="ln-stat"><b><span class="sr">' + L.nDays + '</span><span aria-hidden="true" data-countto="' + L.nDays + '" data-plain="1">' + L.nDays + '</span></b><p>' + (P ? 'days out together' : 'days with ' + esc(tag) + ' spending') + '</p></div>' +
    '<div class="ln-stat"><b><span class="sr">' + money(perDay, 0) + '</span><span aria-hidden="true" data-countto="' + Math.round(perDay) + '">' + money(perDay, 0) + '</span></b><p>' + (P ? 'on a typical day out' : 'on a typical day') + '</p></div></div>';
  // month by month
  var Pm = L.months.length - 1, prog = monthProgress(L.months[Pm]), bi = start;
  for (var k = start; k < (prog < 1 ? Pm : Pm + 1); k++) if (L.m[k] > L.m[bi]) bi = k;
  var nd = function (i) { return Object.keys(L.days[i]).length; };
  var mtxt = MONTHS_FULL[+L.months[bi].slice(5) - 1] + ' was the biggest: <b>' + money(L.m[bi], 0) + '</b> over ' + nd(bi) + dOut + '.';
  if (prog < 1 && bi !== Pm && nd(Pm)) mtxt += ' ' + MONTHS_FULL[+L.months[Pm].slice(5) - 1] + ' so far: <b>' + money(L.m[Pm], 0) + '</b> over ' + nd(Pm) + ' days, about <b>' + money(L.m[Pm] / nd(Pm), 0) + '</b>' + aDay + ' against <b>' + money(L.m[bi] / Math.max(1, nd(bi)), 0) + '</b> in ' + MONTHS_FULL[+L.months[bi].slice(5) - 1] + '.';
  h += '<section class="panel ln-month"><h2 class="tr-h">Month by month</h2><p class="tr-insight">' + mtxt + '</p><div class="tr-chart" style="height:180px"><canvas id="lnch" role="img" aria-label="' + esc(L.months.slice(start).map(function (m, i) { return monthLabel(m, true) + ' ' + money(L.m[start + i], 0) + ' over ' + nd(start + i) + ' days'; }).join(', ')) + '"></canvas></div></section>';
  var max = L.catList[0].amt;
  h += '<section class="panel ln-cats"><h2 class="tr-h">What it goes on</h2><div class="ln-bars">' + L.catList.map(function (c, i) {
    return '<div class="ln-bar"><div><b><span aria-hidden="true">' + esc(avatar(c.name)) + ' </span>' + esc(plain(c.name)) + '</b><span>' + money(c.amt, 0) + ' <small>(' + Math.round(c.amt / L.total * 100) + '%)</small></span></div><i style="--w:' + (c.amt / max * 100) + '%;--k:' + i + '" aria-hidden="true"></i></div>';
  }).join('') + '</div></section>';
  var names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], FULLD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  var wmax = Math.max.apply(null, L.wd.map(function (w) { return w.amt; }).concat([1])), topD = 0;
  L.wd.forEach(function (w, i) { if (w.amt > L.wd[topD].amt) topD = i; });
  var wk = (L.wd[4].amt + L.wd[5].amt + L.wd[6].amt) / L.total * 100, nTop = Object.keys(L.wd[topD].days).length;
  h += '<section class="panel ln-days"><h2 class="tr-h">Which days</h2><p class="tr-insight">Fridays to Sundays make up <b>' + Math.round(wk) + '%</b>. ' + FULLD[topD] + ' is the biggest day: ' + money(L.wd[topD].amt, 0) + ' over ' + nTop + ' ' + FULLD[topD] + (nTop === 1 ? '' : 's') + '.</p>' +
    '<div class="ln-week" role="list" aria-label="Spending together by day of the week">' + L.wd.map(function (w, i) {
      var n = Object.keys(w.days).length;
      return '<div class="ln-day" role="listitem" aria-label="' + FULLD[i] + ': ' + money(w.amt, 0) + ' over ' + n + ' days"><small>' + (w.amt ? '$' + Math.round(w.amt) : '') + '</small><i style="--h:' + (w.amt / wmax * 100) + '%;--o:' + (0.35 + 0.65 * w.amt / wmax) + ';--k:' + i + '"></i><span>' + names[i] + '</span></div>';
    }).join('') + '</div></section>';
  h += '<section class="panel ln-mom"><h2 class="tr-h">Biggest moments</h2><div class="ln-moments">' + L.top.map(function (t) {
    return '<button class="ln-m" data-edit-tx="' + esc(t.id) + '"><span class="av" aria-hidden="true">' + esc(avatar(t.cat)) + '</span><span class="l"><b>' + esc(t.note || plain(t.cat)) + '</b><span>' + dayLabel(t.d) + (t.split ? ', your share of ' + money(t.amt) : '') + '</span></span><span class="r">' + money(ea(t)) + '</span></button>';
  }).join('') + '</div></section>';
  if (P) h += '<section class="panel ln-between"><h2 class="tr-h">Money between you</h2><div class="kv" style="margin:0">' +
    '<span>Covered for ' + esc(tag) + ' in split bills</span><span>' + money(L.covered) + '</span>' +
    '<span>Paid back to you</span><span>' + money(L.paybacks) + '</span>' +
    (L.invested ? '<span>' + esc(tag) + '\u2019s money you are investing</span><span>' + money(L.invested) + '</span>' : '') +
    (Math.abs(L.balance) > 0.005 ? '<span>' + (L.balance > 0 ? esc(tag) + ' owes you' : 'You owe ' + esc(tag)) + '</span><span>' + money(Math.abs(L.balance)) + '</span>' : '') + '</div></section>';
  return h;
}
function drawLens() {
  countUps();
  var el = document.getElementById('lnch'), L = UI.lens; if (!el || !L) return;
  var start = firstActive(L.m), P = L.months.length - 1, prog = monthProgress(L.months[P]), acc = cssv('--accent');
  var labels = L.months.slice(start).map(function (m) { return monthLabel(m, true).slice(0, 3); }), vals = L.m.slice(start), days = L.days.slice(start).map(function (o) { return Object.keys(o).length; });
  var tip = tipStyle();
  tip.callbacks = { title: function (it) { var i = start + it[0].dataIndex; return MONTHS_FULL[+L.months[i].slice(5) - 1] + ' ' + L.months[i].slice(0, 4) + (i === P && prog < 1 ? ' (so far)' : ''); },
    label: function (it) { return money(it.parsed.y) + ' together'; },
    afterLabel: function (it) { var d = days[it.dataIndex]; return d + (d === 1 ? ' day out' : ' days out') + (d ? ', ' + money(it.parsed.y / d, 0) + ' a day' : ''); } };
  charts.push(new Chart(el, {
    type: 'bar', data: { labels: labels, datasets: [{ data: vals, backgroundColor: vals.map(function (v, i) { return start + i === P && prog < 1 ? hatch(acc) : acc; }), borderColor: acc, borderWidth: vals.map(function (v, i) { return start + i === P && prog < 1 ? 1.5 : 0; }), borderRadius: 8, maxBarThickness: 56 }] },
    options: { responsive: true, maintainAspectRatio: false, animation: (REDUCED || !render.arrive) ? false : { duration: 600, easing: 'easeOutQuart' }, transitions: { resize: { animation: { duration: 0 } } },
      interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: tip },
      scales: { x: { grid: { display: false }, border: { display: false }, ticks: { maxRotation: 0, autoSkip: true, autoSkipPadding: 10 } }, y: { grid: { color: cssv('--line') }, border: { display: false }, ticks: { maxTicksLimit: 4, callback: kfmt } } } }
  }));
}
// numbers count up to their value once, unless you asked your phone for less motion
function countUps() {
  document.querySelectorAll('[data-countto]').forEach(function (el) {
    var to = +el.dataset.countto, plainN = el.dataset.plain, fmt = function (v) { return plainN ? String(Math.round(v)) : money(v, 0); };
    if (REDUCED || !window.requestAnimationFrame) { el.textContent = fmt(to); return; }
    var t0 = null; (function step(t) { if (!t0) t0 = t; var p = Math.min(1, (t - t0) / 650), e = 1 - Math.pow(1 - p, 4); el.textContent = fmt(to * e); if (p < 1) requestAnimationFrame(step); })(performance.now());
  });
}

function renderOverview() {
  var h = '', more = ''; // more: patterns worth a look, folded away so the page answers first
  var ms = dataMonths();
  h += '<div class="seg" id="rng">' + [[3, '3 months'], [6, '6 months'], [12, '12 months'], [0, 'All']].map(function (r) { return '<button data-range="' + r[0] + '" aria-pressed="' + (UI.range === r[0]) + '">' + r[1] + '</button>'; }).join('') + '</div>';
  if (!ms.length) return h + '<div class="empty">Import or log some transactions to see insights.</div>';
  var P = Money.periodStats(S.tx, ms, S.meta.cats, personTag()), st = P.st, exps = P.exps;
  var avgSpend = P.avgNet, inc = P.income, kept = P.kept, alTot = P.person, spTot = P.spend;
  var subsCat = (P.byCat['🗓 Subscriptions'] || 0) / ms.length;
  var peakI = P.peak;
  h += '<div class="kpis"><div><span>Average month</span><b>' + money(avgSpend, 0) + '</b><i>spent after paybacks</i></div>' +
    '<div><span>Savings rate</span><b class="' + tone(kept) + '">' + P.rate + '%</b><i>' + signed(kept, 0) + ' kept</i></div>' +
    (personTag() ? '<div><span>With ' + esc(personTag()) + '</span><b style="color:var(--rose)">' + (spTot ? Math.round(alTot / spTot * 100) : 0) + '%</b><i>' + money(alTot, 0) + ' of spending over ' + (ms.length === 1 ? '1 month' : ms.length + ' months') + '</i></div>' : '') +
    '<div><span>Subscriptions</span><b>' + money(subsCat, 0) + '</b><i>a month, everything logged under Subscriptions</i></div></div>';

  h += chartBlock('c1', 'Spending peaked in ' + monthLabel(ms[peakI]) + ' at ' + money(st[peakI].net, 0), 'By category, before paybacks', 240, '<div class="lg" id="c1l"></div>');
  h += chartBlock('c2', inc >= P.net ? 'You earned more than you spent over this period' : 'You spent more than you brought in over this period', 'Money in versus spending after paybacks', 200, '<div class="lg"><span><i style="background:var(--gain)"></i>Money in</span><span><i style="background:var(--ink)"></i>Spent</span></div>');

  // time with the person tag
  var pTag = personTag();
  if (pTag) {
    var alTx = exps.filter(function (t) { return (t.tags || []).indexOf(pTag) > -1; }), alDays = {};
    alTx.forEach(function (t) { alDays[t.d] = (alDays[t.d] || 0) + ea(t); });
    var nd = Object.keys(alDays).length, big = alTx.slice().sort(function (a, b) { return b.amt - a.amt; }).slice(0, 3);
    more += '<section class="blk" data-c="c3"><h2>Time with ' + esc(pTag) + '</h2><div class="panel" style="padding:12px 14px">' +
      '<div class="kv"><span>Days with spending together</span><span>' + nd + '</span><span>Average per day together</span><span>' + money(nd ? alTot / nd : 0) + '</span><span>Share of all spending</span><span>' + (spTot ? Math.round(alTot / spTot * 100) : 0) + '%</span></div>' +
      '<div class="cw" style="height:150px"><canvas id="c3" role="img" aria-label="Monthly spending with ' + esc(pTag) + '"></canvas></div>' +
      (big.length ? '<div class="note" style="margin-top:8px">Biggest: ' + big.map(function (t) { return esc(t.note || t.cat) + ' ' + money(t.amt, 0); }).join(', ') + '</div>' : '') + '</div></section>';
  }

  // transport
  var grab = exps.filter(function (t) { return t.cat === '🚖 Transport' && /grab/i.test((t.sub || '') + ' ' + (t.note || '')); }), pub = exps.filter(function (t) { return t.cat === '🚖 Transport' && grab.indexOf(t) < 0; });
  var gT = sum(grab, ea), pT = sum(pub, ea);
  more += chartBlock('c4', 'Grab is ' + (gT + pT ? Math.round(gT / (gT + pT) * 100) : 0) + '% of your transport spending', money(gT, 0) + ' on ' + grab.length + ' Grab rides, averaging ' + money(grab.length ? gT / grab.length : 0) + ' each', 170,
    '<div class="lg"><span><i style="background:' + (isDark() ? COVE_D[1] : COVE_L[1]) + '"></i>Grab</span><span><i style="background:' + (isDark() ? COVE_D[0] : COVE_L[0]) + '"></i>Public transport and other</span></div>');

  // weekday + heatmap
  var WK = Money.weekdayAvg(exps, ms, today()), byDay = WK.byDay, wdAvg = WK.avg, topW = wdAvg.indexOf(Math.max.apply(null, wdAvg));
  var WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  more += chartBlock('c5', WD[topW] + ' is your most expensive day', 'Average spent per day of the week', 160, '');
  more += '<section class="blk"><h2>Every day, last 20 weeks</h2>' + heatmap(byDay) + '<p class="note">Darker means more spent. Empty squares are days with nothing logged; if you know you spent, that is where a gap hides.</p></section>';

  // category table
  var cc = catColorMap(), catT = P.byCat;
  var lastM = ms[ms.length - 1], prevAvg = priorAvg(lastM) || {}, lastSt = monthStats(lastM);
  // a month in progress compares with what you usually spend by today, like Month does
  var ovDay = +today().slice(8, 10), ovNow = lastM === monthOf(today()) ? Math.min(1, ovDay / new Date(+lastM.slice(0, 4), +lastM.slice(5, 7), 0).getDate()) : 1;
  // what the earlier months had spent by this day, not a share of their whole month (Money.priorAvg)
  var ovAvg = ovNow < 1 ? Money.priorAvg(S.tx, lastM, S.meta.cats, personTag(), ovDay) || {} : prevAvg;
  h += '<section class="blk"><h2>Categories</h2><div class="panel tbl"><div class="th"><span>Category</span><span>Per month</span><span>Share</span><span>' + monthLabel(lastM, true) + (ovNow < 1 ? ' vs usual by day ' + ovDay : ' vs avg') + '</span></div>' +
    Object.keys(catT).sort(function (a, b) { return catT[b] - catT[a]; }).map(function (c) {
      var d = (lastSt.byCat[c] || 0) - (ovAvg[c] || 0);
      return '<div class="tr"><span><i style="background:' + (cc.map[c] || '#999') + '"></i>' + esc(c) + '</span><span>' + money(catT[c] / ms.length, 0) + '</span><span>' + Math.round(catT[c] / spTot * 100) + '%</span><span class="' + (d > 5 ? 'up' : d < -5 ? 'down' : 'flat') + '">' + (Math.abs(d) < 1 ? '–' : (d > 0 ? '+' : '−') + '$' + Math.abs(Math.round(d))) + '</span></div>';
    }).join('') + '</div></section>';

  // top places
  var pl = bag(); exps.forEach(function (t) { var n = normNote(t.note); if (!n || n.length < 3) return; var o = pl[n] || (pl[n] = { n: t.note, amt: 0, c: 0 }); o.amt += ea(t); o.c++; });
  var tops = Object.keys(pl).map(function (k) { return pl[k]; }).filter(function (o) { return o.c > 1; }).sort(function (a, b) { return b.amt - a.amt; }).slice(0, 10);
  if (tops.length) more += '<section class="blk"><h2>Where the money repeats</h2><div class="panel">' + tops.map(function (o) {
    return '<div class="row"><div class="l"><b>' + esc(o.n) + '</b><span>' + o.c + ' times, ' + money(o.amt / o.c) + ' each on average</span></div><div class="r">' + money(o.amt, 0) + '</div></div>';
  }).join('') + '</div></section>';

  var bigs = exps.slice().sort(function (a, b) { return b.amt - a.amt; }).slice(0, 8);
  more += '<section class="blk"><h2>Largest purchases</h2><div class="panel">' + bigs.map(txRow).join('') + '</div></section>';

  // income sources
  var incs = P.incomeByCat;
  var incK = Object.keys(incs).sort(function (a, b) { return incs[b] - incs[a]; });
  if (incK.length) more += chartBlock('c6', incK[0] + ' is your biggest source of money in', 'Total over this period. Paybacks included', incK.length * 34 + 30, '');

  // trading
  var TR = Money.tradingRuns(S.ledger, S.meta);
  if (TR.days.length) {
    var pf = TR.propNet;
    h += chartBlock('c7', (pf >= 0 ? 'Prop firms have made you ' + money(pf, 0) : 'Prop firms have cost you ' + money(-pf, 0)) + ' net so far', 'Running total of prop firm' + (hasPoker() ? ' and poker' : '') + ' results, all time', 200,
      '<div class="lg"><span><i style="background:' + (isDark() ? COVE_D[6] : COVE_L[6]) + '"></i>Prop firms</span>' + (hasPoker() ? '<span><i style="background:' + cssv('--muted') + '"></i>Poker, dashed</span>' : '') + '</div>');
  }
  if (more) h += '<details class="fold morepat" data-fold="morepat"' + (UI.folds.morepat ? ' open' : '') + '><summary>More patterns<span>' + (pTag ? 'Time with ' + esc(pTag) + ', ' : '') + 'transport, weekdays, every day, repeats, largest purchases, income</span></summary><div class="morepat-in">' + more + '</div></details>';
  return h;
}
function chartBlock(id, title, sub, hgt, legend) {
  return '<section class="blk" data-c="' + id + '"><h2 style="display:block">' + esc(title) + '<span class="note" style="display:block;margin:2px 0 0;font-weight:400">' + esc(sub) + '</span></h2>' + legend +
    '<div class="cw" style="height:' + hgt + 'px"><canvas id="' + id + '" role="img" aria-label="' + esc(title) + '"></canvas></div></section>';
}
function heatmap(byDay) {
  var end = new Date(today() + 'T00:00:00'), start = new Date(end); start.setDate(start.getDate() - 139 - ((end.getDay() + 6) % 7));
  var vals = Object.keys(byDay).map(function (k) { return byDay[k]; }).sort(function (a, b) { return a - b; }), p90 = vals[Math.floor(vals.length * 0.9)] || 1;
  var cells = '';
  for (var d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    var k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), v = byDay[k] || 0;
    var lv = v === 0 ? 0 : Math.min(4, 1 + Math.floor(v / p90 * 3.99));
    cells += '<i class="h' + lv + '" title="' + dayLabel(k) + ': ' + money(v) + '"></i>';
  }
  return '<div class="heat" role="img" aria-label="Daily spending for the last 20 weeks">' + cells + '</div><div class="lg" style="margin-top:6px"><span>Less</span><span><i class="h0"></i><i class="h1"></i><i class="h2"></i><i class="h3"></i><i class="h4"></i></span><span>More</span></div>';
}
function drawOverview() {
  if (!window.Chart) { document.querySelectorAll('.cw').forEach(function (w) { w.innerHTML = '<p class="note">Charts need a connection to load.</p>'; }); return; }
  var ms = dataMonths(); if (!ms.length) return;
  var ink = cssv('--ink'), mut = cssv('--muted'), grid = isDark() ? '#252B37' : '#E3E7EE', pal = isDark() ? COVE_D : COVE_L;
  Chart.defaults.font.family = '"Geist", system-ui, sans-serif'; Chart.defaults.font.size = 11; Chart.defaults.color = mut;
  var fmt = function (v) { return (v < 0 ? '−' : '') + '$' + Math.abs(Math.round(v)).toLocaleString('en-SG'); };
  var base = function (stacked, horiz) {
    var o = { responsive: true, maintainAspectRatio: false, animation: { duration: 300 }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) { return (c.dataset.label ? c.dataset.label + ': ' : '') + fmt(horiz ? c.parsed.x : c.parsed.y); } } } },
      scales: { x: { stacked: stacked, grid: { display: !!horiz, color: grid }, border: { display: false }, ticks: horiz ? { callback: fmt } : { autoSkip: false, maxRotation: 0 } },
        y: { stacked: stacked, grid: { display: !horiz, color: grid }, border: { display: false }, ticks: horiz ? { autoSkip: false } : { callback: fmt, maxTicksLimit: 5 } } } };
    if (horiz) o.indexAxis = 'y';
    // respond anywhere along the chart, not only on the exact bar or line
    o.interaction = { mode: 'index', intersect: false, axis: horiz ? 'y' : 'x' };
    var tt = o.plugins.tooltip;
    tt.backgroundColor = cssv('--ink'); tt.titleColor = cssv('--surface'); tt.bodyColor = cssv('--surface');
    tt.padding = 10; tt.cornerRadius = 10; tt.boxPadding = 4; tt.titleFont = { weight: '600' };
    var val = function (it) { return horiz ? it.parsed.x : it.parsed.y; };
    tt.filter = function (it) { return Math.abs(val(it) || 0) > 0.005; }; // nothing spent there: leave it out
    if (stacked) { tt.footerFont = { weight: '600' }; tt.callbacks.footer = function (items) { var t = 0; items.forEach(function (it) { t += val(it) || 0; }); return items.length > 1 ? 'Total ' + fmt(t) : ''; }; }
    return o;
  };
  var labels = ms.map(function (m) { return monthLabel(m, true); }), st = ms.map(monthStats), cc = catColorMap();
  var bar = { borderRadius: 4, borderSkipped: 'start', maxBarThickness: 24, borderColor: cssv('--bg'), borderWidth: { top: 2 } };
  function mk(id, cfg) { var el = document.getElementById(id); if (el) charts.push(new Chart(el, cfg)); }
  // c1 stacked categories
  var ds = cc.top.map(function (c) { return Object.assign({ label: c, data: st.map(function (x) { return r2(x.byCat[c] || 0); }), backgroundColor: cc.map[c] }, bar, { borderRadius: 0 }); });
  ds.push(Object.assign({ label: 'Other', data: st.map(function (x) { return r2(sum(Object.keys(x.byCat).filter(function (c) { return cc.top.indexOf(c) < 0; }), function (c) { return x.byCat[c]; })); }), backgroundColor: pal[7] }, bar, { borderRadius: 0 }));
  mk('c1', { type: 'bar', data: { labels: labels, datasets: ds }, options: base(true) });
  var lg = document.getElementById('c1l'); if (lg) lg.innerHTML = ds.map(function (d) { return '<span><i style="background:' + d.backgroundColor + '"></i>' + esc(d.label) + '</span>'; }).join('');
  // c2 in vs out
  mk('c2', { type: 'line', data: { labels: labels, datasets: [
    { label: 'Money in', data: st.map(function (x) { return r2(x.earned + x.other); }), borderColor: cssv('--gain'), backgroundColor: cssv('--gain'), borderWidth: 2, pointRadius: 3, tension: 0.25 },
    { label: 'Spent', data: st.map(function (x) { return r2(x.net); }), borderColor: ink, backgroundColor: ink, borderWidth: 2, pointRadius: 3, tension: 0.25, borderDash: [5, 4] }] },
    options: Object.assign(base(false), { interaction: { mode: 'index', intersect: false } }) });
  // c3 time with the person tag
  mk('c3', { type: 'bar', data: { labels: labels, datasets: [Object.assign({ label: 'With ' + (personTag() || 'person'), data: st.map(function (x) { return r2(x.person); }), backgroundColor: cssv('--rose') }, bar)] }, options: base(false) });
  // c4 transport
  var tr = ms.map(function (m) {
    var g = 0, p = 0; (S.tx[m] || []).forEach(function (t) { if (t.t === 'exp' && t.cat === '🚖 Transport') { if (/grab/i.test((t.sub || '') + ' ' + (t.note || ''))) g += ea(t); else p += ea(t); } }); return [r2(g), r2(p)];
  });
  mk('c4', { type: 'bar', data: { labels: labels, datasets: [Object.assign({ label: 'Grab', data: tr.map(function (x) { return x[0]; }), backgroundColor: pal[1] }, bar, { borderRadius: 0 }), Object.assign({ label: 'Public transport and other', data: tr.map(function (x) { return x[1]; }), backgroundColor: pal[0] }, bar)] }, options: base(true) });
  // c5 weekday
  var P = Money.periodStats(S.tx, ms, S.meta.cats, personTag());
  var wa = Money.weekdayAvg(P.exps, ms, today()).avg.map(r2), mx = Math.max.apply(null, wa);
  mk('c5', { type: 'bar', data: { labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], datasets: [Object.assign({ label: 'Average', data: wa, backgroundColor: wa.map(function (v) { return v === mx ? pal[0] : (isDark() ? '#2B3346' : '#CDD5E4'); }) }, bar)] }, options: base(false) });
  // c6 income sources
  var incs = P.incomeByCat;
  var ik = Object.keys(incs).sort(function (a, b) { return incs[b] - incs[a]; });
  mk('c6', { type: 'bar', data: { labels: ik, datasets: [Object.assign({ label: 'Total', data: ik.map(function (k) { return r2(incs[k]); }), backgroundColor: ik.map(function (k) { return incKind(k) === 'earned' ? cssv('--gain') : incKind(k) === 'reimb' ? (isDark() ? '#3A4D94' : '#A9BBFF') : pal[3]; }) }, bar)] }, options: base(false, true) });
  // c7 cumulative trading
  var TR = Money.tradingRuns(S.ledger, S.meta);
  if (TR.days.length) {
    mk('c7', { type: 'line', data: { labels: TR.days.map(function (d) { return dayLabel(d); }), datasets: [
      { label: 'Prop firms', data: TR.prop, borderColor: pal[6], backgroundColor: pal[6], borderWidth: 2, pointRadius: 0, stepped: true, fill: { target: 'origin', above: 'transparent', below: pal[6] + '1a' } },
      { label: 'Poker', data: TR.poker, borderColor: mut, backgroundColor: mut, borderWidth: 2, pointRadius: 0, stepped: true, borderDash: [5, 4] }].slice(0, hasPoker() ? 2 : 1) },
      options: Object.assign(base(false), { interaction: { mode: 'index', intersect: false }, scales: { x: { grid: { display: false }, border: { display: false }, ticks: { maxTicksLimit: 5, maxRotation: 0 } }, y: { grid: { color: grid }, border: { display: false }, ticks: { callback: fmt, maxTicksLimit: 5 } } } }) });
  }
}

// ---------- events ----------
function onClick(e) {
  var t = e.target;
  if (t.closest('[data-wrapped]')) { openWrapped(e.detail); return; }
  if (t.closest('[data-close]')) { closeSheet(); return; }
  var b;
  if ((b = t.closest('[data-tab][data-acct]'))) { UI.acct = b.dataset.acct; }
  if ((b = t.closest('[data-tab]'))) { closeSheet(); goTab(b.dataset.tab); render(); window.scrollTo(0, 0); return; }
  if ((b = t.closest('[data-acct]'))) { UI.acct = b.dataset.acct; render(); window.scrollTo(0, 0); return; }
  if ((b = t.closest('[data-gapfind]'))) { gapSheet(b.dataset.gapfind, +b.dataset.gapamt); return; }
  if ((b = t.closest('[data-countgap]'))) { countGapSheet(null); return; }
  if ((b = t.closest('[data-wallet]'))) { walletPage(b.dataset.wallet); return; }
  if ((b = t.closest('[data-insv]'))) { UI.insView = b.dataset.insv; render(); var f = document.querySelector('[data-insv="' + UI.insView + '"]'); if (f) f.focus({ focusVisible: false }); return; }
  if ((b = t.closest('[data-trkind]'))) { UI.trKind = b.dataset.trkind; UI.trCat = 0; UI.trSub = null; UI.trMonth = ''; UI.trHistN = 30; render(); return; }
  if ((b = t.closest('[data-trmonth]'))) { UI.trMonth = b.dataset.trmonth; render(); return; }
  if ((b = t.closest('[data-trmore]'))) { UI.trHistN = (UI.trHistN || 30) + 30; render(); return; }
  if ((b = t.closest('[data-trcat]'))) { UI.trCat = +b.dataset.trcat; UI.trSub = null; UI.trMonth = ''; UI.trHistN = 30; render(); return; }
  if ((b = t.closest('[data-trsub]'))) { UI.trSub = +b.dataset.trsub < 0 ? null : +b.dataset.trsub; UI.trMonth = ''; UI.trHistN = 30; render(); var ti = document.querySelector('.tr-title'); if (ti) ti.scrollIntoView({ block: 'center', behavior: REDUCED ? 'auto' : 'smooth' }); return; }
  if ((b = t.closest('[data-trtable]'))) { UI.trTable = !UI.trTable; render(); return; }
  if ((b = t.closest('[data-lens]'))) { UI.lensTag = b.dataset.lens; render(); return; }
  if ((b = t.closest('[data-tagsheet]'))) { tagSheet(b.dataset.tagsheet); return; }
  if ((b = t.closest('[data-askq]'))) { askSend(b.dataset.askq); return; }
  if ((b = t.closest('[data-chat]'))) { UI.chatId = b.dataset.chat; if (UI.askDrawer) askDrawer(false); else render(); return; }
  if ((b = t.closest('[data-chatren]'))) { askRename(b.dataset.chatren); return; }
  if ((b = t.closest('[data-askcopy]'))) { var cpc = chatById(UI.chatId), cpm = cpc && cpc.msgs[+b.dataset.askcopy]; if (cpm) askCopy(cpm.content, b); return; }
  if ((b = t.closest('[data-chg]'))) { var chp = b.dataset.chg.split(':'); chgRun(+chp[0], [+chp[1]]); return; }
  if ((b = t.closest('[data-chgall]'))) { // every open change except deletes, which are one tap each
    var am = UI.chatId && chatById(UI.chatId), amm = am && am.msgs[+b.dataset.chgall];
    if (amm && amm.changes) chgRun(+b.dataset.chgall, amm.changes.map(function (c, k) { return c.op === 'delete' ? -1 : k; }).filter(function (k) { return k >= 0; }));
    return;
  }
  if (t.closest('[data-askstop]')) { askStop(); return; }
  if ((b = t.closest('[data-chgskip]'))) {
    var sp = b.dataset.chgskip.split(':'), sc = UI.chatId && chatById(UI.chatId), sm = sc && sc.msgs[+sp[0]], sx = sm && sm.changes && sm.changes[+sp[1]];
    if (sx && sx.st === 'new') { sx.st = 'skip'; mark('chats'); render(); }
    return;
  }
  if ((b = t.closest('[data-chatdel]'))) {
    var gone = chatById(b.dataset.chatdel); if (!gone) return;
    if (UI.askBusy === gone.id) askCancel();
    S.chats = S.chats.filter(function (c) { return c.id !== gone.id; }); if (UI.chatId === gone.id) UI.chatId = null;
    mark('chats'); render(); toastUndo('Deleted \u201c' + (gone.title || 'conversation') + '\u201d'); return;
  }
  if ((b = t.closest('[data-askretry]'))) {
    var cc = chatById(UI.chatId); if (!cc) return;
    if (UI.askBusy) { toast('Wait for the current answer first'); return; }
    var i = +b.dataset.askretry, lastQ = i > 0 ? cc.msgs[i - 1] : null;
    if (lastQ && lastQ.role === 'user') { cc.msgs.splice(i - 1, 2); askSend(lastQ.content); }
    else { cc.msgs.splice(i, 1); mark('chats'); render(); } // the question was trimmed away: just drop the error
    return;
  }
  if ((b = t.closest('[data-catgo]'))) { // a category on Month opens its entries for that month
    goTab('activity'); UI.fcat = b.dataset.catgo; UI.fsub = ''; UI.filter = 'all'; UI.q = ''; UI.all = false; render(); window.scrollTo(0, 0); return;
  }
  if ((b = t.closest('[data-lensgo]'))) { goTab('insights'); UI.insView = 'lens'; UI.lensTag = b.dataset.lensgo; render(); return; }
  if ((b = t.closest('[data-hm]'))) { UI.homeMode = b.dataset.hm; render(); return; }
  if ((b = t.closest('[data-lump]'))) { lumpSheet(b.dataset.lump); return; }
  if ((b = t.closest('[data-plopen]'))) { payLaterSheet(b.dataset.plopen); return; }
  if ((b = t.closest('[data-quick]'))) {
    var q = frequentNotes()[+b.dataset.quick];
    if (q) txSheet({ id: uid(), d: today(), t: 'exp', amt: q.t.amt, cat: q.t.cat, sub: q.t.sub || '', note: q.t.note, tags: (q.t.tags || []).slice(), pm: q.t.pm, plp: q.t.plp, acct: q.t.acct, src: 'app' }, true);
    return;
  }
  if ((b = t.closest('[data-range]'))) { UI.range = +b.dataset.range; render(); return; }
  if ((b = t.closest('[data-filter]'))) { UI.filter = b.dataset.filter; render(); return; }
  if ((b = t.closest('[data-edit-xfer]'))) { var xf = findTx(b.dataset.editXfer); if (xf) xferSheet(xf); return; }
  if ((b = t.closest('[data-edit-tx]'))) { var x = findTx(b.dataset.editTx); if (x) txSheet(x); return; }
  if ((b = t.closest('[data-venue]'))) { venueSheet(b.dataset.venue); return; }
  if ((b = t.closest('[data-person]'))) { debtSheet(b.dataset.person); return; }
  if ((b = t.closest('[data-paysub]'))) {
    var sb = S.meta.subs.filter(function (q) { return q.id === b.dataset.paysub; })[0];
    if (sb) {
      var c = '🗓 Subscriptions'; if (!catObj(c)) S.meta.cats.push({ name: c, type: 'exp' });
      var d = sb.next || today(), mm = monthOf(d);
      (S.tx[mm] = S.tx[mm] || []).push({ id: uid(), d: d, t: 'exp', amt: sb.amt, cat: c, sub: '', note: sb.name, tags: [], src: 'app' });
      // renew on the same day of the month, or the month's last day when it is shorter (31 Jan, 28 Feb, 31 Mar)
      sb.day = sb.day || +d.slice(8, 10); sb.next = renewalAfter(d, sb.cycle, sb.day);
      markMonth(mm); mark('meta'); render(); toast('Logged ' + sb.name);
    }
    return;
  }
  if ((b = t.closest('[data-sub]'))) { var s = S.meta.subs.filter(function (q) { return q.id === b.dataset.sub; })[0]; if (s) subSheet(s); return; }
  if ((b = t.closest('[data-sugg]'))) { var sg = subSuggestions().filter(function (q) { return q.note === b.dataset.sugg; })[0]; if (sg) subSheet(null, { name: sg.note, amt: sg.amt }); return; }
  if ((b = t.closest('[data-act]'))) {
    var a = b.dataset.act;
    if (a === 'prev') { UI.month = addMonth(UI.month, -1); render(); }
    else if (a === 'accttab') render();
    else if (a === 'dupes') dupeSheet();
    else if (a === 'catfilter') catFilterSheet(UI.fcat || null);
    else if (a === 'filters') filterSheet();
    else if (a === 'clrdate') { UI.fd1 = UI.fd2 = ''; render(); }
    else if (a === 'clrwal') { UI.fwal = ''; render(); }
    else if (a === 'catclear') { UI.fcat = ''; UI.fsub = ''; render(); }
    else if (a === 'addwallet') { var nw = (prompt('Name the wallet, e.g. YouTrip, PayLah, UOB') || '').trim(); if (nw) { ensureWallet(nw); render(); toast(nw + ' added'); } }
    else if (a === 'history') historySheet();
    else if (a === 'checkplan') checkPlanSheet();
    else if (a === 'unlinked') unlinkedSheet();
    else if (a === 'showmov') { UI.fcat = ''; UI.fsub = ''; UI.filter = 'mov'; render(); }
    else if (a === 'health') healthSheet();
    else if (a === 'help') helpSheet();
    else if (a === 'whatsnew') whatsNewSheet();
    // the shared feedback widget's own button is hidden (app.css), so open it through that button
    else if (a === 'feedback') { var fbw = $('#fbw-root .fbw-btn'); if (fbw) fbw.click(); else toast('Feedback didn’t load. Check your connection and reload.'); }
    else if (a === 'tour') { closeSheet(); tourSheet(0); }
    else if (a === 'suggest') suggestSheet();
    else if (a === 'applock') lockSheet();
    else if (a === 'convert') convertSheet();
    else if (a === 'chatnew') { UI.chatId = null; if (UI.askDrawer) askDrawer(false); else render(); var aq = $('#askq'); if (aq && !isTouch()) aq.focus(); }
    else if (a === 'askside') { askSideSet(!askSideOn()); render(); }
    else if (a === 'askdrawer') askDrawer(!UI.askDrawer);
    else if (a === 'ai') aiSheet();
    else if (a === 'next') { UI.month = addMonth(UI.month, 1); render(); }
    else if (a === 'add-tx') txSheet();
    else if (a === 'add-ledger') ledgerSheet();
    else if (a === 'add-debt') debtSheet();
    else if (a === 'add-sub') subSheet();
    else if (a === 'budgets') budgetSheet();
    else if (a === 'cats') catSheet();
    else if (a === 'import') importSheet();
    else if (a === 'export') exportData();
    else if (a === 'theme') themeSheet();
    else if (a === 'check') checkSheet();
    else if (a === 'paylater') payLaterSheet();
    else if (a === 'basis') basisSheet();
    else if (a === 'sync') syncSheet();
    else if (a === 'allmonths') { UI.all = !UI.all; render(); }
    else if (a === 'install') installSheet();
    else if (a === 'csv') exportCsv('tx');
    else if (a === 'csvinv') exportCsv('inv');
    else if (a === 'cleanup') csvImportSheet();
    else if (a === 'restore') restoreSheet();
    else if (a === 'gsignin') googleSheet();
    else if (a === 'delete-account') deleteAccountSheet();
    else if (a === 'demo-exit') demoExit();
    else if (a === 'signout') {
      var unsynced = Object.keys(store.dirty).length;
      if (unsynced && !confirm(unsynced + ' change' + (unsynced > 1 ? 's haven’t' : ' hasn’t') + ' reached the cloud yet and will be lost. Sign out anyway?')) return;
      store.sb.auth.signOut().then(function () {
        // undo history, sync bookkeeping and restore points all hold copies of this account's data
        try { [LS_KEY, 'ledger-dirty', BASE_KEY, HIST.KEY, RP_KEY].forEach(function (k) { LS.removeItem(k); }); } catch (e) { }
        store.dirty = {}; store.base = {}; HIST.list = []; HIST.shadow = {}; HIST.ready = false;
        S = { meta: freshMeta(), ledger: [], debts: [], tx: {}, inbox: [], checks: [], bills: [], chats: [] }; store.mode = 'auth'; render(); }); }
    else if (a === 'stmt') stmtSheet();
    else if (a === 'inbox') inboxSheet();
    else if (a === 'clear-rules') { if (confirm('Remove all auto-tag rules?')) { S.meta.rules = []; mark('meta'); render(); } }
  }
}

function boot() {
  if (wrapRoute === 'card') return; // The early link handler forwards legacy cards.
  if (wrapPending) {
    var clean = new URL(location.href);
    if (/^\/wrapped\/?$/.test(clean.pathname)) clean.pathname = '/';
    clean.searchParams.delete('wrapped');
    try { history.replaceState(history.state, '', clean.href); } catch (err) {}
  }
  var season = Money.wrappedYear(today());
  function checkSeason() {
    var current = Money.wrappedYear(today());
    if (current === season) return;
    season = current;
    var recap = $('dialog.wr[open]');
    if (recap) recap.close();
    render();
  }
  function checkMidnight() {
    checkSeason();
    var tomorrow = new Date();
    tomorrow.setHours(24, 0, 0, 50);
    setTimeout(checkMidnight, Math.max(1000, tomorrow - Date.now()));
  }
  checkMidnight();
  document.addEventListener('visibilitychange', checkSeason);
  dlg = $('#sheet');
  // a tap beside a sheet (or Esc) shouldn't throw away an entry you've started typing
  dlg.addEventListener('click', function (e) { if (e.target === dlg) { if (dlg.dataset.dirty && !confirm('Discard this entry?')) return; closeSheet(); } });
  dlg.addEventListener('cancel', function (e) { if (dlg.dataset.dirty && !confirm('Discard this entry?')) e.preventDefault(); });
  // however a sheet closed, its history entry goes with it
  dlg.addEventListener('close', function () { if (!dlg.open && history.state && history.state.sheet) { try { history.back(); } catch (e) { } } });
  if ('showPopover' in HTMLElement.prototype) $('#toast').setAttribute('popover', 'manual');
  scopeSheetListeners();
  applyTheme();
  loadLocal();
  document.addEventListener('click', onClick);
  // Desktop shortcuts: n for a new entry, / for search. Wired only on fine pointers so phone
  // keyboards never trigger them; a sheet is open, or a field has focus, the keys belong to it.
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    document.addEventListener('keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (dlg && dlg.open) return;
      var el = e.target, tag = (el && el.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el && el.isContentEditable)) return;
      if (e.key === '/') {
        e.preventDefault();
        if (UI.tab !== 'activity') { goTab('activity'); render(); }
        var q = $('#q'); if (q) q.focus();
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault(); txSheet();
      }
    });
  }
  var q = new URLSearchParams(location.search);
  if (q.get('tab')) UI.tab = q.get('tab');
  try { history.replaceState({ tab: UI.tab }, ''); } catch (e) { }
  render();
  if (q.get('add')) txSheet();
  connect();
  if (LS_BLOCKED) setTimeout(function () { toast('Your browser is blocking storage, so nothing is kept on this device. Sign-in and syncing still work while this tab stays open.'); }, 400);
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
  // Keep rates (and with them US$/crypto balances) live while the app sits open. The
  // refresh itself is throttled to 30 minutes, so this interval is nearly free.
  setInterval(ratesMaybe, 15 * 60e3);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // Check for a new version on every open, and when one takes over, reload once so the
    // page you see is the version just installed rather than the copy kept for offline use.
    var hadController = !!navigator.serviceWorker.controller, reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController || reloaded) return;
      // not while a sheet is open or a field has focus: that would throw away what you're typing
      var busy = function () { var a = document.activeElement; return (dlg && dlg.open) || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); };
      var go = function () { if (reloaded) return; reloaded = true; try { sessionStorage.setItem('ledger-updated', '1'); } catch (e) { } location.reload(); };
      if (!busy()) { go(); return; }
      dlg.addEventListener('close', function () { setTimeout(function () { if (!busy()) go(); }, 300); });
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') go(); });
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') reg.update().catch(function () { }); });
    }).catch(function () { });
    try { if (sessionStorage.getItem('ledger-updated')) { sessionStorage.removeItem('ledger-updated'); setTimeout(function () { toast('Updated to the latest version'); }, 600); } } catch (e) { }
  }
}
window.__ledger = { S: function () { return S; }, applyImport: applyImport, render: render, UI: UI };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
