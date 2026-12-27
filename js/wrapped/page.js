(function () {
  'use strict';
  var result = document.getElementById('result'), open = document.getElementById('open');
  var current = '', imageUrl = '';
  function show() {
    var token = location.hash.slice(1);
    if (!token || token === 'demo') {
      location.replace(token === 'demo' ? '/?demo&wrapped=1' : '/?wrapped=1');
      return;
    }
    var end = today(), year = Money.wrappedYear(end);
    if (location.pathname !== '/wrapped/') history.replaceState(null, '', '/wrapped/#' + token);
    var code = WrapLinks.expand(token);
    if (current === end + token) return;
    current = end + token;
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    var card = Wrapped.card(code, end);
    var message = !year ? 'Wrapped returns in December.' :
      /^\d{4}\./.test(code) && code.slice(0, 4) !== year ? 'This Wrapped has expired.' : 'This link looks incomplete.';
    result.innerHTML = card || '<h1>' + message + '</h1>';
    if (card && code.includes('.p.') && typeof Wrapped.readCard === 'function') {
      WrapPoster.make(code, end).then(function (poster) {
        if (current !== end + token) return;
        var img = new Image();
        imageUrl = WrapPoster.show(img, poster);
        result.replaceChildren(img);
      }).catch(function () { /* Keep the accessible HTML card if image export fails. */ });
    }
    open.href = year ? '/wrapped/' : '/';
    open.textContent = year ? 'See my Wrapped' : 'Open 20bucks';
  }
  function midnight() {
    show();
    var next = new Date();
    next.setHours(24, 0, 0, 50);
    setTimeout(midnight, Math.max(1000, next - Date.now()));
  }
  window.addEventListener('hashchange', show);
  window.addEventListener('pageshow', function (e) { if (e.persisted) show(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) show(); });
  midnight();
})();
