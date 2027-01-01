/* الشوط التالت — تطبيق الويب (v2)
   توقعات + ترتيب عام على Supabase + واجهة جديدة */
(function () {
  'use strict';

  /* ================= إعدادات ================= */
  var CFG = (typeof SHAWT_CONFIG !== 'undefined') ? SHAWT_CONFIG : { supabase: { url: '', key: '' } };
  var SB = CFG.supabase || { url: '', key: '' };

  var view = document.getElementById('view');
  var player = document.getElementById('player');
  var playerFrame = document.getElementById('player-frame');
  var playerTitle = document.getElementById('player-title');
  var playerLinks = document.getElementById('player-links');
  var sheetWrap = document.getElementById('sheet');
  var sheetBody = document.getElementById('sheet-body');
  var toastEl = document.getElementById('toast');
  var tabDot = document.getElementById('tab-dot');
  var deferredPrompt = null;

  var state = {
    topic: 'الكل',
    q: '',
    ptab: 'mine',
    ntab: 'zamalek',
    mtab: 'games',
    ratingsState: 'idle',
    rateMatch: '',
    ratingSummary: null,
    gcat: 'الكل',
    board: null,          // { rows, at }
    boardState: 'idle',   // idle | loading | ready | error
    boardError: '',
    saving: false
  };

  /* ================= أدوات ================= */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function store(key, val) {
    try {
      if (val === undefined) {
        var raw = localStorage.getItem('shawt:' + key);
        return raw ? JSON.parse(raw) : null;
      }
      if (val === null) localStorage.removeItem('shawt:' + key);
      else localStorage.setItem('shawt:' + key, JSON.stringify(val));
    } catch (e) { }
    return null;
  }
  function deviceId() {
    var id = store('device');
    if (!id) {
      id = 'd-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
      store('device', id);
    }
    return id;
  }
  function fmtDate(iso) {
    try {
      return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long' }).format(new Date(iso));
    } catch (e) { return ''; }
  }
  function fmtDay(iso) {
    try {
      return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long' }).format(new Date(iso));
    } catch (e) { return ''; }
  }
  function fmtFullDate(iso) {
    try {
      return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Africa/Cairo' })
        .format(new Date(iso));
    } catch (e) { return ''; }
  }
  function fmtClock(iso) {
    try {
      return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date(iso));
    } catch (e) { return ''; }
  }
  function thumb(id, tall) { return 'https://i.ytimg.com/vi/' + id + (tall ? '/oar2.jpg' : '/hq720.jpg'); }
  function ytUrl(id) { return 'https://www.youtube.com/watch?v=' + id; }

  function toast(msg, kind) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.className = 'toast show' + (kind ? ' ' + kind : '');
    toastEl.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      toastEl.className = 'toast';
      setTimeout(function () { toastEl.hidden = true; }, 320);
    }, 3200);
  }

  /* ================= بيانات ================= */
  var REMOTE = { list: [], state: 'idle' };

  function guessTopic(title) {
    if (title.indexOf('تحكيم') > -1 || title.indexOf('الفار') > -1) return 'تحكيم';
    if (title.indexOf('تحليل') > -1 || title.indexOf('كواليس') > -1 || title.indexOf('خطة') > -1) return 'تحليل';
    if (title.indexOf('انتقال') > -1 || title.indexOf('صفقة') > -1) return 'أخبار وانتقالات';
    return 'جديد';
  }

  function allEpisodes() {
    var seen = {}, list = [];
    EPISODES.forEach(function (e) { if (!seen[e.id]) { seen[e.id] = 1; list.push(e); } });
    REMOTE.list.forEach(function (v) {
      if (seen[v.id]) return;
      seen[v.id] = 1;
      list.push({
        id: v.id,
        t: v.t,
        d: v.d,
        topic: guessTopic(v.t),
        type: /#shorts|#short/i.test(v.t) ? 'reel' : 'ep'
      });
    });
    return list;
  }

  function episodesSorted() {
    return allEpisodes().sort(function (a, b) { return new Date(b.d) - new Date(a.d); });
  }

  function loadVideos() {
    if (!sbReady()) return;
    var cached = store('videosCache');
    if (cached && cached.list && cached.list.length) {
      REMOTE.list = cached.list;
      REMOTE.state = 'ready';
    }
    sbFetch('videos?select=video_id,title,published&order=published.desc&limit=500').then(function (rows) {
      if (!rows) return;
      var fresh = rows.map(function (r) { return { id: r.video_id, t: r.title, d: r.published }; });
      REMOTE.list = fresh;
      REMOTE.state = 'ready';
      store('videosCache', { list: fresh, at: Date.now() });
      state.videosShown = fresh.length;
      var cntEl = document.getElementById('ep-count');
      if (cntEl) cntEl.textContent = episodesSorted().length + ' فيديو';
      if (location.hash.indexOf('#/episodes') === 0) renderEpisodeList();
      else if (location.hash === '' || location.hash === '#/') route();
    }).catch(function () {
      REMOTE.state = 'error';
      /* محاولة تانية بعد شوية — العدّاد ما يفضلش ناقص لو النت اتقطع لحظة التحميل */
      setTimeout(function () { if (REMOTE.state === 'error') loadVideos(); }, 2500);
    });
  }
  function resultsMap() {
    var r = {};
    function add(m) {
      if (typeof m.hs !== 'number' || typeof m.as !== 'number') return;
      r[m.id] = { hs: m.hs, as: m.as, best: m.bestPlayer || bestByRatings(m.id) || null };
    }
    PAST_MATCHES.forEach(add);
    add(NEXT_MATCH);
    return r;
  }
  /* ================= تقييم اللاعبين ================= */
  var RATE_MIN_VOTES = 3;
  var MATCH_MINUTES = 115;

  function matchHasScore(m) {
    return !!m && Number.isFinite(m.hs) && Number.isFinite(m.as);
  }
  function matchEnded(m) {
    if (!m) return false;
    if (m.status === 'live') return false;
    if (m.status === 'finished') return matchHasScore(m);
    return matchHasScore(m);
  }
  function predictionClosed(m) {
    return !!m && (m.status === 'finished' || matchEnded(m));
  }
  function ratingSummaryFor(id) { return (state.ratingSummary && state.ratingSummary[id]) || null; }
  function bestByRatings(id) {
    var l = ratingSummaryFor(id);
    if (!l || !l.length) return null;
    if (l[0].count < RATE_MIN_VOTES) return null;
    if (l.length > 1 && l[0].avg === l[1].avg && l[1].count > l[0].count) return l[1].player;
    return l[0].player;
  }
  function summariseRatings(rows) {
    var by = {};
    (rows || []).forEach(function (r) {
      if (!r || !r.player || typeof r.rating !== 'number') return;
      var a = by[r.player] || (by[r.player] = { player: r.player, sum: 0, count: 0 });
      a.sum += r.rating; a.count++;
    });
    var list = Object.keys(by).map(function (k) { var a = by[k]; a.avg = a.sum / a.count; return a; });
    list.sort(function (a, b) { return (b.avg - a.avg) || (b.count - a.count) || a.player.localeCompare(b.player, 'ar'); });
    return list;
  }
  function loadRatings(force) {
    if (!sbReady()) return Promise.resolve(null);
    var ids = [];
    if (matchEnded(NEXT_MATCH)) ids.push(NEXT_MATCH.id);
    PAST_MATCHES.forEach(function (m) { ids.push(m.id); });
    if (!ids.length) { state.ratingSummary = state.ratingSummary || {}; return Promise.resolve(state.ratingSummary); }
    if (!force && state.ratingSummary) return Promise.resolve(state.ratingSummary);
    return sbFetch('player_ratings?select=match_id,player,rating&match_id=in.(' + ids.join(',') + ')&limit=10000')
      .then(function (rows) {
        var byMatch = {};
        (rows || []).forEach(function (r) {
          var a = byMatch[r.match_id] || (byMatch[r.match_id] = []);
          a.push(r);
        });
        var out = {};
        Object.keys(byMatch).forEach(function (k) { out[k] = summariseRatings(byMatch[k]); });
        state.ratingSummary = out;
        return out;
      })
      .catch(function () { state.ratingSummary = state.ratingSummary || {}; return state.ratingSummary; });
  }
  function ensureRatings() {
    if (state.ratingsState === 'loading') return;
    if (state.ratingSummary) return;
    state.ratingsState = 'loading';
    loadRatings(true).then(function () {
      state.ratingsState = 'ready';
      var body = document.getElementById('mtab-body');
      if (body && location.hash.indexOf('#/matches') === 0) { body.innerHTML = matchesBody(); bind(); }
    });
  }
  function matchPlayers(m) {
    if (!m) return [];
    if (m.played && m.played.length) return m.played.slice();
    var out = [];
    (m.lineup || m.players || []).forEach(function (p) { if (out.indexOf(p) < 0) out.push(p); });
    (m.likelyBack || []).forEach(function (p) { if (out.indexOf(p) < 0) out.push(p); });
    return out;
  }
  function ratingGroups(m) {
    if (m.played && m.played.length) return [{ label: 'اللي لعبوا فعلاً', names: m.played.slice() }];
    /* التشكيل الرسمي لما ينزل بياخد الأولوية على التشكيل المتوقع */
    if (m.officialLineup && m.officialLineup.length) return [{ label: 'التشكيل الرسمي', names: m.officialLineup.slice() }];
    var g = [];
    var line = m.lineup || m.players || [];
    if (line.length) g.push({ label: 'التشكيل المتوقع', names: line.slice() });
    if (m.likelyBack && m.likelyBack.length) g.push({ label: 'عائد متوقع', names: m.likelyBack.slice() });
    if (!g.length && m.squad && m.squad.length) g.push({ label: 'قايمة الفريق', names: m.squad.slice() });
    return g;
  }

  function rateMatchList() {
    var l = [NEXT_MATCH];
    PAST_MATCHES.forEach(function (m) { l.push(m); });
    return l;
  }
  function currentRateMatch() {
    var l = rateMatchList();
    for (var i = 0; i < l.length; i++) if (l[i].id === state.rateMatch) return l[i];
    for (var j = 1; j < l.length; j++) {
      if (l[j].ratingsLocked === false && matchEnded(l[j])) return l[j];
    }
    return l[0];
  }
  function canVote(m) { return !matchEnded(m) || m.ratingsLocked === false; }

  function myRatings(matchId) { var all = store('ratings') || {}; return all[matchId] || {}; }
  function setMyRating(matchId, player, score) {
    var all = store('ratings') || {};
    var m = all[matchId] || (all[matchId] = {});
    m[player] = score;
    store('ratings', all);
  }
  function pushRating(matchId, player, score) {
    if (!sbReady()) return Promise.reject(new Error('no-config'));
    var row = [{ match_id: matchId, player: player, device_id: deviceId(), rating: score }];
    return sbFetch('player_ratings?on_conflict=match_id,player,device_id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(row)
    });
  }

  function outcomeOf(hs, as) { return hs > as ? 'home' : (hs < as ? 'away' : 'draw'); }
  function pickLabel(m, pick) {
    if (!pick) return '—';
    if (pick === 'draw') return 'تعادل';
    return pick === 'home' ? m.home : m.away;
  }
  /* ٣ نقاط للنتيجة بالظبط، ١ نقطة لصاحب الفوز الصح، +١ لأحسن لاعب */
  function pointsFor(pick, hs, as, res, best) {
    if (!res) return null;
    var pts = 0;
    if (hs === res.hs && as === res.as) pts = SCORING.exact;
    else if (pick === outcomeOf(res.hs, res.as)) pts = SCORING.outcome;
    if (res.best && best && String(best).trim() === String(res.best).trim()) pts += SCORING.best;
    return pts;
  }

  function predictions() { return store('predictions') || {}; }
  function myPrediction() { return predictions()[NEXT_MATCH.id] || null; }
  function myAlias() { return store('alias') || ticketCode(false) || ''; }
  function totalPoints() {
    var preds = predictions(), res = resultsMap(), total = 0, played = 0, exact = 0;
    Object.keys(preds).forEach(function (id) {
      var p = preds[id];
      var pts = pointsFor(p.pick, p.hs, p.as, res[id], p.best);
      if (pts !== null) {
        played++; total += pts;
        if (p.hs === res[id].hs && p.as === res[id].as) exact++;
      }
    });
    return { total: total, played: played, exact: exact };
  }

  /* ================= Supabase ================= */
  function sbReady() { return !!(SB.url && SB.key); }
  function sbFetch(path, opts) {
    opts = opts || {};
    if (!sbReady()) return Promise.reject(new Error('no-config'));
    var headers = { apikey: SB.key, Authorization: 'Bearer ' + SB.key };
    if (opts.headers) Object.keys(opts.headers).forEach(function (k) { headers[k] = opts.headers[k]; });
    return fetch(SB.url + '/rest/v1/' + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body
    }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (t) {
          var err = new Error('http-' + res.status);
          err.status = res.status;
          err.detail = t;
          throw err;
        });
      }
      if (res.status === 204) return null;
      return res.text().then(function (t) { return t ? JSON.parse(t) : null; });
    });
  }

  function pushPrediction(pred, alias) {
    var row = [{
      match_id: NEXT_MATCH.id,
      alias: alias || pred.code || ('ZSC-' + Math.floor(1000 + Math.random() * 9000)),
      device_id: deviceId(),
      pick: pred.pick,
      home_goals: pred.hs,
      away_goals: pred.as,
      best_player: pred.best || null,
      ticket_code: pred.code || null
    }];
    return sbFetch('predictions?on_conflict=match_id,device_id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(row)
    });
  }

  function fetchBoard() {
    return sbFetch('predictions?select=match_id,alias,pick,home_goals,away_goals,best_player,ticket_code,created_at&order=created_at.asc&limit=3000');
  }

  /* صفوف التجارب بتتستثنى من أي قايمة عامة */
  function isTestPrediction(r) {
    if (typeof TEST_PREDICTIONS === 'undefined' || !TEST_PREDICTIONS) return false;
    var ids = TEST_PREDICTIONS.ids || [], devs = TEST_PREDICTIONS.devices || [];
    if (ids.indexOf(Number(r.id)) > -1) return true;
    if (r.device_id && devs.indexOf(String(r.device_id)) > -1) return true;
    return false;
  }

  function aggregate(rows) {
    var res = resultsMap();
    var known = {};
    known[NEXT_MATCH.id] = 1;
    PAST_MATCHES.forEach(function (m) { known[m.id] = 1; });
    var byAlias = {};
    (rows || []).forEach(function (r) {
      if (!r || !r.alias) return;
      if (isTestPrediction(r)) return;
      if (!known[r.match_id]) return;
      var key = String(r.alias).toLowerCase();
      var a = byAlias[key] || (byAlias[key] = { alias: r.alias, pts: 0, exact: 0, counted: 0, total: 0 });
      a.total++;
      var result = res[r.match_id];
      var p = pointsFor(r.pick, r.home_goals, r.away_goals, result, r.best_player);
      if (p !== null) {
        a.pts += p;
        a.counted++;
        if (r.home_goals === result.hs && r.away_goals === result.as) a.exact++;
      }
    });
    var list = Object.keys(byAlias).map(function (k) { return byAlias[k]; });
    list.sort(function (a, b) {
      return (b.pts - a.pts) || (b.exact - a.exact) || a.alias.localeCompare(b.alias, 'ar');
    });
    return list;
  }

  function myRank(list) {
    var alias = myAlias().toLowerCase();
    if (!alias) return -1;
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].alias).toLowerCase() === alias) return i;
    }
    return -1;
  }

  function loadBoard(force) {
    if (!sbReady()) { state.boardState = 'error'; state.boardError = 'no-config'; return Promise.resolve(null); }
    if (state.boardState === 'loading') return Promise.resolve(state.board);
    if (!force && state.board && (Date.now() - state.board.at < 60000)) return Promise.resolve(state.board);
    state.boardState = 'loading';
    return loadRatings().then(function () { return fetchBoard(); }).then(function (rows) {
      state.board = { rows: rows || [], list: aggregate(rows), at: Date.now() };
      state.boardState = 'ready';
      try { store('boardCache', state.board); } catch (e) { }
      return state.board;
    }).catch(function (err) {
      state.boardState = 'error';
      state.boardError = (err && err.status) ? ('http ' + err.status) : (err && err.message) || 'error';
      return null;
    });
  }

  /* ================= الجايزة ================= */
  function prizeBlock(compact) {
    return '<div class="prize reveal">' +
      '<span class="prize-badge">🏆 جايزة الموسم</span>' +
      '<h3>اللي يجمع أعلى نقاط، اسمه يظهر في الحلقة</h3>' +
      '<p class="small muted" style="margin:6px 0 0">الترتيب عام وعلني — أي حد يفتح التطبيق يشوف التوقعات وأسماء أصحابها.</p>' +
      '<ul class="prize-list">' +
      '<li>' + icon('mic') + '<span>اسم صاحب المركز الأول يتذكر في حلقة من حلقات الشوط التالت.</span></li>' +
      '<li>' + icon('fb') + '<span>وبوست على صفحة الشوط التالت على فيسبوك باسم الفائز.</span></li>' +
      '<li>' + icon('shield') + '<span>لو اسم فيه إساءة أو تكرار بغرض التلاعب، بيتشال من الترتيب من غير إشعار.</span></li>' +
      '</ul>' +
      (compact ? '<a class="btn gold block" href="#/predict/prizes" style="margin-top:16px">تفاصيل الجايزة والقواعد</a>' : '') +
      '</div>';
  }

  function rulesBlock() {
    return '<div class="rule-grid">' +
      '<div class="rule"><b>' + SCORING.exact + '</b><span>نقاط لو توقعت النتيجة بالظبط (مثال: قلت ٢–١ وخلصت ٢–١).</span></div>' +
      '<div class="rule"><b>' + SCORING.outcome + '</b><span>نقطة لو عرفت صاحب الفوز الصح من غير النتيجة — والتعادل بيحسب صح لو اخترت تعادل.</span></div>' +
      '<div class="rule"><b>+' + SCORING.best + '</b><span>نقطة إضافية لو اخترت أحسن لاعب في الماتش صح.</span></div>' +
      '<div class="rule"><b>٠</b><span>لو التوقع بعيد عن النتيجة النهائية.</span></div>' +
      '</div>';
  }

  function icon(name) {
    var paths = {
      mic: '<path d="M12 15a3.5 3.5 0 0 0 3.5-3.5V6a3.5 3.5 0 1 0-7 0v5.5A3.5 3.5 0 0 0 12 15z"/><path d="M6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3.5"/>',
      fb: '<path d="M13.5 22v-8h2.8l.4-3.2h-3.2V8.6c0-.9.3-1.6 1.6-1.6h1.7V4.1C16.5 4 15.5 4 14.4 4c-2.4 0-4 1.4-4 4.1v2.7H7.6V14h2.8v8z"/>',
      shield: '<path d="M12 3l7 3v6c0 4.3-2.9 7.9-7 9-4.1-1.1-7-4.7-7-9V6z"/>',
      trophy: '<path d="M8 4h8v4a4 4 0 0 1-8 0zM6 5H4v2a3 3 0 0 0 3 3M18 5h2v2a3 3 0 0 1-3 3M10 16h4v3h3v2H7v-2h3z"/>',
      ball: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5 15 10l-1 3.5h-4L9 10z"/>',
      pin: '<path d="M12 21s6-5.4 6-10a6 6 0 1 0-12 0c0 4.6 6 10 6 10z"/><circle cx="12" cy="11" r="2.2"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>',
      tv: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M8 21h8M12 18v3"/>',
      refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
      check: '<path d="M20 6.5 9.5 17 4 11.5"/>',
      user: '<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
      spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>'
    };
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (paths[name] || '') + '</svg>';
  }

  /* ================= مكوّنات ================= */
  function countdownHtml() {
    return '<div class="countdown" id="cd">' + cdBox('0', 'يوم') + cdBox('0', 'ساعة') + cdBox('0', 'دقيقة') + cdBox('0', 'ثانية') + '</div>';
  }
  function cdBox(v, label) {
    return '<div class="cd-box"><b class="cd-num">' + v + '</b><span class="cd-lbl">' + label + '</span></div>';
  }
  function tickCountdown() {
    var el = document.getElementById('cd');
    if (!el) return;
    var diff = new Date(NEXT_MATCH.start).getTime() - Date.now();
    if (diff <= 0) {
      el.innerHTML = '<div class="cd-box" style="grid-column:1/-1"><b class="cd-num" style="font-size:16px">الماتش بدأ</b><span class="cd-lbl">بالتوفيق للزمالك</span></div>';
      return;
    }
    var s = Math.floor(diff / 1000);
    var d = Math.floor(s / 86400); s -= d * 86400;
    var h = Math.floor(s / 3600); s -= h * 3600;
    var m = Math.floor(s / 60); s -= m * 60;
    var parts = [d, h, m, s];
    var boxes = el.querySelectorAll('.cd-num');
    if (boxes.length !== 4) {
      el.innerHTML = cdBox(d, 'يوم') + cdBox(h, 'ساعة') + cdBox(m, 'دقيقة') + cdBox(s, 'ثانية');
      return;
    }
    for (var i = 0; i < 4; i++) {
      var v = String(parts[i]);
      if (boxes[i].textContent !== v) {
        boxes[i].textContent = v;
        boxes[i].classList.add('tick');
        (function (b) { setTimeout(function () { b.classList.remove('tick'); }, 180); })(boxes[i]);
      }
    }
  }

  function nextMatchCard() {
    var m = NEXT_MATCH;
    var ended = matchEnded(m);
    if (ended) {
      return '<div class="card card-gold">' +
        '<div class="match-top"><span class="pill">' + esc(m.competition) + '</span><span>انتهت</span></div>' +
        '<div class="teams"><span class="team">' + esc(m.home) + '</span><span class="vs">ضد</span><span class="team">' + esc(m.away) + '</span></div>' +
        '<div class="match-when">نتيجة المباراة — ' + esc(fmtFullDate(m.start)) + ' — بتوقيت القاهرة</div>' +
        '<div style="margin-top:12px">' + resultRow(m) + '</div>' +
        (m.note ? '<div class="note">' + esc(m.note) + '</div>' : '') +
        '<div class="meta-grid"><div class="meta-row">' + icon('pin') + '<span>الملعب: <b>' + esc(m.venue) + '</b></span></div></div>' +
        '<div class="btn-row"><a class="btn ghost" style="flex:1" href="#/matches">تفاصيل المباراة</a></div>' +
        '</div>';
    }
    if (m.status === 'live' || m.status === 'finished') {
      var statusLabel = m.status === 'live' ? 'المباراة جارية' : 'النتيجة تُحدّث';
      return '<div class="card card-gold">' +
        '<div class="match-top"><span class="pill">' + esc(m.competition) + '</span><span>' + statusLabel + '</span></div>' +
        '<div class="teams"><span class="team">' + esc(m.home) + '</span><span class="vs">ضد</span><span class="team">' + esc(m.away) + '</span></div>' +
        '<div class="match-when">' + statusLabel + ' — ' + esc(fmtFullDate(m.start)) + ' — بتوقيت القاهرة</div>' +
        '<div class="meta-grid"><div class="meta-row">' + icon('pin') + '<span>الملعب: <b>' + esc(m.venue) + '</b></span></div></div>' +
        '<div class="btn-row"><a class="btn ghost" style="flex:1" href="#/matches">تفاصيل المباراة</a></div>' +
        '</div>';
    }
    return '<div class="card card-gold">' +
      '<div class="match-top"><span class="pill">' + esc(m.competition) + '</span><span>' + esc(fmtDay(m.start)) + '</span></div>' +
      '<div class="teams"><span class="team">' + esc(m.home) + '</span><span class="vs">ضد</span><span class="team">' + esc(m.away) + '</span></div>' +
      '<div class="match-when">' + esc(fmtFullDate(m.start)) + ' — بتوقيت القاهرة</div>' +
      countdownHtml() +
      '<div class="meta-grid"><div class="meta-row">' + icon('pin') + '<span>الملعب: <b>' + esc(m.venue) + '</b></span></div>' +
      (m.channel ? '<div class="meta-row">' + icon('tv') + '<span>القناة: <b>' + esc(m.channel) + '</b></span></div>' : '') + '</div>' +
      '<div class="btn-row"><a class="btn gold" style="flex:1" href="#/predict">توقع النتيجة</a><a class="btn ghost" style="flex:1" href="#/matches">تفاصيل الماتش</a></div></div>';
  }

  function cupFixtureCard() {
    if (typeof CUP_MATCH === 'undefined' || !CUP_MATCH) return '';
    var m = CUP_MATCH;
    var ended = m.status === 'finished' && matchHasScore(m);
    return '<section class="section"><div class="section-head"><h2>' + (ended ? 'نتيجة مباراة كأس مصر' : 'مباراة كأس مصر القادمة') + '</h2><span class="board-sub">' + (ended ? 'انتهت' : 'مباراة رسمية') + '</span></div>' +
      '<div class="card card-gold">' +
      '<div class="match-top"><span class="pill">' + esc(m.competition) + '</span><span>' + (ended ? 'انتهت' : esc(fmtDay(m.start))) + '</span></div>' +
      '<div class="teams"><span class="team">' + esc(m.home) + '</span><span class="vs">ضد</span><span class="team">' + esc(m.away) + '</span></div>' +
      '<div class="match-when">' + (ended ? 'نتيجة المباراة — ' : '') + esc(fmtFullDate(m.start)) + ' — بتوقيت القاهرة</div>' +
      (ended ? '<div style="margin-top:12px">' + resultRow(m) + '</div>' : '') +
      '<div class="meta-grid"><div class="meta-row">' + icon('pin') + '<span>الملعب: <b>' + esc(m.venue) + '</b></span></div></div>' +
      (m.resultNote ? '<div class="note">' + esc(m.resultNote) + '</div>' : '') +
      '<div class="note">' + esc(m.sourceNote || '') + '</div>' +
      '</div></section>';
  }

  function episodeCard(e, hideDate) {
    var tall = e.type === 'reel';
    return '<article class="ep" data-id="' + e.id + '" role="button" tabindex="0" aria-label="' + esc(e.t) + '">' +
      '<div class="ep-thumb' + (tall ? ' tall' : '') + '">' +
      '<img loading="lazy" src="' + thumb(e.id, tall) + '" alt="" data-src-fallback="https://i.ytimg.com/vi/' + e.id + '/mqdefault.jpg">' +
      '<div class="play"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></div></div>' +
      '<div class="ep-body"><h3 class="ep-title">' + esc(e.t) + '</h3>' +
      '<div class="ep-tags"><span class="tag gold">' + esc(e.topic) + '</span>' +
      (hideDate ? '' : '<span class="tag">' + esc(fmtDate(e.d)) + '</span>') +
      (e.type === 'ep' ? '<span class="tag">حلقة كاملة</span>' : (e.type === 'reel' ? '<span class="tag">ريلز</span>' : '<span class="tag">فيديو</span>')) +
      '</div></div></article>';
  }

  function newsCard(n) {
    if (n.kind === 'absence_report') {
      var rows = (n.absences || []).map(function (p) {
        var sources = (p.sources || []).map(function (s) {
          return '<a class="absence-source" href="' + esc(s.u) + '" target="_blank" rel="noopener">' + esc(s.n) + '</a>';
        }).join('، ');
        return '<div class="absence-row' + (p.confirmed ? ' confirmed' : '') + '"><div class="absence-player">' + esc(p.name) +
          '<div class="absence-sources">المصدر: ' + sources + '</div></div>' +
          (p.confirmed ? '<span class="absence-confirmed">أكدها المدرب</span>' : '') + '</div>';
      }).join('');
      return '<section class="news-item absence-card"><div class="news-title">' + esc(n.t) + '</div>' +
        '<div class="absence-note">تظهر الأسماء بحسب ما أوردته المصادر، والعلامة الخضراء لما أكده المدرب.</div>' +
        '<div class="absence-list">' + rows + '</div>' +
        '<div class="news-meta"><span class="src">مصادر صحفية</span><span>' + esc(fmtDate(n.d)) + '</span></div></section>';
    }
    if (Array.isArray(n.sourceLinks) && n.sourceLinks.length) {
      var sourceLinks = n.sourceLinks.map(function (s) {
        return '<a class="src" href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a>';
      }).join('');
      return '<div class="news-item"><div class="news-title">' + esc(n.t) + '</div>' +
        '<div class="news-meta">' + sourceLinks + '<span>' + esc(fmtDate(n.d)) + '</span></div></div>';
    }
    var inner = '<div class="news-title">' + esc(n.t) + '</div>' +
      '<div class="news-meta"><span class="src">' + esc(n.s) + '</span><span>' + esc(fmtDate(n.d)) + '</span></div>';
    if (!n.u) return '<div class="news-item">' + inner + '</div>';
    return '<a class="news-item" href="' + esc(n.u) + '" target="_blank" rel="noopener">' + inner + '</a>';
  }

  function linksBlock() {
    return '<div class="links">' +
      '<a class="link-card" href="' + LINKS.facebook + '" target="_blank" rel="noopener">' +
      '<svg viewBox="0 0 24 24"><path d="M13.5 22v-8h2.8l.4-3.2h-3.2V8.6c0-.9.3-1.6 1.6-1.6h1.7V4.1C16.5 4 15.5 4 14.4 4c-2.4 0-4 1.4-4 4.1v2.7H7.6V14h2.8v8z"/></svg>' +
      '<span>فيسبوك<small>صفحة الشوط التالت</small></span></a>' +
      '<a class="link-card" href="' + LINKS.youtube + '" target="_blank" rel="noopener">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="6" width="19" height="12" rx="3.5"/><path d="M10.5 9.4 15 12l-4.5 2.6z"/></svg>' +
      '<span>يوتيوب<small>كل الحلقات</small></span></a>' +
      '<a class="link-card" href="' + LINKS.instagram + '" target="_blank" rel="noopener">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17" cy="7" r="1"/></svg>' +
      '<span>إنستجرام<small>@alshoutaltalet</small></span></a>' +
      '</div>';
  }

  function installBanner() {
    if (store('installDismissed')) return '';
    var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    var hint = isIOS
      ? 'من سفاري: زرار المشاركة ⤴ ← «إضافة إلى الشاشة الرئيسية».'
      : 'من قائمة المتصفح ⋮ ← «تثبيت التطبيق».';
    return '<div class="install" id="install-banner"><img class="mark" style="width:34px;height:34px;border-radius:50%" src="icons/logo.png" alt="">' +
      '<div style="flex:1"><p><b>ثبّت التطبيق على شاشتك</b><br>' + hint + '</p></div>' +
      '<button class="icon-btn" id="dismiss-install" aria-label="إغلاق">✕</button></div>';
  }

  /* ================= الترتيب ================= */
  function boardSkeleton(n) {
    var out = '';
    for (var i = 0; i < (n || 5); i++) out += '<div class="skel-row"></div>';
    return '<div class="board">' + out + '</div>';
  }

  function boardRow(item, index, isMe) {
    var medal = index === 0 ? 'r1' : index === 1 ? 'r2' : index === 2 ? 'r3' : '';
    var sub = item.counted
      ? (item.exact ? item.exact + ' نتيجة بالظبط' : item.counted + ' توقع محسوب')
      : 'لسه مفيش نتائج';
    return '<div class="board-row' + (isMe ? ' you' : '') + '">' +
      '<span class="rank ' + medal + '">' + (index + 1) + '</span>' +
      '<div style="min-width:0"><div class="board-alias">' + esc(item.alias) + (isMe ? ' <span class="gold-text">(أنت)</span>' : '') + '</div>' +
      '<div class="board-sub">' + esc(sub) + '</div></div>' +
      '<div class="board-pts">' + item.pts + ' <small>نقطة</small></div>' +
      '</div>';
  }

  function boardListHtml() {
    if (!sbReady()) {
      return '<div class="empty"><b>الترتيب لسه مش متاح</b>التطبيق محتاج يتوصل بالسيرفر الأول.</div>';
    }
    if (state.boardState === 'loading' || state.boardState === 'idle') {
      return boardSkeleton(5);
    }
    if (state.boardState === 'error') {
      return '<div class="empty"><b>مش عارفين نجيب الترتيب دلوقتي</b>يمكن النت وقع شوية.<br>' +
        '<button class="btn" id="board-retry" style="margin-top:14px">حاول تاني</button></div>';
    }
    var list = (state.board && state.board.list) || [];
    if (!list.length) {
      return '<div class="empty"><b>مفيش توقعات لسه</b>كن أول واحد يتوقع النتيجة ويدخل الترتيب.</div>';
    }
    var top = list.slice(0, 10);
    var me = myRank(list);
    var html = '<div class="board">' + top.map(function (item, i) { return boardRow(item, i, i === me); }).join('') + '</div>';
    if (me >= 10) {
      html += '<div style="margin-top:12px"><div class="board-sub" style="margin-bottom:6px">مكانك في الترتيب</div>' +
        boardRow(list[me], me, true) + '</div>';
    }
    return html;
  }

  function distHtml() {
    if (!state.board || !state.board.rows) return '';
    var rows = state.board.rows.filter(function (r) { return r.match_id === NEXT_MATCH.id; });
    if (!rows.length) return '';
    var c = { home: 0, draw: 0, away: 0 };
    rows.forEach(function (r) { if (c[r.pick] != null) c[r.pick]++; });
    var total = c.home + c.draw + c.away || 1;
    var pct = function (v) { return Math.round(v * 100 / total); };
    return '<div class="card" style="margin-top:14px"><div class="section-head" style="margin-bottom:10px"><h2 style="font-size:14px">توقعات الجمهور للماتش</h2><span class="board-sub">' + total + ' توقع</span></div>' +
      '<div class="dist"><div class="dist-bar">' +
      '<i class="h" style="width:' + pct(c.home) + '%"></i>' +
      '<i class="d" style="width:' + pct(c.draw) + '%"></i>' +
      '<i class="a" style="width:' + pct(c.away) + '%"></i>' +
      '</div><div class="dist-legend">' +
      '<span>' + esc(NEXT_MATCH.home) + ' <b>' + pct(c.home) + '%</b></span>' +
      '<span>تعادل <b>' + pct(c.draw) + '%</b></span>' +
      '<span>' + esc(NEXT_MATCH.away) + ' <b>' + pct(c.away) + '%</b></span>' +
      '</div></div></div>';
  }

  /* ================= الشاشات ================= */
  function homeView() {
    var eps = episodesSorted().slice(0, 3);
    var news = NEWS.slice(0, 3);
    var stats = totalPoints();
    var pred = myPrediction();
    var alias = myAlias();

    return installBanner() +
      '<section class="hero">' +
      '<img class="hero-logo" src="icons/logo.png" alt="الشوط التالت">' +
      '<div class="hero-eyebrow">' + icon('spark') + ' برنامج رياضي ساخر</div>' +
      '<h1 class="hero-title">الشوط التالت</h1>' +
      '<p class="hero-sub">كل حلقاتك في مكان واحد، أخبار الزمالك أول بأول، مواعيد الماتشات، وتوقعات الجمهور بترتيب عام.</p>' +
      '<div class="hero-cta">' +
      '<a class="btn gold" href="' + (matchEnded(NEXT_MATCH) ? '#/matches' : '#/predict') + '">' + (matchEnded(NEXT_MATCH) ? 'نتيجة المباراة' : (pred ? 'توقعك اتحفظ ✓' : 'توقع أقرب ماتش مؤكد في الدوري')) + '</a>' +
      '<a class="btn ghost" href="#/episodes">شوف الحلقات</a>' +
      '</div></section>' +

      introVideoBlock() +

      '<section class="section"><div class="section-head"><h2>' + (matchEnded(NEXT_MATCH) ? 'آخر ماتش' : 'أقرب ماتش مؤكد في الدوري') + '</h2><a href="#/matches">التفاصيل</a></div>' +
      nextMatchCard() + '</section>' +

      '<section class="section"><div class="section-head"><h2>توقعاتك</h2><a href="#/predict">الترتيب العام</a></div>' +
      '<div class="stat-grid">' +
      '<div class="stat"><b>' + stats.total + '</b><span>نقطة</span></div>' +
      '<div class="stat"><b>' + stats.exact + '</b><span>نتيجة بالظبط</span></div>' +
      '<div class="stat"><b dir="ltr">' + (alias ? esc(alias) : '—') + '</b><span>' + (alias ? 'اسمك في الترتيب' : 'لسه من غير توقع') + '</span></div>' +
      '</div></section>' +

      '<div id="home-board">' + homeBoardTeaser() + '</div>' +

      '<section class="section"><div class="section-head"><h2>آخر الحلقات</h2><a href="#/episodes">كل الحلقات</a></div>' +
      eps.map(function (e) { return episodeCard(e); }).join('') + '</section>' +

      '<section class="section"><div class="section-head"><h2>آخر الأخبار</h2><a href="#/news">كل الأخبار</a></div>' +
      news.map(newsCard).join('') + '</section>' +

      '<section class="section"><div class="section-head"><h2>أخبار عالمية</h2><a href="#/news/world">كل الأخبار</a></div>' +
      GLOBAL_NEWS.slice(0, 3).map(globalCard).join('') + '</section>' +

      '<section class="section"><div class="section-head"><h2>الجايزة</h2></div>' + prizeBlock(true) + '</section>' +

      '<section class="section"><div class="section-head"><h2>تابع الشوط التالت</h2></div>' + linksBlock() +
      '<a class="news-item" style="margin-top:10px" href="' + LINKS.facebookVideos + '" target="_blank" rel="noopener">' +
      '<div class="news-title">فيديوهات فيسبوك</div><div class="news-meta"><span class="src">فيسبوك</span><span>كل الفيديوهات على الصفحة</span></div></a>' +
      '</section>' +

      '<div class="social-line">تابع: <a href="' + LINKS.facebook + '" target="_blank" rel="noopener">فيسبوك</a> · <a href="' + LINKS.youtube + '" target="_blank" rel="noopener">يوتيوب</a> · <a href="' + LINKS.instagram + '" target="_blank" rel="noopener">إنستجرام</a></div>' +
      '<div class="updated">آخر تحديث: ' + esc(fmtFullDate(UPDATED)) + '</div>';
  }

  /* ================= الفيديو التعريفي ================= */
  function introVideoBlock() {
    return '<section class="section intro-sec">' +
      '<div class="section-head"><h2>الفيديو التعريفي</h2><span class="intro-len">٢٧ ثانية</span></div>' +
      '<div class="intro-card">' +
      '<div class="intro-stage">' +
      '<video id="intro-vid" class="intro-vid" src="media/intro.mp4" poster="media/intro-poster.jpg" preload="metadata" playsinline webkit-playsinline aria-label="الفيديو التعريفي للشوط التالت"></video>' +
      '<button class="intro-play" id="intro-play" type="button" aria-label="شغّل الفيديو التعريفي">' +
      '<span class="intro-play-ring"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6.4 18.5 12 9 17.6z"/></svg></span>' +
      '<span class="intro-play-txt">اتفرج على الفيديو</span>' +
      '</button>' +
      '</div>' +
      '<div class="intro-foot"><b>الشوط التالت بدأ</b><span>اتعرّف على البرنامج في نص دقيقة</span></div>' +
      '</div></section>';
  }

  function episodesView() {
    var list = episodesSorted();
    return '<div class="page-head"><h1>الحلقات</h1><p>كل حلقات الشوط التالت على يوتيوب، تتفرج عليها جوه التطبيق. <b id="ep-count" class="gold-text"></b></p></div>' +
      '<input class="search" id="q" type="search" placeholder="دوّر في الحلقات…" value="' + esc(state.q) + '" autocomplete="off">' +
      '<div class="chips" id="chips" style="margin-top:12px">' +
      TOPICS.map(function (t) {
        return '<button class="chip' + (state.topic === t ? ' on' : '') + '" data-topic="' + esc(t) + '">' + esc(t) + '</button>';
      }).join('') + '</div>' +
      '<div id="ep-list"></div>';
  }

  function renderEpisodeList() {
    var wrap = document.getElementById('ep-list');
    if (!wrap) return;
    var q = state.q.trim();
    var list = episodesSorted().filter(function (e) {
      var okTopic = state.topic === 'الكل' || e.topic === state.topic;
      var okQ = !q || e.t.indexOf(q) > -1 || e.topic.indexOf(q) > -1;
      return okTopic && okQ;
    });
    if (!list.length) {
      wrap.innerHTML = '<div class="empty" style="margin-top:16px"><b>مفيش نتايج</b>جرّب كلمة تانية أو قسم مختلف.</div>';
      return;
    }
    var cnt = document.getElementById('ep-count');
    if (cnt) cnt.textContent = episodesSorted().length + ' فيديو';
    var groups = {}, order = [];
    list.forEach(function (e) {
      var k = fmtDate(e.d);
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(e);
    });
    wrap.innerHTML = order.map(function (k) {
      return '<div class="day-label">' + esc(k) + '</div>' + groups[k].map(function (e) { return episodeCard(e, true); }).join('');
    }).join('') +
      '<a class="news-item" style="margin-top:6px" href="' + LINKS.facebookVideos + '" target="_blank" rel="noopener">' +
      '<div class="news-title">فيديوهات فيسبوك</div><div class="news-meta"><span class="src">فيسبوك</span><span>الفيديوهات اللي نزلت على الصفحة</span></div></a>';
    bindEpisodes();
    markImages();
  }

  function newsView() {
    var tabs = [{ id: 'zamalek', label: 'الزمالك' }, { id: 'egypt', label: 'الدوري المصري' }, { id: 'world', label: 'عالمي وترند' }];
    return '<div class="page-head"><h1>الأخبار</h1><p>أخبار الزمالك، وأهم أخبار الكورة في العالم.</p></div>' +
      '<div class="seg">' + tabs.map(function (t) {
        return '<button data-ntab="' + t.id + '" class="' + (state.ntab === t.id ? 'on' : '') + '">' + t.label + '</button>';
      }).join('') + '</div>' +
      '<div id="news-body">' + newsBody() + '</div>';
  }

  function newsBody() {
    if (state.ntab === 'world') return worldNewsBody();
    if (state.ntab === 'egypt') {
      var eg = GLOBAL_NEWS.filter(function (n) { return n.cat === 'الدوري المصري'; });
      return eg.map(globalCard).join('') +
        '<div class="note">أخبار الدوري المصري — الأهلي وبيراميدز وباقي الفرق. آخر تحديث: ' + esc(fmtFullDate(UPDATED)) + '</div>';
    }
    return NEWS.map(newsCard).join('') +
      '<div class="note">أخبار الزمالك بتتحدّث مع تحديث التطبيق. آخر تحديث: ' + esc(fmtFullDate(UPDATED)) + '</div>';
  }

  function trendBlock() {
    var list = GLOBAL_NEWS.filter(function (n) { return n.trend; }).slice(0, 5);
    if (!list.length) return '';
    return '<div class="card card-gold" style="margin-bottom:14px">' +
      '<div class="section-head" style="margin-bottom:10px"><h2 style="font-size:14px">ترند العالم النهارده</h2><span class="board-sub">' + list.length + ' أخبار</span></div>' +
      list.map(function (n) {
        return '<a class="news-item" href="' + esc(n.u) + '" target="_blank" rel="noopener" style="margin-bottom:8px">' +
          '<div class="news-title">' + esc(n.t) + '</div>' +
          '<div class="news-meta"><span class="src">' + esc(n.s) + '</span><span>' + esc(n.cat) + '</span><span>' + esc(fmtDate(n.d)) + '</span></div></a>';
      }).join('') + '</div>';
  }

  function globalCard(n) {
    return '<a class="news-item" href="' + esc(n.u) + '" target="_blank" rel="noopener">' +
      '<div class="news-title">' + esc(n.t) + '</div>' +
      '<div class="news-meta"><span class="src">' + esc(n.s) + '</span><span>' + esc(n.cat) + '</span><span>' + esc(fmtDate(n.d)) + '</span></div></a>';
  }

  function worldNewsBody() {
    var all = state.gcat === 'الكل';
    var list = GLOBAL_NEWS.filter(function (n) {
      if (state.gcat !== 'الكل' && n.cat !== state.gcat) return false;
      return all ? !n.trend : true;
    });
    return trendBlock() + '<div class="chips" id="gchips">' + GLOBAL_CATS.map(function (c) {
      return '<button class="chip' + (state.gcat === c ? ' on' : '') + '" data-gcat="' + esc(c) + '">' + esc(c) + '</button>';
    }).join('') + '</div>' +
      '<div style="margin-top:12px">' + (list.length
        ? list.map(globalCard).join('')
        : '<div class="empty"><b>مفيش أخبار في القسم ده</b>جرّب قسم تاني.</div>') + '</div>' +
      '<div class="note">أهم أخبار اليوم من إنجلترا وإسبانيا ودوري أبطال أوروبا ومصر وأفريقيا — بتتحدّث يوميًا.</div>';
  }

  function deviceToday() {
    try {
      var parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
      var out = {};
      parts.forEach(function (p) { if (p.type !== 'literal') out[p.type] = p.value; });
      return out.year + '-' + out.month + '-' + out.day;
    } catch (e) {
      var d = new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
  }
  function deviceTodayLabel() {
    try { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()); }
    catch (e) { return deviceToday(); }
  }

  function matchRow(m) {
    var zam = (m.home + m.away).indexOf('الزمالك') > -1;
    var hasScore = matchHasScore(m);
    var st = m.status || (hasScore ? 'finished' : 'scheduled');
    if (st === 'finished' && !hasScore) st = 'updating';
    var right;
    if (st === 'live' && hasScore) {
      right = '<div class="m-score live" dir="ltr">' + m.hs + ' - ' + m.as + '</div>' +
        '<span class="m-live"><i></i>' + (m.minute ? 'د ' + esc(m.minute) : 'مباشر') + '</span>';
    } else if (st === 'live') {
      right = '<span class="m-live"><i></i>المباراة جارية</span>';
    } else if (st === 'finished' && hasScore) {
      right = '<div class="m-score" dir="ltr">' + m.hs + ' - ' + m.as + '</div>' +
        '<span class="m-status">انتهت</span>';
    } else if (st === 'updating') {
      right = '<span class="m-status">النتيجة تُحدّث</span>';
    } else {
      right = '<div class="m-time">' + esc(fmtClock(m.start)) + '</div>' +
        '<span class="m-cat">' + esc(m.cat || '') + '</span>';
    }
    var badge = '';
    if (zam && st === 'finished' && hasScore) {
      var zamHome = m.home.indexOf('الزمالك') > -1;
      var zs = zamHome ? m.hs : m.as, os = zamHome ? m.as : m.hs;
      badge = zs > os ? '<b class="m-res win">فوز الزمالك</b>'
        : (zs === os ? '<b class="m-res draw">تعادل</b>' : '<b class="m-res lose">خسارة الزمالك</b>');
    }
    return '<div class="match-row' + (zam ? ' zam' : '') + (st === 'live' ? ' is-live' : '') + '">' +
      '<div class="m-right">' + right + '</div>' +
      '<div class="m-body"><div class="m-teams">' + esc(m.home) + ' <span class="m-vs">×</span> ' + esc(m.away) + '</div>' +
      '<div class="m-meta">' + esc(m.comp) + (m.channel ? ' · ' + esc(m.channel) : '') + '</div>' +
      (m.venue ? '<div class="m-venue">' + esc(m.venue) + '</div>' : '') +
      (m.note ? '<div class="m-note">' + esc(m.note) + '</div>' : '') +
      (badge ? '<div class="m-badge">' + badge + '</div>' : '') + '</div></div>';
  }

  function todayBlock() {
    if (typeof TODAY === 'undefined' || !TODAY) return '';
    var todayKey = deviceToday();
    var list = (TODAY.day === todayKey && Array.isArray(TODAY.matches) ? TODAY.matches.slice() : []).filter(function (m) {
      var p = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(m.start));
      var d = {};
      p.forEach(function (x) { if (x.type !== 'literal') d[x.type] = x.value; });
      return d.year + '-' + d.month + '-' + d.day === todayKey;
    }).sort(function (a, b) { return new Date(a.start) - new Date(b.start); });
    var zam = [], rest = [];
    list.forEach(function (m) { ((m.home + m.away).indexOf('الزمالك') > -1 ? zam : rest).push(m); });
    var restBlock = (TODAY.rest && TODAY.rest.length)
      ? '<details class="more-matches"><summary>باقي ماتشات اليوم (' + String(TODAY.rest.length).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[+d]; }) + ')</summary>' +
        TODAY.rest.map(function (m) {
          return '<div class="mm-row"><span class="mm-teams">' + esc(m.home) + ' × ' + esc(m.away) + '</span>' +
            '<span class="mm-comp">' + esc(m.comp.replace(/ —.*$/, '')) + '</span>' +
            '<span class="mm-time">' + esc(fmtClock(m.start)) + '</span></div>';
        }).join('') +
        '</details>'
      : '';
    var prev = (TODAY.day === todayKey && TODAY.previous && Array.isArray(TODAY.previous.matches) && TODAY.previous.matches.length)
      ? '<div class="prev-head"><b>نتايج امبارح</b><span>' + esc(TODAY.previous.label || '') + '</span></div>' +
        TODAY.previous.matches.map(matchRow).join('')
      : '';
    var empty = list.length ? '' : '<div class="note">مفيش ماتشات للزمالك النهاردة</div>';
    var next = NEXT_MATCH && new Date(NEXT_MATCH.start).getTime() >= Date.now()
      ? '<div class="note">أقرب ماتش للزمالك: ' + esc(NEXT_MATCH.home) + ' × ' + esc(NEXT_MATCH.away) + '، ' + esc(fmtFullDate(NEXT_MATCH.start)) + ' بتوقيت القاهرة.</div>' : '';
    var noZamalek = zam.length ? '' : (list.length ? '<div class="note">مفيش ماتشات للزمالك النهاردة</div>' : '');
    return '<section class="section"><div class="section-head"><h2>مباريات اليوم</h2>' +
      '<span class="board-sub">' + esc(deviceTodayLabel()) + '</span></div>' +
      zam.concat(rest).map(matchRow).join('') + empty + noZamalek + next + restBlock + prev +
      '</section>';
  }

  function matchesView() {
    var tabs = [{ id: 'games', label: 'الماتشات' }, { id: 'ratings', label: 'تقييم اللاعبين' }, { id: 'table', label: 'ترتيب الدوري' }];
    return '<div class="page-head"><h1>الماتشات</h1><p>' + (matchEnded(NEXT_MATCH) ? 'آخر ماتش، مباريات اليوم، نتايج الزمالك، وترتيب الدوري.' : 'أقرب ماتش مؤكد في الدوري، مباريات اليوم، نتايج الزمالك، وترتيب الدوري.') + '</p></div>' +
      '<div class="seg">' + tabs.map(function (t) {
        return '<button data-mtab="' + t.id + '" class="' + (state.mtab === t.id ? 'on' : '') + '">' + t.label + '</button>';
      }).join('') + '</div>' +
      '<div id="mtab-body">' + matchesBody() + '</div>';
  }

  function matchesBody() {
    if (state.mtab === 'table') return leagueBody();
    if (state.mtab === 'ratings') return ratingsBody();
    return gamesBody();
  }

  function gamesBody() {
    var m = NEXT_MATCH;
    var reminder = store('reminder');
    var on = reminder && reminder.matchId === m.id;
    return nextMatchCard() +
      cupFixtureCard() +
      (matchEnded(m) ? manOfMatchBlock(m) : '') +
      todayBlock() +
      '<div class="card" style="margin-top:12px">' +
      '<h2 style="font-size:15px;margin:0 0 6px">تذكير الماتش</h2>' +
      '<p class="muted small" style="margin:0 0 12px">أضمن طريقة إن التذكير يوصلك: ضيفه للتقويم بتنبيه قبل الماتش بساعة.</p>' +
      '<button class="btn gold block" id="ics-btn">أضف تذكير للتقويم — هيوصلك تنبيه حتى لو التطبيق مقفول</button>' +
      '<button class="btn ghost block" id="remind-btn" style="margin-top:10px">' + (on ? 'تنبيه جوه التطبيق متظبط ✓ (إلغاء)' : 'تنبيه جوه التطبيق — بيظهر لما تفتح التطبيق') + '</button>' +
      '<div class="note">تنبيه التقويم بيوصلك من الموبايل نفسه حتى لو التطبيق مقفول. التنبيه اللي جوه التطبيق زيادة بس، وبيظهر لما تفتح التطبيق قبل الماتش.</div>' +
      '</div>' +
      '<section class="section"><div class="section-head"><h2>نتايج الزمالك</h2><span class="board-sub">بتتحدّث بعد كل ماتش</span></div>' +
      PAST_MATCHES.map(resultRow).join('') +
      (typeof NEXT_MATCH.hs === 'number' ? resultRow(NEXT_MATCH) : '') +
      '</section>' +
      globalResultsBlock();
  }

  function globalResultRow(g) {
    var inner = '<div style="min-width:0"><div>' + esc(g.home) + ' × ' + esc(g.away) + '</div>' +
      '<div class="news-meta" style="margin-top:6px"><span class="src">' + esc(g.comp) + '</span><span>' + esc(g.dateLabel) + '</span></div>' +
      (g.note ? '<div class="muted small" style="margin-top:6px">' + esc(g.note) + '</div>' : '') +
      (g.venue ? '<div class="muted small" style="margin-top:2px">' + esc(g.venue) + '</div>' : '') +
      '</div><div class="score">' + g.hs + ' - ' + g.as + '</div>';
    if (!g.srcUrl) return '<div class="result-row">' + inner + '</div>';
    return '<a class="result-row" href="' + esc(g.srcUrl) + '" target="_blank" rel="noopener">' + inner + '</a>';
  }

  function globalResultsBlock() {
    if (typeof GLOBAL_RESULTS === 'undefined' || !GLOBAL_RESULTS || !GLOBAL_RESULTS.length) return '';
    return '<section class="section"><div class="section-head"><h2>آخر النتائج</h2>' +
      '<span class="board-sub">نتايج مختارة حتى ٣٠ ديسمبر. مصر وإنجلترا واليابان وأستراليا والإمارات والجزائر</span></div>' +
      GLOBAL_RESULTS.map(globalResultRow).join('') +
      '</section>';
  }

  function leagueRow(r) {
    var zam = r.t.indexOf('الزمالك') > -1;
    var gd = r.gf - r.ga;
    return '<tr class="' + (zam ? 'zam' : '') + '">' +
      '<td class="lt-pos">' + r.p + '</td>' +
      '<td class="lt-team">' + esc(r.t) + '</td>' +
      '<td>' + r.pl + '</td><td>' + r.w + '</td><td>' + r.d + '</td><td>' + r.l + '</td>' +
      '<td class="lt-goals" dir="ltr">' + r.gf + ':' + r.ga + '</td>' +
      '<td dir="ltr">' + (gd > 0 ? '+' + gd : gd) + '</td>' +
      '<td class="lt-pts">' + r.pts + '</td></tr>';
  }

  function leagueBody() {
    if (typeof LEAGUE === 'undefined' || !LEAGUE || !LEAGUE.rows) {
      return '<div class="empty"><b>الترتيب مش متاح دلوقتي</b>هيرجع مع أول تحديث.</div>';
    }
    var res = LEAGUE.roundResults || [];
    return '<div class="card" style="padding:0;overflow:hidden">' +
      '<div class="lt-head"><div><b>ترتيب ' + esc(LEAGUE.name) + '</b><span>' + esc(LEAGUE.season) + '</span></div>' +
      '<span class="lt-badge">الجولة ' + LEAGUE.round + '</span></div>' +
      '<div class="lt-wrap"><table class="lt"><thead><tr>' +
      '<th>#</th><th class="lt-team">الفريق</th><th>لعب</th><th>ف</th><th>ت</th><th>خ</th><th>أهداف</th><th>الفارق</th><th>نقاط</th>' +
      '</tr></thead><tbody>' + LEAGUE.rows.map(leagueRow).join('') + '</tbody></table></div>' +
      '<div class="lt-foot">آخر تحديث: ' + esc(fmtFullDate(LEAGUE.updated)) + ' — بعد ' + LEAGUE.round + ' جولة · بتوقيت القاهرة</div>' +
      '</div>' +
      '<section class="section"><div class="section-head"><h2>نتايج الجولة الأخيرة</h2><span class="board-sub">الجولة ' + LEAGUE.round + '</span></div>' +
      res.map(function (g) {
        return '<div class="result-row"><div style="min-width:0"><div>' + esc(g.home) + ' × ' + esc(g.away) + '</div>' +
          '<div class="muted small">' + esc(g.src || '') + ' — ' + esc(fmtDate(g.d)) + '</div></div>' +
          '<div class="score">' + g.hs + ' - ' + g.as + '</div></div>';
      }).join('') +
      (LEAGUE.roundPending ? '<div class="note">فاضل ' + LEAGUE.roundPending + ' ماتشات في الجولة — شوفها في «مباريات اليوم».</div>' : '') +
      '</section>' +
      '<div class="note">الأرقام متطابقة حسابيًا (النقاط = ٣×فوز + تعادل لكل فريق) بعد اكتمال الجولة ' + LEAGUE.round + '.</div>';
  }

  function resultRow(p) {
    if (!matchHasScore(p)) {
      return '<div class="result-row"><div style="min-width:0"><div>' + esc(p.home || '') + ' × ' + esc(p.away || '') + '</div>' +
        '<div class="muted small">' + esc(p.competition || '') + ' — ' + esc(fmtDate(p.start)) + ' · النتيجة تُحدّث</div></div>' +
        '<div class="score">النتيجة تُحدّث</div></div>';
    }
    var zamHome = p.home.indexOf('الزمالك') > -1;
    var zs = zamHome ? p.hs : p.as;
    var os = zamHome ? p.as : p.hs;
    var badge = zs > os ? { t: 'فوز', c: '#55B49B' } : (zs === os ? { t: 'تعادل', c: '#C7D3E3' } : { t: 'خسارة', c: '#E07A7A' });
    return '<div class="result-row"><div style="min-width:0"><div>' + esc(p.home) + ' × ' + esc(p.away) + '</div>' +
      '<div class="muted small">' + esc(p.competition) + ' — ' + esc(fmtDate(p.start)) +
      ' · <b style="color:' + badge.c + '">' + badge.t + ' للزمالك</b></div></div>' +
      '<div class="score">' + p.hs + ' - ' + p.as + '</div></div>';
  }

  /* ================= تقييم اللاعبين (واجهة) ================= */
  function votesLabel(n) {
    if (n === 1) return 'صوت واحد';
    if (n === 2) return 'صوتين';
    if (n >= 3 && n <= 10) return n + ' أصوات';
    return n + ' صوت';
  }
  function playerNick(m, p) {
    var n = (m && m.playerNicks) || {};
    return n[p] || '';
  }
  function manOfMatchBlock(m) {
    var w = m.bestPlayer || bestByRatings(m.id);
    if (!w) return '';
    var list = ratingSummaryFor(m.id) || [];
    var top = list.filter(function (x) { return x.player === w; })[0];
    var nick = playerNick(m, w);
    return '<div class="motm">' +
      '<div class="motm-kicker">⭐ رجل المباراة</div>' +
      '<div class="motm-name">' + esc(w) + (nick ? ' <span class="motm-nick">' + esc(nick) + '</span>' : '') + '</div>' +
      (top ? '<div class="motm-meta">متوسط تقييم الجمهور <b dir="ltr">' + top.avg.toFixed(1) + '</b> من ١٠ · ' + votesLabel(top.count) + '</div>' : '') +
      '<div class="motm-note">' + esc(w) + ' بياخد نقطة زيادة لكل واحد اختاره أحسن لاعب في توقعه.</div>' +
      '</div>';
  }
  function renderRatingsBody() {
    var body = document.getElementById('mtab-body');
    if (!body || state.mtab !== 'ratings') return;
    body.innerHTML = ratingsBody();
    bind();
    markImages();
  }
  function ratingStatsHtml(m) {
    var list = (ratingSummaryFor(m.id) || []).slice();
    var head = '<div class="section-head"><h2>إحصائيات التقييم</h2><span class="board-sub">' + (list.length ? list.length + ' لاعب' : 'لسه فاضي') + '</span></div>';
    if (!list.length) {
      return '<section class="rate-stats" id="rate-stats">' + head +
        '<div class="note">لسه مفيش تقييمات على الماتش ده. أول ما الجمهور يصوّت، الترتيب والمتوسطات هتظهر هنا وتفضل محفوظة.</div></section>';
    }
    var winner = m.bestPlayer || bestByRatings(m.id);
    var rows = list.map(function (s, i) {
      var isW = winner === s.player;
      var isLead = !winner && i === 0;
      var pct = Math.max(2, Math.min(100, s.avg / 10 * 100));
      var tag = isW ? '<span class="rate-win">رجل المباراة ⭐</span>' : (isLead ? '<span class="rate-lead">الأعلى تقييمًا</span>' : '');
      return '<div class="stat-row' + ((isW || isLead) ? ' top' : '') + '">' +
        '<div class="stat-pos">' + (i + 1) + '</div>' +
        '<div class="stat-main">' +
        '<div class="stat-name">' + esc(s.player) + tag + '</div>' +
        '<div class="stat-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
        '</div>' +
        '<div class="stat-num"><b dir="ltr">' + s.avg.toFixed(1) + '</b><span>' + votesLabel(s.count) + '</span></div>' +
        '</div>';
    }).join('');
    return '<section class="rate-stats" id="rate-stats">' + head + rows +
      '<div class="note">الترتيب بالمتوسط من ١٠ — أعلى متوسط فوق. الأرقام أصوات الجمهور بس، من غير أي أسماء.</div></section>';
  }

  function ratingsBody() {
    var m = currentRateMatch();
    var groups = ratingGroups(m);
    var players = matchPlayers(m);
    var ended = matchEnded(m);
    var open = canVote(m);
    var mine = myRatings(m.id);
    var summary = ratingSummaryFor(m.id) || [];
    var loading = !summary.length && state.ratingsState === 'loading';
    var byPlayer = {};
    summary.forEach(function (s) { byPlayer[s.player] = s; });
    var winner = ended ? (m.bestPlayer || bestByRatings(m.id)) : null;

    var picker = '<div class="rate-matches">' + rateMatchList().map(function (x) {
      var on = x.id === m.id;
      return '<button type="button" data-rmatch="' + esc(x.id) + '" class="rate-match' + (on ? ' on' : '') + '">' +
        '<b>' + esc(x.home) + ' × ' + esc(x.away) + '</b>' +
        '<span>' + esc(fmtDay(x.start)) + (typeof x.hs === 'number' ? ' · <span dir="ltr">' + x.hs + ' - ' + x.as + '</span>' : '') + '</span>' +
        '</button>';
    }).join('') + '</div>';

    var scoreTxt = (typeof m.hs === 'number')
      ? '<span dir="ltr" style="font-size:20px;font-weight:900">' + m.hs + ' - ' + m.as + '</span>'
      : 'ضد';

    var head = '<div class="card card-gold" style="padding:16px 18px">' +
      '<div class="match-top"><span class="pill">' + esc(m.competition) + '</span><span>' + esc(fmtDay(m.start)) + '</span></div>' +
      '<div class="teams" style="margin:6px 0 4px"><span class="team">' + esc(m.home) + '</span><span class="vs">' + scoreTxt + '</span><span class="team">' + esc(m.away) + '</span></div>' +
      '<div class="match-when">' + esc(fmtFullDate(m.start)) + ' — بتوقيت القاهرة</div>' +
      '<p class="muted small" style="margin:10px 0 0">' + (open
        ? (ended
          ? 'الماتش ده خلص والتقييم مفتوح لحد ما نقفله. دوس على الرقم اللي يستحقه كل لاعب من ١٠.'
          : 'دوس على الرقم اللي يستحقه كل لاعب من ١٠. صوت واحد لكل جهاز، وتقدر تغيّره قبل ما الماتش يخلص.')
        : 'التقييم اتقفل — دي نتيجة تقييم الجمهور. أعلى متوسط هو رجل المباراة.') + '</p>' +
      '</div>';

    var card = function (p) {
      var st = byPlayer[p];
      var cur = mine[p] || 0;
      var chips = '';
      for (var i = 1; i <= 10; i++) {
        chips += '<button type="button" class="rate-chip' + (cur === i ? ' on' : '') + '" data-rate="' + i + '" data-player="' + esc(p) + '"' + (open ? '' : ' disabled') + '>' + i + '</button>';
      }
      var nick = playerNick(m, p);
      var avg = (ended && st) ? '<div class="rate-avg"><b dir="ltr">' + st.avg.toFixed(1) + '</b><span>متوسط من ١٠ · ' + votesLabel(st.count) + '</span></div>' : '';
      var mineTxt = (open && cur) ? '<span class="rate-mine">تقييمك <b dir="ltr">' + cur + '</b></span>' : '';
      var win = (winner && winner === p) ? '<span class="rate-win">رجل المباراة ⭐</span>' : '';
      return '<div class="rate-row' + (win ? ' top' : '') + '">' +
        '<div class="rate-head"><div><div class="rate-name">' + esc(p) + '</div>' +
        (nick ? '<div class="rate-nick">' + esc(nick) + '</div>' : '') + '</div>' +
        '<div class="rate-right">' + mineTxt + win + '</div></div>' +
        avg +
        '<div class="rate-chips">' + chips + '</div>' +
        '</div>';
    };
    var list = groups.map(function (g) {
      return '<div class="rate-group-label">' + esc(g.label) + ' <span>' + g.names.length + '</span></div>' +
        '<div class="rate-list">' + g.names.map(card).join('') + '</div>';
    }).join('');

    return picker + head +
      (ended ? manOfMatchBlock(m) + ratingStatsHtml(m) : '') +
      (loading ? '<div class="empty"><b>بنجيب التقييمات…</b>لحظة واحدة.</div>' : (players.length ? list : '<div class="empty"><b>قايمة اللاعبين لسه مش متاحة</b>هتظهر مع تحديث التطبيق.</div>')) +
      '<div class="note">' + (ended
        ? 'المتوسط بيتحسب من أصوات الجمهور. لو التعادل في المتوسط، الأكثر أصواتًا بيفوز. رجل المباراة بياخد نقطة إضافية لكل واحد اختاره أحسن لاعب في توقعه.'
        : 'التقييم بيتقفل مع صافرة النهاية والمتوسط بيظهر بعد الماتش. القايمة فوق هي التشكيل الأخير المعلن، وبتتظبط على اللي دخلوا الملعب فعلاً بعد صافرة النهاية. مفيش تسجيل — صوتك مربوط بجهازك بس.') + '</div>';
  }
  function paintAvg(row, avg, count) {
    if (!row) return;
    var el = row.querySelector('.rate-avg');
    if (!el) {
      var head = row.querySelector('.rate-head');
      if (!head) return;
      el = document.createElement('div');
      el.className = 'rate-avg';
      head.insertAdjacentElement('afterend', el);
    }
    el.innerHTML = '<b dir="ltr">' + avg.toFixed(1) + '</b><span>متوسط من ١٠ · ' + votesLabel(count) + '</span>';
  }
  function paintWinner(matchId) {
    var w = bestByRatings(matchId);
    document.querySelectorAll('.rate-row').forEach(function (row) {
      var chip = row.querySelector('[data-rate]');
      var p = chip ? chip.getAttribute('data-player') : '';
      var badge = row.querySelector('.rate-win');
      var isWin = !!(w && p === w);
      row.classList.toggle('top', isWin);
      if (isWin && !badge) {
        var right = row.querySelector('.rate-right');
        if (right) right.insertAdjacentHTML('beforeend', '<span class="rate-win">رجل المباراة ⭐</span>');
      } else if (!isWin && badge) {
        badge.remove();
      }
    });
  }

  function bindRatings() {
    document.querySelectorAll('[data-rmatch]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-rmatch');
        if (!id || state.rateMatch === id) return;
        state.rateMatch = id;
        renderRatingsBody();
      };
    });
    document.querySelectorAll('[data-rate]').forEach(function (b) {
      b.onclick = function () {
        var p = b.getAttribute('data-player');
        var sc = parseInt(b.getAttribute('data-rate'), 10);
        var m = currentRateMatch();
        if (!p || !sc || !canVote(m)) return;
        var prev = myRatings(m.id)[p] || 0;
        setMyRating(m.id, p, sc);
        var row = b.closest('.rate-row');
        if (row) {
          row.querySelectorAll('[data-rate]').forEach(function (x) { x.classList.toggle('on', x === b); });
          var mineEl = row.querySelector('.rate-mine');
          if (mineEl) mineEl.innerHTML = 'تقييمك <b dir="ltr">' + sc + '</b>';
          else {
            var right = row.querySelector('.rate-right');
            if (right) right.insertAdjacentHTML('beforeend', '<span class="rate-mine">تقييمك <b dir="ltr">' + sc + '</b></span>');
          }
          if (matchEnded(m)) {
            var base = ratingSummaryFor(m.id) || [];
            var s = null;
            base.forEach(function (x) { if (x.player === p) s = x; });
            var sum = (s ? s.sum : 0) + (prev ? (sc - prev) : sc);
            var cnt = (s ? s.count : 0) + (prev ? 0 : 1);
            if (cnt > 0) paintAvg(row, sum / cnt, cnt);
          }
        }
        pushRating(m.id, p, sc).then(function () {
          if (!matchEnded(m)) return null;
          return loadRatings(true);
        }).then(function () {
          if (!matchEnded(m)) return;
          var list = ratingSummaryFor(m.id) || [];
          var s2 = null;
          list.forEach(function (x) { if (x.player === p) s2 = x; });
          if (row && s2) paintAvg(row, s2.avg, s2.count);
          paintWinner(m.id);
          var st = document.getElementById('rate-stats');
          if (st) st.outerHTML = ratingStatsHtml(m);
        }).catch(function () { });
      };
    });
  }

  function predictView() {
    var tabs = [
      { id: 'mine', label: 'توقعك' },
      { id: 'board', label: 'الترتيب العام' },
      { id: 'prizes', label: 'الجايزة' }
    ];
    return '<div class="page-head"><h1>التوقعات</h1><p>' + (predictionClosed(NEXT_MATCH) ? 'انتهى التوقع. النتيجة النهائية ظاهرة هنا.' : 'توقع نتيجة أقرب ماتش مؤكد في الدوري، واعرف مكانك في ترتيب الجمهور.') + '</p></div>' +
      '<div class="seg" role="tablist">' + tabs.map(function (t) {
        return '<button data-ptab="' + t.id + '" class="' + (state.ptab === t.id ? 'on' : '') + '" role="tab">' + t.label + '</button>';
      }).join('') + '</div>' +
      '<div id="ptab-body">' + ptabBody() + '</div>';
  }

  function ptabBody() {
    if (state.ptab === 'board') return boardTab();
    if (state.ptab === 'prizes') return prizesTab();
    return mineTab();
  }

  function mineTab() {
    var m = NEXT_MATCH;
    var pred = myPrediction();
    var ended = predictionClosed(m);
    var predScoreKnown = !!pred && Number.isFinite(pred.hs) && Number.isFinite(pred.as);
    var predPoints = predScoreKnown ? pointsFor(pred.pick, pred.hs, pred.as, resultsMap()[m.id], pred.best) : null;
    var predScoreText = predScoreKnown ? (pred.hs + ' - ' + pred.as) : '—';
    var stats = totalPoints();
    var res = resultsMap();
    var preds = predictions();
    var hs = pred ? pred.hs : 0;
    var as = pred ? pred.as : 0;
    var best = pred ? (pred.best || '') : '';
    var alias = myAlias();
    var players = matchPlayers(m);
    var printed = !!(state.printed || (pred && pred.code));
    var history = Object.keys(preds).map(function (id) {
      var p = preds[id];
      var match = id === NEXT_MATCH.id ? NEXT_MATCH : PAST_MATCHES.filter(function (x) { return x.id === id; })[0];
      return { id: id, pred: p, match: match, pts: pointsFor(p.pick, p.hs, p.as, res[id], p.best) };
    }).filter(function (x) { return x.match && x.id !== NEXT_MATCH.id; });

    return '<div class="stat-grid">' +
      '<div class="stat"><b>' + stats.total + '</b><span>نقطة</span></div>' +
      '<div class="stat"><b>' + stats.played + '</b><span>توقع محسوب</span></div>' +
      '<div class="stat"><b>' + stats.exact + '</b><span>بالظبط</span></div>' +
      '</div>' +

      '<div class="card card-gold">' +
      '<div class="match-top"><span class="pill">' + esc(m.competition) + '</span><span>' + (ended ? 'انتهى التوقع' : esc(fmtDay(m.start))) + '</span></div>' +
      '<div class="teams"><span class="team">' + esc(m.home) + '</span><span class="vs">ضد</span><span class="team">' + esc(m.away) + '</span></div>' +
      '<div class="match-when">' + esc(fmtFullDate(m.start)) + ' — بتوقيت القاهرة</div>' +
      (ended
        ? '<div class="score-label">النتيجة النهائية</div>' + resultRow(m) +
          (pred
            ? '<div class="note">توقعك السابق قبل المباراة: <b>' + esc(pickLabel(m, pred.pick)) + '</b> · <span dir="ltr">' + esc(predScoreText) + '</span>' +
              (predPoints !== null ? ' · ' + esc(String(predPoints)) + ' نقطة' : '') + '</div>'
            : '<div class="note">انتهى التوقع. لم يكن هناك توقع محفوظ قبل بداية المباراة.</div>')
        : '<div class="score-label">النتيجة المتوقعة</div>' +
          '<div class="score-row">' +
          '<div class="score-side"><div class="score-team">' + esc(m.home) + '</div>' + stepper('hs', hs) + '</div>' +
          '<span class="score-sep">—</span>' +
          '<div class="score-side"><div class="score-team">' + esc(m.away) + '</div>' + stepper('as', as) + '</div>' +
          '</div>' +
          '<div class="pick-out" id="pick-out">' + pickOutHtml(m, hs, as) + '</div>') +

      (!ended && players.length ?
        '<div class="best-q">مين هيكون أحسن لاعب؟</div>' +
        '<div class="best-opts" id="best-opts">' + players.map(function (p) {
          return '<button type="button" class="best-opt' + (best === p ? ' on' : '') + '" data-best="' + esc(p) + '">' + esc(p) + '</button>';
        }).join('') + '</div>' : '') +

      (ended
        ? '<div class="btn ghost block" style="margin-top:18px">انتهى التوقع</div>'
        : '<button class="btn red block" id="print-ticket" style="margin-top:18px">اطبع تذكرتي</button>' +
          '<p class="muted small" style="text-align:center;margin:10px 0 0">التذكرة بتظهرلك قبل ما تبعتها — تقدر تشوفها وتحفظها صورة.</p>') +
      '</div>' +

      (printed && !ended ? ticketBlock(m, hs, as, best, alias, !!(pred && pred.sent)) : '') +

      '<section class="section"><div class="section-head"><h2>النقاط</h2><a href="#/predict/prizes">القواعد كاملة</a></div>' + rulesBlock() + '</section>' +

      (history.length ? '<section class="section"><div class="section-head"><h2>توقعاتك السابقة</h2></div>' +
        history.map(function (h) {
          var st = h.pts === null ? 'بانتظار الماتش' : (h.pts === 0 ? 'خارج التوقع' : '+' + h.pts + ' نقطة');
          return '<div class="result-row"><div><div>' + esc(h.match.home) + ' × ' + esc(h.match.away) + '</div>' +
            '<div class="muted small">توقعك: ' + esc(pickLabel(h.match, h.pred.pick)) + ' <span dir="ltr">' + h.pred.hs + ':' + h.pred.as + '</span>' +
            (h.pred.best ? ' — ' + esc(h.pred.best) : '') + '</div></div>' +
            '<div class="score" style="font-size:12.5px">' + esc(st) + '</div></div>';
        }).join('') + '</section>' : '') +

      '<div class="note">توقعك بيظهر في الترتيب العام باسمك اللي تختاره — من غير تسجيل. تقدر تعدّله قبل ما الماتش يبدأ.</div>';
  }

  function pickOutHtml(m, hs, as) {
    var out = hs > as ? ('فوز ' + m.home) : (hs < as ? ('فوز ' + m.away) : 'تعادل');
    return '<span>توقعك</span><b>' + esc(out) + '</b>';
  }

  /* ================= التذكرة ================= */
  function ticketCodes() { return store('ticketCodes') || {}; }
  function ticketCode(force) {
    var all = ticketCodes();
    if (all[NEXT_MATCH.id]) return all[NEXT_MATCH.id];
    if (!force) return '';
    var c = 'ZSC-' + String(1000 + Math.floor(Math.random() * 9000));
    all[NEXT_MATCH.id] = c;
    store('ticketCodes', all);
    return c;
  }

  function ticketBlock(m, hs, as, best, alias, sent) {
    var code = ticketCode(false) || 'ZSC-0000';
    return '<section class="section" id="ticket-sec">' +
      '<div class="section-head"><h2>تذكرة توقعك</h2><span class="intro-len" dir="ltr">' + esc(code) + '</span></div>' +
      '<div class="ticket" id="ticket">' +
      '<div class="ticket-head">' +
      '<img class="ticket-logo" src="icons/logo.png" alt="" width="56" height="56">' +
      '<div><div class="ticket-kicker">تذكرة توقع</div><div class="ticket-code" dir="ltr">' + esc(code) + '</div></div>' +
      '</div>' +
      '<div class="ticket-comp">' + esc(m.competition) + '</div>' +
      '<div class="ticket-score">' +
      '<span class="ts-team">' + esc(m.home) + '<b>' + hs + '</b></span>' +
      '<span class="ts-dash">—</span>' +
      '<span class="ts-team">' + esc(m.away) + '<b>' + as + '</b></span>' +
      '</div>' +
      '<div class="ticket-rows">' +
      '<div class="ticket-row"><span>أحسن لاعب</span><b>' + esc(best || '—') + '</b></div>' +
      '<div class="ticket-row"><span>مكان الماتش</span><b>' + esc(m.venue || '—') + '</b></div>' +
      '<div class="ticket-row"><span>موعد الماتش</span><b>' + esc(fmtFullDate(m.start)) + '</b></div>' +
      '</div>' +
      '<div class="ticket-perf"></div>' +
      '<div class="ticket-foot"><span>الشوط التالت</span><span>توقع الجمهور</span></div>' +
      '</div>' +
      '<div class="ticket-actions">' +
      (sent
        ? '<div class="ticket-sent">' + icon('check') + ' توقعك اتبعت وظهر في الترتيب العام</div>'
        : (matchEnded(m) ? '<div class="ticket-sent">التوقعات اتقفلت بعد المباراة</div>' : '<button class="btn gold block" id="ticket-send">ابعت توقعي</button>')) +
      '<button class="btn ghost block" id="ticket-save">احفظ التذكرة كصورة</button>' +
      '</div>' +
      '<p class="muted small" style="text-align:center;margin:10px 0 0">بعد ما تبعت، التذكرة بتتحسب في الترتيب العام.</p>' +
      '</section>';
  }

  function rr(x, X, Y, W, H, R) {
    x.beginPath();
    x.moveTo(X + R, Y);
    x.arcTo(X + W, Y, X + W, Y + H, R);
    x.arcTo(X + W, Y + H, X, Y + H, R);
    x.arcTo(X, Y + H, X, Y, R);
    x.arcTo(X, Y, X + W, Y, R);
    x.closePath();
  }

  function saveTicketImage() {
    var m = NEXT_MATCH;
    var pred = myPrediction() || {};
    var hs = typeof pred.hs === 'number' ? pred.hs : 0;
    var as = typeof pred.as === 'number' ? pred.as : 0;
    var code = ticketCode(true);
    var best = pred.best || '—';
    var alias = myAlias() || 'لسه من غير اسم';
    var W = 1080, H = 1350;

    function draw() {
      var c = document.createElement('canvas');
      c.width = W; c.height = H;
      var x = c.getContext('2d');

      var bg = x.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#0B1F35'); bg.addColorStop(.55, '#071322'); bg.addColorStop(1, '#040B16');
      x.fillStyle = bg; x.fillRect(0, 0, W, H);

      var glow = x.createRadialGradient(W / 2, 90, 30, W / 2, 90, 760);
      glow.addColorStop(0, 'rgba(233,185,78,.30)');
      glow.addColorStop(1, 'rgba(233,185,78,0)');
      x.fillStyle = glow; x.fillRect(0, 0, W, H);

      rr(x, 56, 56, W - 112, H - 112, 52);
      x.fillStyle = 'rgba(9,24,42,.97)';
      x.fill();
      x.lineWidth = 5;
      x.strokeStyle = 'rgba(233,185,78,.55)';
      x.stroke();

      var cx = W / 2;
      x.textAlign = 'center';
      x.direction = 'rtl';

      var logo = saveTicketImage._logo;
      if (logo && logo.complete && logo.naturalWidth) {
        x.save();
        x.beginPath();
        x.arc(cx, 232, 84, 0, Math.PI * 2);
        x.closePath();
        x.clip();
        x.drawImage(logo, cx - 84, 148, 168, 168);
        x.restore();
      }

      x.fillStyle = '#F7D274';
      x.font = '700 40px Cairo, system-ui, sans-serif';
      x.fillText('تذكرة توقع', cx, 392);

      x.fillStyle = '#8CA0BA';
      x.font = '400 30px Cairo, system-ui, sans-serif';
      x.fillText(m.competition, cx, 442);

      x.fillStyle = '#EDF3FB';
      x.font = '700 40px Cairo, system-ui, sans-serif';
      x.fillText(m.home, cx + 200, 552);
      x.fillText(m.away, cx - 200, 552);

      x.fillStyle = '#FFE9AE';
      x.font = '800 132px Almarai, Cairo, system-ui, sans-serif';
      x.fillText(String(hs), cx + 200, 690);
      x.fillText(String(as), cx - 200, 690);

      x.fillStyle = '#8CA0BA';
      x.font = '400 54px Cairo, system-ui, sans-serif';
      x.fillText('—', cx, 672);

      x.strokeStyle = 'rgba(255,255,255,.16)';
      x.lineWidth = 3;
      x.setLineDash([14, 14]);
      x.beginPath(); x.moveTo(120, 812); x.lineTo(W - 120, 812); x.stroke();
      x.setLineDash([]);

      function row(label, value, y) {
        x.textAlign = 'right';
        x.fillStyle = '#8CA0BA';
        x.font = '400 32px Cairo, system-ui, sans-serif';
        x.fillText(label, W - 130, y);
        x.textAlign = 'left';
        x.fillStyle = '#EDF3FB';
        x.font = '700 38px Cairo, system-ui, sans-serif';
        x.fillText(value, 130, y);
      }
      row('أحسن لاعب', best, 900);
      row('مكان الماتش', m.venue || '—', 980);
      row('موعد الماتش', fmtFullDate(m.start), 1060);

      x.strokeStyle = 'rgba(255,255,255,.16)';
      x.setLineDash([14, 14]);
      x.beginPath(); x.moveTo(120, 1130); x.lineTo(W - 120, 1130); x.stroke();
      x.setLineDash([]);

      x.textAlign = 'center';
      x.fillStyle = '#F7D274';
      x.font = '800 46px Almarai, Cairo, system-ui, sans-serif';
      x.fillText(code, cx, 1215);

      x.fillStyle = '#8CA0BA';
      x.font = '400 28px Cairo, system-ui, sans-serif';
      x.fillText('الشوط التالت · alshawt-altalet.surge.sh', cx, 1268);

      c.toBlob(function (blob) {
        if (!blob) { toast('مش عارفين نحفظ الصورة على المتصفح ده. جرّب من موبايل.', 'err'); return; }
        var url = URL.createObjectURL(blob);
        sheetBody.innerHTML = '<h3 id="sheet-title">تذكرة توقعك</h3>' +
          '<p>اضغط مطوّل على الصورة عشان تحفظها في صور الموبايل، أو استخدم الزرار تحت.</p>' +
          '<img class="ticket-img" src="' + url + '" alt="تذكرة توقع ' + esc(code) + '">' +
          '<a class="btn gold block" href="' + url + '" download="shawt-ticket-' + esc(code) + '.png">حمّل الصورة</a>' +
          '<button class="btn ghost block" data-close="1" style="margin-top:10px">إغلاق</button>';
        sheetWrap.hidden = false;
        document.body.style.overflow = 'hidden';
      }, 'image/png');
    }

    var img = new Image();
    img.onload = function () { saveTicketImage._logo = img; ready(); };
    img.onerror = function () { ready(); };
    img.src = 'icons/logo.png';

    function ready() {
      if (document.fonts && document.fonts.load) {
        Promise.all([
          document.fonts.load('800 62px Almarai'),
          document.fonts.load('700 40px Cairo'),
          document.fonts.load('400 30px Cairo')
        ]).then(draw).catch(draw);
      } else { draw(); }
    }
  }

  function boardTab() {
    var list = (state.board && state.board.list) || [];
    var me = myRank(list);
    var alias = myAlias();
    var mine = me >= 0 ? list[me] : null;
    return '<div class="card card-gold" style="margin-bottom:14px">' +
      '<div id="board-me"><div style="display:flex;align-items:center;justify-content:space-between;gap:10px">' +
      '<div><div class="board-sub">' + (store('alias') ? 'اسمك في الترتيب' : 'لسه من غير اسم') + '</div>' +
      '<div class="board-alias" style="font-size:16px" dir="ltr">' + (alias ? esc(alias) : '—') + '</div></div>' +
      '<div style="text-align:center"><div class="board-pts" style="font-size:22px">' + (mine ? mine.pts : 0) + '</div><div class="board-sub">نقطة</div></div>' +
      '<div style="text-align:center"><div class="board-pts" style="font-size:22px">' + (me >= 0 ? '#' + (me + 1) : '—') + '</div><div class="board-sub">المركز</div></div>' +
      '</div></div>' +
      '</div>' +
      '<button class="btn" id="alias-btn" style="width:100%;margin-bottom:12px">' + (store('alias') ? 'غيّر اسمك في الترتيب' : 'اكتب اسمك في الترتيب') + '</button>' +
      '<div class="section-head"><h2>أعلى النقاط</h2>' +
      '<button class="icon-btn" id="board-refresh" aria-label="تحديث" style="width:auto;height:auto;display:inline-flex;align-items:center;padding:6px 10px;font-size:12px;gap:6px;white-space:nowrap">' + icon('refresh') + ' تحديث</button></div>' +
      '<div id="board-body">' + boardListHtml() + '</div>' +
      '<div id="dist-wrap">' + distHtml() + '</div>' +
      '<div class="note">الترتيب بيتحسب من نتايج الماتشات المسجلة. كل توقع بيظهر بالاسم اللي صاحبه اختاره — من غير تسجيل دخول.</div>' +
      '<div class="section" style="margin-top:18px">' + prizeBlock(false) + '</div>';
  }

  function prizesTab() {
    return prizeBlock(false) +
      '<section class="section"><div class="section-head"><h2>طريقة حساب النقاط</h2></div>' + rulesBlock() + '</section>' +
      '<div class="card" style="margin-top:14px">' +
      '<h2 style="font-size:15px;margin-bottom:8px">أسئلة سريعة</h2>' +
      '<p class="small muted" style="margin:0 0 10px"><b class="gold-text">إزاي أشارك؟</b><br>ظبّط النتيجة، اختار أحسن لاعب، واضغط «ابعت توقعي». مفيش إيميل ولا تسجيل دخول — توقعك بيتسجل على جهازك، ولو عايز اسمك يبان في الترتيب اكتبه من زرار «اكتب اسمك في الترتيب».</p>' +
      '<p class="small muted" style="margin:0 0 10px"><b class="gold-text">ينفع أغيّر توقعي؟</b><br>أيوه، تقدر تحدّث توقعك قبل ما الماتش يبدأ — آخر توقع هو اللي بيتحسب.</p>' +
      '<p class="small muted" style="margin:0 0 10px"><b class="gold-text">إيه اللي بيتحفظ عني؟</b><br>معرّف مجهول على المتصفح، والاسم اللي تختاره لو كتبته. مفيش إيميل ولا رقم تليفون ولا بيانات شخصية.</p>' +
      '<p class="small muted" style="margin:0"><b class="gold-text">الجايزة إمتى؟</b><br>آخر الموسم: صاحب أعلى نقاط اسمه يتذكر في حلقة، وبوست على صفحة الشوط التالت على فيسبوك.</p>' +
      '</div>' +
      '<section class="section"><div class="section-head"><h2>تابعي الشوط التالت</h2></div>' + linksBlock() + '</section>';
  }

  function stepper(key, val) {
    return '<div class="stepper"><button data-step="' + key + '" data-dir="1" aria-label="أكتر">+</button>' +
      '<output id="out-' + key + '">' + (val || 0) + '</output>' +
      '<button data-step="' + key + '" data-dir="-1" aria-label="أقل">−</button></div>';
  }

  /* ================= الترتيب: تحديث الأجزاء ================= */
  function homeBoardTeaser() {
    if (!sbReady()) return '';
    if (state.boardState === 'ready' && state.board && state.board.list.length) {
      return '<section class="section"><div class="section-head"><h2>الترتيب العام</h2><a href="#/predict/board">الترتيب كامل</a></div>' +
        '<div class="board">' + state.board.list.slice(0, 3).map(function (item, i) { return boardRow(item, i, false); }).join('') + '</div></section>';
    }
    if (state.boardState === 'ready') return '';
    return '<section class="section"><div class="section-head"><h2>الترتيب العام</h2><a href="#/predict/board">الترتيب كامل</a></div>' +
      boardSkeleton(3) + '</section>';
  }

  function fillHomeBoard() {
    var el = document.getElementById('home-board');
    if (el) el.innerHTML = homeBoardTeaser();
  }

  function refreshBoardUi() {
    var body = document.getElementById('board-body');
    if (body) body.innerHTML = boardListHtml();
    var dist = document.getElementById('dist-wrap');
    if (dist) dist.innerHTML = distHtml();
    var retry = document.getElementById('board-retry');
    if (retry) retry.onclick = function () { startBoardLoad(true); };
  }

  function startBoardLoad(force) {
    var p = loadBoard(force);
    refreshBoardUi();
    p.then(function () {
      refreshBoardUi();
      fillHomeBoard();
      updateBoardHeader();
    });
  }

  function updateBoardHeader() {
    var el = document.getElementById('board-me');
    if (!el) return;
    var list = (state.board && state.board.list) || [];
    var me = myRank(list);
    var mine = me >= 0 ? list[me] : null;
    el.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px">' +
      '<div><div class="board-sub">' + (store('alias') ? 'اسمك في الترتيب' : 'لسه من غير اسم') + '</div>' +
      '<div class="board-alias" style="font-size:16px" dir="ltr">' + (myAlias() ? esc(myAlias()) : '—') + '</div></div>' +
      '<div style="text-align:center"><div class="board-pts" style="font-size:22px">' + (mine ? mine.pts : 0) + '</div><div class="board-sub">نقطة</div></div>' +
      '<div style="text-align:center"><div class="board-pts" style="font-size:22px">' + (me >= 0 ? '#' + (me + 1) : '—') + '</div><div class="board-sub">المركز</div></div>' +
      '</div>';
  }

  /* ================= الشيت ================= */
  function openAliasSheet(onSave, current) {
    sheetBody.innerHTML = '<h3 id="sheet-title">اسمك في الترتيب</h3>' +
      '<p>الاسم ده هيظهر لكل الناس في الترتيب العام مع توقعاتك. بتختاره مرة واحدة وبيتحفظ على جهازك — من غير تسجيل دخول.</p>' +
      '<label class="field"><input id="alias-input" type="text" maxlength="20" placeholder="مثال: كابتن طه" value="' + esc(current || '') + '" autocomplete="off" enterkeyhint="done">' +
      '<small>من ٢ لـ ٢٠ حرف. ممنوع تكرار نفس الاسم في نفس الماتش.</small></label>' +
      '<button class="btn gold" id="alias-save">احفظ الاسم</button>';
    sheetWrap.hidden = false;
    document.body.style.overflow = 'hidden';
    var input = document.getElementById('alias-input');
    setTimeout(function () { if (input) input.focus(); }, 260);
    function commit() {
      var v = (input.value || '').replace(/\s+/g, ' ').trim();
      if (v.length < 2) { toast('الاسم قصير جداً — حرفين على الأقل', 'err'); return; }
      if (/[<>@/\\]/.test(v)) { toast('الاسم فيه رموز مش مسموحة', 'err'); return; }
      store('alias', v);
      closeSheet();
      if (onSave) onSave(v);
    }
    document.getElementById('alias-save').onclick = commit;
    if (input) {
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
    }
  }
  function closeSheet() {
    sheetWrap.hidden = true;
    document.body.style.overflow = '';
  }
  if (sheetWrap) {
    sheetWrap.addEventListener('click', function (e) {
      if (e.target && e.target.getAttribute('data-close')) closeSheet();
    });
  }

  /* ================= حفظ التوقع ================= */
  function refreshPickOut() {
    var el = document.getElementById('pick-out');
    if (!el) return;
    var hs = parseInt((document.getElementById('out-hs') || {}).textContent, 10) || 0;
    var as = parseInt((document.getElementById('out-as') || {}).textContent, 10) || 0;
    el.innerHTML = pickOutHtml(NEXT_MATCH, hs, as);
  }

  function saveFlow() {
    if (predictionClosed(NEXT_MATCH)) { toast('انتهى التوقع', 'err'); return; }
    var hs = parseInt((document.getElementById('out-hs') || {}).textContent, 10);
    var as = parseInt((document.getElementById('out-as') || {}).textContent, 10);
    if (isNaN(hs)) hs = 0;
    if (isNaN(as)) as = 0;
    var bestEl = document.querySelector('.best-opt.on');
    var best = bestEl ? bestEl.getAttribute('data-best') : '';
    /* لو الماتش الجاي لسه من غير قايمة لاعبين، سؤال أحسن لاعب بيختفي — منعطّلش الإرسال بسببه */
    if (!best && document.querySelector('.best-opt')) { toast('اختار أحسن لاعب الأول', 'err'); return; }
    var code = ticketCode(true);
    var preds = predictions();
    preds[NEXT_MATCH.id] = { pick: outcomeOf(hs, as), hs: hs, as: as, best: best, code: code, at: new Date().toISOString() };
    store('predictions', preds);
    updateTabDot();

    submitToCloud(preds[NEXT_MATCH.id], myAlias() || code);
  }

  function submitToCloud(pred, alias) {
    if (!sbReady()) {
      toast('توقعك اتحفظ على جهازك ✓');
      route();
      return;
    }
    var btn = document.getElementById('save-pred');
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span> بنحفظ…'; }
    pushPrediction(pred, alias).then(function () {
      var saved = predictions();
      if (saved[NEXT_MATCH.id]) { saved[NEXT_MATCH.id].sent = true; store('predictions', saved); }
      toast('توقعك اتبعت وظهر في الترتيب العام ✓', 'ok');
      return loadBoard(true).then(function () {
        refreshBoardUi();
        fillHomeBoard();
        updateBoardHeader();
      });
    }).catch(function (err) {
      if (err && err.status === 409) {
        /* تعارض كود نادر جدًا — نولّد كود جديد ونحاول مرة واحدة بس */
        if (pred.__retried) {
          toast('مش عارفين نسجّل التوقع دلوقتي. جرّب تاني بعد شوية.', 'err');
          return;
        }
        var newCode = 'ZSC-' + String(1000 + Math.floor(Math.random() * 9000));
        var codes = ticketCodes();
        codes[NEXT_MATCH.id] = newCode;
        store('ticketCodes', codes);
        var preds2 = predictions();
        if (preds2[NEXT_MATCH.id]) {
          preds2[NEXT_MATCH.id].code = newCode;
          preds2[NEXT_MATCH.id].__retried = true;
          store('predictions', preds2);
        }
        submitToCloud(preds2[NEXT_MATCH.id] || pred, newCode);
        return;
      }
      toast('اتحفظ على جهازك، بس مش عارفين نبعته للسيرفر. جرّب تاني بعد شوية.', 'err');
    }).then(function () {
      if (state.ptab === 'mine' || location.hash.indexOf('#/predict') === 0) route();
    });
  }

  function updateTabDot() {
    if (!tabDot) return;
    tabDot.hidden = !!myPrediction();
  }

  /* ================= الراوتر ================= */
  function route() {
    var hash = location.hash.replace(/^#/, '') || '/';
    var qs = hash.split('?')[1] || '';
    var playId = (qs.match(/(?:^|&)play=([\w-]+)/) || [])[1];
    var path = hash.split('?')[0];
    var parts = path.split('/').filter(Boolean);
    var name = parts[0] || '';
    var sub = parts[1] || '';
    var html = '', tab = 'home';

    if (name === 'episodes') { html = episodesView(); tab = 'episodes'; }
    else if (name === 'news') {
      state.ntab = (sub === 'world') ? 'world' : (sub === 'egypt' ? 'egypt' : 'zamalek');
      html = newsView(); tab = 'news';
    }
    else if (name === 'matches') {
      state.mtab = (sub === 'table' || sub === 'ratings') ? sub : 'games';
      html = matchesView(); tab = 'matches';
    }
    else if (name === 'predict') {
      if (sub === 'board' || sub === 'prizes') state.ptab = sub;
      else if (state.ptab === 'board' || state.ptab === 'prizes') state.ptab = state.ptab;
      html = predictView(); tab = 'predict';
    } else { html = homeView(); tab = 'home'; }

    var oldIntro = document.getElementById('intro-vid');
    if (oldIntro && !oldIntro.paused) { try { oldIntro.pause(); } catch (e) { } }

    view.innerHTML = html;
    document.querySelectorAll('.tabbar a').forEach(function (a) {
      var on = a.getAttribute('data-tab') === tab;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    bind();
    markImages();
    observeReveals();
    tickCountdown();
    updateTabDot();
    if (name !== 'predict' || sub) window.scrollTo({ top: 0, behavior: 'auto' });
    if (playId) openPlayer(playId);

    if (name === 'matches' && (state.mtab === 'ratings' || matchEnded(NEXT_MATCH))) ensureRatings();

    if (tab === 'predict' && state.ptab === 'board') {
      if (state.boardState === 'idle') startBoardLoad(false);
      else refreshBoardUi();
    }
  }

  /* ================= الأحداث ================= */
  function bind() {
    var introVid = document.getElementById('intro-vid');
    var introPlay = document.getElementById('intro-play');
    if (introVid && introPlay) {
      introPlay.onclick = function () {
        introVid.setAttribute('controls', '');
        introPlay.classList.add('hide');
        var p = introVid.play();
        if (p && p.catch) p.catch(function () { introPlay.classList.remove('hide'); });
      };
      introVid.addEventListener('play', function () { introPlay.classList.add('hide'); });
      introVid.addEventListener('ended', function () {
        introVid.removeAttribute('controls');
        introVid.currentTime = 0;
        introPlay.classList.remove('hide');
      });
    }

    var dismiss = document.getElementById('dismiss-install');
    if (dismiss) dismiss.onclick = function () {
      store('installDismissed', true);
      var b = document.getElementById('install-banner');
      if (b) b.remove();
    };

    var q = document.getElementById('q');
    if (q) {
      q.oninput = function () { state.q = q.value; renderEpisodeList(); };
    }
    var chips = document.getElementById('chips');
    if (chips) {
      chips.onclick = function (ev) {
        var b = ev.target.closest('.chip');
        if (!b) return;
        state.topic = b.getAttribute('data-topic');
        chips.querySelectorAll('.chip').forEach(function (c) { c.classList.toggle('on', c === b); });
        renderEpisodeList();
      };
    }
    if (document.getElementById('ep-list')) renderEpisodeList();
    bindEpisodes();

    document.querySelectorAll('[data-ntab]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-ntab');
        if (state.ntab === id) return;
        state.ntab = id;
        document.querySelectorAll('[data-ntab]').forEach(function (x) { x.classList.toggle('on', x === b); });
        var body = document.getElementById('news-body');
        if (body) { body.innerHTML = newsBody(); bindNewsChips(); }
        history.replaceState(null, '', '#/news' + (id === 'world' ? '/world' : ''));
      };
    });
    bindNewsChips();

    document.querySelectorAll('[data-mtab]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-mtab');
        if (state.mtab === id) return;
        state.mtab = id;
        document.querySelectorAll('[data-mtab]').forEach(function (x) { x.classList.toggle('on', x === b); });
        var body = document.getElementById('mtab-body');
        if (body) { body.innerHTML = matchesBody(); bind(); }
        if (id === 'ratings') ensureRatings();
        history.replaceState(null, '', '#/matches' + (id === 'games' ? '' : '/' + id));
      };
    });

    var rb = document.getElementById('remind-btn');
    if (rb) rb.onclick = toggleReminder;
    var ib = document.getElementById('ics-btn');
    if (ib) ib.onclick = downloadICS;

    // تابات التوقعات
    document.querySelectorAll('[data-ptab]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-ptab');
        if (state.ptab === id) return;
        state.ptab = id;
        document.querySelectorAll('[data-ptab]').forEach(function (x) { x.classList.toggle('on', x === b); });
        var body = document.getElementById('ptab-body');
        if (body) {
          body.innerHTML = ptabBody();
          bindPredict();
          markImages();
          observeReveals();
        }
        if (id === 'board' && state.boardState === 'idle') startBoardLoad(false);
        history.replaceState(null, '', '#/predict' + (id === 'mine' ? '' : '/' + id));
      };
    });
    bindRatings();
    bindPredict();
  }

  function bindNewsChips() {
    var chips = document.getElementById('gchips');
    if (!chips) return;
    chips.onclick = function (ev) {
      var b = ev.target.closest('.chip');
      if (!b) return;
      state.gcat = b.getAttribute('data-gcat');
      var body = document.getElementById('news-body');
      if (body) { body.innerHTML = newsBody(); bindNewsChips(); }
    };
  }

  function bindPredict() {
    document.querySelectorAll('[data-step]').forEach(function (b) {
      b.onclick = function () {
        var key = b.getAttribute('data-step');
        var dir = parseInt(b.getAttribute('data-dir'), 10);
        var out = document.getElementById('out-' + key);
        if (!out) return;
        var v = Math.max(0, Math.min(9, (parseInt(out.textContent, 10) || 0) + dir));
        out.textContent = v;
        refreshPickOut();
      };
    });

    document.querySelectorAll('.best-opt').forEach(function (b) {
      b.onclick = function () {
        document.querySelectorAll('.best-opt').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
      };
    });

    var printBtn = document.getElementById('print-ticket');
    if (printBtn) printBtn.onclick = function () {
      if (predictionClosed(NEXT_MATCH)) { toast('انتهى التوقع', 'err'); return; }
      if (document.querySelector('.best-opt') && !document.querySelector('.best-opt.on')) { toast('اختار أحسن لاعب الأول', 'err'); return; }
      /* نحفظ المسودة على الجهاز عشان التذكرة تطلع بنفس الأرقام */
      var hs = parseInt((document.getElementById('out-hs') || {}).textContent, 10);
      var as = parseInt((document.getElementById('out-as') || {}).textContent, 10);
      if (isNaN(hs)) hs = 0;
      if (isNaN(as)) as = 0;
      var bestEl = document.querySelector('.best-opt.on');
      var draft = predictions();
      var prev = draft[NEXT_MATCH.id] || {};
      draft[NEXT_MATCH.id] = {
        pick: outcomeOf(hs, as), hs: hs, as: as,
        best: bestEl ? bestEl.getAttribute('data-best') : '',
        code: ticketCode(true),
        sent: !!prev.sent,
        at: new Date().toISOString()
      };
      store('predictions', draft);
      state.printed = true;
      route();
      setTimeout(function () {
        var sec = document.getElementById('ticket-sec');
        if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 90);
    };

    var sendBtn = document.getElementById('ticket-send');
    if (sendBtn) sendBtn.onclick = function () { saveFlow(); };

    var saveImg = document.getElementById('ticket-save');
    if (saveImg) saveImg.onclick = function () { saveTicketImage(); };

    var refresh = document.getElementById('board-refresh');
    if (refresh) refresh.onclick = function () { startBoardLoad(true); };

    var aliasBtn = document.getElementById('alias-btn');
    if (aliasBtn) aliasBtn.onclick = function () {
      openAliasSheet(function (v) {
        var preds = predictions();
        var p = preds[NEXT_MATCH.id];
        if (p && p.sent && sbReady()) {
          pushPrediction(p, v).then(function () {
            toast('اسمك اتحدّث في الترتيب ✓', 'ok');
            return loadBoard(true);
          }).then(function () {
            refreshBoardUi(); fillHomeBoard(); updateBoardHeader();
          }).catch(function () {
            toast('مش عارفين نحدّث الاسم دلوقتي — جرّب تاني', 'err');
          });
        } else {
          toast('اسمك اتحفظ ✓', 'ok');
          updateBoardHeader();
          route();
        }
      }, store('alias'));
    };
    var retry = document.getElementById('board-retry');
    if (retry) retry.onclick = function () { startBoardLoad(true); };
  }

  function bindEpisodes() {
    view.querySelectorAll('.ep').forEach(function (el) {
      el.onclick = function () { openPlayer(el.getAttribute('data-id')); };
      el.onkeydown = function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openPlayer(el.getAttribute('data-id')); }
      };
    });
  }

  function markImages() {
    view.querySelectorAll('.ep-thumb img').forEach(function (img) {
/* epChain-v2 */
      /* يوتيوب بيرجّع صورة رمادية 120x90 مكان الصورة الناقصة بدل ما يرجّع خطأ،
         فبنعتبر أي صورة عرضها أقل من 200 بكسل صورة بديلة وننزل في السلسلة */
      var vid = (img.getAttribute('data-src-fallback') || '').match(/\/vi\/([^\/]+)\//);
      var chain = vid ? ['sddefault', 'hqdefault', 'mqdefault'] : [];
      var step = 0;
      function epNext() {
        if (step < chain.length) {
          img.src = 'https://i.ytimg.com/vi/' + vid[1] + '/' + chain[step++] + '.jpg';
          return true;
        }
        img.classList.add('loaded');
        return false;
      }
      function epReal() { return img.naturalWidth >= 200; }
      if (img.complete) {
        if (epReal()) { img.classList.add('loaded'); return; }
        if (epNext()) { /* نستنى load/error الجديدة */ }
      }
      img.addEventListener('load', function () { if (epReal()) img.classList.add('loaded'); else epNext(); });
      img.addEventListener('error', function () { epNext(); });
    });
  }

  var io = ('IntersectionObserver' in window) ? new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
    });
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.04 }) : null;

  function observeReveals() {
    view.querySelectorAll('.reveal').forEach(function (el) {
      if (io) io.observe(el); else el.classList.add('in');
    });
  }

  /* ================= المشغل ================= */
  /* ================= نسبة الفيديو ================= */
  var ASPECT_KEY = 'shawt:aspect';
  var ASPECTS = (function () {
    try { return JSON.parse(localStorage.getItem(ASPECT_KEY) || '{}') || {}; } catch (e) { return {}; }
  })();

  function saveAspect(id, v) {
    ASPECTS[id] = v;
    try { localStorage.setItem(ASPECT_KEY, JSON.stringify(ASPECTS)); } catch (e) { }
  }

  function aspectHint(ep) {
    if (ep && ep.ar) return ep.ar;
    if (ep && ASPECTS[ep.id]) return ASPECTS[ep.id];
    return (ep && ep.type === 'reel') ? 'vertical' : 'wide';
  }

  /* يوتيوب بيوفّر صورة بالنِسبة الأصلية (oardefault / oar2) — منها بنعرف الفيديو عمودي ولا أفقي */
  function probeAspect(id, cb) {
    if (ASPECTS[id]) return cb(ASPECTS[id]);
    var srcs = ['oardefault', 'oar2', 'maxresdefault', 'hq720'];
    var i = 0;
    (function next() {
      if (i >= srcs.length) return cb(null);
      var img = new Image();
      var done = false;
      var timer = setTimeout(function () { if (!done) { done = true; next(); } }, 2500);
      img.onload = function () {
        if (done) return;
        done = true; clearTimeout(timer);
        var v = img.naturalHeight > img.naturalWidth ? 'vertical' : 'wide';
        saveAspect(id, v);
        cb(v);
      };
      img.onerror = function () { if (done) return; done = true; clearTimeout(timer); next(); };
      img.src = 'https://i.ytimg.com/vi/' + id + '/' + srcs[i++] + '.jpg';
    })();
  }

  function openPlayer(id) {
    var ep = allEpisodes().filter(function (e) { return e.id === id; })[0];
    if (!ep) ep = { id: id, t: 'فيديو', type: 'ep' };
    playerTitle.textContent = ep.t;
    function applyAspect(v) {
      playerFrame.className = 'player-frame' + (v === 'vertical' ? ' vertical' : '');
    }
    applyAspect(aspectHint(ep));
    playerFrame.innerHTML = '<iframe id="yt-frame" src="https://www.youtube-nocookie.com/embed/' + id +
      '?autoplay=1&rel=0&playsinline=1&modestbranding=1" title="' + esc(ep.t) +
      '" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>';
    // لو يوتيوب رفض يشغّل الفيديو جوه التطبيق، نعرض بديل واضح
    clearTimeout(openPlayer._t);
    var frame = document.getElementById('yt-frame');
    var loaded = false;
    if (frame) frame.addEventListener('load', function () { loaded = true; });
    openPlayer._t = setTimeout(function () {
      if (loaded || !playerFrame.querySelector('#yt-frame')) return;
      if (document.getElementById('player-hint')) return;
      var hint = document.createElement('p');
      hint.id = 'player-hint';
      hint.className = 'player-hint';
      hint.innerHTML = 'مش شغال جوه التطبيق؟ <a href="' + ytUrl(id) + '" target="_blank" rel="noopener">افتحه على يوتيوب</a>';
      playerLinks.parentNode.insertBefore(hint, playerLinks);
    }, 7000);
    playerLinks.innerHTML =
      '<a class="btn gold" href="' + ytUrl(id) + '" target="_blank" rel="noopener">افتح على يوتيوب</a>' +
      '<a class="btn" href="' + LINKS.facebookVideos + '" target="_blank" rel="noopener">فيديوهات فيسبوك</a>';
    if (!ep.ar && !ASPECTS[id]) {
      probeAspect(id, function (v) { if (v) applyAspect(v); });
    }
    player.hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closePlayer() {
    player.hidden = true;
    playerFrame.innerHTML = '';
    document.body.style.overflow = '';
  }
  document.getElementById('player-close').onclick = closePlayer;
  player.addEventListener('click', function (ev) { if (ev.target === player) closePlayer(); });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') {
      if (!player.hidden) closePlayer();
      if (!sheetWrap.hidden) closeSheet();
    }
  });

  /* ================= التنبيه ================= */
  function toggleReminder() {
    var cur = store('reminder');
    if (cur && cur.matchId === NEXT_MATCH.id) {
      store('reminder', null);
      route();
      toast('التنبيه اتلغى');
      return;
    }
    var btn = document.getElementById('remind-btn');
    function save() {
      store('reminder', { matchId: NEXT_MATCH.id, offsetMin: 60, notified: false });
      route();
      toast('التنبيه الداخلي اتظبط — بيظهر لما تفتح التطبيق قبل الماتش ✓', 'ok');
    }
    if (!('Notification' in window)) {
      if (btn) btn.textContent = 'المتصفح مش بيدعم التنبيهات — استخدم تذكير التقويم';
      return;
    }
    if (Notification.permission === 'granted') { save(); return; }
    Notification.requestPermission().then(function (p) {
      if (p === 'granted') save();
      else if (btn) btn.textContent = 'التنبيه مرفوض من إعدادات المتصفح';
    }).catch(function () { });
  }

  function checkReminder() {
    var r = store('reminder');
    if (!r || r.matchId !== NEXT_MATCH.id || r.notified) return;
    var start = new Date(NEXT_MATCH.start).getTime();
    var now = Date.now();
    if (now >= start - (r.offsetMin || 60) * 60000 && now <= start + 3 * 3600000) {
      var body = NEXT_MATCH.home + ' × ' + NEXT_MATCH.away + ' — ' + fmtClock(NEXT_MATCH.start) + ' على ' + NEXT_MATCH.venue;
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.ready) {
          navigator.serviceWorker.ready.then(function (reg) {
            reg.showNotification('الشوط التالت', {
              body: body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', dir: 'rtl', lang: 'ar'
            });
          });
        } else {
          new Notification('الشوط التالت', { body: body });
        }
        r.notified = true;
        store('reminder', r);
      } catch (e) { }
    }
  }

  /* ================= التقويم ================= */
  function downloadICS() {
    var m = NEXT_MATCH;
    function icsDate(d) { return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }
    var start = new Date(m.start);
    var end = new Date(start.getTime() + 2 * 3600000);
    var lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Al Shawt Al Talet//AR//',
      'BEGIN:VEVENT',
      'UID:' + m.id + '@alshawt-altalet.surge.sh',
      'DTSTAMP:' + icsDate(new Date()),
      'DTSTART:' + icsDate(start),
      'DTEND:' + icsDate(end),
      'SUMMARY:' + m.home + ' × ' + m.away,
      'LOCATION:' + m.venue,
      'DESCRIPTION:' + m.competition + ' — ' + m.channel,
      'BEGIN:VALARM', 'TRIGGER:-PT60M', 'ACTION:DISPLAY', 'DESCRIPTION:' + m.home + ' × ' + m.away, 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'
    ];
    var blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (m.id || 'alshawt-match') + '.ics';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast('ملف التقويم اتنزّل — افتحه واضغط إضافة، والتذكير هيوصلك قبل الماتش بساعة ✓', 'ok');
  }

  /* ================= التحديث ================= */
  function applyUpdate() {
    var bar = document.getElementById('update-bar');
    if (bar) bar.innerHTML = '<span>بنحدّث التطبيق…</span>';
    var done = false;
    function reload() { if (done) return; done = true; location.reload(); }
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'SKIP_WAITING' });
      }
    } catch (e) { }
    var clear = ('caches' in window) ? caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) { return caches.delete(k); }));
    }) : Promise.resolve();
    clear.then(function () {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        return navigator.serviceWorker.getRegistrations().then(function (rs) {
          return Promise.all(rs.map(function (r) { return r.update(); }));
        });
      }
    }).then(reload).catch(reload);
    setTimeout(reload, 2500);
  }

  function showUpdateBar() {
    if (document.getElementById('update-bar')) return;
    var bar = document.createElement('div');
    bar.id = 'update-bar';
    bar.className = 'update-bar';
    bar.innerHTML = '<span>فيه نسخة جديدة من التطبيق</span><button type="button" id="update-now">حدّث الآن</button>';
    document.body.appendChild(bar);
    var btn = document.getElementById('update-now');
    if (btn) btn.onclick = applyUpdate;
  }

  var versionChecked = false;
  function checkVersion() {
    if (versionChecked) return;
    versionChecked = true;
    if (typeof fetch !== 'function') return;
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.v || j.v === APP_VERSION) return;
        var tried = false;
        try { tried = sessionStorage.getItem('shawt:updateTried') === j.v; } catch (e) { }
        if (!tried) {
          try { sessionStorage.setItem('shawt:updateTried', j.v); } catch (e) { }
          applyUpdate();
          return;
        }
        showUpdateBar();
      })
      .catch(function () { });
  }

  /* ================= الإقلاع ================= */
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredPrompt = e; });
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest('a[href^="#/"]');
    if (a) setTimeout(route, 0);
  });

  var topYt = document.getElementById('top-yt');
  if (topYt) topYt.href = LINKS.youtube;
  var topFb = document.getElementById('top-fb');
  if (topFb) topFb.href = LINKS.facebook;
  var topIg = document.getElementById('top-ig');
  if (topIg) topIg.href = LINKS.instagram;

  var cachedBoard = store('boardCache');
  if (cachedBoard && cachedBoard.list && cachedBoard.rows && (Date.now() - (cachedBoard.at || 0) < 15 * 60000)) {
    state.board = cachedBoard;
    state.boardState = 'ready';
  }

  /* لينك مشاركة مباشر لصفحة التوقعات: ?tab=predictions أو ?tab=predict */
  (function () {
    try {
      var m = /[?&]tab=([^&]+)/.exec(location.search);
      var t = m ? decodeURIComponent(m[1]).toLowerCase() : '';
      if ((t === 'predictions' || t === 'predict' || t === 'توقعات') && !location.hash) {
        location.replace('#/predict');
      }
    } catch (e) { }
  })();

  route();
  setInterval(tickCountdown, 1000);
  setInterval(checkReminder, 30000);
  setTimeout(checkReminder, 2000);

  // شاشة البداية
  var boot = document.getElementById('boot');
  var isShot = /[?&]shot=1/.test(location.search);
  if (isShot) document.documentElement.classList.add('shot');
  if (boot) {
    if (isShot) { boot.remove(); }
    else {
      setTimeout(function () {
        boot.classList.add('done');
        setTimeout(function () { if (boot.parentNode) boot.parentNode.removeChild(boot); }, 700);
      }, 420);
    }
  }

  // الترتيب في الخلفية
  loadBoard(false).then(function () {
    fillHomeBoard();
    if (state.ptab === 'board') { refreshBoardUi(); updateBoardHeader(); }
  });

  loadVideos();
  checkVersion();
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) loadVideos();
    if (!document.hidden) { versionChecked = false; checkVersion(); }
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
        if (reg && reg.update) reg.update().catch(function () { });
        setInterval(function () { if (reg && reg.update) reg.update().catch(function () { }); }, 3600000);
      }).catch(function () { });
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        var k = 'shawt:ctrlReload';
        try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch (e) { }
        location.reload();
      });
    });
  }
})();
