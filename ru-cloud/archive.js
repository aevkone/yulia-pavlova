// Pair a host once via a private URL fragment, never included in an invitation.
(() => {
  const name = 'circle.archive.v1';
  const hex = data => Array.from(new Uint8Array(data), b => b.toString(16).padStart(2,'0')).join('');
  const hash = async text => hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
  const match = /^#archive-([0-9a-f]{64})$/.exec(location.hash);
  if (match) {
    history.replaceState(null,'',location.pathname + location.search);
    if (confirm('Привязать этот браузер ведущей к закрытому архиву Юлии?'))
      localStorage.setItem(name,match[1]);
  }
  let queue = Promise.resolve();
  window.archiveReport = function (game, player, text, unit) {
    if (!game.autoArchive || !player.archiveConsent) return;
    const note = document.createElement('p');
    note.setAttribute('role','status');
    unit.append(note);
    if (!localStorage.getItem(name)) {
      note.textContent = 'Для автоотправки нужна привязка телефона ведущей. Отчёт сохранён здесь.';
      return;
    }
    const retry = document.createElement('button');
    retry.hidden = true;
    retry.className = 'alt';
    retry.textContent = 'Повторить отправку в архив';
    unit.append(retry);
    const deliver = async () => {
      const id = await hash('circle-report-v1:' + game.code + ':' + game.at + ':' + player.id);
      if (localStorage.getItem(name + id) === 'sent') {
        note.textContent = 'Доставлено в закрытый архив Юлии';
        return;
      }
      note.textContent = 'Отправляю отчёт в закрытый архив…';
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(),40000);
      try {
        const response = await fetch(ARCHIVE_URL,{
          method:'POST', cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer',
          redirect:'error', signal:controller.signal,
          body:JSON.stringify({id, report:text, key:localStorage.getItem(name), consent:'archive-v1'}),
        });
        if (response.status === 409) {
          note.textContent = 'Отправка уже началась. Проверь архив перед ручной отправкой.';
          return;
        }
        if (!response.ok || !(await response.json()).sent) throw new Error();
        localStorage.setItem(name + id,'sent');
        note.textContent = 'Доставлено в закрытый архив Юлии';
      } finally { clearTimeout(timer); }
    };
    (retry.onclick = () => {
      retry.hidden = true;
      note.textContent = 'В очереди на отправку в архив';
      queue = queue.then(deliver).catch(() => {
        note.textContent = 'Доставка не подтверждена. Отчёт сохранён на телефоне.';
        retry.hidden = false;
      });
    })();
  };
})();
