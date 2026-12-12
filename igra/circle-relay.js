(() => {
  'use strict';
  const cryptoAPI = window.crypto?.subtle;
  const bytes = (text) => new TextEncoder().encode(text);
  const hex = (data) =>
    Array.from(new Uint8Array(data), (n) => n.toString(16).padStart(2, '0')).join('');
  const unhex = (s) => Uint8Array.from(s.match(/../g), (p) => parseInt(p, 16));
  const hash = async (text) => hex(await cryptoAPI.digest('SHA-256', bytes(text)));
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  async function shared(privateKey, pub) {
    const key = await cryptoAPI.importKey('raw', unhex(pub), curve, false, []);
    return cryptoAPI.deriveKey(
      { name: 'ECDH', public: key },
      privateKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  }
  async function seal(key, data, label) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await cryptoAPI.encrypt(
      { name: 'AES-GCM', iv, additionalData: bytes(label) },
      key,
      bytes(JSON.stringify(data)),
    );
    return btoa(String.fromCharCode(...iv, ...new Uint8Array(cipher)));
  }
  async function read(key, blob, label) {
    const raw = Uint8Array.from(atob(blob), (c) => c.charCodeAt(0));
    const clear = await cryptoAPI.decrypt(
      { name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: bytes(label) },
      key,
      raw.slice(12),
    );
    return JSON.parse(new TextDecoder().decode(clear));
  }
  function deadline(promise, ms = 12000) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      }),
    ]).finally(() => clearTimeout(timer));
  }
  window.circleRelay = async function ({ code, owner, onGuest, onFailure }) {
    const host = !!owner,
      room = await hash('room-v5:' + code);
    const fb = await deadline(import('./vendor/circle-firebase.js?v=5'));
    const { db, uid } = await deadline(fb.identity());
    const root = fb.ref(db, 'v5/' + room),
      meta = fb.child(root, 'meta');
    const keys = await cryptoAPI.generateKey(curve, false, ['deriveKey']);
    const pub = hex(await cryptoAPI.exportKey('raw', keys.publicKey));
    const proof = async (publicKey) => hash('host-v5:' + publicKey + ':' + code);
    const channels = new Map(),
      listeners = [];
    let closed = false,
      epoch,
      guest,
      heartbeat,
      renewal,
      lostTimer,
      disconnect;
    const stop = () => {
      if (closed) return;
      closed = true;
      for (const off of listeners) off();
      clearInterval(heartbeat);
      clearInterval(renewal);
      clearTimeout(lostTimer);
      for (const c of channels.values()) c.close();
    };
    const fail = () => {
      if (closed) return;
      onFailure();
      stop();
    };
    function channel(id, key, other) {
      const events = {};
      let output = Promise.resolve();
      const direction = host ? 'down' : 'up';
      const target = fb.child(root, 'boxes/' + (host ? id : 'host'));
      const c = {
        open: true,
        relay: true,
        other,
        last: Date.now(),
        key,
        on(kind, f) {
          events[kind] = f;
        },
        close() {
          if (!c.open) return;
          c.open = false;
          if (channels.get(id) === c) channels.delete(id);
          events.close?.();
        },
        receive(packet) {
          c.last = Date.now();
          if (packet.kind === 'ping') {
            c.send({ kind: 'pong' });
            return;
          }
          if (packet.kind !== 'pong') events.data?.(packet);
        },
        send(packet) {
          if (closed || !c.open) return;
          output = output
            .then(async () => {
              if (closed || !c.open) return;
              const box = await seal(key, packet, direction + id);
              if (closed || !c.open) return;
              await deadline(
                fb.set(fb.push(target), {
                  pub,
                  epoch,
                  box,
                  sender: host ? 'host' : uid,
                  at: fb.serverTimestamp(),
                }),
              );
            })
            .catch(() => c.close());
        },
      };
      channels.set(id, c);
      return c;
    }
    const nowOffset = fb.ref(db, '.info/serverTimeOffset');
    let offset = 0;
    async function receive(snap) {
      if (closed) return;
      const row = snap.val();
      if (!row || row.epoch !== epoch || Date.now() + offset - row.at > 75000) return;
      if (!host && (row.sender !== 'host' || row.pub !== epoch)) return;
      const id = host ? row.sender : uid;
      let c = channels.get(id);
      const replace = host && c && c.other !== row.pub;
      if (!c && (!host || channels.size >= 30)) return;
      const key = c && !replace ? c.key : await shared(keys.privateKey, row.pub);
      const packet = await read(key, row.box, (host ? 'up' : 'down') + id);
      if (closed) return;
      if (!c || replace) {
        if (packet.kind !== 'join' || packet.code !== code) return;
        c?.close();
        c = channel(id, key, row.pub);
        onGuest(c);
      }
      c.receive(packet);
    }
    try {
      if (host) {
        epoch = pub;
        const registration = { owner: uid, pub, proof: await proof(pub) };
        const renew = () => deadline(fb.set(meta, { ...registration, at: fb.serverTimestamp() }));
        await renew();
        disconnect = fb.onDisconnect(root);
        await deadline(disconnect.remove());
        renewal = setInterval(() => renew().catch(fail), 45000);
      } else {
        const data = (await deadline(fb.get(meta))).val();
        if (!data || (await proof(data.pub)) !== data.proof) throw new Error('relay-404');
        epoch = data.pub;
        guest = channel(uid, await shared(keys.privateKey, epoch), epoch);
      }
      const inbox = fb.child(root, 'boxes/' + (host ? 'host' : uid));
      let queue = Promise.resolve();
      listeners.push(
        fb.onValue(nowOffset, (s) => {
          offset = s.val() || 0;
        }),
      );
      listeners.push(
        fb.onChildAdded(
          inbox,
          (snap) => {
            // Decode in send order. Only the recipient consumes the packet.
            queue = queue
              .then(() => receive(snap))
              .catch(() => {})
              .then(() => {
                if (!closed) fb.remove(snap.ref).catch(() => {});
              });
          },
          fail,
        ),
      );
      listeners.push(
        fb.onValue(
          meta,
          (snap) => {
            if (snap.val()?.pub !== epoch) fail();
          },
          fail,
        ),
      );
      listeners.push(
        fb.onValue(fb.ref(db, '.info/connected'), (s) => {
          clearTimeout(lostTimer);
          if (!s.val()) lostTimer = setTimeout(fail, 8000);
        }),
      );
      heartbeat = setInterval(() => {
        if (!host) guest.send({ kind: 'ping' });
        for (const c of channels.values()) if (Date.now() - c.last > 55000) c.close();
      }, 12000);
      return {
        guest,
        stop(finish = false) {
          stop();
          if (host && finish)
            fb.remove(root)
              .then(() => disconnect.cancel())
              .catch(() => {});
        },
      };
    } catch (e) {
      stop();
      throw e;
    }
  };
})();
