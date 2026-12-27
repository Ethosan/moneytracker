// Append only. These letters are part of published links. The fragment stays in the browser.
var WrapLinks = (function () {
  'use strict';
  var people = ['squirrel','seasonal','whale','spender','owl','foodie','habit','treats','coaster','ghost','minimal','steady','explorer','chick'];
  var medals = ['taps','treats','twenty','busy','repeat','payday','peak','streak','variety','week','debut'];
  var alphabet = 'abcdefghijklmno';
  function pack(list, keys) {
    return list.split('-').map(function (id) { return alphabet[keys.indexOf(id)]; }).join('');
  }
  function unpack(value, keys) {
    return value.split('').map(function (letter) { return keys[alphabet.indexOf(letter)]; }).join('-');
  }
  function compact(code) {
    var parts = /^(\d{4})\.p\.([a-z]+(?:-[a-z]+)?)\.([a-z]+(?:-[a-z]+){0,2})\.([01])$/.exec(code);
    if (!parts) return code;
    var token = parts[1] + (parts[4] === '1' ? 'd' : 'p') + pack(parts[2], people) + '-' + pack(parts[3], medals);
    return expand(token) === code ? token : code;
  }
  function expand(token) {
    var parts = /^(\d{4})([dp])([a-n]{1,2})-([a-k]{1,3})$/.exec(token);
    return parts ? [parts[1], 'p', unpack(parts[3], people), unpack(parts[4], medals), parts[2] === 'd' ? 1 : 0].join('.') : token;
  }
  function url(code) {
    return new URL('/wrapped/' + (code ? '#' + compact(code) : ''), location.origin).href;
  }
  return { compact: compact, expand: expand, url: url };
})();

// Forward older links before a previously cached app bundle can try to read the card.
if (typeof location !== 'undefined') {
  var wrappedPath = /^\/wrapped\/?$/.test(location.pathname);
  if (wrappedPath && location.hash === '#demo') {
    location.replace('/?demo&wrapped=1');
  } else if ((wrappedPath && location.hash) || new URLSearchParams(location.search).get('wrapped') === 'card') {
    location.replace(new URL('/js/wrapped/#' + WrapLinks.compact(location.hash.slice(1) || 'invalid'), location.origin).href);
  }
}
