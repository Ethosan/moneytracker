// The same 4:5 artwork is previewed, downloaded and passed to the native share sheet.
// Stats use fixed labels and rounded proportions. No raw ledger data goes to the renderer.
var WrapPoster = (function () {
  'use strict';
  var purple = '#3831bc', navy = '#191635', lime = '#ceff5b', pink = '#ffb7ec', cream = '#fff9ea';
  var ink = 'Geist, Arial, sans-serif';
  function caption() {
    return 'Here’s my 20bucks Wrapped! Check yours at ' + WrapLinks.url();
  }
  function highlights(s) {
    function share(count) {
      var value = count / s.count * 100;
      return value > 0 && value < 1 ? '<1%' : value > 99 && value < 100 ? '>99%' : Math.round(value) + '%';
    }
    function peak(totals, labels) {
      var high = Math.max.apply(null, totals);
      var tied = labels.filter(function (_, i) { return totals[i] === high; });
      if (tied.length === 1) return tied[0];
      if (tied.length === 2) return tied.map(function (v) { return v.slice(0, 3); }).join(' + ');
      return tied.length + '-way tie';
    }
    return [
      ['Purchases under $20', share(s.under20)],
      ['Weekend purchases', share(s.weekdays[0] + s.weekdays[6])],
      ['Most purchases', peak(s.weekdays, ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'])],
      ['Top spending month', peak(s.months, ['January','February','March','April','May','June','July','August','September','October','November','December'])]
    ];
  }
  async function make(code, end, facts) {
    var info = Wrapped.readCard(code, end);
    if (!info) throw new Error('Invalid card');
    var ids = info.ids, badges = info.badges;
    var avatar = new Image();
    avatar.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(Wrapped.avatar(ids[0]).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="840" height="700" '));
    await Promise.all([avatar.decode(), document.fonts.load('700 64px Geist'), document.fonts.load('500 32px Geist')]);
    var canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1350;
    var ctx = canvas.getContext('2d');
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    function paint(fill, line) {
      ctx.fillStyle = fill;
      ctx.fill();
      if (line) { ctx.lineWidth = line; ctx.strokeStyle = navy; ctx.stroke(); }
    }
    function circle(x, y, r, color, line) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      paint(color, line);
    }
    function burst(x, y, outer, inner, n, color, line) {
      ctx.beginPath();
      for (var i = 0; i < 2 * n; i++) {
        var angle = Math.PI * (i / n - 0.5), r = i % 2 ? inner : outer;
        ctx.lineTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r);
      }
      ctx.closePath();
      paint(color, line);
    }
    function label(str, x, y, size, max, color, weight) {
      do { ctx.font = (weight || 700) + ' ' + size-- + 'px ' + ink; } while (ctx.measureText(str).width > max && size > 20);
      ctx.fillStyle = color;
      ctx.fillText(str, x, y, max);
    }
    if (facts) {
      ctx.fillStyle = pink;
      ctx.fillRect(0, 0, 1080, 1350);
      label('20bucks', 167, 91, 57, 235, navy);
      label('Wrapped', 888, 90, 55, 255, purple);
      if (info.demo) label('DEMO', 540, 84, 38, 290, navy);
      ctx.save();
      ctx.translate(793, 366);
      ctx.rotate(0.12);
      circle(0, 0, 229, lime);
      ctx.drawImage(avatar, -248, -207, 496, 414);
      ctx.restore();
      burst(572, 179, 48, 16, 4, cream, 6);
      burst(968, 489, 56, 19, 4, cream, 6);
      burst(478, 515, 38, 13, 4, purple);
      ctx.textAlign = 'left';
      label('My year', 57, 287, 119, 460, navy);
      label('in numbers', 57, 409, 112, 466, navy);
      label(info.year, 57, 548, 141, 386, purple);
      ctx.fillStyle = cream;
      ctx.fillRect(0, 636, 1080, 714);
      for (var k = 0; k <= 1080; k += 36) circle(k, 636, 18.5, cream);
      facts.forEach(function (fact, index) {
        var y = 746 + 169 * index;
        ctx.textAlign = 'left';
        label(fact[0], 60, y, 48, 475, navy, 500);
        ctx.textAlign = 'right';
        label(fact[1], 1020, y + 9, 79, 444, purple);
        if (index < facts.length - 1) {
          ctx.fillStyle = '#ddd5cf';
          ctx.fillRect(60, y + 68, 960, 4);
        }
      });
      var description = facts.map(function (pair) { return pair.join(' · '); }).join('. ');
      return exportPng(canvas, info, description, 'stats-');
    }
    ctx.fillStyle = purple;
    ctx.fillRect(0, 0, 1080, 1350);
    // Looping ribbons behind a scalloped character sticker.
    [pink, '#ff895f', '#ffde59', lime].forEach(function (color, i) {
      ctx.beginPath();
      ctx.moveTo(-90, 215 + i * 43);
      ctx.bezierCurveTo(320, 185 + i * 43, 490, 900 + i * 43, 1170, 400 + i * 43);
      ctx.strokeStyle = color;
      ctx.lineWidth = 44;
      ctx.stroke();
    });
    label('20bucks', 167, 91, 57, 235, cream);
    label('Wrapped', 888, 90, 55, 255, lime);
    label(info.demo ? 'DEMO  /  ' + info.year : info.year, 540, 84, 38, 290, cream);
    for (var j = 0; j < 14; j++) {
      var a = j * Math.PI / 7;
      circle(540 + 235 * Math.cos(a), 442 + 235 * Math.sin(a), 83, lime);
    }
    circle(540, 442, 242, lime);
    ctx.save();
    ctx.translate(540, 444);
    ctx.rotate(-0.09);
    ctx.drawImage(avatar, -335, -279, 670, 558);
    ctx.restore();
    burst(209, 235, 85, 29, 4, cream, 7);
    burst(856, 640, 79, 26, 4, cream, 7);
    burst(914, 228, 46, 16, 4, pink);
    burst(126, 593, 39, 13, 4, '#ffde59');
    circle(185, 657, 12, pink);
    circle(854, 177, 12, cream);
    var title = Wrapped.names[ids[0]], second = ids[1] && Wrapped.names[ids[1]];
    var lines = {
      treats: ['The Little Treat','Collector'], seasonal: ['The Seasonal','Spender'],
      coaster: ['The Roller Coaster','Rider'], ghost: ['The Disappearing','Act'],
      habit: ['The Creature','of Habit'], owl: ['The Weekend','Warrior']
    }[ids[0]];
    if (lines) {
      label(lines[0], 540, 858, 104, 990, cream);
      label(lines[1], 540, 956, 104, 990, cream);
    } else {
      label(title, 540, 913, 134, 987, cream);
    }
    if (second) label('Runner-up  ·  ' + second, 540, 1024, 40, 970, lime, 500);
    ctx.fillStyle = cream;
    ctx.fillRect(0, 1085, 1080, 265);
    for (var x = 0; x <= 1080; x += 36) circle(x, 1085, 18.5, cream);
    badges.forEach(function (id, i) {
      var cx = 1080 * (i + 0.5) / badges.length;
      burst(cx, 1166, 66, 56, 13, ['#ffdc56', pink, lime][i], 5);
      burst(cx, 1166, 38, 18, 5, purple, 4);
      var words = Wrapped.awards[id].split(' '), mid = Math.ceil(words.length / 2);
      if (words.length <= 2) label(words.join(' '), cx, 1291, 36, 335, navy);
      else {
        label(words.slice(0, mid).join(' '), cx, 1277, 35, 332, navy);
        label(words.slice(mid).join(' '), cx, 1315, 35, 332, navy);
      }
    });
    var alt = [title, second && 'Runner-up: ' + second]
      .concat(badges.map(function (id) { return Wrapped.awards[id]; })).filter(Boolean).join('. ');
    return exportPng(canvas, info, alt, '');
  }
  async function exportPng(canvas, info, description, prefix) {
    var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/png'); });
    if (!blob) throw new Error('PNG unavailable');
    var alt = (info.demo ? 'Demo. ' : '') + info.year + ' 20bucks Wrapped. ' + description;
    return { file: new File([blob], '20bucks-wrapped-' + prefix + info.year + '.png', { type: 'image/png' }), alt: alt };
  }
  function show(img, poster) {
    img.alt = poster.alt;
    img.src = URL.createObjectURL(poster.file);
    img.hidden = false;
    return img.src;
  }
  return { make: make, show: show, caption: caption, highlights: highlights };
})();
