// SPDX-License-Identifier: GPL-3.0-or-later
//
// All UI logic for TECH4NEWBS Apps. No frameworks, no network access.
// The list itself comes from apps.json (handed over by the Java shell).
// The only things this script can ask the Java side to do are the calls
// on `window.Android` below, and every one of them takes an app id from
// apps.json or a fixed key, never a URL.
(function () {
  'use strict';

  var bridge = window.Android || null; // null when previewed in a desktop browser
  var data = null;
  var state = { category: 'all', query: '', view: 'apps' };
  var sheetOpen = false;
  var toastTimer = 0;

  // ---------- tiny DOM helpers ----------

  function $(sel, root) { return (root || document).querySelector(sel); }

  function h(tag, attrs) {
    var node = document.createElement(tag);
    var i;
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.indexOf('on') === 0) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    });
    for (i = 2; i < arguments.length; i++) {
      var kid = arguments[i];
      if (kid === null || kid === undefined || kid === false) continue;
      if (Array.isArray(kid)) kid.forEach(append); else append(kid);
    }
    function append(k) { node.appendChild(typeof k === 'string' ? document.createTextNode(k) : k); }
    return node;
  }

  var ICONS = {
    download: 'M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14',
    copy: 'M9 9h10v11H9zM5 15V4h10',
    external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
    grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.6 9.6a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1.1.9-1.1 1.6M12 17h.01',
    info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7.5h.01',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    close: 'M6 6l12 12M18 6L6 18',
    tag: 'M3.5 12.6V4.5a1 1 0 0 1 1-1h8.1l8 8a1 1 0 0 1 0 1.4l-7.7 7.7a1 1 0 0 1-1.4 0zM8 8h.01'
  };

  function icon(name) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    var p = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', ICONS[name]);
    svg.appendChild(p);
    var wrap = h('span', { class: 'ico' });
    wrap.appendChild(svg);
    return wrap;
  }

  function fillIcons(root) {
    var slots = (root || document).querySelectorAll('[data-icon]');
    Array.prototype.forEach.call(slots, function (s) {
      s.appendChild(icon(s.getAttribute('data-icon')).firstChild);
    });
  }

  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2200);
  }

  // ---------- bridge wrappers (safe in desktop preview) ----------

  function openObtainium(app) {
    if (!bridge) { toast('Preview: would open Obtainium'); return; }
    if (!bridge.openObtainium(app.id)) showMissingObtainium();
  }
  function copyLink(app, kind, label) {
    if (!bridge) { toast('Preview: would copy the ' + label); return; }
    if (bridge.copyLink(app.id, kind)) toast('Copied ' + label);
  }
  function openSource(app) { if (bridge) bridge.openSource(app.id); else toast('Preview: would open the source page'); }
  function openWebsite(app) { if (bridge) bridge.openWebsite(app.id); else toast('Preview: would open the website'); }
  function openFixed(key) { if (bridge) bridge.openFixed(key); else toast('Preview: would open ' + key); }
  // groupId is a category id, or 'all' for the whole list.
  function openManyInObtainium(groupId) {
    if (!bridge) { toast('Preview: would add these apps to Obtainium'); return; }
    if (!bridge.openManyInObtainium(groupId)) showMissingObtainium();
  }
  function openDownload(app) {
    if (!bridge) { toast('Preview: would download the latest ' + app.name); return; }
    if (bridge.openDownload(app.id)) toast('Downloading the latest ' + app.name + '…');
  }
  function openFdroid(app) {
    if (!bridge) { toast('Preview: would open F-Droid'); return; }
    if (!bridge.openFdroid(app.id)) toast('F-Droid isn’t installed, so its website opened instead');
  }
  function obtainiumInstalled() { return bridge ? bridge.obtainiumInstalled() : false; }

  // ---------- data ----------

  function findApp(id) {
    var i, j, cat, app;
    for (i = 0; i < data.categories.length; i++) {
      cat = data.categories[i];
      for (j = 0; j < cat.apps.length; j++) {
        app = cat.apps[j];
        if (app.id === id) return { app: app, cat: cat, rank: j + 1 };
      }
    }
    return null;
  }

  // Lets a long fingerprint wrap between bytes instead of mid-byte (display only).
  function breakable(s) { return s.replace(/:/g, ':​'); }

  function hostOf(url) { return url.replace(/^https:\/\//, '').replace(/\/.*$/, ''); }

  function repoIsSet() {
    var r = data.meta && data.meta.repo;
    return !!r && r.indexOf('YOUR-GITHUB-USERNAME') === -1;
  }

  // ---------- apps view ----------

  function matches(app, q) {
    return !q || app.name.toLowerCase().indexOf(q) !== -1 || app.summary.toLowerCase().indexOf(q) !== -1;
  }

  // Each app's icon is bundled as www/icons/<id>.png. If one is missing, its first letter shows.
  function avatar(app, rank) {
    var a = h('div', { class: 'avatar', 'aria-hidden': 'true' },
      h('span', { class: 'letter', text: app.name.charAt(0).toUpperCase() }));
    var img = h('img', { src: 'icons/' + (app.icon || app.id) + '.png', alt: '', decoding: 'async' });
    img.addEventListener('load', function () { a.classList.add('has-icon'); });
    img.addEventListener('error', function () { if (img.parentNode) img.parentNode.removeChild(img); });
    a.appendChild(img);
    if (rank) a.appendChild(h('span', { class: 'rank' + (rank === 1 ? ' first' : ''), text: String(rank) }));
    return a;
  }

  function renderChips() {
    var box = $('#chips');
    box.textContent = '';
    var all = [{ id: 'all', title: 'All' }].concat(data.categories);
    all.forEach(function (c) {
      box.appendChild(h('button', {
        class: 'chip', role: 'tab', 'aria-selected': String(state.category === c.id),
        onclick: function () { state.category = c.id; renderChips(); renderList(); $('#view-apps').scrollTop = 0; }
      }, c.title));
    });
  }

  // "Add all to Obtainium" at the top of the list: every app, or the selected section's.
  function bulkAdd(q) {
    if (q) return null;
    var cats = data.categories.filter(function (c) { return state.category === 'all' || state.category === c.id; });
    var n = 0;
    cats.forEach(function (c) { c.apps.forEach(function (a) { if (a.kind === 'app') n++; }); });
    if (n < 2) return null;
    var label = state.category === 'all'
      ? 'Add all ' + n + ' apps to Obtainium'
      : 'Add all ' + n + ' ' + cats[0].title + ' apps to Obtainium';
    return h('div', { class: 'bulk' },
      h('button', { class: 'btn primary block-btn', onclick: function () { openManyInObtainium(state.category); } },
        icon('download'), label),
      h('p', { class: 'fine', text: 'Obtainium asks before adding them. Nothing is installed until you install the ones you want from Obtainium’s list.' }));
  }

  function renderList() {
    var box = $('#list');
    var q = state.query.trim().toLowerCase();
    var shown = 0;
    box.textContent = '';
    var bulk = bulkAdd(q);
    if (bulk) box.appendChild(bulk);

    data.categories.forEach(function (cat) {
      if (state.category !== 'all' && state.category !== cat.id) return;
      var rows = [];
      cat.apps.forEach(function (app, idx) {
        if (matches(app, q)) rows.push({ app: app, rank: idx + 1 });
      });
      if (!rows.length) return;
      shown += rows.length;
      var promos = !q && cat.promos && cat.promos.length
        ? h('div', { class: 'promos' }, cat.promos.map(promo)) : null;
      var list = h('ul', { class: 'cards' });
      rows.forEach(function (r) { list.appendChild(card(r.app, r.rank)); });
      box.appendChild(h('section', { class: 'section' },
        h('div', { class: 'section-head' },
          h('h2', { text: cat.title }),
          h('span', { text: rows.length + (rows.length === 1 ? ' entry' : ' entries') })),
        promos, list));
    });

    if (!shown) {
      box.appendChild(h('p', { class: 'empty', text: q ? 'Nothing matches “' + state.query.trim() + '”.' : 'The list could not be loaded.' }));
    }
  }

  var AFFILIATE = 'Affiliate link: TECH4NEWBS may earn a commission, at no extra cost to you.';

  // A box at the top of a section, such as "Need a server to self-host?". Opens meta.links[key].
  function promo(p) {
    return h('div', { class: 'promo' + (p.affiliate ? ' deal' : '') },
      h('h3', { text: p.title }),
      h('p', { text: p.text }),
      h('button', { class: 'btn ' + (p.affiliate ? 'gold' : 'primary'), onclick: function () { openFixed(p.link); } },
        icon('external'), p.button),
      p.affiliate ? h('p', { class: 'fine', text: AFFILIATE }) : null);
  }

  function card(app, rank) {
    var isSetting = app.kind === 'setting';
    var main = h('button', { class: 'card-main', 'aria-label': app.name + ', ' + app.summary, onclick: function () { openDetails(app.id); } },
      avatar(app, rank),
      h('div', { class: 'card-text' },
        h('div', { class: 'card-name' }, h('span', { text: app.name }),
          isSetting ? h('span', { class: 'pill', text: 'Setting' }) : null,
          app.offer ? h('span', { class: 'pill deal', text: 'Deal' }) : null),
        h('p', { class: 'card-sum', text: app.summary })));
    var act = h('button', {
      class: 'act',
      'aria-label': isSetting ? 'Open ' + app.name + ' website'
        : app.download ? 'Download the latest ' + app.name : 'Open ' + app.name + ' in Obtainium',
      onclick: function () {
        if (isSetting) openWebsiteOrSource(app);
        else if (app.download) openDownload(app);
        else openObtainium(app);
      }
    }, icon(isSetting ? 'external' : 'download'));
    return h('li', { class: 'card' }, main, act);
  }

  function openWebsiteOrSource(app) { if (app.website) openWebsite(app); else openSource(app); }

  // ---------- details sheet ----------

  function openSheet(nodes) {
    var body = $('#sheet-body');
    body.textContent = '';
    nodes.forEach(function (n) { body.appendChild(n); });
    body.scrollTop = 0;
    $('#scrim').hidden = false;
    $('#sheet').hidden = false;
    // next frame so the transition runs
    requestAnimationFrame(function () {
      $('#scrim').classList.add('on');
      $('#sheet').classList.add('on');
    });
    sheetOpen = true;
  }

  function closeSheet() {
    if (!sheetOpen) return;
    sheetOpen = false;
    $('#scrim').classList.remove('on');
    $('#sheet').classList.remove('on');
    setTimeout(function () {
      if (sheetOpen) return;
      $('#scrim').hidden = true;
      $('#sheet').hidden = true;
    }, 240);
  }

  function copyRow(label, value, onCopy) {
    return h('div', { class: 'kv' },
      h('span', { class: 'label', text: label }),
      h('span', { class: 'mono', text: value }),
      h('button', { class: 'icon-btn', 'aria-label': 'Copy ' + label, onclick: onCopy }, icon('copy')));
  }

  function openDetails(id) {
    var hit = findApp(id);
    if (!hit) return;
    var app = hit.app;
    var isSetting = app.kind === 'setting';
    var nodes = [];

    nodes.push(h('div', { class: 'sheet-head' },
      avatar(app, 0),
      h('div', null,
        h('h2', { text: app.name }),
        h('p', { text: '#' + hit.rank + ' in ' + hit.cat.title }))));
    nodes.push(h('p', { class: 'sheet-sum', text: app.summary }));

    if (app.note) nodes.push(h('div', { class: 'callout' }, h('p', { text: app.note })));
    if (app.howto && app.howto.length) {
      nodes.push(h('div', { class: 'callout' }, app.howto.map(function (t) { return h('p', { text: t }); })));
    }

    if (isSetting) {
      nodes.push(h('button', { class: 'btn primary block-btn', onclick: function () { openWebsiteOrSource(app); } },
        'Open ' + hostOf(app.source.url), icon('external')));
    } else {
      nodes.push(copyRow('Source', app.source.url, function () { copyLink(app, 'source', 'source address'); }));
      if (app.download) {
        nodes.push(h('button', { class: 'btn primary block-btn', onclick: function () { openDownload(app); } },
          icon('download'), 'Download latest APK'));
      }
      nodes.push(h('button', { class: 'btn block-btn' + (app.download ? '' : ' primary'), onclick: function () { openObtainium(app); } },
        icon('download'), 'Open in Obtainium'));
      if (app.fdroid) {
        nodes.push(h('button', { class: 'btn block-btn', onclick: function () { openFdroid(app); } },
          icon('download'), 'Install from F-Droid'));
      }
      nodes.push(h('div', { class: 'row', 'aria-label': 'More' },
        h('button', { class: 'btn', onclick: function () { copyLink(app, 'obtainium', 'Obtainium link'); } }, icon('copy'), 'Copy link'),
        h('button', { class: 'btn', onclick: function () { openSource(app); } }, icon('external'), 'Source page')));
      if (app.website) {
        nodes.push(h('button', { class: 'btn block-btn', onclick: function () { openWebsite(app); } },
          icon('external'), 'Website'));
      }
    }
    if (app.offer) {
      var o = app.offer;
      nodes.push(h('div', { class: 'offer' },
        h('h3', { text: o.title }),
        h('p', { text: o.text }),
        h('button', { class: 'btn gold', onclick: function () { openFixed(o.link); } }, icon('external'), o.button),
        o.affiliate ? h('p', { class: 'fine', text: AFFILIATE }) : null));
    }
    openSheet(nodes);
  }

  function showMissingObtainium() {
    openSheet([
      h('div', { class: 'block' },
        h('h3', { text: 'Obtainium isn’t installed' }),
        h('p', { text: 'This list hands every app to Obtainium, which does the installing and updating. Install it once, then come back and tap again.' })),
      h('button', { class: 'btn primary block-btn', onclick: function () { openFixed('obtainium'); } }, icon('download'), 'Download Obtainium'),
      h('button', { class: 'btn block-btn', onclick: function () { closeSheet(); show('guide'); } }, 'Read the how-to')
    ]);
  }

  // ---------- discounts view ----------

  function renderDeals() {
    var box = $('#deals');
    box.textContent = '';
    box.appendChild(h('div', { class: 'callout win' },
      h('p', null, h('strong', { text: 'Using these links is a win-win. ' }),
        'You get a discount, and the channel earns a small commission that helps me keep making helpful guides. It costs you nothing extra.')));
    (data.deals || []).forEach(function (d) {
      box.appendChild(h('div', { class: 'deal' },
        h('div', { class: 'deal-head' },
          avatar(d, 0),
          h('div', null, h('h3', { text: d.name }), h('span', { class: 'deal-type', text: d.type }))),
        h('p', { text: d.pitch }),
        h('button', { class: 'btn gold', onclick: function () { openFixed(d.link); } }, icon('external'), d.button)));
    });
    box.appendChild(h('p', { class: 'fine', text: 'These are affiliate links: TECH4NEWBS may earn a commission when you sign up, at no extra cost to you.' }));
  }

  // ---------- guide view ----------

  function step(n, title, paras, extras) {
    return h('div', { class: 'step' },
      h('div', { class: 'step-n', text: String(n) }),
      h('div', null,
        h('h3', { text: title }),
        paras.map(function (t) { return h('p', { text: t }); }),
        extras || null));
  }

  function renderGuide() {
    var box = $('#guide');
    var installed = obtainiumInstalled();
    var n = 0;
    box.textContent = '';

    var status = bridge
      ? h('div', { class: 'status ' + (installed ? 'ok' : 'no') }, installed ? icon('check') : null, installed ? 'Obtainium is installed' : 'Obtainium not found on this phone')
      : null;

    box.appendChild(step(++n, 'Install Obtainium', [
      'Obtainium installs and updates apps straight from their developers. You only install it once.',
      'The button downloads the newest stable version from Obtainium’s GitHub. Open the download and tap Install.',
      'Your browser may warn that the file might be harmful. That’s normal for downloads from GitHub’s file server: tap Download anyway, then check it in the next step.'
    ], h('div', null, status, h('button', { class: 'btn primary', onclick: function () { openFixed('obtainium'); } }, icon('download'), 'Download Obtainium'))));

    var fp = data.meta && data.meta.obtainiumCertSha256;
    box.appendChild(step(++n, 'Check it’s genuine', [
      'Optional but worth it. Install AppVerifier, then compare Obtainium’s signing certificate with the SHA-256 its developer publishes:'
    ], h('div', null,
      fp ? h('div', { class: 'kv' }, h('span', { class: 'mono', text: breakable(fp) }),
        h('button', { class: 'icon-btn', 'aria-label': 'Copy fingerprint', onclick: function () { copyText(fp, 'fingerprint'); } }, icon('copy'))) : null,
      h('button', { class: 'btn', onclick: function () { openFixed('appverifier'); } }, icon('external'), 'Get AppVerifier'))));

    box.appendChild(step(++n, 'Add an app', [
      'On the Apps tab, tap the arrow next to any app. Obtainium opens with that app’s address filled in. Tap Add, then Install.',
      'Want lots of them? Tap Add all … to Obtainium at the top of the Apps tab (or of a section, after picking it above). Obtainium imports them in one go, and you install the ones you want from its list.'
    ]));

    box.appendChild(step(++n, 'Allow installs, once', [
      'The first time, Android asks whether Obtainium may install apps. Allow it for Obtainium only.'
    ]));

    box.appendChild(step(++n, 'Use one source per app', [
      'The arrow gets each app straight from its developer, through Obtainium. If you prefer F-Droid, open the app’s card and tap Install from F-Droid instead.',
      'F-Droid builds and the developer’s own builds are usually signed with different keys, so they can’t update each other. Pick one source per app. If you already have an app from another source, uninstall it first.'
    ]));

    box.appendChild(step(++n, 'If a link doesn’t open', [
      'Open the app’s card, copy the source address, then in Obtainium tap Add App and paste it. Some apps, like Bitwarden, need extra settings that the card explains.'
    ]));

    if (repoIsSet()) {
      box.appendChild(step(++n, 'Keep this list updated', [
        'Add this app to Obtainium too, so new versions of the list arrive like any other update.'
      ], h('button', { class: 'btn', onclick: function () {
        if (bridge) { if (!bridge.openSelf()) showMissingObtainium(); } else toast('Preview: would add this app to Obtainium');
      } }, icon('download'), 'Add this app to Obtainium')));
    }
  }

  function copyText(text, label) {
    if (!bridge) { toast('Preview: would copy the ' + label); return; }
    if (bridge.copyText(text)) toast('Copied ' + label);
  }

  // ---------- about view ----------

  function block(title, paras, extras) {
    return h('div', { class: 'block' }, h('h3', { text: title }), paras.map(function (t) { return h('p', { text: t }); }), extras || null);
  }

  function renderAbout() {
    var box = $('#about');
    var meta = data.meta || {};
    var version = bridge ? bridge.versionName() : 'preview';
    box.textContent = '';

    box.appendChild(block('What this is', [
      'A short, ranked list of the apps I use, with one tap to add each of them to Obtainium. It doesn’t host or download any apps itself.',
      'The order inside each category is my order: number one is the one I’d tell a friend to try first.'
    ]));

    box.appendChild(block('Privacy', [
      'No ads, no accounts, no analytics. This app has no internet permission, so it can’t send anything anywhere. When you tap a button it hands a link to Obtainium, F-Droid or your browser, and that is all.',
      'A few buttons, marked as affiliate links, open deals that support the channel. Using them is entirely optional.'
    ]));

    var certNode = meta.certSha256
      ? h('div', { class: 'kv' }, h('span', { class: 'mono', text: breakable(meta.certSha256) }),
        h('button', { class: 'icon-btn', 'aria-label': 'Copy fingerprint', onclick: function () { copyText(meta.certSha256, 'fingerprint'); } }, icon('copy')))
      : h('p', { text: 'Not published yet.' });
    box.appendChild(block('Check this app', [
      'Every release is signed with one key. In AppVerifier, compare this SHA-256 with the fingerprint TECH4NEWBS publishes outside this app:'
    ], certNode));

    var links = [];
    if (repoIsSet()) links.push(h('button', { class: 'btn', onclick: function () { openFixed('repo'); } }, icon('external'), 'Source code'));
    links.push(h('button', { class: 'btn', onclick: function () { openFixed('channel'); } }, icon('external'), 'YouTube'));
    links.push(h('button', { class: 'btn', onclick: function () { openFixed('site'); } }, icon('external'), 'tech4newbs.com'));
    box.appendChild(block('Open source', [
      'Licensed GPL-3.0-or-later. The Android side is one short Java file, the interface is three plain web files, and the list is a single JSON file.'
    ], h('div', { class: 'row' }, links)));

    box.appendChild(block('Credits', [
      'Obtainium by Imran Remtulla. Heading font Chunk Five by Meredith Mandel, under the SIL Open Font License 1.1.',
      'Version ' + version + (meta.updated ? ' · list updated ' + meta.updated : '')
    ]));
  }

  // ---------- navigation ----------

  function show(view) {
    state.view = view;
    ['apps', 'deals', 'guide', 'about'].forEach(function (v) { $('#view-' + v).hidden = v !== view; });
    Array.prototype.forEach.call(document.querySelectorAll('.nav-btn'), function (b) {
      if (b.getAttribute('data-view') === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if (view === 'guide') renderGuide();
    $('#view-' + view).scrollTop = 0;
    closeSheet();
  }

  // Called by the Java shell when the system Back button is pressed.
  // Returns true if the page handled it, false to let the app close.
  window.T4N = {
    back: function () {
      if (sheetOpen) { closeSheet(); return true; }
      if (state.view !== 'apps') { show('apps'); return true; }
      if (state.query || state.category !== 'all') {
        state.query = '';
        state.category = 'all';
        $('#q').value = '';
        renderChips();
        renderList();
        return true;
      }
      return false;
    }
  };

  // ---------- start ----------

  function load() {
    if (bridge) return Promise.resolve(JSON.parse(bridge.getData()));
    return fetch('../apps.json').then(function (r) { return r.json(); });
  }

  function start(parsed) {
    data = parsed;
    fillIcons();
    renderChips();
    renderList();
    renderAbout();
    renderDeals();
    $('#q').addEventListener('input', function (e) { state.query = e.target.value; renderList(); });
    $('#scrim').addEventListener('click', closeSheet);
    Array.prototype.forEach.call(document.querySelectorAll('.nav-btn'), function (b) {
      b.addEventListener('click', function () { show(b.getAttribute('data-view')); });
    });
  }

  load().then(start).catch(function () {
    data = { meta: {}, categories: [] };
    fillIcons();
    renderList();
  });
})();
