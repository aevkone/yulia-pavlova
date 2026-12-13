  window.circleRelay = async ({code, owner, onGuest, onFailure, secret}) => {
    const host = !!owner;
    if (!host) secret = hex(crypto.getRandomValues(new Uint8Array(32)));
    const uid = await hash(secret);
    const room = await hash('circle-ru:' + code);
    const keys = await cryptoAPI.generateKey(curve, false, ['deriveKey']);
    const pub = hex(await cryptoAPI.exportKey('raw', keys.publicKey));
    const proof = key => hash('host-ru:' + key + ':' + code);
    let epoch = pub, closed = false, guest, renewal, heartbeat, pollTimer;
    const channels = new Map();
    async function post(op, args = {}) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9500);
      try {
        const response = await fetch(RELAY_URL, {
          method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
          redirect: 'error', cache: 'no-store', signal: controller.signal,
          body: JSON.stringify({op, room, secret, epoch, ...args}),
        });
        if (!response.ok) throw new Error('relay-' + response.status);
        return await response.json();
      } finally { clearTimeout(timer); }
    }
    function stop(finish) {
      if (closed) return;
      closed = true;
      clearTimeout(pollTimer);
      clearInterval(heartbeat);
      clearInterval(renewal);
      if (finish && host) post('close').catch(() => {});
      for (const c of channels.values()) c.close();
    }
    function fail() {
      if (!closed) { stop(); onFailure(); }
    }
    function channel(id, key, other) {
      const events = {};
      let output = Promise.resolve();
      const c = {
        open: true, relay: true, last: Date.now(), key, other,
        on(kind, f) { events[kind] = f; },
        close() {
          if (!c.open) return;
          c.open = false;
          if (channels.get(id) === c) channels.delete(id);
          events.close?.();
        },
        receive(packet) {
          c.last = Date.now();
          if (packet.kind === 'ping') c.send({kind:'pong'});
          else if (packet.kind !== 'pong') events.data?.(packet);
        },
        send(packet) {
          output = output.then(async () => {
            if (!c.open || closed) return;
            const box = await seal(key, packet, (host ? 'down' : 'up') + id);
            if (c.open && !closed) await post('send', {to:host ? id : 'host', pub, box});
          }).catch(() => c.close());
        },
      };
      channels.set(id,c);
      return c;
    }
    async function receive(row) {
      if (!host && (row.sender !== 'host' || row.pub !== epoch)) return;
      const id = host ? row.sender : uid;
      let c = channels.get(id);
      if (!c && (!host || channels.size >= 30)) return;
      if (c && row.pub !== c.other) return;
      const key = c?.key || await shared(keys.privateKey, row.pub);
      const packet = await read(key, row.box, (host ? 'up' : 'down') + id);
      if (closed) return;
      if (!c) {
        if (packet.kind !== 'join' || packet.code !== code) return;
        c = channel(id, key, row.pub);
        onGuest(c);
      }
      c.receive(packet);
    }
    let ack = [], missed = 0;
    async function poll() {
      try {
        const data = await post('poll',{ack});
        if (closed) return;
        ack = [];
        for (const row of data.rows) {
          try { await receive(row); } catch { /* malformed or stale ciphertext */ }
          ack.push(row.stamp);
        }
        missed = 0;
      } catch (e) {
        if (++missed >= 3 || ['relay-404','relay-409'].includes(e.message)) return fail();
      }
      if (!closed) pollTimer = setTimeout(poll, ack.length ? 120 : document.hidden ? 2500 : 1100);
    }
    if (host) {
      await post('open', {pub, proof:await proof(pub)});
      renewal = setInterval(() => post('renew').catch(fail),35000);
    } else {
      const meta = await post('lookup');
      if (meta.proof !== await proof(meta.pub)) throw new Error('relay-404');
      epoch = meta.pub;
      guest = channel(uid,await shared(keys.privateKey,epoch),epoch);
    }
    heartbeat = setInterval(() => {
      if (!host) guest.send({kind:'ping'});
      for (const c of channels.values()) if (Date.now() - c.last > 55000) c.close();
    },12000);
    pollTimer = setTimeout(poll,50);
    return {guest, stop};
  };
})();
