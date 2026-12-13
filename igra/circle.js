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
      view?.phase === 'play' &&
      !confirm('Если уйдёшь, несохранённый ответ пропадёт. Выйти?')
    )
      return;
    if (
      host &&
      room?.phase !== 'done' &&
      !confirm('Связь прервётся. Чтобы продолжить, открой сохранённую встречу на этом телефоне. Выйти?')
    )
      return;
    location.replace(location.pathname + '?v=12');
  }
  on('leave', leave);
  $('#home').onclick = (e) => {
    if ((host && room?.phase !== 'done') || view?.phase === 'play') {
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
      '<label>Имя или псевдоним<input id="name" required maxlength="24" autocomplete="off"></label><label>С чем ты сегодня пришла или пришёл?<textarea id="query" rows="3" maxlength="600" placeholder="Мой запрос"></textarea></label><p>В кругу видны имя, тема и карточка. Ответы произносим вслух. Текст запроса и ответов получит ведущая. Телефон шифрует ответы до отправки. Они передаются через Google Firebase (Бельгия) или напрямую. Ведущая сохранит отдельный отчёт на своём телефоне и сможет передать его Юле и её помощнице в закрытый архив Telegram.</p><label><input type="checkbox" required> Я согласен(на) с этим и с <a href="../soglasie.html" target="_blank">обработкой данных</a></label>' +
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
    if (r.phase === 'play' && r.local) {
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
    return {
      kind: 'state',
      me: id,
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
      room.phase = 'done';
      lock?.release();
      room.card = null;
      room.seq++;
    } else if (m.kind === 'gift' && playing) {
      const why = clean(m.why, 220);
      if (
        id === m.to ||
        !ps.some((p) => p.id === m.to) ||
        !['⭐', '❤️', '🤗'].includes(m.symbol) ||
        !why
      )
        return fail('Выбери получателя и напиши пару слов');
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
    if (m.kind === 'gift') {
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

  const micButton = `<button type="button" class="alt" id="mic" aria-pressed="false">
    <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
      <rect x="9" y="2" width="6" height="13" rx="3"/>
      <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3"/>
    </svg>
    <span id="micLabel" aria-live="polite">Надиктовать</span>
    <span class="voice-dots" aria-hidden="true"><i></i><i></i><i></i></span>
  </button>`;
  let dict;
  function stopMic() {
    if (!dict) return;
    const rec = dict;
    dict = null;
    rec.abort();
  }
  function mic() {
    const btn = $('#mic');
    if (!btn) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const input = $('#answer');
    const label = $('#micLabel');
    const fallback = 'Нажми микрофон на клавиатуре или введи ответ вручную';
    function state(text, listening = false) {
      label.textContent = text;
      btn.setAttribute('aria-pressed', String(listening));
      input.readOnly = !!dict;
    }
    let stopping = false;
    function reset() {
      stopping = false;
      dict = null;
      state('Надиктовать');
    }
    btn.onclick = () => {
      if (!SR) {
        input.focus();
        toast(fallback);
        return;
      }
      if (dict) {
        if (stopping) return;
        stopping = true;
        state('Завершаю…');
        try {
          dict.stop();
        } catch {
          stopMic();
          reset();
        }
        return;
      }
      const prefix = input.value.trim();
      try {
        const rec = (dict = new SR());
        rec.lang = 'ru-RU';
        rec.continuous = true;
        rec.interimResults = true;
        state('Включаю микрофон…');

        rec.onstart = rec.onaudiostart = () => {
          if (dict === rec && !stopping) state('Остановить диктовку', true);
        };
        rec.onaudioend = () => {
          if (dict !== rec) return;
          stopping = true;
          state('Завершаю…');
        };
        rec.onresult = (e) => {
          if (dict !== rec) return;
          const spoken = Array.from(e.results, (r) => r[0].transcript).join(' ');
          input.value = (prefix + ' ' + spoken).trim().slice(0, 3000);
        };
        rec.onend = () => {
          if (dict === rec) reset();
        };
        rec.onerror = (e) => {
          if (dict !== rec) return;
          reset();
          toast(
            e.error === 'not-allowed'
              ? 'Нет доступа к микрофону. Разреши доступ или введи ответ вручную.'
              : fallback,
          );
        };
        rec.start();
      } catch {
        reset();
        toast(fallback);
      }
    };
  }
  function render(v) {
    const changedTurn = v.phase === 'play' && (view?.phase !== 'play' || view.seq !== v.seq);
    const showOrder = $('#order')?.open;
    view = v;
    const cur = v.players[v.turn],
      mine = cur?.id === me || (host && room.local);
    const key = [v.phase, v.seq, v.card?.at, me].join('.');
    $('#meta').textContent =
      host && !room.local ? 'Встреча ' + code.slice(0, 5) + ' ' + code.slice(5) : '';
    if (key !== lastRender || v.phase === 'lobby') {
      lastRender = key;
      stopMic();
      clearInterval(clock);
      if (v.phase === 'lobby') {
        const url = location.origin + location.pathname + '?v=12#' + code;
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
                micButton +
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
            $('#mic').click();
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
          if (confirm('Завершить встречу для всех? В отчёты попадут только подтверждённые ответы.'))
            send('end');
        });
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
            ? 'Выбери имя. Каждый отчёт можно передать в закрытый архив отдельно.'
            : 'Что ты заметил(а) сегодня? Каким будет твой первый шаг?') +
          '</p></div>';
        if (host) reports();
      }
    }
    if ($('#seats')) {
      $('#seats').innerHTML = members();
      if ($('#order') && showOrder) $('#order').open = true;
      if (changedTurn && !$('#gift').open) window.scrollTo(0, 0);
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
            '<p>' +
            esc(g.why) +
            '</p></div>',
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
    if (!why) return;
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
        '',
      );
    }
    if (!p.answers.length) lines.push('Ответов пока нет.');
    return lines.join('\n');
  }
  function reports() {
    room.players.forEach((p, i) => {
      const text = reportText(p);
      const el = document.createElement('details');
      el.className = 'note';
      el.innerHTML =
        '<summary>' +
        esc(p.name) +
        ' · ответов ' +
        p.answers.filter((a) => a.answer !== 'Пропущено').length +
        '</summary><p>' +
        esc(text) +
        '</p>' +
        button('share' + i, 'Передать в Telegram') +
        button('save' + i, 'Сохранить файл', 'alt') +
        button('copy' + i, 'Скопировать', 'alt');
      stage.append(el);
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
