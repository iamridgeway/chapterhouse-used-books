// Chapter House used books. Reads data/catalog.json (published by Colophon,
// Catalog.js) and sends requests to the store's Google Form.
//
// CONFIG: fill in from the form's "Get pre-filled link" (entry.NNN ids).
// The two answer labels must match the form's multiple-choice options exactly.
var CONFIG = {
  formAction: 'https://docs.google.com/forms/d/e/1FAIpQLSeHxy9ALGmRMLJJNDb9dcqn3okZ6bpnhCSa4VTrRNB4stDxiQ/formResponse',
  entries: { sku: 'entry.1169996218', name: 'entry.1802732061', email: 'entry.1439925702', how: 'entry.69721572', message: 'entry.172063746' },
  pickupLabel: 'Pick it up at the store',
  shipLabel: 'Ship it to me',
  // Quiet second form for visits and searches that found nothing (Colophon's
  // Insights tab reads it). Leave formAction blank to send nothing.
  activity: { formAction: 'https://docs.google.com/forms/d/e/1FAIpQLSdVOQMn1IhwJyFR-GAA2pDDy9VNNKR4x1J5UfF44xDCVdsQSw/formResponse', event: 'entry.726321699', search: 'entry.1441484475' },
  // Want list (2026-12-23): "Email me when it comes in" goes to the same form
  // with Book SKU WANT and the author or title in Message; a stop link from
  // one of those emails sends STOP with its code. Colophon (Catalog.js,
  // UsedCustomerRequests.js) emails the customer when a match goes up here.
  wantOn: true,
  pageSize: 48,
  phone: '(910) 263-8765'
};

