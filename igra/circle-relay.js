(() => {
  'use strict';
  const base = 'https://pavlovajulia.ru/circle-link/index.php';
  const cryptoAPI = window.crypto?.subtle;
  const bytes = (text) => new TextEncoder().encode(text);
  const hex = (data) =>
    Array.from(new Uint8Array(data), (n) => n.toString(16).padStart(2, '0')).join('');
  const unhex = (s) => Uint8Array.from(s.match(/../g), (p) => parseInt(p, 16));
  const nonce = () => hex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = async (text) => hex(await cryptoAPI.digest('SHA-256', bytes(text)));
  const delay = (n) => new Promise((resolve) => setTimeout(resolve, n));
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
  window.circleRelay = async function ({ code, owner, onGuest, onFailure }) {
    const host = !!owner,
      token = owner || nonce(),
      room = await hash('room-v3:' + code);
    const keys = await cryptoAPI.generateKey(curve, false, ['deriveKey']);
    const pub = hex(await cryptoAPI.exportKey('raw', keys.publicKey));
    const proof = async (publicKey) => hash('host-v3:' + publicKey + ':' + code);
    const channels = new Map();
    let closed = false,
      epoch,
      seen = 0,
      lastRenew = 0,
      guest;
    async function request(op, args = {}) {
      const abort = new AbortController(),
        timeout = setTimeout(() => abort.abort(), 7500);
      try {
        const response = await fetch(base, {
          method: 'POST',
          credentials: 'omit',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          signal: abort.signal,
          headers: { 'Content-Type': 'text/plain' },
          body: JSON.stringify({ op, room, epoch, token, ...args }),
        });
        if (!response.ok) throw new Error('relay-' + response.status);
        return await response.json();
      } finally {
        clearTimeout(timeout);
      }
    }
    function channel(id, key, other) {
      const events = {};
      let output = Promise.resolve();
      const direction = host ? 'down' : 'up';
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
          channels.delete(id);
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
              const data = { pub, to: id, uid: nonce(), box: await seal(key, packet, direction + id) };
              for (let attempt = 0; attempt < 3; attempt++) {
                try {
                  await request('send', data);
                  return;
                } catch (e) {
                  if (closed || !c.open) return;
                  if (attempt === 2) throw e;
                  await delay(600);
                }
              }
            })
            .catch(() => c.close());
        },
      };
      channels.set(id, c);
      return c;
    }
    if (host) {
      epoch = pub;
      const opened = await request('open', { pub, proof: await proof(pub) });
      if (opened.ok !== true) throw new Error('registration');
      lastRenew = Date.now();
    } else {
      const data = await request('lookup');
      if ((await proof(data.pub)) !== data.proof) throw new Error('wrong room');
      epoch = data.pub;
      guest = channel(data.id, await shared(keys.privateKey, epoch), epoch);
    }
    let lastPing = Date.now(),
      errors = 0;
    async function poll() {
      while (!closed) {
        try {
          const renew = host && Date.now() - lastRenew > 45000;
          const result = await request('poll', { seen, renew });
          if (closed) return;
          if (renew) lastRenew = Date.now();
          errors = 0;
          for (const row of result.messages) {
            if (closed) return;
            seen = Math.max(seen, row.seq);
            try {
              const id = host ? row.sender : channels.keys().next().value;
              let c = channels.get(id);
              if (!host && row.sender !== 'host') continue;
              if (c && c.other !== row.pub && host) continue;
              if (!c && (!host || channels.size >= 30)) continue;
              const key = c?.key || (await shared(keys.privateKey, row.pub));
              const packet = await read(key, row.box, (host ? 'up' : 'down') + id);
              if (closed) return;
              if (!c) {
                if (packet.kind !== 'join' || packet.code !== code) continue;
                c = channel(id, key, row.pub);
                onGuest(c);
              }
              c.receive(packet);
            } catch {
              /* Ignore unauthenticated or malformed packets. */
            }
          }
          if (!host && Date.now() - lastPing > 12000) {
            lastPing = Date.now();
            guest.send({ kind: 'ping' });
          }
          for (const c of channels.values()) if (Date.now() - c.last > 55000) c.close();
        } catch (e) {
          if (closed) return;
          if (++errors >= 3 || e.message === 'relay-409' || e.message === 'relay-404') {
            onFailure();
            return;
          }
        }
        await delay(document.hidden ? 2600 : host && channels.size === 0 ? 1750 : 1050);
      }
    }
    const session = {
      guest,
      stop() {
        closed = true;
        for (const c of channels.values()) c.close();
      },
    };
    setTimeout(poll, 0);
    return session;
  };
})();
