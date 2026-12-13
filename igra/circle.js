(() => {
  'use strict';
  const $ = (s) => document.querySelector(s),
    stage = $('#stage'),
    support = $('#support');
  const esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const clean = (x, n) => (typeof x === 'string' ? x.trim().slice(0, n) : '');
  const random = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  const token = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join(
      '',
    );
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codeOf = (s) => s.toUpperCase().replace(/[-\s]/g, '');
  const valid = (s) => s.length === 10 && [...s].every((c) => alphabet.includes(c));
  const button = (id, t, kind = 'main') =>
    '<button class="' + kind + '" id="' + id + '">' + t + '</button>';
  const colors = ['#ea916f', '#ddb86d', '#acbc9a', '#d2a891', '#e5b3aa', '#ee9a7f'];
  const order = ['otn', 'den', 'otn', 'real', 'sem', 'telo', 'uver'];
  const dbName = 'pavlova-circle-v1';
  const db = new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('games', { keyPath: 'code' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  async function store(method, arg) {
    const d = await db;
    return new Promise((ok, fail) => {
      const tx = d.transaction('games', method.startsWith('get') ? 'readonly' : 'readwrite');
      const req = tx.objectStore('games')[method](arg);
      tx.oncomplete = () => ok(req.result);
      tx.onabort = () => fail(tx.error);
    });
  }
  let peer,
    link,
    host = false,
    room,
    view,
    code = '',
    me = '',
    form,
    online = false;
  let noticeTimer,
    clock,
    retry,
    lastRender = '';
  const links = new Map(),
    seats = new Map();
  function toast(t) {
    const el = $('#notice');
    el.textContent = t;
    el.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (el.hidden = true), 4500);
  }
  function status(t, ok = false) {
    $('#status').textContent = t;
    $('#status').classList.toggle('ok', ok);
  }
  function on(id, fn) {
    const el = $('#' + id);
    if (el) el.onclick = fn;
  }
  function leave() {
    if (
      !host &&
      ['play', 'review'].includes(view?.phase) &&
      !confirm('Если уйдёшь, несохранённый ответ пропадёт. Выйти?')
    )
      return;
    if (
      host &&
      room?.phase !== 'done' &&
      !confirm('Связь прервётся. Чтобы продолжить, открой сохранённую встречу на этом телефоне. Выйти?')
    )
      return;
    location.replace(location.pathname + '?v=17');
  }
  on('leave', leave);
  $('#home').onclick = (e) => {
    if ((host && room?.phase !== 'done') || ['play', 'review'].includes(view?.phase)) {
      e.preventDefault();
      leave();
    }
  };
  function ring() {
    return (
      '<div id="ring" aria-hidden="true">' +
      Array.from(
        { length: 10 },
        (_, i) => '<i style="--angle:' + i * 36 + 'deg;--tone:' + colors[i % 6] + '"></i>',
      ).join('') +
      '<b></b></div>'
    );
  }

  // The examples use fictional names only, never live participant data.
  const rules = [
    [
      'Зачем мы играем',
      'Сегодня мы по очереди будем бросать кубик и отвечать на вопросы. Попробуем заметить, что для нас важно, что повторяется и какой шаг хочется сделать после игры.',
      '<div class="demo-die">⚄</div><b>Кубик → карточка → ответ</b>',
      'Здесь нет правильных ответов. Говори только о том, чем готова поделиться. Всё личное оставляем в нашем кругу.',
    ],
    [
      'Как войти',
      'Открой камеру телефона, наведи её на мой QR-код и нажми на ссылку. Или открой приглашение, которое я пришлю. Во время игры нужен интернет.',
      '<span>Имя или псевдоним</span><div class="demo-input">Анна</div><span>С чем ты сегодня пришла?</span><div class="demo-input">Хочу научиться говорить «нет»</div><b>Войти в круг</b>',
      'Введи имя. По желанию напиши, с чем пришла. Прочитай условия, отметь согласие и нажми «Войти в круг». Я начну игру, когда все войдут.',
    ],
    [
      'Чей сейчас ход?',
      'Посмотри наверх. Там написано, кто ходит сейчас и кто будет следующим. Порядок виден по цифрам рядом с именами.',
      '<small>Круг 1 · ход 2 из 3</small><strong>Сейчас ходит Мария</strong><span>→ Следующий ход твой</span><div class="demo-seats"><span>1 Анна ✓</span><b>2 Мария</b><span>3 Ира · ты</span></div>',
      'Здесь Анна уже ответила. Сейчас ходит Мария. Ира будет следующей. Когда очередь дойдёт до тебя, появится надпись «Твой ход».',
    ],
    [
      'Брось кубик',
      'Когда увидишь «Твой ход», нажми «Бросить кубик». Кубик выберет тему. Тебе откроется карточка с началом фразы.',
      '<strong>Твой ход</strong><b>Бросить кубик</b><div class="demo-paper"><small>Отношения</small>Мне сложно сказать «нет», когда…</div>',
      'Прочитай фразу и продолжи её вслух своими словами. На экране идёт минута. Если времени не хватило, спокойно закончи мысль.',
    ],
    [
      'Сохрани свой ответ',
      'Запиши свой ответ на телефоне. Можешь напечатать его или нажать на микрофон. Дождись трёх точек и говори.',
      '<div class="demo-input">…меня о чём-то просят близкие.</div><div class="demo-mic">🎙 Остановить диктовку ···</div><b>Подтвердить ответ</b>',
      'Останови диктовку. Чтобы добавить мысль, нажми «Дозаписать». Чтобы заменить весь ответ, нажми «Записать заново». Проверь текст и нажми «Подтвердить ответ».',
    ],
    [
      'Пока ходит другой',
      'Слушаем друг друга, не перебиваем и не даём советов. После твоего хода появится окно «Мои мысли». Можешь записать, что ты почувствовала и что для тебя значит твой вопрос.',
      '<strong>Мои мысли · круг 1</strong><div class="demo-input">Я заметила, как мне важно…</div><b>Сохранить для Юли</b><span>Пропустить комментарий</span>',
      'Эту запись увижу только я. Если пока нечего добавить, пропусти комментарий. Дождись своей очереди и переходи к следующему броску.',
    ],
    [
      'Как поддержать',
      'Если хочется поддержать кого-то в кругу, нажми «Поддержать». Выбери имя и подарок. Если захочешь, добавь пару слов.',
      '<strong>Кого поддержим?</strong><div class="demo-input">Мария ▾</div><div class="demo-gifts">⭐　❤️　🤗</div><div class="demo-input">Спасибо за твою искренность!</div><b>Подарить</b>',
      'Подарок увидим только я и тот человек, которого ты выбрала. Свои подарки ты найдёшь внизу экрана.',
    ],
    [
      'Как закончим игру',
      'Число кругов я выберу по ходу игры. Когда я завершу игру, ответь на два вопроса текстом или голосом.',
      '<strong>Что ещё ты заметила сегодня во время игры?</strong><strong>Каким будет твой первый шаг после игры?</strong><b>Отправить ответы Юле</b><span>Завершить без комментариев</span>',
      'Ответы увижу только я. Можно закончить без комментариев. Твой разбор я зачитаю только с твоего разрешения.',
    ],
  ];
  let ruleIndex = 0;
  function showRule(i) {
    ruleIndex = i;
    const [title, lead, demo, tip] = rules[i];
    $('#ruleCount').textContent = 'Правила игры · ' + (i + 1) + ' из ' + rules.length;
    $('#ruleContent').innerHTML =
      '<h2 id="rulesTitle">' +
      title +
      '</h2><p>' +
      lead +
      '</p><div class="rule-demo"><small>Пример экрана</small>' +
      demo +
      '</div><p>' +
      tip +
      '</p>';
    $('#prevRule').disabled = i === 0;
    $('#nextRule').textContent = i === rules.length - 1 ? 'Понятно' : 'Дальше';
    $('#ruleContent').scrollTop = 0;
  }
  on('openRules', () => {
    showRule(0);
    $('#rules').showModal();
  });
  on('closeRules', () => $('#rules').close());
  on('prevRule', () => showRule(ruleIndex - 1));
  on('nextRule', () =>
    ruleIndex === rules.length - 1 ? $('#rules').close() : showRule(ruleIndex + 1),
  );

  async function home() {
    const invite = codeOf(location.hash.slice(1));
    if (valid(invite)) {
      joinForm(invite);
      return;
    }
    stage.innerHTML =
      '<div class="cover" aria-hidden="true"></div>' +
      '<div class="intro"><small>Игра в кругу</small><h1>Здесь можно<br>быть собой</h1><p>Слушаем друг друга, отвечаем вслух и дарим поддержку. У каждого свой телефон.</p></div><div class="actions">' +
      button('join', 'Войти по коду') +
      button('host', 'Создать встречу', 'alt') +
      '</div><p>Для ведущей • Не закрывай вкладку во время игры. Отчёты останутся в этом браузере до удаления.</p><div id="history"></div>';
    on('join', () => joinForm(''));
    on('host', () =>
      startHost({
        code: Array.from({ length: 10 }, () => alphabet[random(32)]).join(''),
        at: Date.now(),
        players: [],
        phase: 'lobby',
        turn: 0,
        round: 1,
        seq: 0,
        gifts: [],
        card: null,
      }),
    );
    try {
      const rows = (await store('getAll')).sort((a, b) => b.at - a.at);
      const list = $('#history');
      if (!list || !rows.length) return;
      list.innerHTML = '<h2>Мои встречи</h2>';
      for (const entry of rows) {
        const b = document.createElement('button');
        b.className = 'alt';
        b.textContent =
          (entry.phase === 'done' ? 'Отчёты' : 'Продолжить') +
          ' · ' +
          new Date(entry.at).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) +
          ' · ' +
          entry.players.length +
          ' чел.';
        b.onclick = () => startHost(entry);
        list.append(b);
        const del = document.createElement('button');
        del.textContent = 'Удалить с устройства';
        del.onclick = async () => {
          if (confirm('Удалить все ответы этой встречи с телефона?')) {
            await store('delete', entry.code);
            home();
          }
        };
        list.append(del);
      }
    } catch {
      toast('База недоступна. Для ведущей нужен обычный режим браузера.');
      if ($('#host')) $('#host').disabled = true;
    }
  }
  function joinForm(invite) {
    stage.innerHTML =
      '<div><small>В кругу · участник</small><h1>Давай знакомиться</h1></div><form id="enter">' +
      (invite
        ? ''
        : '<label>Код встречи<input id="code" required maxlength="12" placeholder="XXXXX XXXXX" autocapitalize="characters" autocomplete="off"></label>') +
      '<label>Имя или псевдоним<input id="name" required maxlength="24" autocomplete="off"></label><label>С чем ты сегодня пришла или пришёл?<textarea id="query" rows="3" maxlength="600" placeholder="Мой запрос"></textarea></label><p>В кругу видны имя, тема и карточка. Ответы произносим вслух. Запрос, ответы, личные заметки и итоги увидит только ведущая. Телефон шифрует ответы до отправки. Они передаются через Google Firebase (Бельгия) или напрямую. Ведущая сохранит отдельный отчёт на своём телефоне и сможет передать его Юле и её помощнице в закрытый архив Telegram.</p><label><input type="checkbox" required> Я согласен(на) с этим и с <a href="../soglasie.html" target="_blank">обработкой данных</a></label>' +
      button('enterBtn', 'Войти в круг') +
      '</form>';
    if (form) {
      $('#name').value = form.name;
      $('#query').value = form.query;
    }
    $('#enter').onsubmit = (e) => {
      e.preventDefault();
      const c = invite || codeOf($('#code').value),
        name = clean($('#name').value, 24);
      if (!valid(c) || !name) {
        toast(invite ? 'Введи имя' : 'Проверь код и имя');
        return;
      }
      const key = 'circle:' + c;
      form = {
        name,
        query: clean($('#query').value, 600),
        key: token(),
      };
      try {
        form.key = sessionStorage.getItem(key) || form.key;
        sessionStorage.setItem(key, form.key);
      } catch {
        /* use the same in-memory token for all retries */
      }
      code = c;
      history.replaceState(null, '', '#' + c);
      stage.innerHTML = '<h2>Подключаемся…</h2>';
      $('#leave').hidden = false;
      connect();
    };
  }
  async function peerName() {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('circle-v1:' + code));
    return (
      'yp-' +
      Array.from(new Uint8Array(hash).slice(0, 16), (v) => v.toString(16).padStart(2, '0')).join('')
    );
  }
  async function startHost(r) {
    host = true;
    me = 'host';
    room = r;

    code = r.code;
    $('#leave').hidden = false;
    try {
      await store('put', room);
    } catch {
      toast('Не удалось сохранить встречу. Проверь память телефона.');
      return;
    }
    render(snapshot(me));
    if (r.phase !== 'done' && r.local) {
      status('На одном телефоне', true);
      keepAwake();
      return;
    }
    if (r.phase !== 'done') {
      connect();
      keepAwake();
    } else status('Завершено', true);
  }
  // PeerJS uses a signalling channel for setup. An open game channel can keep
  // working while the signalling server reconnects.
  let attempts = 0,
    watchdog,
    running = false;
  function canStart(players) {
    return players.length > 0 && players.every((p) => p.online);
  }
  function hideNetwork() {
    clearTimeout(watchdog);
    clearTimeout(retry);
    attempts = 0;
    $('#network').hidden = true;
    if (!view) stage.hidden = false;
  }
  function networkNotice(message, allowRetry = true) {
    $('#network').hidden = false;
    if (!view) stage.hidden = true;
    $('#network-text').textContent = message;
    $('#retry').hidden = !allowRetry;
  }
  // Show the invitation only after the mailbox confirms registration.
  let generation = 0,
    backup,
    registering = false,
    hostRetry,
    backupRetry,
    serviceError = false;
  function showOnline() {
    online = true;
    hideNetwork();
    status(host ? 'Встреча открыта' : 'В кругу', true);
  }
  function hostState() {
    if (!running) return;
    if (backup) showOnline();
    else {
      status(serviceError ? 'Нет связи с игрой' : 'Подключение…');
      networkNotice(
        serviceError
          ? 'Нет связи с сервисом игры. Попробуй другую сеть или сыграйте на одном телефоне. Когда связь появится, QR-код откроется автоматически.'
          : 'Создаём защищённую встречу…',
        serviceError,
      );
    }
    if (room.phase === 'lobby') render(snapshot(me));
  }
  function stopBackup() {
    const old = backup;
    backup = null;
    clearTimeout(backupRetry);
    clearTimeout(hostRetry);

    old?.stop(host && (room.local || room.phase === 'done'));
  }
  async function registerHost() {
    if (!running || backup || registering) return;
    registering = true;
    clearTimeout(backupRetry);
    let channel;
    const failed = () => {
      if (channel && channel !== backup) return;
      backup = null;
      channel?.stop();
      if (!running) return;
      serviceError = true;
      hostState();
      backupRetry = setTimeout(registerHost, 5500);
    };
    try {
      channel = await window.circleRelay({
        code,
        owner: true,
        onGuest: acceptGuest,
        onFailure: failed,
      });
      if (!running) {
        channel.stop();
        return;
      }
      serviceError = false;
      backup = channel;
      hostState();
    } catch {
      failed();
    } finally {
      registering = false;
    }
  }
  async function hostDirect() {
    if (!running || !window.Peer || !window.RTCPeerConnection || !crypto.subtle) return;
    clearTimeout(hostRetry);
    const name = await peerName();
    if (!running) return;
    if (peer && !peer.destroyed) {
      if (peer.open && !peer.disconnected) return;
      if (peer.disconnected) {
        try {
          peer.reconnect();
        } catch {}
        hostRetry = setTimeout(hostDirect, 8000);
        return;
      }
      peer.destroy();
    }
    let p;
    const failed = () => {
      if (!running || p !== peer) return;
      clearTimeout(hostRetry);
      hostState();
      hostRetry = setTimeout(hostDirect, 5000);
    };
    try {
      p = peer = new Peer(name, { secure: true, port: 443 });
      hostRetry = setTimeout(hostDirect, 14000);
      p.on('connection', acceptGuest);
      p.on('open', () => {
        if (peer === p && running) {
          clearTimeout(hostRetry);
          hostState();
        }
      });
      p.on('error', () => {
        if (!p.open) failed();
      });
      p.on('disconnected', failed);
      p.on('close', failed);
    } catch {
      hostRetry = setTimeout(hostDirect, 5000);
    }
  }
  let offlineWait = false;
  let preferHttps = false;
  function resume() {
    if (!running || view?.phase === 'done') return;
    if (host) {
      registerHost();
      if (!peer?.open || peer.disconnected) hostDirect();
      return;
    }
    attempts = 0;
    connect();
  }
  function resumeIfNeeded() {
    if (!running || document.hidden || navigator.onLine === false) return;
    if (host || (!$('#network').hidden && (!$('#retry').hidden || offlineWait))) resume();
  }
  on('retry', resume);
  window.addEventListener('online', resumeIfNeeded);
  document.addEventListener('visibilitychange', resumeIfNeeded);
  function closeGuest() {
    generation++;
    const old = peer;
    link = null;
    peer = null;
    clearTimeout(watchdog);
    clearTimeout(retry);
    stopBackup();
    old?.destroy();
    online = false;
  }
  function retryGuest(id, reason = '') {
    if (id !== generation || !running) return;
    closeGuest();
    const waiting = navigator.onLine === false;
    offlineWait = waiting;
    const returning = !!view && view.phase !== 'done';
    // onDisconnect removes the room while the host reloads. Rejoin using the
    // existing seat key and keep the answer field mounted during recovery.
    const automatic = !waiting && (returning ? attempts < 12 : attempts < 2 && reason !== 'relay-404');
    status(
      waiting
        ? 'Нет сети'
        : automatic
          ? returning
            ? 'Возвращаемся…'
            : 'Повторяем вход…'
          : 'Не удалось войти',
    );
    let message;
    if (waiting) message = 'Подключение возобновится, когда появится интернет.';
    else if (returning)
      message = automatic
        ? 'Восстанавливаем связь с кругом. Оставь эту страницу открытой.'
        : 'Встреча пока недоступна или уже завершена. Можно повторить вход с этой страницы.';
    else if (automatic) message = 'Соединяемся ещё раз…';
    else if (reason === 'relay-404')
      message = 'Встреча не найдена. Отсканируй новый QR-код или открой свежее приглашение.';
    else if (reason === 'auth')
      message =
        'Не удалось выполнить автоматический вход (01). Попробуй другую сеть и нажми «Подключиться снова».';
    else if (reason === 'module')
      message = 'Не загрузился модуль игры (02). Открой приглашение в Safari или Chrome.';
    else if (reason === 'https')
      message = 'Нет связи с сервисом игры (03). Попробуй другую сеть и нажми «Подключиться снова».';
    else if (reason === 'timeout')
      message =
        'Встреча пока не отвечает. Нажми «Подключиться снова». Вводить данные повторно не нужно.';
    else
      message =
        'Нет связи с сервисом игры. Переключись между Wi-Fi и мобильным интернетом и нажми «Подключиться снова».';
    networkNotice(message, !automatic && !waiting);
    if (automatic) retry = setTimeout(connect, Math.min(8000, Math.max(attempts, 1) * 1600));
  }
  function attachGuest(conn, id, failed) {
    link = conn;
    const current = () => running && generation === id && conn === link;
    const hello = () => {
      if (current()) conn.send({ kind: 'join', code, ...form });
    };
    conn.on('data', (msg) => {
      if (!current()) return;
      if (msg.kind === 'error') {
        toast(msg.text);
        if (msg.stop) {
          running = false;
          closeGuest();
          hideNetwork();
          stage.hidden = false;
          status('Нет подключения');
          joinForm(code);
        }
      } else if (msg.kind === 'state') {
        showOnline();
        me = msg.me;
        // An older host may still echo outgoing messages to their sender.
        msg.gifts = msg.gifts.filter((g) => g.to === me);
        render(msg);
      } else if (msg.kind === 'ack') {
        toast(msg.text);
        if (msg.gift) {
          $('#gift').close();
          $('#giftform').reset();
        }
      }
    });
    conn.on('close', () => {
      if (current()) failed();
    });
    conn.on('error', () => {
      if (current()) failed();
    });
    if (conn.open) hello();
    else conn.on('open', hello);
  }
  async function connect() {
    running = true;
    if (host) {
      hostState();
      registerHost();
      hostDirect();
      return;
    }
    closeGuest();
    const id = generation;
    offlineWait = false;
    attempts++;
    status(view ? 'Возвращаемся…' : 'Подключение…');
    if (view) networkNotice('Восстанавливаем связь с кругом. Оставь эту страницу открытой.', false);
    else $('#network').hidden = true;
    stage.hidden = false;
    if (navigator.onLine === false) {
      retryGuest(id);
      return;
    }
    // The host has confirmed its mailbox before issuing the QR. Use it first.
    // A generation guard prevents an old timeout or connection stealing the new seat.
    let direct = false;
    let mode = preferHttps ? 'https' : 'stream';
    let phase = 'module';
    async function joinViaFirebase() {
      const currentMode = mode;
      const active = () => id === generation && running && !direct && mode === currentMode;
      const fallback = (reason) => {
        if (!active()) return;
        if (!reason || reason === 'timeout') reason = phase === 'handshake' ? 'timeout' : phase;
        if (
          currentMode === 'stream' &&
          reason !== 'relay-404' &&
          (phase === 'stream' || phase === 'handshake')
        ) {
          mode = 'https';
          preferHttps = true;
          clearTimeout(watchdog);
          link = null;
          online = false;
          stopBackup();
          joinViaFirebase();
        } else tryDirect(reason);
      };
      const progress = (step) => {
        if (!active()) return;
        phase = step;
        if (!view) {
          status(step === 'auth' ? 'Входим…' : mode === 'https' ? 'Запасная связь…' : 'Подключение…');
          const heading = $('#stage h2');
          if (heading)
            heading.textContent =
              step === 'auth'
                ? 'Входим в игру…'
                : mode === 'https'
                  ? 'Пробуем другой способ связи…'
                  : 'Подключаемся…';
        }
        clearTimeout(watchdog);
        watchdog = setTimeout(
          () => fallback('timeout'),
          step === 'handshake' ? (mode === 'stream' ? 7000 : 12000) : 15000,
        );
      };
      progress('module');
      try {
        const session = await window.circleRelay({
          code,
          https: mode === 'https',
          progress,
          onFailure: () => fallback(),
        });
        if (!active()) {
          session.stop();
          return;
        }
        backup = session;
        attachGuest(session.guest, id, () => fallback());
      } catch (e) {
        fallback(e.message === 'relay-404' ? 'relay-404' : undefined);
      }
    }
    async function tryDirect(reason = 'network') {
      if (id !== generation || direct || !running) return;
      if (view && attempts < 2) {
        retryGuest(id, reason);
        return;
      }
      direct = true;
      clearTimeout(watchdog);
      link = null;
      online = false;
      stopBackup();
      if (!window.Peer || !window.RTCPeerConnection || !crypto.subtle || reason === 'relay-404') {
        retryGuest(id, reason);
        return;
      }
      status('Пробуем напрямую…');
      const failed = () => retryGuest(id, reason);
      watchdog = setTimeout(failed, 7200);
      try {
        const name = await peerName();
        if (id !== generation || !running) return;
        const p = (peer = new Peer('guest-' + token(), { secure: true, port: 443 }));
        const lost = () => {
          if (!online || !link?.open) failed();
        };
        p.on('error', lost);
        p.on('disconnected', lost);
        p.on('close', lost);
        p.on('open', () => {
          if (id !== generation || !running || link?.open) return;
          try {
            const conn = p.connect(name, { reliable: true, serialization: 'json' });
            if (!conn) return failed();
            attachGuest(conn, id, failed);
          } catch {
            failed();
          }
        });
      } catch {
        failed();
      }
    }
    await joinViaFirebase();
  }
  function acceptGuest(conn) {
    if (!host) {
      conn.close();
      return;
    }
    const limit = setTimeout(() => {
      if (!seats.has(conn)) conn.close();
    }, 20000);
    conn.on('data', (m) => enqueue(conn, m));
    conn.on('close', () => {
      clearTimeout(limit);
      const id = seats.get(conn);
      seats.delete(conn);
      if (links.get(id) === conn) {
        links.delete(id);
        publish();
      }
    });
    conn.on('error', () => {});
  }
  function snapshot(id) {
    const { phase, round, turn, card, seq, players, gifts } = room;
    const owner = room.local ? players[0] : players.find((p) => p.id === id);
    const last = owner?.answers.at(-1);
    return {
      kind: 'state',
      me: id,
      // Only this seat receives its own question and save confirmations.
      mine: owner
        ? {
            submitted: !!owner.final,
            skipped: !!owner.final?.skipped,
            saved: owner.answers.flatMap((a, i) => (a.reflection || a.reflectionSkipped ? [i] : [])),
            last: last?.question
              ? {
                  index: owner.answers.length - 1,
                  round: last.round,
                  theme: last.theme,
                  question: last.question,
                }
              : null,
          }
        : null,
      phase,
      round,
      seq,
      card,
      turn,
      players: players.map((p) => ({
        id: p.id,
        name: p.name,
        online: !!room.local || !!links.get(p.id)?.open,
        count: p.answers.length,
      })),
      // The host view stays on this device. Guests only receive their own inbox.
      gifts: id === 'host' ? gifts : gifts.filter((g) => g.to === id).slice(-40),
    };
  }
  function publish() {
    if (!room) return;
    for (const [id, c] of links) if (c.open) c.send(snapshot(id));
    render(snapshot('host'));
  }
  let queue = Promise.resolve();
  function enqueue(conn, msg) {
    queue = queue
      .then(() => process(conn, msg))
      .catch(() => toast('Не удалось выполнить действие. Повтори попытку.'));
  }
  async function process(conn, m) {
    const id = conn ? seats.get(conn) : 'host';
    const reply = (msg) => {
      if (conn?.open) conn.send(msg);
      else if (!conn && msg.text) toast(msg.text);
    };
    const fail = (text, stop = false) => reply({ kind: 'error', text, stop });
    if (!m || typeof m.kind !== 'string' || (conn && !conn.open)) return;
    const before = structuredClone(room);
    const ps = room.players,
      cur = ps[room.turn],
      playing = room.phase === 'play',
      isPlayer = cur && (cur.id === id || (room.local && id === 'host'));
    const participant = room.local && id === 'host' ? ps[0] : ps.find((p) => p.id === id);
    let ack = '';
    if (m.kind === 'join' && conn && !id) {
      if (room.local) return fail('Встреча уже началась', true);
      if (m.code !== code || typeof m.key !== 'string' || !/^[a-f0-9]{32}$/.test(m.key))
        return fail('Проверь код встречи', true);
      let player = ps.find((p) => p.key === m.key);
      if (!player) {
        if (room.phase !== 'lobby')
          return fail('Состав уже закрыт. Попроси ведущую открыть новую встречу.', true);
        const name = clean(m.name, 24);
        if (!name || ps.some((p) => p.name.toLowerCase() === name.toLowerCase()))
          return fail('Такое имя уже есть. Добавь букву фамилии.', true);
        if (ps.length >= 24) return fail('В круге уже 24 участника', true);
        player = { name, key: m.key, id: token(), pos: 0, query: clean(m.query, 600), answers: [] };
        ps.push(player);
      }
      const prev = links.get(player.id);
      links.set(player.id, conn);
      seats.set(conn, player.id);
      if (prev && prev !== conn) {
        seats.delete(prev);
        prev.close();
      }
    } else if (!id || (conn && links.get(id) !== conn)) return;
    else if (
      m.kind === 'local' &&
      id === 'host' &&
      room.phase === 'lobby' &&
      !ps.length &&
      clean(m.name, 24)
    ) {
      ps.push({
        id: token(),
        name: clean(m.name, 24),
        query: clean(m.query, 600),
        pos: 0,
        answers: [],
      });
      room.local = true;
      room.phase = 'play';
      room.seq++;
    } else if (m.kind === 'clean' && id === 'host' && room.phase === 'lobby') {
      room.players = ps.filter((p) => links.get(p.id)?.open);
    } else if (
      m.kind === 'start' &&
      id === 'host' &&
      room.phase === 'lobby' &&
      canStart(snapshot('host').players)
    ) {
      room.phase = 'play';
      room.seq++;
    } else if (m.kind === 'end' && id === 'host' && playing) {
      room.phase = 'review';
      room.reviewStarted = true;
      room.card = null;
      room.seq++;
    } else if (m.kind === 'omitReflection' && playing && participant) {
      const answer = Number.isInteger(m.index) && participant.answers[m.index];
      if (!answer?.question || answer.reflection) return fail('Заметка уже сохранена');
      answer.reflectionSkipped = true;
    } else if (m.kind === 'reflection' && playing && participant) {
      const answer = Number.isInteger(m.index) && participant.answers[m.index];
      const text = clean(m.text, 3000);
      if (!answer?.question || !text || answer.reflection || answer.reflectionSkipped)
        return fail('Проверь заметку к карточке');
      answer.reflection = text;
      ack = 'Заметка сохранена у ведущей';
    } else if (m.kind === 'omitFinal' && room.phase === 'review' && participant && !participant.final) {
      participant.final = { skipped: true };
      if (ps.every((p) => p.final)) room.phase = 'done';
    } else if (m.kind === 'final' && room.phase === 'review' && participant && !participant.final) {
      const noticed = clean(m.noticed, 3000),
        step = clean(m.step, 3000);
      if (!Array.isArray(m.notes) || m.notes.length > participant.answers.length)
        return fail('Проверь заметки');
      const notes = m.notes.filter(
        (n) =>
          Number.isInteger(n?.index) &&
          participant.answers[n.index]?.question &&
          !participant.answers[n.index].reflectionSkipped &&
          clean(n.text, 3000),
      );
      if (!noticed && !step && !notes.length) return fail('Напиши или надиктуй ответ');
      for (const n of notes) participant.answers[n.index].reflection ||= clean(n.text, 3000);
      participant.final = { noticed, step };
      if (ps.every((p) => p.final)) room.phase = 'done';
    } else if (m.kind === 'finish' && room.phase === 'review' && id === 'host') {
      room.phase = 'done';
    } else if (m.kind === 'gift' && playing) {
      const why = clean(m.why, 220);
      if (id === m.to || !ps.some((p) => p.id === m.to) || !['⭐', '❤️', '🤗'].includes(m.symbol))
        return fail('Выбери получателя и подарок');
      if (room.gifts.some((g) => g.by === id && g.to === m.to && g.seq === room.seq))
        return fail('Ты уже поддержал(а) этого человека на этом ходу');
      room.gifts.push({ by: id, to: m.to, why, symbol: m.symbol, seq: room.seq });
      ack = 'Поддержка отправлена';
    } else if (playing && m.seq === room.seq && (cur.id === id || id === 'host')) {
      if (m.kind === 'roll' && !room.card && isPlayer) {
        const die = random(6) + 1;
        cur.pos = (cur.pos + die) % 22;
        const theme = order[(cur.pos * 3) % 7],
          deck = DECKS[theme].cards;
        const unused = deck.filter((t) => !cur.answers.some((a) => a.question === t));
        const pool = unused.length ? unused : deck;
        room.card = { theme, die, question: pool[random(pool.length)], at: Date.now() };
      } else if (m.kind === 'answer' && isPlayer && room.card && clean(m.text, 3000)) {
        cur.answers.push({
          round: room.round,
          ...room.card,
          answer: clean(m.text, 3000),
        });
        room.card = null;
        room.seq++;
        room.turn = (room.turn + 1) % ps.length;
        if (!room.turn) room.round++;
        ack = 'Ответ сохранён у ведущей';
      } else return fail('Проверь ответ или дождись своей очереди');
    } else return fail('Сейчас другой ход');
    try {
      await store('put', room);
    } catch {
      room = before;
      toast('База недоступна. Освободи память и повтори действие.');
      return fail('Не удалось сохранить. Повтори попытку.');
    }
    if (room.local && m.kind === 'local') {
      running = false;
      hideNetwork();
      stopBackup();
      peer?.destroy();
      peer = null;
      $('#local').close();
      status('На одном телефоне', true);
    }
    if (ack) reply({ kind: 'ack', text: ack, gift: m.kind === 'gift' });
    if (room.phase === 'done') lock?.release();
    if (m.kind === 'reflection' || m.kind === 'omitReflection') {
      if (conn?.open) conn.send(snapshot(id));
      else if (!conn) render(snapshot('host'));
    } else if (m.kind === 'gift') {
      const recipient = links.get(m.to);
      if (recipient?.open) recipient.send(snapshot(m.to));
      render(snapshot('host'));
    } else publish();
  }
  function send(kind, data = {}) {
    const m = { kind, seq: view.seq, ...data };
    if (host) enqueue(null, m);
    else if (link?.open && online) link.send(m);
    else toast('Дождись восстановления связи и повтори');
  }

  on('cancelLocal', () => $('#local').close());
  $('#localForm').onsubmit = (e) => {
    e.preventDefault();
    const name = clean($('#localName').value, 24);
    if (!name) {
      $('#localName').focus();
      return;
    }
    send('local', { name, query: $('#localQuery').value });
  };
  function person(id) {
    return id === 'host' ? 'Ведущая' : view.players.find((p) => p.id === id)?.name || 'Участник';
  }
  function members() {
    const { players, phase, turn } = view;
    if (!players.length) return '';
    const playing = phase === 'play';
    const list = players
      .map((p, i) => {
        const active = playing && i === turn;
        const done = playing && i < turn;
        const self = p.id === me || (host && room.local);
        const classes = ['person', !p.online && 'away', active && 'active', done && 'past']
          .filter(Boolean)
          .join(' ');
        return (
          '<li class="' +
          classes +
          '"' +
          (active ? ' aria-current="step"' : '') +
          '>' +
          '<span class="place">' +
          (i + 1) +
          '</span><span class="player-name">' +
          esc(p.name) +
          (self ? ' · ты' : '') +
          (p.online ? '' : ' · нет связи') +
          '</span>' +
          (done ? '<span class="passed" role="img" aria-label="Ход завершён">✓</span>' : '') +
          '</li>'
        );
      })
      .join('');
    return '<ol class="members" aria-label="Порядок ходов">' + list + '</ol>';
  }
  function turnHeader(v, mine) {
    const count = v.players.length;
    const cur = v.players[v.turn];
    const title = mine ? 'Твой ход' : 'Сейчас ходит <span>' + esc(cur.name) + '</span>';
    let nextLine = '';
    if (count > 1) {
      const next = v.players[(v.turn + 1) % count];
      const wraps = v.turn === count - 1;
      const nextIsMe = next.id === me;
      const caption = wraps
        ? 'Круг ' + (v.round + 1) + (nextIsMe ? ' начинаешь' : ' начнёт')
        : nextIsMe
          ? 'Следующий ход'
          : 'Затем ходит';
      const who = nextIsMe ? (wraps ? 'ты' : 'твой') : esc(next.name);
      nextLine =
        '<p class="up-next"><span aria-hidden="true">→</span> ' + caption + ' <b>' + who + '</b></p>';
    }
    const label =
      count === 1 ? 'Ход ' + v.round : 'Круг ' + v.round + ' · ход ' + (v.turn + 1) + ' из ' + count;
    const seats =
      count > 5
        ? '<details id="order"><summary>Порядок ходов · ' +
          count +
          '</summary><div id="seats"></div></details>'
        : '<div id="seats"></div>';
    return (
      '<div class="turn-head" role="status" aria-atomic="true"><small>' +
      label +
      '</small><h1>' +
      title +
      '</h1>' +
      nextLine +
      '</div>' +
      seats
    );
  }

  const micIcon = `<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <rect x="9" y="2" width="6" height="13" rx="3"/>
        <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3"/>
      </svg>`;
  const micButton = (id = 'mic') => `<div class="dictation">
    <button type="button" class="alt dictate" id="${id}" aria-pressed="false">
      ${micIcon}
      <span class="micLabel" aria-live="polite">Надиктовать</span>
      <span class="voice-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    </button>
    <button type="button" class="alt replace-voice" hidden>${micIcon}<span>Записать заново</span></button>
    <button type="button" class="undo-voice" hidden>Вернуть прежний текст</button>
  </div>`;
  let dict;
  function stopMic() {
    dict?.cancel();
  }
  function mic(id = 'mic', field = 'answer') {
    const btn = document.getElementById(id);
    if (!btn) return;
    const input = document.getElementById(field);
    const label = btn.querySelector('.micLabel');
    const replace = btn.parentElement.querySelector('.replace-voice');
    const undo = btn.parentElement.querySelector('.undo-voice');
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const fallback = 'Нажми микрофон на клавиатуре или введи ответ вручную';
    let previous = null;
    let lastMicNotice;
    function micNotice(text) {
      toast(text);
      lastMicNotice = noticeTimer;
    }
    function idle() {
      const hasText = !!input.value.trim();
      btn.disabled = false;
      btn.setAttribute('aria-pressed', 'false');
      label.textContent = hasText ? 'Дозаписать' : 'Надиктовать';
      input.readOnly = false;
      replace.hidden = !hasText;
      undo.hidden = previous === null;
    }
    input.addEventListener('input', () => {
      previous = null;
      idle();
    });
    undo.onclick = () => {
      if (previous === null) return;
      input.value = previous;
      previous = null;
      idle();
    };
    function start(overwrite) {
      if (dict) {
        const other = dict.button !== btn;
        dict.stop();
        if (other) micNotice('Проверь текст и нажми на нужный микрофон ещё раз');
        return;
      }
      if (lastMicNotice && lastMicNotice === noticeTimer) {
        clearTimeout(lastMicNotice);
        $('#notice').hidden = true;
      }
      const original = input.value;
      const base = overwrite ? '' : original.trimEnd();
      if (base.length + 1 >= input.maxLength)
        return micNotice('Поле заполнено. Сократи ответ или запиши заново.');
      if (overwrite) input.value = '';
      if (!SR) {
        if (overwrite) {
          previous = original;
          idle();
        }
        input.focus();
        input.setSelectionRange(overwrite ? 0 : original.length, original.length);
        micNotice(fallback);
        return;
      }
      let rec,
        timer,
        stopping = false,
        received = false,
        clipped = false;
      const session = { button: btn, stop, cancel: () => finish(true) };
      dict = session;
      function state(text, listening = false) {
        label.textContent = text;
        btn.setAttribute('aria-pressed', String(listening));
        input.readOnly = true;
        replace.hidden = undo.hidden = true;
      }
      function finish(abort = false, failed = false) {
        if (dict !== session) return;
        clearTimeout(timer);
        // Detach first. A late event from the previous take cannot edit a new one.
        dict = null;
        if (abort) {
          try {
            rec?.abort();
          } catch {}
        }
        if (!received || (failed && overwrite)) input.value = original;
        else {
          previous = overwrite ? original : null;
          if (clipped)
            micNotice('Достигнут лимит в ' + input.maxLength + ' знаков. Проверь конец ответа.');
        }
        idle();
      }
      function draining() {
        if (dict !== session || stopping) return;
        stopping = true;
        state('Завершаю…');
        btn.disabled = true;
        clearTimeout(timer);
        // Some mobile recognizers deliver audioend without end. Allow the last
        // transcript to arrive, then release the controls even if end never fires.
        timer = setTimeout(() => finish(true), 1500);
      }
      function stop() {
        if (dict !== session || stopping) return;
        draining();
        try {
          rec.stop();
        } catch {
          finish(true);
        }
      }
      function listening() {
        if (dict !== session || stopping) return;
        clearTimeout(timer);
        state('Остановить диктовку', true);
      }
      try {
        rec = new SR();
        rec.lang = 'ru-RU';
        rec.continuous = true;
        rec.interimResults = true;
        state('Включаю микрофон…');
        timer = setTimeout(() => {
          if (dict !== session) return;
          finish(true, true);
          micNotice('Не удалось включить микрофон. Попробуй ещё раз.');
        }, 15000);
        rec.onstart = rec.onaudiostart = listening;
        rec.onaudioend = draining;
        rec.onresult = (e) => {
          if (dict !== session) return;
          const spoken = Array.from(e.results, (r) => r[0].transcript.trim())
            .filter(Boolean)
            .join(' ');
          if (!spoken) return;
          listening();
          received = true;
          const text = base ? base + ' ' + spoken : spoken;
          clipped = text.length > input.maxLength;
          input.value = text.slice(0, input.maxLength);
          input.scrollTop = input.scrollHeight;
        };
        rec.onend = () => finish();
        rec.onerror = (e) => {
          if (dict !== session) return;
          finish(true, true);
          micNotice(
            e.error === 'not-allowed'
              ? 'Нет доступа к микрофону. Разреши доступ или введи ответ вручную.'
              : e.error === 'no-speech'
                ? 'Не расслышала. Нажми на микрофон ещё раз.'
                : fallback,
          );
        };
        rec.start();
      } catch {
        finish(true, true);
        micNotice(fallback);
      }
    }
    btn.onclick = () => start(false);
    replace.onclick = () => start(true);
    idle();
  }
  const journal = $('#journal');
  const questions = [
    'Что ещё ты заметила сегодня во время игры?',
    'Каким будет твой первый шаг после игры?',
  ];

  function noteHint(entry, mine) {
    entry.querySelector('p').textContent =
      'Заметку увидит только ведущая. Если пока нечего добавить или не хочется делиться, ' +
      (mine ? 'переходи к своему броску.' : 'пропусти комментарий и дождись своего хода.');
    entry.querySelector('.omit').textContent = mine
      ? 'Перейти к своему броску'
      : 'Пропустить комментарий';
    entry.querySelector('label').textContent =
      (mine
        ? 'Запиши, что ты чувствуешь и о чём думаешь. '
        : 'Пока ходит другой участник, запиши, что ты чувствуешь и о чём думаешь. ') +
      'Что для тебя значат эта тема и этот вопрос?';
  }
  // Keep the editor mounted while the next player rolls, answers or reconnects.
  function renderJournal(v, mine) {
    const reviewing = v.phase === 'review';
    const own = v.mine;
    if (!own || own.submitted || !(v.phase === 'play' || reviewing)) {
      journal.replaceChildren();
      return;
    }
    const last = own.last;
    for (const entry of [...journal.children]) {
      const i = Number(entry.dataset.index);
      const empty = !entry.querySelector('textarea').value.trim();
      if (
        own.saved.includes(i) ||
        (empty && ((reviewing && !entry.dataset.final) || (!reviewing && last?.index !== i)))
      ) {
        entry.remove();
      } else if (reviewing) {
        entry.dataset.final = '1';
        entry.querySelector('.omit').textContent = 'Пропустить комментарий';
        entry.open = true;
        entry.querySelector('button').hidden = true;
        entry.querySelector('label').textContent = 'Твои мысли после этой карточки';
        entry.querySelector('p').textContent =
          'Эта заметка уйдёт Юле вместе с итогами. Можно дополнить её или стереть.';
      } else if (last?.index !== i && !entry.hasAttribute('data-past')) {
        entry.dataset.past = '1';
        entry.open = false;
      }
    }
    journal.hidden = !reviewing && mine && !!v.card;
    if (!reviewing) {
      for (const entry of journal.children) noteHint(entry, mine);
    }
    if (reviewing) {
      const submit = $('#submitFinal');
      if (submit)
        submit.textContent = journal.childElementCount
          ? 'Отправить ответы и заметки Юле'
          : 'Отправить ответы Юле';
      return;
    }
    if (!last || own.saved.includes(last.index) || $('#thought' + last.index)) return;
    const entry = document.createElement('details');
    entry.className = 'thought';
    entry.open = true;
    entry.dataset.index = last.index;
    const id = 'thought' + last.index;
    entry.innerHTML =
      '<summary>Мои мысли · круг ' +
      last.round +
      '</summary>' +
      '<div class="previous">' +
      esc(DECKS[last.theme].title) +
      ' · ' +
      esc(last.question) +
      '</div>' +
      '<label for="' +
      id +
      '">' +
      '</label>' +
      '<textarea rows="2" maxlength="3000" id="' +
      id +
      '" placeholder="Мои ощущения и мысли…"></textarea>' +
      '<p></p><button class="alt">Сохранить для Юли</button><button type="button" class="omit">Пропустить комментарий</button>';
    journal.prepend(entry);
    noteHint(entry, mine);
    entry.querySelector('.omit').onclick = () => {
      if (
        entry.querySelector('textarea').value.trim() &&
        !confirm('Пропустить комментарий? Этот черновик не попадёт в отчёт.')
      )
        return;
      if (view.phase === 'review') {
        entry.remove();
        renderJournal(view, false);
        return;
      }
      send('omitReflection', { index: last.index });
      if ($('#roll')) $('#roll').focus();
    };
    entry.querySelector('button').onclick = () => {
      const text = entry.querySelector('textarea').value.trim();
      if (!text) return toast('Сначала напиши заметку');
      send('reflection', { index: last.index, text });
    };
  }
  function finishEarly() {
    if (confirm('Закрыть сбор ответов? В отчёты попадёт только то, что уже сохранено.')) send('finish');
  }
  function review(v) {
    if (host && !room.local) {
      stage.innerHTML =
        '<div><small>Итоги игры</small><h1>Финальные ответы</h1><p>Оставь встречу открытой. Когда все ответят, появятся отдельные отчёты. Если кто-то ушёл, можно завершить сбор раньше.</p></div><div id="progress" aria-live="polite"></div>' +
        button('finishEarly', 'Завершить сбор и открыть отчёты', 'alt');
      on('finishEarly', finishEarly);
      return;
    }
    if (v.mine?.submitted) {
      stage.innerHTML =
        ring() +
        '<div><small>Итоги игры</small><h1>Спасибо за доверие</h1><p>' +
        (v.mine.skipped
          ? 'Ты завершила игру без финальных комментариев.'
          : 'Твои ответы сохранены у ведущей.') +
        ' Ждём остальных участников.</p></div>';
      return;
    }
    stage.innerHTML =
      '<div><small>Итоги игры</small><h1>Два вопроса напоследок</h1><p>Напиши или надиктуй ответы. Я добавлю их в твой личный отчёт. Другие игроки его не увидят.</p></div>' +
      questions
        .map(
          (text, i) =>
            '<div class="closing"><label for="final' +
            i +
            '">' +
            text +
            '</label><textarea rows="3" maxlength="3000" placeholder="Мой ответ…" id="final' +
            i +
            '"></textarea>' +
            micButton('mic' + i) +
            '</div>',
        )
        .join('') +
      '<p class="voice-info">При диктовке звук может получить сервис распознавания речи. В отчёт попадёт только отправленный текст.</p>';
    questions.forEach((_, i) => mic('mic' + i, 'final' + i));
    $('#finishActions').innerHTML =
      button('submitFinal', 'Отправить ответы Юле') +
      '<p>Если тебе пока нечего добавить или не хочется делиться, можно закончить игру без комментариев.</p><button type="button" class="omit" id="omitFinal">Завершить без комментариев</button>';
    on('omitFinal', () => {
      if (dict) {
        dict.stop();
        return toast('Проверь текст перед завершением');
      }
      if (
        [...document.querySelectorAll('.closing textarea, #journal textarea')].some((t) =>
          t.value.trim(),
        ) &&
        !confirm('Закончить без комментариев? Неотправленные ответы и заметки не попадут в отчёт.')
      )
        return;
      send('omitFinal');
    });
    on('submitFinal', () => {
      if (dict) {
        dict.stop();
        return toast('Проверь текст и подтверди ещё раз');
      }
      const [noticed, step] = questions.map((_, i) => $('#final' + i).value.trim());
      const notes = [...journal.children]
        .map((entry) => ({
          index: Number(entry.dataset.index),
          text: entry.querySelector('textarea').value.trim(),
        }))
        .filter((n) => n.text);
      if (!noticed && !step && !notes.length) return toast('Напиши или надиктуй ответ');
      if ((!noticed || !step) && !confirm('Остались пустые поля. Отправить только заполненные ответы?'))
        return;
      if (new TextEncoder().encode(JSON.stringify({ noticed, step, notes })).length > 47000) {
        return toast('Текст слишком длинный. Сократи заметки и отправь ещё раз.');
      }
      send('final', { noticed, step, notes });
    });
  }
  function reviewProgress() {
    const total = room.players.length;
    const received = room.players.filter((p) => p.final).length;
    $('#progress').innerHTML =
      '<h2>Завершили ' +
      received +
      ' из ' +
      total +
      '</h2>' +
      room.players
        .map(
          (p) =>
            '<div class="note between"><b>' +
            esc(p.name) +
            '</b><span>' +
            (p.final?.skipped
              ? 'Без комментариев'
              : p.final
                ? '✓ Сохранено'
                : links.get(p.id)?.open
                  ? 'Ждём ответ'
                  : 'Нет связи') +
            '</span></div>',
        )
        .join('');
  }

  function render(v) {
    const changedTurn = v.phase === 'play' && (view?.phase !== 'play' || view.seq !== v.seq);
    const showOrder = $('#order')?.open;
    view = v;
    const cur = v.players[v.turn],
      mine = cur?.id === me || (host && room.local);
    const key = [v.phase, v.seq, v.card?.at, me, v.mine?.submitted].join('.');
    $('#meta').textContent =
      host && !room.local ? 'Встреча ' + code.slice(0, 5) + ' ' + code.slice(5) : '';
    if (key !== lastRender || v.phase === 'lobby') {
      lastRender = key;
      stopMic();
      clearInterval(clock);
      $('#finishActions').replaceChildren();
      if (v.phase === 'lobby') {
        const url = location.origin + location.pathname + '?v=17#' + code;
        let invite = '';
        if (host && backup) {
          const qr = qrcode(0, 'M');
          qr.addData(url);
          qr.make();
          invite =
            '<div class="sharebox">' +
            qr.createImgTag(6, 24, 'QR-код встречи') +
            '<strong id="roomcode">' +
            code.slice(0, 5) +
            ' ' +
            code.slice(5) +
            '</strong><button id="copy">Скопировать ссылку</button></div>';
        }
        stage.innerHTML =
          (host ? '' : ring()) +
          '<div><small>Игра в кругу</small><h1>' +
          (host ? 'Собираем круг' : 'Ты в кругу') +
          '</h1><p>' +
          (host
            ? 'Можно играть с одним участником или с группой. Отправь ссылку или покажи QR-код. Оставь вкладку открытой.'
            : 'Ждём старта. Не закрывай эту вкладку. На своём ходу брось кубик и продолжи фразу вслух.') +
          '</p></div>' +
          invite +
          '<div class="roster">' +
          (v.players.length > 1 ? '<small class="order-label">Порядок ходов</small>' : '') +
          members() +
          '</div>' +
          (host
            ? '<div class="actions">' +
              button('start', 'Начать игру') +
              (!v.players.length ? button('localPlay', 'Играть на этом телефоне', 'alt') : '') +
              (v.players.some((p) => !p.online) ? button('clean', 'Убрать отключившихся', 'alt') : '') +
              '</div>'
            : '');
        if (host) {
          $('#start').disabled = !canStart(v.players);
          on('start', () => send('start'));
          if (v.players.length) $('#local').close();
          on('localPlay', () => $('#local').showModal());
          on('clean', () => {
            if (confirm('Убрать из списка тех, кто отключился до начала игры?')) send('clean');
          });
          if ($('#copy'))
            on('copy', async () => {
              try {
                await navigator.clipboard.writeText(url);
                toast('Ссылка скопирована');
              } catch {
                prompt('Ссылка на встречу', url);
              }
            });
        }
      } else if (v.phase === 'play') {
        const c = v.card;
        stage.innerHTML =
          turnHeader(v, mine) +
          '<div class="paper">' +
          (c
            ? '<div class="between"><span class="tag" style="--tone:' +
              colors[Object.keys(DECKS).indexOf(c.theme)] +
              '">' +
              esc(DECKS[c.theme].title) +
              '</span><b>' +
              String.fromCodePoint(0x267f + c.die) +
              ' ' +
              c.die +
              '</b></div><div class="phrase">' +
              esc(c.question) +
              '</div><p id="timer"></p>'
            : '<div class="die" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div><p style="text-align:center">' +
              (mine ? 'Кубик выберет тему' : 'Ждём броска') +
              '</p>') +
          '</div><div class="actions">' +
          (mine
            ? c
              ? '<label for="answer">Твой ответ</label><textarea rows="3" id="answer" placeholder="Напиши или надиктуй…" maxlength="3000"></textarea><p>При диктовке звук может получить сервис распознавания речи. Игра хранит только подтверждённый текст.</p>' +
                micButton() +
                button('done', 'Подтвердить ответ')
              : button('roll', 'Бросить кубик')
            : '<p>Слушаем без оценок и советов. Можно просто побыть рядом.</p>') +
          (host ? button('end', 'Завершить игру', 'alt') : '') +
          '</div>';
        if (c) {
          const tick = () => {
            const left = Math.max(0, 60 - Math.floor((Date.now() - c.at) / 1000));
            $('#timer').textContent = left
              ? 'Осталось ' + left + ' с'
              : 'Минута прошла. Можно закончить мысль.';
          };
          tick();
          clock = setInterval(tick, 1000);
        }
        on('roll', () => send('roll'));
        mic();
        on('done', () => {
          if (dict) {
            dict.stop();
            toast('Проверь текст и подтверди ещё раз');
            return;
          }
          const text = $('#answer').value.trim();
          if (!text) {
            toast('Напиши или надиктуй ответ');
            return;
          }
          send('answer', { text });
        });
        on('end', () => {
          if (
            confirm(
              'Перейти к двум финальным вопросам? Текущая карточка закроется. В отчёт попадут подтверждённые ответы.',
            )
          )
            send('end');
        });
      } else if (v.phase === 'review') {
        $('#gift').close();
        window.scrollTo(0, 0);
        review(v);
      } else {
        running = false;
        hideNetwork();
        if (host) setTimeout(stopBackup, 15000);
        else setTimeout(stopBackup, 2200);
        $('#gift').close();
        status('Завершено', true);
        stage.innerHTML =
          (host ? '' : ring()) +
          '<div><small>Игра завершена</small><h1>' +
          (host ? 'Отчёты по участникам' : 'Спасибо за доверие') +
          '</h1><p>' +
          (host
            ? 'Нажми на имя, чтобы открыть ответы. Под ним найдёшь разбор. Перед чтением вслух спроси разрешение и сверь наблюдения с ответами.'
            : v.mine?.skipped
              ? 'Ты завершила игру без финальных комментариев.'
              : v.mine?.submitted
                ? 'Твои ответы сохранены у ведущей.'
                : 'Ведущая завершила встречу.') +
          '</p></div>';
        if ($('#rules').open) $('#rules').close();
        if (host) reports();
        window.scrollTo(0, 0);
      }
    }
    renderJournal(v, mine);
    if (v.phase === 'review' && host && !room.local) reviewProgress();
    if ($('#seats')) {
      $('#seats').innerHTML = members();
      if ($('#order') && showOrder) $('#order').open = true;
      if (changedTurn && !$('#gift').open && !journal.contains(document.activeElement))
        window.scrollTo(0, 0);
    }
    support.innerHTML =
      (v.phase === 'play' && ((host && !room.local) || v.players.length > 1)
        ? button('cheer', '⭐　❤️　🤗　Поддержать', 'alt')
        : '') +
      v.gifts
        .slice()
        .reverse()
        .map(
          (g) =>
            '<div class="note">' +
            g.symbol +
            ' ' +
            (host ? esc(person(g.by)) + ' → ' + esc(person(g.to)) : 'От ' + esc(person(g.by))) +
            (g.why ? '<p>' + esc(g.why) + '</p>' : '') +
            '</div>',
        )
        .join('');
    on('cheer', () => {
      const choices = v.players.filter((p) => p.id !== me);
      $('#recipient').innerHTML = choices
        .map((p) => '<option value="' + p.id + '">' + esc(p.name) + '</option>')
        .join('');
      if (!mine) $('#recipient').value = cur.id;
      $('#gift').showModal();
    });
  }
  on('cancel', () => $('#gift').close());
  $('#giftform').onsubmit = (e) => {
    e.preventDefault();
    const why = $('#why').value.trim();
    send('gift', { to: $('#recipient').value, why, symbol: new FormData(e.target).get('symbol') });
    if (host) {
      $('#gift').close();
      e.target.reset();
    }
  };
  function reportText(p) {
    const lines = [
      '@YUA1325',
      'Игра в кругу · ' + new Date(room.at).toLocaleString('ru-RU'),
      'Участник · ' + p.name,
      'Запрос · ' + (p.query || 'не указан'),
      '',
    ];
    for (const a of p.answers) {
      lines.push(
        'Круг ' + a.round + (a.theme ? ' · ' + DECKS[a.theme].title : ''),
        a.question || 'Без карточки',
        a.answer,
        ...(a.reflection ? ['Мысли и ощущения после хода', a.reflection] : []),
        '',
      );
    }
    if (!p.answers.length) lines.push('Нет ответов на карточки.');
    if (p.final?.skipped) lines.push('Игра завершена без финальных комментариев.');
    else if (p.final)
      lines.push(
        'ИТОГИ ИГРЫ',
        questions[0],
        p.final.noticed || 'Без ответа',
        '',
        questions[1],
        p.final.step || 'Без ответа',
      );
    else if (room.reviewStarted) lines.push('Финальные ответы не получены.');
    return lines.join('\n');
  }
  function reviewPanel(player, i, guide) {
    if (!window.circleReview) {
      const error = document.createElement('p');
      error.textContent = 'Разбор не загрузился. Открой сохранённую встречу ещё раз. Ответы сохранены.';
      return [error];
    }
    const panel = document.createElement('section');
    panel.className = 'reading';
    panel.id = 'reading' + i;
    panel.hidden = true;
    const sections = (rows) =>
      rows.map(([title, text]) => '<h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>').join('');
    panel.innerHTML =
      '<small>Разбор для Юли</small><h2>' +
      esc(player.name) +
      '</h2>' +
      (guide.internal.length
        ? '<div class="private-guide"><small>Лично · не читать в группе</small>' +
          sections(guide.internal) +
          '</div>'
        : '') +
      (guide.speech.length
        ? '<div class="speech"><small>Для чтения с согласия участника</small>' +
          sections(guide.speech) +
          '</div>'
        : '') +
      (guide.invite
        ? '<div class="contact"><p>' +
          esc(guide.invitation) +
          '</p><a class="main" href="https://t.me/YUA1325" target="_blank" rel="noopener noreferrer">Telegram · @YUA1325</a></div>'
        : '');
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'main review-toggle';
    toggle.textContent = 'Показать разбор';
    toggle.setAttribute('aria-controls', panel.id);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.onclick = () => {
      panel.hidden = !panel.hidden;
      toggle.setAttribute('aria-expanded', String(!panel.hidden));
      toggle.textContent = panel.hidden ? 'Показать разбор' : 'Скрыть разбор';
      toggle.scrollIntoView({ block: 'start' });
    };
    if (guide.speech.length) {
      const copy = document.createElement('button');
      copy.className = 'alt';
      copy.textContent = 'Скопировать текст для участника';
      copy.onclick = async () => {
        const lines = guide.speech.map(([title, text]) => title + '\n' + text);
        if (guide.invite) lines.push(guide.invitation + '\nhttps://t.me/YUA1325');
        try {
          await navigator.clipboard.writeText(lines.join('\n\n'));
          toast('Скопирован текст без личных заметок');
        } catch {
          toast('Выдели текст для участника и скопируй вручную');
        }
      };
      panel.append(copy);
    }
    return [toggle, panel];
  }
  function reports() {
    room.players.forEach((p, i) => {
      const guide = window.circleReview?.(p, DECKS);
      const answers = reportText(p);
      const sections = guide?.internal.map(([title, body]) => title + '\n' + body) || [];
      const text = sections.length
        ? ['Разбор для Юлии · ' + p.name, ...sections, 'Ответы участника', answers].join('\n\n')
        : answers;
      const el = document.createElement('details');
      el.className = 'note';
      el.innerHTML =
        '<summary>' +
        esc(p.name) +
        ' · ответов ' +
        p.answers.filter((a) => a.answer !== 'Пропущено').length +
        '</summary><p>' +
        esc(answers) +
        '</p>' +
        button('share' + i, 'Передать отчёт с разбором в Telegram') +
        button('save' + i, 'Сохранить отчёт с разбором', 'alt') +
        button('copy' + i, 'Скопировать полный отчёт', 'alt');
      const unit = document.createElement('article');
      unit.className = 'report-unit';
      unit.append(el, ...reviewPanel(p, i, guide));
      stage.append(unit);
      const file = new File(
        [text],
        'Игра-' + (i + 1) + '-' + p.name.replace(/[^а-яёa-z0-9 -]/gi, '') + '.txt',
        { type: 'text/plain' },
      );
      on('save' + i, () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      });
      on('copy' + i, async () => {
        try {
          await navigator.clipboard.writeText(text);
          toast('Скопирован отчёт одного участника');
        } catch {
          toast('Выдели текст или сохрани файл');
        }
      });
      on('share' + i, async () => {
        if (
          !confirm(
            'Передать отчёт «' +
              p.name +
              '»? Выбери Telegram и закрытый архив Юлии. Проверь получателя перед отправкой.',
          )
        )
          return;
        try {
          if (text.length < 3800 && navigator.share) await navigator.share({ text });
          else if (navigator.canShare?.({ files: [file] }))
            await navigator.share({ files: [file], text: '@YUA1325 · Игра в кругу' });
          else toast('Сохрани файл и прикрепи его в закрытом архиве Telegram');
        } catch (e) {
          if (e.name !== 'AbortError') toast('Передай отчёт файлом или скопируй текст');
        }
      });
    });
  }
  let lock;
  async function keepAwake() {
    if (!host || room.phase === 'done' || document.hidden || !navigator.wakeLock) return;
    try {
      lock = await navigator.wakeLock.request('screen');
    } catch {}
  }
  document.addEventListener('visibilitychange', keepAwake);
  home();
})();