(function () {
  var books = [], order = null, shipping = 0, cat = 'All', query = '', shown = CONFIG.pageSize, requested = {};
  // Andy, 2026-12-22: author order by default; showAll is the full inventory view.
  var sortBy = 'author', maxPrice = 0, showAll = false, loaded = false;
  var FEATURED_COUNT = 12;
  var $ = function (id) { return document.getElementById(id); };
  var COVERS = ['#5b3a29', '#2f4858', '#6b2737', '#3d3b30', '#7a4a12', '#194929', '#2b4a6f', '#4a3b5c'];
  $('yr').textContent = new Date().getFullYear();
  try { requested = JSON.parse(sessionStorage.getItem('chRequested') || '{}'); } catch (e) { requested = {}; }

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  // Category codes from Colophon's sheet, shown in plain words. Filtering still uses the code.
  var CAT_LABELS = { MMPB: 'Mass Markets', 'SCI FI': 'Sci-Fi', YA: 'Young Adult', LGBTQ: 'LGBTQ+', NYRB: 'NYRB Classics',
    'KIDS NF': 'Kids Nonfiction', 'KIDS HC PIC': 'Kids Picture Books (Hardcover)', 'KIDS PB PIC': 'Kids Picture Books (Paperback)',
    'KIDS BOARD BKS': 'Kids Board Books' };
  function catLabel(c) {
    if (CAT_LABELS[c]) return CAT_LABELS[c];
    return String(c).toLowerCase().replace(/(^|[\s\/&-])([a-z])/g, function (m, p1, p2) { return p1 + p2.toUpperCase(); });
  }
  // A book's category as the site shows it. The menu and filtering use this, so
  // two spellings of one category ("HORROR", "Horror") share one entry.
  function catOf(b) { return b.category ? catLabel(b.category) : ''; }
  function hasPhoto(b) { return !!(b.photos && b.photos.length); }
  function money(p) { return '$' + Number(p).toFixed(2); }
  function thumb(url, w) { return url.indexOf('lh3.googleusercontent.com') !== -1 ? url + '=w' + w : url; }
  function shipText() { return shipping > 0 ? money(shipping) + ' to ship' : 'shipping extra'; }
  function howText(b) { return b.pickup ? 'Available for in-store pickup' : 'Shipping only'; }
  function howLong(b) { return b.pickup ? 'Available for in-store pickup, or ' + shipText() : 'Shipping only, ' + shipText(); }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }

  function cover(b, onClick) {
    var btn = el('button', { class: 'cover', type: 'button', 'aria-label': 'Details for ' + b.title, onclick: onClick });
    if (b.photos && b.photos.length) {
      btn.appendChild(el('img', { src: thumb(b.photos[0], 400), alt: '', loading: 'lazy' }));
    } else {
      var d = el('div', { class: 'drawn', 'aria-hidden': 'true' }, [el('b', { text: b.title }), el('span', { text: b.author })]);
      d.style.background = COVERS[hash(b.sku) % COVERS.length];
      btn.appendChild(d);
    }
    return btn;
  }

  function matches(b) {
    if (requested[b.sku]) return false;
    if (cat !== 'All' && catOf(b) !== cat) return false;
    if (maxPrice && b.price > maxPrice) return false;
    if (!query) return true;
    var hay = (b.title + ' ' + b.author + ' ' + b.category + ' ' + catOf(b) + ' ' + (b.format || '') + ' ' +
      (b.publisher || '') + ' ' + (b.isbn || '')).toLowerCase();
    return query.split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
  }

  // Browse menu (Andy, 2026-12-22, modelled on Left Bank Books): every category
  // in alphabetical order, with its count. Hidden categories (left out of
  // data.categories since 2026-12-17) get no entry; their switched-on books
  // still show under All and in search.
  function renderBrowse() {
    var counts = {}, total = 0;
    books.forEach(function (b) {
      if (requested[b.sku]) return;
      total++;
      if (!b.category || (order && order.indexOf(b.category) === -1)) return;
      counts[catOf(b)] = (counts[catOf(b)] || 0) + 1;
    });
    var box = $('catlist'); box.innerHTML = '';
    Object.keys(counts).sort(function (a, b) { return a.localeCompare(b); }).forEach(function (c) {
      var h = '#c=' + encodeURIComponent(c);
      box.appendChild(el('li', {}, [el('a', { href: h, 'data-go': h }, [c + ' ', el('span', { text: '(' + counts[c] + ')' })])]));
    });
    $('allbtn').textContent = 'See all ' + total + ' used books';
  }

  // Author sort uses the first author's last name: "Kathryn J. Edin and Luke Shaffer" sorts under Edin.
  var SUFFIX = /^(jr|sr|ii|iii|iv|phd|md)\.?$/i;
  function authorKey(a) {
    a = String(a || '').trim();
    if (!a) return '￿'; // no author: last
    var first = a.split(/\s+(?:and|&)\s+|;/i)[0].trim();
    var parts = first.split(',').map(function (p) { return p.trim(); });
    // "Ackroyd, Peter" is last name first; "Amy Tan, David Sibley" is a list of authors.
    if (parts.length > 1 && parts[1] && !SUFFIX.test(parts[1]) && parts[0].split(/\s+/).length === 1) return (parts[0] + ' ' + parts[1]).toLowerCase();
    var words = parts[0].split(/\s+/).filter(Boolean);
    while (words.length > 1 && SUFFIX.test(words[words.length - 1])) words.pop();
    var last = words.pop();
    return (last + ' ' + words.join(' ')).toLowerCase();
  }
  function titleKey(t) { return String(t || '').toLowerCase().replace(/^(the|a|an)\s+/, ''); }
  var SORTS = {
    title: function (a, b) { return titleKey(a.title).localeCompare(titleKey(b.title)); },
    author: function (a, b) { return authorKey(a.author).localeCompare(authorKey(b.author)) || SORTS.title(a, b); },
    priceUp: function (a, b) { return a.price - b.price || SORTS.title(a, b); },
    priceDown: function (a, b) { return b.price - a.price || SORTS.title(a, b); }
  };

  function card(b, short) {
    var open = function () { openDialog(b); };
    return el('article', short ? { class: 'card', role: 'listitem' } : { class: 'card' }, short ? [
      cover(b, open),
      el('h2', {}, [el('button', { type: 'button', text: b.title, onclick: open })]),
      el('div', { style: 'font-size:16px;margin-top:2px', text: b.author }),
      el('div', { class: 'row' }, [el('span', { class: 'price', text: money(b.price) })])
    ] : [
      cover(b, open),
      el('h2', {}, [el('button', { type: 'button', text: b.title, onclick: open })]),
      el('div', { style: 'font-size:16px;margin-top:2px', text: b.author }),
      el('div', { class: 'meta', text: [b.format, b.condition].filter(Boolean).join(' · ') }),
      el('div', { class: 'row' }, [el('span', { class: 'price', text: money(b.price) })]),
      el('div', { class: 'how', text: howText(b) }),
      el('button', { class: 'btn', type: 'button', text: 'Request this book', onclick: open })
    ]);
  }

  // Home (no search, no category, not the full list): Featured and the Browse
  // menu. Anything else: the results, with Featured out of the way so a search
  // shows its books straight away (Andy, 2026-12-22).
  function isHome() { return !query && cat === 'All' && !showAll; }
  function render() {
    var home = isHome();
    $('home').hidden = !home;
    $('results').hidden = home;
    if (!loaded) return;
    if (home) { renderFeatured(); renderBrowse(); return; }
    $('rtitle').textContent = query
      ? 'Results for “' + $('q').value.trim() + '”' + (cat !== 'All' ? ' in ' + cat : '')
      : (cat !== 'All' ? cat : 'All used books');
    var list = books.filter(matches).sort(SORTS[sortBy] || SORTS.title), grid = $('grid');
    grid.innerHTML = '';
    $('count').textContent = list.length === 1 ? 'Showing 1 book' : 'Showing ' + list.length + ' books';
    if (!list.length) {
      grid.appendChild(el('div', { class: 'empty', style: 'grid-column:1/-1' }, [
        'No books match that search. Try a different word, or ',
        el('a', { href: 'https://chapterhousenc.com/contact-us', text: 'ask us' }),
        ': we have thousands of books on the shelves that aren’t listed yet.',
        wantReady() ? el('div', { style: 'margin-top:14px' }, [el('button', { class: 'btn', type: 'button', text: 'Email me when one comes in', onclick: function () { showWant(query ? $('q').value.trim() : ''); } })]) : null]));
    }
    list.slice(0, shown).forEach(function (b) { grid.appendChild(card(b)); });
    $('more').hidden = list.length <= shown;
  }

  // Featured (Andy, 2026-12-16; up to 12 in a grid since 2026-12-22): only
  // books staff switch on with "Feature on website" in Colophon, newest first,
  // never filled in with others (Andy, 2026-12-22: Colophon's Today tab asks
  // for more when fewer than 12 are on). Sold books leave the catalog, so they
  // drop off by themselves.
  function featuredBooks() {
    return books.filter(function (b) { return b.featured && !requested[b.sku]; })
      .sort(function (a, b) { return (b.featured || 0) - (a.featured || 0); }).slice(0, FEATURED_COUNT);
  }
  function renderFeatured() {
    var list = featuredBooks(), box = $('fgrid');
    box.innerHTML = '';
    $('feat').hidden = !list.length;
    list.forEach(function (b) { box.appendChild(card(b, true)); });
  }

  var lastFocus = null;
  function closeDialog() {
    var o = document.querySelector('.overlay');
    if (o) o.remove();
    document.removeEventListener('keydown', onKey);
    if (lastFocus) lastFocus.focus();
  }
  function onKey(e) { if (e.key === 'Escape') closeDialog(); }

  function openDialog(b) {
    lastFocus = document.activeElement;
    var title = el('h2', { class: 'dtitle', id: 'dlg-title', text: b.title });
    var body = el('div');
    var dialog = el('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-title' }, [
      el('div', { class: 'dhead' }, [
        el('div', {}, [title, el('div', { style: 'font-size:17px;margin-top:2px', text: [b.author, b.format, b.publisher].filter(Boolean).join(' · ') })]),
        el('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: closeDialog, text: '✕' })
      ]),
      b.photos && b.photos.length ? el('div', { class: 'photos' }, b.photos.slice(0, 6).map(function (u, i) {
        return el('a', { href: thumb(u, 1200), target: '_blank', rel: 'noopener' }, [el('img', { src: thumb(u, 360), alt: i ? 'Photo ' + (i + 1) : 'Cover photo' })]);
      })) : null,
      el('div', { class: 'facts' }, [
        el('strong', { text: (b.condition || 'Used') + '. ' }), b.notes || '',
        b.firstEdition ? el('div', { text: b.firstPrinting ? 'First edition, first printing' : 'First edition' }) : null,
        el('div', {}, [el('strong', { text: money(b.price) }), ' · ' + howLong(b)])
      ]),
      b.synopsis ? el('p', { class: 'syn', text: b.synopsis }) : null,
      body
    ]);
    var overlay = el('div', { class: 'overlay', onclick: function (e) { if (e.target === overlay) closeDialog(); } }, [dialog]);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey);
    body.appendChild(requestForm(b, body));
    dialog.querySelector('.x').focus();
  }

  function requestForm(b, body) {
    if (!CONFIG.formAction) {
      return el('p', { class: 'syn' }, ['Online requests open soon. To reserve this book now, call us at ' + CONFIG.phone + ' and mention ' + b.sku + '.']);
    }
    var name = el('input', { type: 'text', name: 'name', autocomplete: 'name', required: 'required' });
    var email = el('input', { type: 'email', name: 'email', autocomplete: 'email', required: 'required' });
    var msg = el('textarea', { name: 'message', rows: '2' });
    var choices = [];
    if (b.pickup) choices.push(CONFIG.pickupLabel);
    choices.push(CONFIG.shipLabel);
    var radios = choices.map(function (c, i) {
      var r = el('input', { type: 'radio', name: 'how', value: c });
      if (i === 0) r.checked = true;
      return el('label', {}, [r, c]);
    });
    var total = el('p', { class: 'small', 'aria-live': 'polite' });
    function updateTotal() {
      var ship = form.querySelector('input[name=how]:checked').value === CONFIG.shipLabel;
      total.textContent = ship && shipping > 0
        ? 'Total: ' + money(b.price + shipping) + ' (' + money(b.price) + ' + ' + money(shipping) + ' shipping), plus any sales tax.'
        : 'Total: ' + money(b.price) + ', plus any sales tax.';
    }
    var err = el('p', { class: 'err', role: 'alert' });
    var send = el('button', { class: 'btn', type: 'submit', text: 'Send request' });
    var form = el('form', { novalidate: 'novalidate' }, [
      el('label', { class: 'f' }, ['Your name', name]),
      el('label', { class: 'f' }, ['Email', email]),
      el('fieldset', { onchange: function () { updateTotal(); } }, [el('legend', { text: choices.length > 1 ? 'How would you like to get it?' : 'This book is available by shipping only.' }), el('div', { class: 'choices' }, radios)]),
      total,
      el('label', { class: 'f' }, ['Anything we should know? (optional)', msg]),
      err, send,
      // Andy, 2026-12-17. A shipping-only book leaves out the pickup part.
      el('p', { class: 'small', text: 'Please note: on rare occasions, a book may sell in the store before the site updates, so a request does not guarantee availability. No payment now. ' + (b.pickup ? 'In-store pickup: pay at the store. ' : '') + 'Shipping: we’ll email you a payment link.' })
    ]);
    updateTotal();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      err.textContent = '';
      if (!name.value.trim()) { err.textContent = 'Please add your name.'; name.focus(); return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.value.trim())) { err.textContent = 'Please check your email address.'; email.focus(); return; }
      var how = form.querySelector('input[name=how]:checked').value;
      var data = new URLSearchParams();
      data.append(CONFIG.entries.sku, b.sku);
      data.append(CONFIG.entries.name, name.value.trim());
      data.append(CONFIG.entries.email, email.value.trim());
      data.append(CONFIG.entries.how, how);
      if (msg.value.trim()) data.append(CONFIG.entries.message, msg.value.trim());
      send.disabled = true; send.textContent = 'Sending…';
      // Google Forms doesn't allow reading the reply from another site, so a
      // network failure is the only error we can see.
      fetch(CONFIG.formAction, { method: 'POST', mode: 'no-cors', body: data }).then(function () {
        requested[b.sku] = 1;
        try { sessionStorage.setItem('chRequested', JSON.stringify(requested)); } catch (e2) { /* private mode */ }
        body.innerHTML = '';
        body.appendChild(el('div', { class: 'done' }, [
          el('strong', { text: 'Got it. It’s on hold for you.' }),
          el('p', { text: how === CONFIG.shipLabel
            ? 'We’ll email you within a day with a payment link for the book and shipping.'
            : 'We’ll email you within a day to arrange pickup. You pay at the store.' }),
          el('button', { class: 'btn ghost', type: 'button', text: 'Keep browsing', onclick: closeDialog })
        ]));
        body.querySelector('button').focus();
        render(); renderFeatured();
      }).catch(function () {
        send.disabled = false; send.textContent = 'Send request';
        err.textContent = 'That didn’t go through. Check your connection and try again, or call us at ' + CONFIG.phone + '.';
      });
    });
    return form;
  }

  // ---------- want list (2026-12-23) ----------
  function wantReady() { return !!(CONFIG.wantOn && CONFIG.formAction); }
  function postForm(code, name, email, message) {
    var data = new URLSearchParams();
    data.append(CONFIG.entries.sku, code);
    data.append(CONFIG.entries.name, name);
    data.append(CONFIG.entries.email, email);
    data.append(CONFIG.entries.how, CONFIG.pickupLabel); // the form wants an answer here; Colophon ignores it for these
    data.append(CONFIG.entries.message, message);
    return fetch(CONFIG.formAction, { method: 'POST', mode: 'no-cors', body: data });
  }
  // Books already here that match what they type (Andy, 2026-12-23: "show it
  // on the form"). The same rules Colophon uses for the emails
  // (wantMatchLevel_ in UsedCustomerRequests.js): capitals, accents and
  // punctuation ignored, initials run together (J.R.R. = JRR), little words
  // skipped, small typos allowed, "Title by Author" split in two. Keep the
  // two copies the same.
  var WANT_SKIP = { the: 1, a: 1, an: 1, and: 1, of: 1, by: 1 };
  function wantWords(s) {
    var t = String(s || '').toLowerCase();
    if (t.normalize) t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    t = t.replace(/['\u2019]/g, '');
    var out = [];
    t.replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).forEach(function (w) {
      var last = out.length - 1, single = w.length === 1 && /[a-z]/.test(w);
      if (single && last >= 0 && out[last].single) { out[last].w += w; return; }
      out.push({ w: w, single: single });
    });
    return out.map(function (x) { return x.w; });
  }
  function keyWords(s) { return wantWords(s).filter(function (w) { return !WANT_SKIP[w]; }); }
  function distance(a, b, max) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var d = [], i, j;
    for (i = 0; i <= a.length; i++) d[i] = [i];
    for (j = 0; j <= b.length; j++) d[0][j] = j;
    for (i = 1; i <= a.length; i++) {
      for (j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  }
  function wordLevel(w, have) {
    if (have.indexOf(w) !== -1) return 2;
    if (w.length < 4 || /^\d+$/.test(w)) return 0;
    var level = 0;
    have.forEach(function (h) {
      if (level === 2 || h.length < 4 || /^\d+$/.test(h)) return;
      var n = distance(w, h, 2), m = Math.min(w.length, h.length);
      if (n === 1 && m >= 6) level = 2;
      else if (n === 1 || (n === 2 && m >= 8)) level = Math.max(level, 1);
    });
    return level;
  }
  function wordsLevel(need, have) {
    if (!need.length || need.join('').length < 3) return 0;
    var level = 2;
    for (var k = 0; k < need.length; k++) { var l = wordLevel(need[k], have); if (!l) return 0; level = Math.min(level, l); }
    return level;
  }
  function splitBy(text) {
    var m = /^(.*\S)\s+by\s+(\S.*)$/i.exec(String(text || '').trim());
    if (!m || keyWords(m[1]).join('').length < 2 || keyWords(m[2]).join('').length < 3) return null;
    return { title: m[1], author: m[2] };
  }
  // 2 sure, 1 maybe, 0 no.
  function matchLevel(text, b) {
    var title = wantWords(b.title), author = wantWords(b.author), by = splitBy(text);
    if (by) {
      var bt = wordsLevel(keyWords(by.title), title), ba = wordsLevel(keyWords(by.author), author);
      if (bt && ba) return Math.min(bt, ba);
      return wordsLevel(keyWords(text), title.concat(author)) ? 1 : 0;
    }
    return wordsLevel(keyWords(text), title.concat(author));
  }
  function haveNow(text) {
    var digits = String(text || '').replace(/[^0-9Xx]/g, '');
    if (/^[\d\sXx-]+$/.test(String(text || '').trim()) && (digits.length === 10 || digits.length === 13)) {
      return books.filter(function (b) { return !requested[b.sku] && b.isbn && b.isbn.toUpperCase() === digits.toUpperCase(); });
    }
    var scored = [];
    books.forEach(function (b) {
      if (requested[b.sku]) return;
      var l = matchLevel(text, b);
      if (l) scored.push({ b: b, l: l });
    });
    // Sure matches first, then close ones (a typo away).
    return scored.sort(function (x, y) { return y.l - x.l || SORTS.title(x.b, y.b); }).map(function (x) { return x.b; });
  }
  function haveBox(text, after) {
    var list = haveNow(text);
    if (!list.length) return null;
    var shownList = list.slice(0, 5);
    return el('div', { class: 'have', role: 'status' }, [
      el('strong', { text: list.length === 1 ? 'We have one here now:' : 'We have ' + list.length + ' here now:' }),
      el('ul', {}, shownList.map(function (b) {
        return el('li', {}, [el('button', { class: 'link', type: 'button', text: b.title + (b.author ? ' by ' + b.author : '') + ', ' + money(b.price), onclick: function () { openDialog(b); } })]);
      }).concat(list.length > shownList.length ? [el('li', {}, [el('button', { class: 'link', type: 'button', text: 'See all ' + list.length, onclick: function () { $('q').value = text; $('q2').value = ''; setQuery(text); setTimeout(function () { document.querySelector('.band').scrollIntoView({ block: 'start' }); }, 200); } })])] : [])),
      el('p', { class: 'small', style: 'margin-top:6px', text: after })
    ]);
  }

  function wantForm(prefill) {
    var box = $('wantbox');
    box.innerHTML = '';
    var name = el('input', { type: 'text', name: 'name', autocomplete: 'name', required: 'required' });
    var email = el('input', { type: 'email', name: 'email', autocomplete: 'email', required: 'required' });
    var what = el('input', { type: 'text', name: 'what', maxlength: '200', required: 'required', placeholder: 'Donna Tartt, or The Secret History' });
    if (prefill) what.value = prefill;
    var err = el('p', { class: 'err', role: 'alert' });
    var send = el('button', { class: 'btn', type: 'submit', text: 'Email me when it comes in' });
    var have = el('div');
    var haveTimer = null;
    function showHave() {
      have.innerHTML = '';
      var box = haveBox(what.value, 'You can still sign up below to hear about other copies.');
      if (box) have.appendChild(box);
    }
    what.addEventListener('input', function () { clearTimeout(haveTimer); haveTimer = setTimeout(showHave, 350); });
    var form = el('form', { novalidate: 'novalidate' }, [
      el('label', { class: 'f' }, ['Author or title', what]),
      have,
      el('label', { class: 'f' }, ['Your name', name]),
      el('label', { class: 'f' }, ['Email', email]),
      err, send,
      el('p', { class: 'small', text: 'We’ll only email you about books that match, and every email has a link to stop.' })
    ]);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      err.textContent = '';
      var w = what.value.replace(/\s+/g, ' ').trim();
      if (w.replace(/[^A-Za-z0-9]/g, '').length < 3) { err.textContent = 'Please add an author or title.'; what.focus(); return; }
      if (!name.value.trim()) { err.textContent = 'Please add your name.'; name.focus(); return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.value.trim())) { err.textContent = 'Please check your email address.'; email.focus(); return; }
      send.disabled = true; send.textContent = 'Sending…';
      postForm('WANT', name.value.trim(), email.value.trim(), w).then(function () {
        box.innerHTML = '';
        box.appendChild(el('div', { class: 'done', role: 'status' }, [
          el('strong', { text: 'You’re on the list.' }),
          el('p', { text: 'When ' + (haveNow(w).length ? 'another' : 'a') + ' used copy matching “' + w + '” goes up here, we’ll email you a link to it.' }),
          haveBox(w, 'These are here now. Open one to request it.'),
          el('button', { class: 'btn ghost', type: 'button', text: 'Add another', onclick: function () { wantForm(''); } })
        ]));
      }).catch(function () {
        send.disabled = false; send.textContent = 'Email me when it comes in';
        err.textContent = 'That didn’t go through. Check your connection and try again, or call us at ' + CONFIG.phone + '.';
      });
    });
    box.appendChild(form);
    if (prefill) showHave();
    return what;
  }
  function showWant(prefill) {
    var what = wantForm(prefill);
    $('want').scrollIntoView({ block: 'start' });
    what.focus({ preventScroll: true });
  }
  // From an email: #b=U123 opens that book; #stop=CODE&e=EMAIL stops that want.
  function hashParams(h) {
    var out = {};
    h.replace(/^#/, '').split('&').forEach(function (p) {
      var i = p.indexOf('=');
      if (i > 0) { try { out[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); } catch (e) { /* bad link */ } }
    });
    return out;
  }
  function notice(text) {
    var n = el('div', { class: 'notice', role: 'status', text: text });
    var main = document.querySelector('main');
    main.insertBefore(n, main.firstChild);
    n.scrollIntoView({ block: 'center' });
  }
  function handleEmailLink() {
    var p = hashParams(location.hash);
    if (p.stop) {
      history.replaceState(null, '', location.pathname + location.search);
      applyHash();
      if (!wantReady() || !/^[a-f0-9]{8,32}$/i.test(p.stop) || !p.e) { notice('That link didn’t work. To stop these emails, reply to one and we’ll take you off the list.'); return true; }
      postForm('STOP', 'Stop link', p.e, p.stop).then(function () {
        notice('Done. You won’t get any more emails about that search. You can sign up again any time at the bottom of this page.');
      }).catch(function () {
        notice('That didn’t go through. Check your connection and open the link again, or reply to the email and we’ll take you off the list.');
      });
      return true;
    }
    if (p.b) {
      history.replaceState(null, '', location.pathname + location.search);
      var hit = books.filter(function (b) { return b.sku === p.b; })[0];
      applyHash();
      if (hit && !requested[hit.sku]) openDialog(hit);
      else notice('Sorry, that book has just sold or is on hold for someone else. Search below for others like it.');
      return true;
    }
    return false;
  }

  // Visits (once per browser session) and searches that found nothing.
  // No names, emails or anything else about the visitor is sent.
  function logActivity(event, search) {
    var a = CONFIG.activity;
    if (!a || !a.formAction || !a.event) return;
    var data = new URLSearchParams();
    data.append(a.event, event);
    if (search && a.search) data.append(a.search, search.slice(0, 80));
    fetch(a.formAction, { method: 'POST', mode: 'no-cors', body: data }).catch(function () { /* never bother the visitor */ });
  }
  function once(key) {
    try { if (sessionStorage.getItem(key)) return false; sessionStorage.setItem(key, '1'); } catch (e) { /* private mode: still count */ }
    return true;
  }
  if (once('chVisit')) logActivity('visit');
  var missTimer = null;
  function maybeLogMiss() {
    clearTimeout(missTimer);
    var q = query;
    if (q.length < 3 || !books.length) return;
    missTimer = setTimeout(function () {
      if (q !== query || books.filter(matches).length) return; // still typing, or found something
      if (once('chMiss:' + q)) logActivity('search-none', q);
    }, 1500);
  }

  // Search at the top and the bottom (Andy, 2026-12-22). Both search all the
  // books, or the open category. Typing in the bottom box carries on in the
  // top one, where the results start.
  var timer = null;
  function setQuery(v) {
    clearTimeout(timer);
    timer = setTimeout(function () {
      var was = isHome();
      query = v.trim().toLowerCase(); shown = CONFIG.pageSize; render(); maybeLogMiss();
      if (was !== isHome()) window.scrollTo(0, Math.min(window.scrollY, $('q').getBoundingClientRect().top + window.scrollY - 12));
    }, 120);
  }
  $('q').addEventListener('input', function (e) { $('q2').value = e.target.value; setQuery(e.target.value); });
  $('q2').addEventListener('input', function (e) {
    var q = $('q'); q.value = e.target.value; e.target.value = '';
    q.focus(); q.setSelectionRange(q.value.length, q.value.length);
    q.scrollIntoView({ block: 'center' });
    setQuery(q.value);
  });
  $('more').addEventListener('click', function () { shown += CONFIG.pageSize; render(); });
  $('sort').addEventListener('change', function (e) { sortBy = e.target.value; shown = CONFIG.pageSize; render(); });
  $('max').addEventListener('change', function (e) { maxPrice = Number(e.target.value) || 0; shown = CONFIG.pageSize; render(); });

  // Views live in the address so Back works and a category can be linked:
  // (none) home, #browse home at the menu, #all every book, #c=Name a category.
  function applyHash() {
    var h = location.hash, scrollTo = null;
    cat = 'All'; showAll = false;
    if (h === '#all') { showAll = true; scrollTo = 'rtitle'; }
    else if (h.indexOf('#c=') === 0) { try { cat = decodeURIComponent(h.slice(3)) || 'All'; } catch (e) { cat = 'All'; } showAll = cat !== 'All'; scrollTo = 'rtitle'; }
    else if (h === '#browse') scrollTo = 'browse-h';
    if (scrollTo === 'browse-h' || cat !== 'All') { query = ''; $('q').value = ''; $('q2').value = ''; }
    shown = CONFIG.pageSize;
    render();
    if (scrollTo) {
      var t = $(scrollTo);
      // Results: keep the top search box in view above the heading.
      (scrollTo === 'rtitle' ? document.querySelector('.band') : t).scrollIntoView({ block: 'start' });
      t.focus({ preventScroll: true });
    }
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-go]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    if (location.hash !== a.getAttribute('data-go')) history.pushState(null, '', a.getAttribute('data-go'));
    applyHash();
  });
  window.addEventListener('popstate', applyHash);

  // Changes every 10 minutes so browsers pick up new books without hammering the CDN.
  fetch('data/catalog.json?v=' + Math.floor(Date.now() / 6e5)).then(function (r) {
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }).then(function (data) {
    shipping = Number(data.shipping) || 0;
    // Books with no photo never show (Andy, 2026-12-23). Colophon leaves them
    // out of the catalog; this also covers a catalog published before that.
    books = (data.books || []).filter(function (b) { return b && b.sku && b.title && b.price > 0 && hasPhoto(b); });
    order = Array.isArray(data.categories) ? data.categories : null;
    loaded = true;
    if (wantReady()) { $('want').hidden = false; wantForm(''); }
    if (!handleEmailLink()) applyHash();
  }).catch(function () {
    $('home').hidden = true; $('results').hidden = false;
    $('count').textContent = '';
    $('grid').appendChild(el('div', { class: 'empty', style: 'grid-column:1/-1' }, [
      'Our used books are being updated. Please check back soon, or call us at ' + CONFIG.phone + '.']));
  });
})();
