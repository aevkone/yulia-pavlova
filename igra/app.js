(() => {
  'use strict';
  // v3 · 04.12.2026: два режима – «С Юлей» (телефон по кругу) и «Сама» (7 карточек и предложения Юли).
  // Шкала «да/нет» убрана: ответ текстом и голосовым (запись хранится в IndexedDB на этом телефоне),
  // итоги – отчёт для Юли: темы, где больше всего сказано, фразы с сильными словами, все ответы.
  const VERSION = 4;
  const ARCH = 'yulia-igra-archive';
  const SET = 'yulia-igra-settings';
  const MODE_KEY = { yulia: 'yulia-igra-v1', solo: 'yulia-igra-solo' }; // старый ключ оставлен, чтобы не потерять начатые игры
  const $ = (s) => document.querySelector(s);
  const DECKS = window.DECKS;
  const YULIA_TG = 'YUA1325';

  // Предложения после игры в режиме «Сама» (линейка от 04.12.2026, цены показываем – решение Валерии).
  // Для бесплатного разбора нужно пройти игру в боте.
  const SHOW_PRICES = true;
  const BOT_LINK = 'https://t.me/notrewpo_bot?start=site';
  const OFFERS = {
    auto: { title: 'Авторазбор', price: 'Бесплатно', bot: true },
    voice: { title: 'Консультация голосом', price: '3 999 ₽', ask: 'консультацию голосом' },
    deep: { title: 'Консультация с разбором тонкого тела', price: '10 000 ₽', ask: 'консультацию с разбором тонкого тела (онлайн, 2–3 часа)' }
  };

  // Цвета колод — в гамме сайта
  const THEME_COLOR = {
    razo: '#E7E5E1', otn: '#D9714F', den: '#CFAE6B', real: '#8E9C82',
    sem: '#9E7A64', telo: '#D8A496', uver: '#A9472A'
  };
  const DARK_THEME = { uver: 1, sem: 1 };
  const THEME_SHORT = { razo: 'Разогрев', otn: 'Отношения', den: 'Деньги', real: 'Работа', sem: 'Семья', telo: 'Тело', uver: 'Уверенность' };
  // Иконки — чтобы тему было видно не только по цвету
  const ICON = {
    otn: '<path d="M12 19.5s-7-4.3-7-9.6A3.9 3.9 0 0 1 12 7.6a3.9 3.9 0 0 1 7 2.3c0 5.3-7 9.6-7 9.6z"/>',
    den: '<circle cx="12" cy="12" r="7.5"/><path d="M10.3 16.5V8h2.9a2.3 2.3 0 0 1 0 4.6H8.8M8.8 14.6h4.4"/>',
    real: '<path d="M6.5 17.5l11-11M9.5 6.5h8v8"/>',
    sem: '<path d="M4.5 11.5L12 5.5l7.5 6M6.5 10v9h11v-9"/>',
    telo: '<path d="M12 20v-8.5M12 11.5C8.4 11.5 6.5 8.8 6.5 5.5c3.6 0 5.5 2.7 5.5 6zm0 0c3.6 0 5.5-2.7 5.5-6-3.6 0-5.5 2.7-5.5 6z"/>',
    uver: '<path d="M12 4.5l2.3 4.8 5.2.7-3.8 3.6.9 5.2L12 16.3l-4.6 2.5.9-5.2-3.8-3.6 5.2-.7z"/>',
    razo: '<circle cx="12" cy="12" r="3.6"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6L18 18M6 18l1.4-1.4M16.6 7.4L18 6"/>'
  };
  const icon = (t) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[t]}</svg>`;
  // 04.12.2026: колода «Разогрев» убрана, вместо неё вторая порция «Отношений» – эта тема на поле чаще
  const THEMES = ['otn', 'den', 'real', 'sem', 'telo', 'uver'];
  const ORDER = ['otn', 'den', 'otn', 'real', 'sem', 'telo', 'uver'];
  const SOLO_QUOTA = { otn: 2 };            // «Сама»: отношения – 2 карточки, остальные темы по 1
  const SOLO_TOTAL = 7;
  const titleOf = (t) => (DECKS[t] ? DECKS[t].title : THEME_SHORT[t] || t);
  const TOKEN_COLORS = ['#F3F1EE', '#F0D59A', '#E9B89A', '#B9C7AE', '#BFB3D6', '#9FC1C9', '#E3A9A0', '#C9C3BA', '#F6E7C8', '#D4E2C6'];
  const OLD_ANSWERS = { no: 'Точно нет', mid: 'И да, и нет', yes: 'Точно да' };   // только для игр до v3
  // Сильные слова – подсказка Юле, где может болеть. Не диагноз.
  const PAIN = ['боюсь', 'страх', 'страш', 'не могу', 'не умею', 'не получается', 'устал', 'обид', 'одино', 'винов', 'вина ', 'стыд',
    'нельзя', 'должна', 'должен', 'не хватает', 'тревог', 'злюсь', 'злост', 'ревну', 'контрол', 'терплю', 'терпе', 'не замеча', 'не слыш',
    'не цен', 'боль', 'плач', 'плак', 'сил нет', 'нет сил', 'никто', 'никогда', 'одна ', 'один ', 'бросил', 'предал', 'потерял', 'сложно', 'трудно', 'не нужна', 'не нужен'];

  // Поле: 22 клетки по периметру сетки 6×7, по часовой от левого верхнего угла
  const CELLS = [];
  for (let c = 0; c < 6; c++) CELLS.push([0, c]);
  for (let r = 1; r < 7; r++) CELLS.push([r, 5]);
  for (let c = 4; c >= 0; c--) CELLS.push([6, c]);
  for (let r = 5; r >= 1; r--) CELLS.push([r, 0]);
  const N = CELLS.length;
  const themeOf = (i) => ORDER[(i * 3) % 7];

  // ---------- Хранилище ----------
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  };
  const settings = Object.assign({ sound: true }, parseJSON(ls.get(SET)) || {});
  const saveSettings = () => ls.set(SET, JSON.stringify(settings));
  function parseJSON(s) { try { return s ? JSON.parse(s) : null; } catch (e) { return null; } }

  // Голосовые: IndexedDB, ключ – id записи
  const vdb = (() => {
    let p;
    const open = () => p || (p = new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error('no idb')); return; }
      const r = indexedDB.open('yulia-igra-voice', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('v');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
    const run = (mode, fn) => open().then((db) => new Promise((res, rej) => {
      const t = db.transaction('v', mode); const req = fn(t.objectStore('v'));
      t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error);
    }));
    return {
      put: (k, v) => run('readwrite', (s) => s.put(v, k)),
      get: (k) => run('readonly', (s) => s.get(k)),
      del: (k) => run('readwrite', (s) => s.delete(k)),
      keys: () => run('readonly', (s) => s.getAllKeys())
    };
  })();

  // ---------- Telegram ----------
  const tg = window.Telegram && window.Telegram.WebApp;
  const inTg = !!(tg && tg.platform && tg.platform !== 'unknown');
  const tgv = (v) => inTg && tg.isVersionAtLeast && tg.isVersionAtLeast(v);
  if (inTg) {
    try {
      tg.ready(); tg.expand();
      tg.setHeaderColor && tg.setHeaderColor('#0B0B0A');
      tg.setBackgroundColor && tg.setBackgroundColor('#0B0B0A');
      tgv('7.7') && tg.disableVerticalSwipes();
      tg.BackButton && tg.BackButton.onClick(() => goBack());
    } catch (e) { /* старые версии Telegram */ }
  }
  const haptic = (kind) => {
    try {
      if (!inTg || !tg.HapticFeedback || !tgv('6.1')) return;
      if (kind === 'select') tg.HapticFeedback.selectionChanged();
      else if (kind === 'ok') tg.HapticFeedback.notificationOccurred('success');
      else tg.HapticFeedback.impactOccurred(kind || 'light');
    } catch (e) {}
  };
  const confirmAsk = (text) => new Promise((res) => {
    if (tgv('6.2') && tg.showConfirm) tg.showConfirm(text, res);
    else res(window.confirm(text));
  });

  // ---------- Звук (синтез, без файлов) ----------
  const sfx = (() => {
    let ctx, out;
    const ok = () => {
      if (!settings.sound) return false;
      try {
        if (!ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return false;
          ctx = new AC(); out = ctx.createGain(); out.gain.value = 0.5; out.connect(ctx.destination);
        }
        if (ctx.state === 'suspended') ctx.resume();
        return true;
      } catch (e) { return false; }
    };
    const vary = (x, p = 0.08) => x * (1 + (Math.random() * 2 - 1) * p);
    function tone(freq, dur, { type = 'sine', vol = 0.18, at = 0, slide = 0 } = {}) {
      const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
    }
    function noise(dur, { freq = 2000, q = 1, vol = 0.15, at = 0, sweep = 0 } = {}) {
      const t = ctx.currentTime + at, len = Math.ceil(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = buf; f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(freq, t);
      if (sweep) f.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f); f.connect(g); g.connect(out); src.start(t); src.stop(t + dur);
    }
    return {
      roll() { if (!ok()) return; for (let i = 0; i < 9; i++) noise(0.035, { freq: vary(2600, 0.3), q: 4, vol: vary(0.22, 0.3), at: i * 0.09 + Math.random() * 0.03 }); },
      step() { if (!ok()) return; tone(vary(520, 0.06), 0.07, { type: 'triangle', vol: 0.12 }); },
      land() { if (!ok()) return; tone(196, 0.22, { type: 'sine', vol: 0.22, slide: 0.8 }); noise(0.05, { freq: 900, q: 2, vol: 0.12 }); },
      flip() { if (!ok()) return; noise(0.28, { freq: 600, q: 0.8, vol: 0.12, sweep: 4 }); },
      tap() { if (!ok()) return; tone(vary(880, 0.04), 0.05, { type: 'sine', vol: 0.08 }); },
      done() { if (!ok()) return; tone(659, 0.18, { vol: 0.1 }); tone(988, 0.3, { vol: 0.09, at: 0.09 }); }
    };
  })();

  // ---------- Режим и состояние ----------
  let MODE = null, KEY = null, BAK = null, S = null;
  const solo = () => MODE === 'solo';
  function fresh() {
    return { v: VERSION, mode: MODE, players: [], pos: {}, turn: 0, decks: {}, history: [], pending: null, started: false, uid: 0, warmup: false, startedAt: null };
  }
  // Миграции: каждая поднимает сохранение на одну версию. Не удалять старые.
  const MIGRATIONS = {
    1: (s) => { s.warmup = false; s.startedAt = null; s.v = 2; return s; },   // у старых игр разогрев не включаем
    2: (s) => { if (s.pending) { delete s.pending.answer; s.pending.voice = null; } s.mode = 'yulia'; s.v = 3; return s; },
    3: (s) => { s.warmup = false; if (s.pending && !DECKS[s.pending.theme]) s.pending = null; s.v = 4; return s; }   // разогрева больше нет
  };
  function valid(s) {
    return s && typeof s === 'object' && Array.isArray(s.players) && s.pos && typeof s.pos === 'object'
      && Array.isArray(s.history) && Number.isInteger(s.turn)
      && s.players.every((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
      && (!s.pending || (DECKS[s.pending.theme] && DECKS[s.pending.theme].cards[s.pending.idx]));
  }
  function upgrade(s) {
    if (!s) return null;
    s.v = s.v || 1;
    if (s.v > VERSION) return null;                        // сохранение из более новой версии не трогаем
    while (s.v < VERSION) { const m = MIGRATIONS[s.v]; if (!m) return null; s = m(s); }
    return valid(s) ? s : null;
  }
  function load() {
    const main = upgrade(parseJSON(ls.get(KEY)));
    if (main) return main;
    const bak = upgrade(parseJSON(ls.get(BAK)));
    if (bak && ls.get(KEY)) setTimeout(() => toast('Игра восстановлена из резервной копии'), 600);
    return bak;
  }
  function save() {
    const prev = ls.get(KEY);
    if (prev) ls.set(BAK, prev);
    if (!ls.set(KEY, JSON.stringify(S))) toast('Память телефона переполнена – ответы не сохраняются');
  }
  function useMode(m) {
    MODE = m === 'solo' ? 'solo' : 'yulia';
    // Отдельные сохранения для контактов бота и обычной игры на сайте.
    KEY = MODE_KEY[MODE];
    if (solo() && botReady()) KEY += ':' + CID;
    BAK = KEY + '.bak';
    S = load() || fresh();
    if (solo() && botReady() && S.botSentAt && attempt > (S.botAttempt || 0)) {
      // Очередной номер теста выдаёт бот. Право принять ответы проверяется в ChatPlace.
      S = fresh();
    }
    S.mode = MODE;
    S.warmup = false;
    document.body.dataset.mode = MODE;
    try { const u = new URL(location.href); u.searchParams.set('mode', MODE); history.replaceState(null, '', u); } catch (e) {}
  }

  function draw(theme) {
    let d = S.decks[theme];
    if (!d || !d.length) {
      d = DECKS[theme].cards.map((_, i) => i);
      for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
    }
    const idx = d.pop();
    S.decks[theme] = d;
    return idx;
  }
  const current = () => S.players[S.turn % S.players.length];
  const turnsOf = (pid) => S.history.filter((h) => h.pid === pid).length;
  const inWarmup = () => false;
  const soloDone = () => solo() && S.history.length >= SOLO_TOTAL;

  // ---------- Экраны ----------
  function show(id) {
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
    window.scrollTo(0, 0);
    syncBack();
  }
  const visible = (sel) => !$(sel).hidden;
  function syncBack() {
    if (!inTg || !tg.BackButton || !tgv('6.1')) return;
    const need = visible('#menu-layer') || visible('#s-summary') || (visible('#s-setup') && S && S.started && S.players.length);
    need ? tg.BackButton.show() : tg.BackButton.hide();
  }
  function goBack() {
    if (visible('#menu-layer')) { closeMenu(); return; }
    if (visible('#s-summary') || visible('#s-setup')) { if (S.started && S.players.length) openGame(); }
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') goBack(); });

  // ---------- Выбор режима ----------
  $('#s-mode').onclick = (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b) return;
    sfx.tap(); haptic('select');
    enter(b.dataset.mode);
  };
  function enter(m) {
    useMode(m);
    if (S.started && S.players.length) openGame();
    else { show('s-setup'); renderPlayers(); }
  }

  // ---------- Участницы ----------
  const initial = (name) => (name.trim()[0] || '?').toUpperCase();
  function renderPlayers() {
    const one = solo();
    $('#setup-label').textContent = one ? 'Игра-знакомство · самостоятельно' : 'Игра-знакомство · с Юлей';
    $('#setup-h').textContent = one ? 'Как тебя зовут?' : 'Кто сегодня играет?';
    $('#setup-sub').textContent = one
      ? 'Семь карточек, по одной на каждую тему. Отвечай текстом или голосом, как удобнее. В конце сможешь отправить ответы Юле на разбор.'
      : 'Впиши имена в том порядке, в котором будете ходить. Телефон передаётся по кругу.';
    $('#rules-privacy').textContent = one && botReady()
      ? 'Ответы увидят Юля и её помощница. Разбор подготовит ИИ.'
      : 'Ответы останутся на этом устройстве, пока ты сама их не отправишь.';
    $('#add-name').placeholder = one ? 'Твоё имя' : 'Имя участника';
    $('#consent-text').innerHTML = one
      ? 'Я согласен(на) на <a href="../soglasie.html" target="_blank" rel="noopener">обработку персональных данных</a> по <a href="../politika.html" target="_blank" rel="noopener">политике</a>. Ответы хранятся на моём телефоне, Юле уходят, только если я их отправлю.'
      : 'Все участники согласны на <a href="../soglasie.html" target="_blank" rel="noopener">обработку персональных данных</a> по <a href="../politika.html" target="_blank" rel="noopener">политике</a>. Имена, ответы и голосовые хранятся только на этом телефоне.';
    if (one && botReady()) {
      $('#setup-sub').textContent = 'Семь карточек. Игру можно пройти один раз. Если прервёшься, вернись по той же ссылке на этом устройстве.';
      $('#consent-text').innerHTML = 'Я согласен(на) на <a href="../soglasie.html" target="_blank" rel="noopener">обработку персональных данных</a> по <a href="../politika.html" target="_blank" rel="noopener">политике</a>. После седьмой карточки ответы получат Юля и её помощница. Персональный разбор подготовит ИИ по методике Юли.';
    }
    const ol = $('#players');
    ol.innerHTML = '';
    S.players.forEach((p, i) => {
      const li = document.createElement('li');
      li.innerHTML = `<span class="num">${i + 1}</span><span class="token-i" style="background:${p.color}"></span><span class="name"></span><button class="rm" aria-label="Убрать">×</button>`;
      li.querySelector('.token-i').textContent = initial(p.name);
      li.querySelector('.name').textContent = p.name;
      li.querySelector('.rm').hidden = one && S.started;
      li.querySelector('.rm').onclick = () => {
        S.players.splice(i, 1);
        delete S.pos[p.id];
        if (S.turn >= S.players.length) S.turn = 0;
        save(); renderPlayers();
      };
      ol.appendChild(li);
    });
    $('#add-form').hidden = one && S.players.length >= 1;
    $('#btn-start').disabled = S.players.length < 1 || (!S.started && !S.consent);
    $('#opt-consent').checked = !!S.consent;
    $('#consent-row').hidden = S.started;
    $('#btn-start').textContent = S.started ? 'Вернуться к игре' : (one ? 'Начать' : 'Начать игру');
    $('#rules-yulia').hidden = one; $('#rules-solo').hidden = !one;
    syncBack();
  }
  $('#opt-consent').onchange = (e) => { S.consent = e.target.checked; S.consentAt = S.consent ? Date.now() : 0; save(); renderPlayers(); };
  $('#add-form').onsubmit = (e) => {
    e.preventDefault();
    const inp = $('#add-name');
    const name = inp.value.trim().replace(/\s+/g, ' ');
    if (!name) return;
    if (S.players.length >= (solo() ? 1 : 10)) { toast(solo() ? 'В этом режиме играет один человек' : 'Не больше 10 участников'); return; }
    const used = new Set(S.players.map((p) => p.color));
    const color = TOKEN_COLORS.find((c) => !used.has(c)) || TOKEN_COLORS[S.players.length % TOKEN_COLORS.length];
    const id = 'p' + (++S.uid);
    S.players.push({ id, name, color });
    S.pos[id] = 0;
    inp.value = '';
    haptic('select'); sfx.tap();
    save(); renderPlayers();
    if (!solo()) inp.focus();
  };
  $('#btn-start').onclick = () => {
    if (!S.players.length) return;
    if (!S.started && !S.consent) { toast('Отметь согласие на обработку данных'); return; }
    sfx.tap();
    if (!S.started) { openRules(); return; }
    openGame();
  };
  // Правила перед стартом (каждая новая игра)
  function openRules() {
    $('#rules-list-solo').hidden = !solo();
    $('#rules-list-yulia').hidden = solo();
    $('#zapros-box').hidden = !solo();
    $('#zapros').value = S.zapros || '';
    zaprosCheck();
    show('s-rules');
  }
  // «Сама»: запрос обязателен до первой карточки
  function zaprosCheck() {
    const need = solo() && !(S.zapros || '').trim();
    $('#btn-rules-go').disabled = need;
    $('#btn-rules-go').textContent = need ? 'Впиши свой запрос' : (solo() ? 'Спасибо, что делишься. Начинаем' : 'Понятно, начинаем');
  }
  $('#zapros').oninput = (e) => { S.zapros = e.target.value; save(); zaprosCheck(); };
  $('#btn-rules-go').onclick = () => {
    if (dict.on) stopDict();
    if (solo() && !(S.zapros || '').trim()) { toast('Напиши свой запрос'); $('#zapros').focus(); return; }
    if (!S.started) { S.started = true; S.startedAt = Date.now(); }
    save(); sfx.tap(); haptic('select');
    openGame();
  };
  $('#btn-rules-back').onclick = () => { show('s-setup'); renderPlayers(); };
  $('#btn-mode').onclick = () => { show('s-mode'); };

  // ---------- Поле ----------
  const board = $('#board');
  const tokensLayer = document.createElement('div');
  tokensLayer.className = 'tokens';
  CELLS.forEach(([r, c], i) => {
    const el = document.createElement('div');
    const t = themeOf(i);
    el.className = 'cell' + (i === 0 ? ' start' : '') + (DARK_THEME[t] ? ' dark' : '');
    el.style.gridArea = `${r + 1}/${c + 1}`;
    el.style.background = THEME_COLOR[t];
    el.innerHTML = i === 0 ? '<span>Старт</span>' : icon(t);
    el.title = DECKS[t].title;
    el.dataset.i = i;
    board.appendChild(el);
  });
  board.appendChild(tokensLayer);
  const cellEl = (i) => board.querySelector(`.cell[data-i="${i}"]`);

  $('#legend').innerHTML = THEMES.map((t) => `<li data-t="${t}"><i class="${DARK_THEME[t] ? 'dark' : ''}" style="background:${THEME_COLOR[t]}">${icon(t)}</i>${THEME_SHORT[t]}</li>`).join('');

  // Фишки живут постоянно, чтобы движение анимировалось, а не перерисовывалось
  const tokenEls = {};
  function renderTokens(hopId) {
    const byCell = {};
    S.players.forEach((p) => { const i = S.pos[p.id] || 0; (byCell[i] = byCell[i] || []).push(p); });
    const me = current();
    const alive = new Set();
    Object.entries(byCell).forEach(([i, ps]) => {
      const el = cellEl(i);
      const cx = el.offsetLeft + el.offsetWidth / 2, cy = el.offsetTop + el.offsetHeight / 2;
      ps.forEach((p, k) => {
        const n = ps.length;
        const ang = (k / n) * Math.PI * 2 - Math.PI / 2;
        const rad = n > 1 ? Math.min(el.offsetWidth * 0.24, 6 + n * 2) : 0;
        let t = tokenEls[p.id];
        if (!t) {
          t = document.createElement('div');
          t.className = 'token'; t.innerHTML = '<b></b>';
          tokensLayer.appendChild(t); tokenEls[p.id] = t;
        }
        alive.add(p.id);
        t.style.background = p.color;
        t.firstChild.textContent = initial(p.name);
        t.classList.toggle('me', !!(me && p.id === me.id));
        t.style.left = cx + Math.cos(ang) * rad + 'px';
        t.style.top = cy + Math.sin(ang) * rad + 'px';
        if (hopId === p.id && !reduced) { t.classList.remove('hop'); void t.offsetWidth; t.classList.add('hop'); }
      });
    });
    Object.keys(tokenEls).forEach((id) => { if (!alive.has(id)) { tokenEls[id].remove(); delete tokenEls[id]; } });
  }

  function renderQueue() {
    const q = $('#queue');
    q.innerHTML = '';
    if (solo()) {
      const b = document.createElement('span');
      b.className = 'q on';
      b.textContent = `Карточка ${Math.min(S.history.length + 1, SOLO_TOTAL)} из ${SOLO_TOTAL}`;
      q.appendChild(b);
      const cnt = {}; S.history.forEach((h) => { cnt[h.theme] = (cnt[h.theme] || 0) + 1; });
      for (const li of document.querySelectorAll('#legend li')) li.classList.toggle('done', (cnt[li.dataset.t] || 0) >= (SOLO_QUOTA[li.dataset.t] || 1));
      return;
    }
    const me = current();
    S.players.forEach((p) => {
      const b = document.createElement('span');
      b.className = 'q' + (me && p.id === me.id ? ' on' : '');
      b.innerHTML = `<span class="token-i" style="background:${p.color}"></span><span></span>`;
      b.firstChild.textContent = initial(p.name);
      b.lastChild.textContent = p.name;
      q.appendChild(b);
    });
    const on = q.querySelector('.on');
    on && on.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }

  function renderTurn() {
    const me = current();
    $('#turn-name').textContent = me ? me.name : '';
    $('#turn-label').textContent = inWarmup(me) ? 'Разогрев · ходит' : (solo() ? 'Твой ход' : 'Ходит');
    $('#dice-hint').textContent = 'Нажми на кубик';
    $('#dice-hint').classList.add('call');
    $('#dice-btn').classList.add('wait');
    renderQueue(); renderTokens();
  }

  function openGame() {
    if (soloDone()) {
      if (!botReady()) openOffer();
      else if (S.botSentAt) showSent();
      else showRetry();
      return;
    }
    show('s-game');
    renderTurn();
    if (S.pending) openCard(true);
  }

  // ---------- Кубик ----------
  const FACE = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
  let spin = 0, busy = false;
  const cube = $('#cube');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function bump(el, cls) {
    if (reduced) return;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), 500);
  }

  async function roll() {
    if (busy || S.pending || !S.players.length || soloDone()) return;
    busy = true;
    const scene = $('#dice-btn');
    scene.classList.remove('wait'); scene.classList.add('busy');
    $('#dice-hint').textContent = '';
    $('#dice-hint').classList.remove('call');
    bump(scene, 'windup');
    await sleep(reduced ? 0 : 110);
    haptic('medium'); sfx.roll();
    const v = 1 + Math.floor(Math.random() * 6);
    spin += 2;
    const [rx, ry] = FACE[v];
    cube.style.transform = `rotateX(-18deg) rotateY(18deg) rotateX(${rx + spin * 360}deg) rotateY(${ry + spin * 360}deg)`;
    await sleep(reduced ? 50 : 1150);
    haptic('light');
    bump($('#board'), 'thud');
    $('#dice-hint').textContent = `Выпало ${v}`;

    const me = current();
    const warm = inWarmup(me);
    let p = S.pos[me.id] || 0;
    const step = async (ms) => {
      p = (p + 1) % N;
      S.pos[me.id] = p;
      renderTokens(me.id);
      haptic('select'); sfx.step();
      await sleep(reduced ? 30 : ms);
    };
    for (let s = 0; s < v; s++) await step(300);
    // «Сама»: каждая тема по одному разу – фишка доходит до ближайшей клетки с новой темой
    if (solo()) {
      const full = (th) => S.history.filter((h) => h.theme === th).length >= (SOLO_QUOTA[th] || 1);
      if (full(themeOf(p))) $('#dice-hint').textContent = 'Тема уже была – идём к новой';
      let guard = 0;
      while (full(themeOf(p)) && guard++ < N) await step(180);
    }
    const land = cellEl(p);
    land.classList.add('land');
    sfx.land(); haptic('medium');
    await sleep(reduced ? 30 : 450);
    land.classList.remove('land');

    const theme = themeOf(p);
    S.pending = { pid: me.id, theme, idx: draw(theme), note: '', voice: null, warm };
    save();
    scene.classList.remove('busy');
    busy = false;
    openCard(false);
  }
  $('#dice-btn').onclick = roll;
  $('#dice-btn').onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); roll(); } };

  // ---------- Голос: запись ----------
  const canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  const MAX_REC = 180;
  const rec = { mr: null, stream: null, chunks: [], t0: 0, timer: 0, stopping: null };
  const fmtDur = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const extOf = (type) => (/mp4|aac|m4a/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : 'webm');
  function pickType() {
    const list = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
    return list.find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
  }
  async function startRec() {
    if (!canRecord) { toast('Этот браузер не умеет записывать голос'); return; }
    if (dict.on) stopDict();
    try {
      rec.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) { toast('Нет доступа к микрофону'); return; }
    const type = pickType();
    rec.chunks = [];
    try { rec.mr = type ? new MediaRecorder(rec.stream, { mimeType: type }) : new MediaRecorder(rec.stream); }
    catch (e) { rec.stream.getTracks().forEach((t) => t.stop()); toast('Запись не запускается'); return; }
    rec.mr.ondataavailable = (ev) => { if (ev.data && ev.data.size) rec.chunks.push(ev.data); };
    rec.stopping = new Promise((res) => { rec.mr.onstop = res; });
    rec.mr.start(1000);
    rec.t0 = Date.now();
    haptic('medium');
    renderVoice();
    rec.timer = setInterval(() => {
      const s = (Date.now() - rec.t0) / 1000;
      $('#rec-label').textContent = `Стоп · ${fmtDur(s)}`;
      if (s >= MAX_REC) stopRec();
    }, 250);
  }
  async function stopRec() {
    if (!rec.mr) return;
    clearInterval(rec.timer);
    const mr = rec.mr, dur = (Date.now() - rec.t0) / 1000;
    rec.mr = null;
    try { mr.state !== 'inactive' && mr.stop(); } catch (e) {}
    await rec.stopping;
    rec.stream && rec.stream.getTracks().forEach((t) => t.stop());
    rec.stream = null;
    const type = (mr.mimeType || rec.chunks[0] && rec.chunks[0].type || 'audio/webm').split(';')[0];
    const blob = new Blob(rec.chunks, { type });
    rec.chunks = [];
    if (!S.pending || blob.size < 800) { renderVoice(); return; }
    const id = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    try {
      await vdb.put(id, { blob, type, dur });
      if (S.pending.voice) vdb.del(S.pending.voice.id).catch(() => {});
      S.pending.voice = { id, dur: Math.round(dur), type };
      updateDone();
      save();
      haptic('ok');
    } catch (e) { toast('Не получилось сохранить голосовое'); }
    renderVoice();
  }
  const blobUrls = [];
  async function voiceUrl(id) {
    try {
      const v = await vdb.get(id);
      if (!v || !v.blob) return null;
      const u = URL.createObjectURL(v.blob); blobUrls.push(u); return u;
    } catch (e) { return null; }
  }
  async function renderVoice() {
    const pd = S.pending;
    const recording = !!rec.mr;
    $('#btn-rec').classList.toggle('on', recording);
    $('#btn-rec').hidden = !canRecord || solo();
    $('#rec-label').textContent = recording ? 'Стоп · 0:00' : (pd && pd.voice ? 'Перезаписать' : 'Записать голосом');
    $('#btn-dict').disabled = recording;
    updateDone();
    const clip = $('#voice-clip');
    if (!recording && pd && pd.voice) {
      clip.hidden = false;
      const a = clip.querySelector('audio');
      if (a.dataset.id !== pd.voice.id) { a.dataset.id = pd.voice.id; a.src = (await voiceUrl(pd.voice.id)) || ''; }
      $('#clip-dur').textContent = fmtDur(pd.voice.dur);
    } else clip.hidden = true;
  }
  $('#btn-rec').onclick = () => (rec.mr ? stopRec() : startRec());
  $('#btn-voice-del').onclick = async () => {
    const pd = S.pending;
    if (!pd || !pd.voice) return;
    vdb.del(pd.voice.id).catch(() => {});
    pd.voice = null; save();
    const a = $('#voice-clip audio'); a.removeAttribute('src'); a.dataset.id = '';
    renderVoice();
  };

  // ---------- Голос: диктовка в текст (где браузер умеет) ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const dict = { on: false, r: null, base: '', btn: '#btn-dict', label: '#dict-label' };
  // поле карточки по умолчанию; для запроса – своё поле и своя кнопка
  function startDict(ta, onText, btn, label) {
    if (!SR || rec.mr) return;
    const r = new SR();
    r.lang = 'ru-RU'; r.continuous = true; r.interimResults = true;
    ta = ta || $('#card-note');
    onText = onText || ((v) => { if (S.pending) { S.pending.note = v; save(); updateDone(); } });
    dict.btn = btn || '#btn-dict'; dict.label = label || '#dict-label';
    const max = +ta.getAttribute('maxlength') || 1000;
    dict.base = ta.value ? ta.value.replace(/\s*$/, ' ') : '';
    r.onresult = (ev) => {
      let fin = '', mid = '';
      for (let i = 0; i < ev.results.length; i++) (ev.results[i].isFinal ? (fin += ev.results[i][0].transcript) : (mid += ev.results[i][0].transcript));
      ta.value = (dict.base + fin + mid).slice(0, max);
      onText(ta.value);
    };
    r.onerror = (ev) => { if (ev.error === 'not-allowed') toast('Нет доступа к микрофону'); stopDict(); };
    r.onend = () => { if (dict.on) stopDict(); };
    try { r.start(); } catch (e) { return; }
    dict.on = true; dict.r = r;
    $(dict.btn).classList.add('on'); $(dict.label).textContent = 'Стоп';
  }
  function stopDict() {
    dict.on = false;
    try { dict.r && dict.r.stop(); } catch (e) {}
    dict.r = null;
    $(dict.btn).classList.remove('on'); $(dict.label).textContent = 'Надиктовать';
  }
  $('#btn-dict').hidden = !SR;
  $('#btn-dict').onclick = () => (dict.on ? stopDict() : startDict());
  $('#btn-zdict').hidden = !SR;
  $('#btn-zdict').onclick = () => (dict.on ? stopDict() : startDict($('#zapros'), (v) => { S.zapros = v; save(); zaprosCheck(); }, '#btn-zdict', '#zdict-label'));

  // ---------- Карточка ----------
  const cardLayer = $('#card-layer');
  const flip = $('#card-flip');
  const cardViewport = window.visualViewport;

  // On iOS the keyboard resizes and can pan the visual viewport, not the layout viewport.
  function syncCardViewport() {
    if (!cardViewport || cardLayer.hidden) return;
    cardLayer.style.setProperty('--card-viewport-height', `${cardViewport.height}px`);
    cardLayer.style.setProperty('--card-viewport-top', `${cardViewport.offsetTop}px`);
  }
  if (cardViewport) {
    cardViewport.addEventListener('resize', syncCardViewport);
    cardViewport.addEventListener('scroll', syncCardViewport);
  }

  function fillCard() {
    const pd = S.pending;
    const me = S.players.find((x) => x.id === pd.pid);
    const chip = $('#card-theme');
    chip.innerHTML = icon(pd.theme) + '<span></span>';
    chip.lastChild.textContent = titleOf(pd.theme);
    chip.style.background = THEME_COLOR[pd.theme];
    chip.style.color = DARK_THEME[pd.theme] ? '#fff' : '#121211';
    chip.style.boxShadow = pd.theme === 'razo' ? 'inset 0 0 0 1px rgba(18,18,17,.18)' : '';
    $('#card-who').textContent = solo() ? `${Math.min(S.history.length + 1, SOLO_TOTAL)} из ${SOLO_TOTAL}` : (me ? me.name : '');
    $('#card-phrase').textContent = DECKS[pd.theme].cards[pd.idx];
    $('#card-hint').textContent = solo()
      ? 'Постарайся ответить максимально развёрнуто: чем подробнее ответ, тем точнее Юля разберёт твою ситуацию. ' + (SR ? 'Напиши или надиктуй.' : 'Напиши – или надиктуй микрофоном на клавиатуре.')
      : 'Продолжи фразу вслух и расскажи, почему она тебе выпала. Ответ можно записать голосом или парой слов.';
    $('#card-note').placeholder = solo() ? 'Мой ответ…' : 'Ответ – коротко, по желанию';
    $('#card-note').value = pd.note || '';
    $('#btn-done').textContent = solo() && S.history.length + 1 >= SOLO_TOTAL ? 'Готово' : 'Дальше';
    renderVoice();
    updateDone();
    startTimer();
    $('#card-front').scrollTop = 0;
  }
  // «Сама»: «Дальше» – только когда есть ответ (текст, голосовое или идёт запись)
  const hasAnswer = (pd) => !!(pd && ((pd.note || '').trim() || (!solo() && (pd.voice || rec.mr))));
  function updateDone() {
    const pd = S.pending;
    const need = solo() && !hasAnswer(pd);
    $('#btn-done').disabled = need;
    $('#done-hint').hidden = !need;
  }
  // «Сама»: минута на ответ. Время вышло – таймер краснеет, карточка остаётся открытой
  const ANSWER_SEC = 60;
  let timerId = 0;
  function startTimer() {
    clearInterval(timerId);
    const el = $('#card-timer');
    if (!solo() || !S.pending) { el.hidden = true; return; }
    if (!S.pending.t0) { S.pending.t0 = Date.now(); save(); }
    el.hidden = false;
    const tick = () => {
      if (!S.pending) { clearInterval(timerId); return; }
      const left = Math.max(0, ANSWER_SEC - Math.floor((Date.now() - S.pending.t0) / 1000));
      el.classList.toggle('over', left === 0);
      el.classList.toggle('soon', left > 0 && left <= 10);
      $('#timer-num').textContent = left ? fmtDur(left) : 'Время вышло – допиши мысль';
      if (!left) clearInterval(timerId);
    };
    tick();
    timerId = setInterval(tick, 500);
  }
  async function openCard(instant) {
    flip.classList.remove('open');
    cardLayer.hidden = false;
    syncCardViewport();
    fillCard();
    if (instant || reduced) { flip.classList.add('open'); focusCard(); return; }
    await sleep(380);
    flip.classList.add('open');
    sfx.flip(); haptic('ok');
    setTimeout(focusCard, 450);
  }
  let kbd = false;
  document.addEventListener('keydown', () => { kbd = true; }, true);
  document.addEventListener('pointerdown', () => { kbd = false; }, true);
  function focusCard() { if (!kbd) return; const b = $('#card-note'); b && b.focus({ preventScroll: true }); }
  $('#card-note').oninput = (e) => { if (S.pending) { S.pending.note = e.target.value; save(); updateDone(); } };
  $('#btn-swap').onclick = async () => {
    const pd = S.pending;
    if (!pd || rec.mr) return;
    if ((pd.note || pd.voice) && !(await confirmAsk('Взять другую карточку? Ответ на эту сотрётся.'))) return;
    if (dict.on) stopDict();
    if (pd.voice) vdb.del(pd.voice.id).catch(() => {});
    pd.idx = draw(pd.theme); pd.note = ''; pd.voice = null; pd.t0 = 0;
    save();
    flip.classList.remove('open');
    setTimeout(() => { fillCard(); flip.classList.add('open'); sfx.flip(); }, reduced ? 0 : 320);
  };
  $('#btn-done').onclick = async () => {
    if (rec.mr) await stopRec();
    if (dict.on) stopDict();
    const pd = S.pending;
    if (!pd) return;
    if (solo() && !hasAnswer(pd)) { toast('Напиши или надиктуй ответ'); updateDone(); return; }
    clearInterval(timerId);
    const me = S.players.find((x) => x.id === pd.pid);
    S.history.push({
      pid: pd.pid, name: me ? me.name : '', theme: pd.theme,
      text: DECKS[pd.theme].cards[pd.idx], note: (pd.note || '').trim(), voice: pd.voice || null, t: Date.now()
    });
    S.pending = null;
    sfx.done();
    cardLayer.hidden = true;
    flip.classList.remove('open');
    // после клавиатуры телефон оставляет страницу сдвинутой – возвращаем поле на экран
    if (document.activeElement) document.activeElement.blur();
    const top = () => { window.scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0; };
    top(); setTimeout(top, 120); setTimeout(top, 400);
    if (soloDone()) { save(); finishSolo(); return; }
    if (solo()) {
      const got = S.history.filter((h) => h.theme === pd.theme).length;
      const need = SOLO_QUOTA[pd.theme] || 1;
      const left = SOLO_TOTAL - S.history.length;
      themeDone(got >= need ? `✓ ${THEME_SHORT[pd.theme]} – закрыто` : `✓ ${THEME_SHORT[pd.theme]} – ещё одна карточка впереди`,
        `Идём дальше · осталось ${left} из ${SOLO_TOTAL}`);
    }
    nextTurn();
  };
  function nextTurn() {
    S.turn = (S.turn + 1) % S.players.length;
    save(); renderTurn();
    const me = current();
    if (S.players.length > 1) toast(`Передай телефон: ${me.name}`);
  }

  // ---------- Меню ----------
  function openMenu() {
    $('#menu-sound').textContent = settings.sound ? 'Звук: включён' : 'Звук: выключен';
    for (const el of document.querySelectorAll('#menu-layer [data-only=yulia]')) el.hidden = solo();
    $('#menu-layer').hidden = false; syncBack();
    if (kbd) $('#menu-layer .sheet-item').focus({ preventScroll: true });
  }
  function closeMenu() { $('#menu-layer').hidden = true; syncBack(); }
  $('#btn-menu').onclick = openMenu;
  $('#btn-menu2').onclick = openMenu;
  $('#menu-layer').onclick = async (e) => {
    const act = e.target.closest('[data-act]');
    if (!act && e.target !== e.currentTarget) return;
    const a = act ? act.dataset.act : 'close';
    if (a === 'sound') {
      settings.sound = !settings.sound; saveSettings(); sfx.tap();
      $('#menu-sound').textContent = settings.sound ? 'Звук: включён' : 'Звук: выключен';
      return;
    }
    closeMenu();
    if (a === 'summary') openSummary();
    else if (a === 'skip') { if (!busy) nextTurn(); }
    else if (a === 'players') { show('s-setup'); renderPlayers(); }
    else if (a === 'mode') show('s-mode');
    else if (a === 'new') newGame();
  };

  // Завершённую игру не стираем, а кладём в архив (последние 10)
  function archive() {
    if (!S.history.length || solo()) return;
    const list = parseJSON(ls.get(ARCH)) || [];
    list.unshift({ at: Date.now(), startedAt: S.startedAt, players: S.players.map((p) => ({ id: p.id, name: p.name, color: p.color })), history: S.history });
    ls.set(ARCH, JSON.stringify(list.slice(0, 10)));
  }
  async function newGame() {
    const q = solo() ? 'Пройти заново? Прошлые ответы сотрутся с телефона.' : 'Начать новую игру? Итоги этой игры останутся в «Прошлых играх» на странице итогов.';
    if (S.history.length && !(await confirmAsk(q))) return;
    archive();
    const keepPlayers = S.players, consent = S.consent, consentAt = S.consentAt;
    S = fresh();
    S.uid = keepPlayers.reduce((m, p) => Math.max(m, +p.id.slice(1) || 0), 0);
    S.players = keepPlayers; S.warmup = false;
    if (solo()) { S.consent = consent; S.consentAt = consentAt; }
    keepPlayers.forEach((p) => { S.pos[p.id] = 0; });
    save();
    gcVoices();
    $('#card-layer').hidden = true;
    show('s-setup'); renderPlayers();
  }
  // Удаляем голосовые, на которые больше никто не ссылается (ни игра, ни архив)
  async function gcVoices() {
    try {
      const keep = new Set();
      const add = (h) => { if (h && h.voice) keep.add(h.voice.id); };
      for (const k of Object.values(MODE_KEY)) {
        for (const kk of [k, k + '.bak']) {
          const s = parseJSON(ls.get(kk));
          if (s) { (s.history || []).forEach(add); if (s.pending && s.pending.voice) keep.add(s.pending.voice.id); }
        }
      }
      (parseJSON(ls.get(ARCH)) || []).forEach((g) => (g.history || []).forEach(add));
      const keys = await vdb.keys();
      keys.filter((k) => !keep.has(k)).forEach((k) => vdb.del(k).catch(() => {}));
    } catch (e) {}
  }

  // ---------- Отчёт ----------
  function grouped(players, history) {
    const ids = new Set(players.map((p) => p.id));
    const out = players.map((p) => ({ p, items: history.filter((h) => h.pid === p.id) }));
    const map = {};
    history.filter((h) => !ids.has(h.pid)).forEach((h) => { (map[h.pid] = map[h.pid] || { p: { name: h.name, color: '#6F6A63' }, items: [] }).items.push(h); });
    return out.concat(Object.values(map));
  }
  // Где больше всего сказано: длина ответа + длительность голосового (+ старая отметка «Точно да»)
  function focusThemes(items) {
    const c = {};
    items.filter((h) => h.theme !== 'razo').forEach((h) => {
      const w = (h.note ? Math.min(h.note.length, 400) / 40 : 0) + (h.voice ? Math.min(h.voice.dur, 180) / 15 : 0) + (h.answer === 'yes' ? 3 : 0);
      if (w > 0) c[h.theme] = (c[h.theme] || 0) + w;
    });
    return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => titleOf(t));
  }
  const painOf = (txt) => { const l = ' ' + (txt || '').toLowerCase() + ' '; return PAIN.filter((w) => l.includes(w)); };
  function painQuotes(items) {
    return items.filter((h) => h.note && painOf(h.note).length).map((h) => ({ h, words: painOf(h.note) }));
  }
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trim() + '…' : s);
  const voiceCount = (items) => items.filter((h) => h.voice).length;

  function personCard(p, items) {
    const d = document.createElement('div');
    d.className = 'person';
    d.innerHTML = `<div class="person-head"><span class="token-i" style="background:${p.color}"></span><span class="name"></span><span class="cnt">${items.length} карт.</span></div>`;
    d.querySelector('.token-i').textContent = initial(p.name);
    d.querySelector('.name').textContent = p.name;
    if (!items.length) { const e = document.createElement('p'); e.className = 'focus'; e.textContent = 'Ещё нет ходов'; d.appendChild(e); return d; }
    const rep = document.createElement('div'); rep.className = 'report';
    const f = focusThemes(items);
    const pq = painQuotes(items);
    const vc = voiceCount(items);
    const line = (label, val) => { const el = document.createElement('p'); el.innerHTML = '<span></span> <b></b>'; el.firstChild.textContent = label; el.lastChild.textContent = val; rep.appendChild(el); };
    line('Больше всего сказано:', f.length ? f.join(', ') : (vc || items.some((h) => h.note) ? 'пока только разогрев' : 'ответы не записаны'));
    if (vc) line('Голосовых:', `${vc} – слушать ниже`);
    if (pq.length) {
      const h = document.createElement('p'); h.className = 'pain-h'; h.textContent = 'Где может болеть (сильные слова в ответах):'; rep.appendChild(h);
      pq.slice(0, 4).forEach(({ h: it }) => {
        const q = document.createElement('blockquote'); q.textContent = `«${cut(it.note, 160)}»`;
        const s = document.createElement('small'); s.textContent = titleOf(it.theme); q.appendChild(s); rep.appendChild(q);
      });
    }
    d.appendChild(rep);
    items.forEach((h) => {
      const e = document.createElement('div');
      e.className = 'entry';
      e.innerHTML = `<div class="entry-top"><i style="background:${THEME_COLOR[h.theme]}"></i><span></span>${h.answer ? `<span class="badge ${h.answer}">${OLD_ANSWERS[h.answer]}</span>` : ''}</div><p></p>`;
      e.querySelector('.entry-top span').textContent = titleOf(h.theme);
      e.querySelector('p').textContent = h.text;
      if (h.note) { const n = document.createElement('p'); n.className = 'ans'; n.textContent = h.note; e.appendChild(n); }
      if (h.voice) {
        const a = document.createElement('audio'); a.controls = true; a.preload = 'metadata'; a.className = 'clip';
        voiceUrl(h.voice.id).then((u) => { if (u) a.src = u; else { const m = document.createElement('p'); m.className = 'note'; m.textContent = 'Голосовое не найдено на этом телефоне'; a.replaceWith(m); } });
        e.appendChild(a);
      }
      if (!h.note && !h.voice && !h.answer) { const n = document.createElement('p'); n.className = 'note'; n.textContent = 'Ответ не записан'; e.appendChild(n); }
      d.appendChild(e);
    });
    return d;
  }
  const fmtDate = (ts) => new Date(ts || Date.now()).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  function openSummary() {
    show('s-summary');
    blobUrls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const box = $('#summary');
    box.innerHTML = '';
    if (!S.history.length) {
      const e = document.createElement('p'); e.className = 'empty';
      e.textContent = 'Пока ни одной карточки. Отчёт появится после первых ходов.'; box.appendChild(e);
    } else {
      grouped(S.players, S.history).forEach(({ p, items }) => box.appendChild(personCard(p, items)));
    }
    $('#btn-voices').hidden = !voiceCount(S.history);
    const list = parseJSON(ls.get(ARCH)) || [];
    if (list.length) {
      const h = document.createElement('p'); h.className = 'label arch-label'; h.textContent = 'Прошлые игры';
      box.appendChild(h);
      list.forEach((g) => {
        const row = document.createElement('div'); row.className = 'arch';
        row.innerHTML = `<div><b></b><span></span></div><button class="pill ghost small">Скопировать</button>`;
        row.querySelector('b').textContent = fmtDate(g.startedAt || g.at);
        row.querySelector('span').textContent = `${g.players.map((p) => p.name).join(', ')} · ${g.history.length} карт.`;
        row.querySelector('button').onclick = () => copyText(summaryText(g.players, g.history, g.startedAt || g.at));
        box.appendChild(row);
      });
    }
  }
  function answersText(items) {
    const lines = [];
    items.forEach((h) => {
      lines.push(`• ${titleOf(h.theme)}: «${h.text}»`);
      if (h.note) lines.push(`  – ${h.note}`);
      if (h.answer) lines.push(`  (отметка: ${OLD_ANSWERS[h.answer]})`);
      if (h.voice) lines.push(`  [голосовое ${fmtDur(h.voice.dur)}]`);
    });
    return lines;
  }
  function summaryText(players, history, ts) {
    const lines = [`Отчёт игры-знакомства, ${fmtDate(ts)}`, `Участников: ${players.length}, карточек: ${history.length}`, ''];
    grouped(players, history).forEach(({ p, items }) => {
      if (!items.length) return;
      lines.push(`— ${p.name}`);
      const f = focusThemes(items);
      if (f.length) lines.push(`Больше всего сказано: ${f.join(', ')}`);
      const pq = painQuotes(items);
      if (pq.length) { lines.push('Где может болеть:'); pq.slice(0, 4).forEach(({ h }) => lines.push(`  «${cut(h.note, 160)}» (${titleOf(h.theme)})`)); }
      lines.push(...answersText(items));
      lines.push('');
    });
    return lines.join('\n').trim();
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:0';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove();
    return ok;
  }
  async function copyText(text) {
    const ok = await copy(text);
    haptic(ok ? 'ok' : 'heavy'); ok && sfx.done();
    toast(ok ? 'Скопировано' : 'Не получилось скопировать');
  }
  // Чат Юли в Telegram с готовым текстом; отправляет сам человек
  async function openTg(text) {
    await copy(text);
    if (text.length > 3000) text = text.slice(0, 3000) + '\n…(полный текст скопирован, вставь его в чат)';
    const url = 'https://t.me/' + YULIA_TG + '?text=' + encodeURIComponent(text);
    haptic('ok'); sfx.done();
    try {
      if (inTg && tg.openTelegramLink) tg.openTelegramLink(url);
      else window.open(url, '_blank', 'noopener');
    } catch (e) { location.href = url; }
  }
  // Голосовые – файлами через «Поделиться» (на телефоне можно выбрать Telegram)
  async function shareVoices(items, who) {
    const files = [];
    let i = 0;
    for (const h of items) {
      if (!h.voice) continue;
      try {
        const v = await vdb.get(h.voice.id);
        if (v && v.blob) files.push(new File([v.blob], `${(h.name || who || 'otvet').replace(/[^\wа-яё-]+/gi, '_')}_${++i}_${THEME_SHORT[h.theme]}.${extOf(v.type)}`, { type: v.type }));
      } catch (e) {}
    }
    if (!files.length) { toast('Голосовых нет'); return false; }
    if (navigator.canShare && navigator.canShare({ files })) {
      try { await navigator.share({ files, title: 'Голосовые с игры' }); return true; }
      catch (e) { if (e && e.name === 'AbortError') return false; }
    }
    toast('Здесь нельзя переслать файлы – запиши голосовое Юле прямо в чате');
    return false;
  }
  $('#btn-copy').onclick = () => {
    if (!S.history.length) { toast('Пока нечего копировать'); return; }
    copyText(summaryText(S.players, S.history, S.startedAt));
  };
  $('#btn-send').onclick = async () => {
    if (!S.history.length) { toast('Пока нечего отправлять'); return; }
    await openTg(summaryText(S.players, S.history, S.startedAt));
    toast('Отчёт скопирован и открыт чат с Юлей');
  };
  $('#btn-voices').onclick = () => shareVoices(S.history);
  $('#btn-back').onclick = () => openGame();
  $('#btn-new').onclick = () => newGame();

  // ---------- «Сама» из Telegram-бота (ChatPlace): ответы уходят во входящий вебхук ChatPlace ----------
  // Бот даёт ссылку: igra/?mode=solo&cp=<токен вебхука>&cid=<clientId подписчика>
  const QS = new URLSearchParams(location.search);
  const CP = /^[0-9a-f]{40,160}$/.test(QS.get('cp') || '') ? QS.get('cp') : '';
  const CID = /^[0-9a-f-]{36}$/i.test(QS.get('cid') || '') ? QS.get('cid') : '';
  const botReady = () => !!(CP && CID);
  const attempt = Number.parseInt(QS.get('run'), 10) || 0;
  function botAnswersText() {
    const me = S.players[0] || { name: '' };
    // Первая строка «Имя в игре: …» – отдельно: скрипт разбора её вырезает. Дальше: вопрос строкой, ответ строкой ниже
    const rows = S.history.map((h, i) => {
      const ans = (h.note || '').trim() || (h.voice ? `[голосовое ${fmtDur(h.voice.dur)} – осталось на телефоне]` : 'без ответа');
      return `${i + 1}. ${titleOf(h.theme)}: ${h.text}\nОтвет: ${ans}`;
    });
    const z = (S.zapros || '').trim();
    return ((me.name ? `Имя в игре: ${me.name}\n\n` : '') + (z ? `Мой запрос: ${z}\n\n` : '') + rows.join('\n\n')).slice(0, 3800);
  }
  async function finishSolo() {
    if (!botReady()) { openOffer(); return; }
    show('s-sent');
    $('#btn-sent-retry').hidden = true;
    $('#btn-sent-bot').hidden = true;
    $('#sent-h').textContent = 'Отправляю ответы Юле…';
    $('#sent-sub').hidden = true;
    try {
      const body = new URLSearchParams({ clientId: CID, sid: CID + '-' + (S.startedAt || Date.now()), answers: botAnswersText() });
      // простой запрос без preflight: ответ ChatPlace браузеру не нужен
      await fetch('https://api.chatplace.io/hooks/' + CP, { method: 'POST', mode: 'no-cors', body });
      S.botSentAt = Date.now();
      S.botAttempt = attempt;
      save();
      haptic('ok'); sfx.done();
      showSent();
    } catch (e) {
      showRetry();
    }
  }
  function showRetry() {
    show('s-sent');
    $('#sent-h').textContent = 'Проверь отправку ответов';
    $('#sent-sub').textContent = 'Если в чате с ботом нет подтверждения, проверь интернет и отправь эти же ответы ещё раз.';
    $('#sent-sub').hidden = false;
    $('#btn-sent-bot').hidden = false;
    $('#btn-sent-retry').hidden = false;
  }
  $('#btn-sent-retry').onclick = finishSolo;
  // назад в бот: внутри Telegram мини-приложение закрывается и открывается чат с ботом
  $('#btn-sent-bot').onclick = () => {
    if (tg && tg.initData) { try { tg.close(); return; } catch (e) {} }
    location.href = 'https://t.me/notrewpo_bot';
  };
  function showSent() {
    show('s-sent');
    $('#btn-sent-retry').hidden = true;
    $('#sent-h').textContent = 'Семь карточек пройдены 🤍';
    $('#sent-sub').textContent = 'Вернись в чат с ботом, чтобы проверить получение ответов и узнать результат.';
    $('#sent-sub').hidden = false;
    $('#btn-sent-bot').hidden = false;
  }

  // ---------- «Сама»: финал и предложения ----------
  function openOffer() {
    show('s-offer');
    const me = S.players[0] || { name: '' };
    $('#offer-h').textContent = me.name ? `${me.name}, спасибо за честность` : 'Спасибо за честность';
    const f = focusThemes(S.history);
    $('#offer-focus').textContent = f.length
      ? `Больше всего в твоих ответах про: ${f.join(', ').toLowerCase()}. За такими ответами обычно стоит то, что давно просит внимания.`
      : 'Ответы сохранены на твоём телефоне. Отправь их Юле, и она подскажет, что за ними стоит.';
    for (const k of Object.keys(OFFERS)) {
      const el = document.querySelector(`[data-offer="${k}"] .price`);
      if (el) { el.textContent = OFFERS[k].price; el.hidden = !SHOW_PRICES; }
    }
    $('#offer-voices').hidden = !voiceCount(S.history);
  }
  function offerText(kind) {
    const me = S.players[0] || { name: '' };
    const o = OFFERS[kind];
    const lines = [`Здравствуйте, Юля! Это ${me.name || '…'}, после игры на сайте хочу ${o.ask}.`];
    if ((S.zapros || '').trim()) lines.push('', 'Мой запрос: ' + S.zapros.trim());
    lines.push('', 'Мои ответы:', ...answersText(S.history));
    if (voiceCount(S.history)) lines.push('', 'Часть ответов у меня голосом – пришлю следом.');
    return lines.join('\n');
  }
  document.querySelectorAll('[data-offer] .pill').forEach((b) => {
    b.onclick = async () => {
      const kind = b.closest('[data-offer]').dataset.offer;
      if (OFFERS[kind].bot) {
        haptic('ok'); sfx.done();
        try { if (inTg && tg.openTelegramLink) tg.openTelegramLink(BOT_LINK); else window.open(BOT_LINK, '_blank', 'noopener'); }
        catch (e) { location.href = BOT_LINK; }
        return;
      }
      await openTg(offerText(kind));
      toast('Открыт чат с Юлей – просто отправь сообщение');
    };
  });
  $('#offer-voices').onclick = () => shareVoices(S.history, (S.players[0] || {}).name);
  $('#offer-copy').onclick = () => copyText(offerText('voice'));
  $('#offer-again').onclick = () => newGame();

  // ---------- Тост ----------
  let tt;
  // крупная плашка «Тема закрыта» над полем
  let tdT;
  function themeDone(title, sub) {
    const el = $('#theme-done');
    el.querySelector('b').textContent = title; el.querySelector('span').textContent = sub;
    el.hidden = false; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(tdT); tdT = setTimeout(() => { el.classList.remove('on'); setTimeout(() => { el.hidden = true; }, 300); }, 2600);
  }
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('on');
    clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600);
  }

  window.addEventListener('resize', () => { if (!$('#s-game').hidden) renderTokens(); });
  window.addEventListener('pagehide', () => { if (rec.mr) stopRec(); });

  // ---------- Старт ----------
  // ?mode=solo – воронка с сайта и роликов, ?mode=yulia – игра с Юлей. Без параметра – выбор,
  // но если на телефоне уже идёт игра с Юлей, сразу в неё.
  const qm = new URLSearchParams(location.search).get('mode');
  if (qm === 'solo' || qm === 'yulia') enter(qm);
  else {
    const y = upgrade(parseJSON(ls.get(MODE_KEY.yulia)));
    if (y && y.started && y.players.length) enter('yulia');
    else show('s-mode');
  }
  gcVoices();
})();
