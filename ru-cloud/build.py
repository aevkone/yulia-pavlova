"""Build the separate /igra/krug/ mirror and two independent Cloud Functions packages."""
from pathlib import Path
import json
import re
import sys
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
GAME = ROOT / 'igra'


def change(text, old, new):
    if old not in text:
        raise ValueError(f'Update build for changed source: {old[:45]}')
    return text.replace(old, new)


def build(out, relay, archive):
    for url in (relay, archive):
        if not re.fullmatch(r"https://functions\.yandexcloud\.net/[a-z0-9-]+", url):
            raise ValueError("Expected public function URL, without keys")
    if relay == archive:
        raise ValueError("Use separate functions")
    out = Path(out).resolve()
    if out == ROOT or ROOT in out.parents:
        raise ValueError("Use an output directory outside the repository")
    site = out / 'igra' / 'krug'
    files = {}

    def add(name, value):
        target = site / name
        target.parent.mkdir(parents=True, exist_ok=True)
        files[name] = value.encode() if isinstance(value, str) else value
        target.write_bytes(files[name])

    for name in ('cards.js', 'circle-review.js', 'vendor/qrcode.js'):
        add(name, (GAME / name).read_bytes())
    for name in ('favicon.svg', 'soglasie.html', 'politika.html'):
        add(name, (ROOT / name).read_bytes())
    for font in (ROOT / 'fonts').glob('Geist*.woff2'):
        add('fonts/' + font.name, font.read_bytes())
    add('portrait.jpg', (ROOT / 'docs/oformlenie/src/yulia_restaurant.jpg').read_bytes())
    add('circle.css', change((GAME / 'circle.css').read_text('utf8'),
                             '../docs/oformlenie/src/yulia_restaurant.jpg', 'portrait.jpg'))
    add('style.css', change((GAME / 'style.css').read_text('utf8'), '../fonts/', 'fonts/'))
    html = (GAME / 'circle.html').read_text('utf8')
    html = change(html,'../favicon.svg','favicon.svg')
    html = change(html,'../soglasie.html','soglasie.html')
    html = change(html, 'vendor/peerjs.min.js','archive.js?v=1')
    html = change(html, 'Ведущая сохранит твой отчёт на этом телефоне и сможет передать его Юле и её помощнице в',
                  'Ведущая сохранит отчёт на телефоне. Ответы, личные заметки и разбор передаются Юле и её помощнице через Яндекс Облако в')
    add('index.html', html)
    src = (GAME / 'circle.js').read_text('utf8')
    src = change(src, '../soglasie.html', 'soglasie.html')
    src = change(src, 'pavlova-circle-v1', 'pavlova-circle-ru-v1')
    src = change(src, 'через Google Firebase (Бельгия) или напрямую.', 'через Яндекс Облако в России.')
    src = change(src, 'Запрос, ответы, личные заметки и итоги увидит только ведущая.',
                 'У других игроков нет доступа к твоим записям.')
    src = change(src, 'и сможет передать его Юле и её помощнице в закрытый архив Telegram.',
                 'и передаст запрос, ответы, личные заметки, итоги и разбор Юле и её помощнице в закрытый архив Telegram. На привязанном телефоне отправка автоматическая.')
    src = src.replace('Эту запись увижу только я.', 'Эту запись увидим я и моя помощница.').replace('Ответы увижу только я.', 'Ответы увидим я и моя помощница.')
    src = src.replace('Заметку увидит только ведущая.', 'Заметку увидят Юля и её помощница.')
    src = change(src, 'room = r;', 'room = r;\n    room.ruSecret ||= token() + token();')
    src = change(src, 'owner: true,', 'owner: true, secret: room.ruSecret,')
    src = change(src, 'at: Date.now(),\n        players:', 'at: Date.now(), autoArchive: true,\n        players:')
    src = change(src, 'query: clean(m.query, 600),', "query: clean(m.query, 600), archiveConsent: m.archiveConsent === true,")
    src = change(src, "query: clean($('#query').value, 600),","query: clean($('#query').value, 600), archiveConsent: true,")
    src = change(src, "send('local', { name,", "send('local', { name, archiveConsent: true,")
    src = change(src, 'stage.append(unit);', 'stage.append(unit);\n      if (guide) window.archiveReport?.(room,p,text,unit);')
    src = src[:src.index('  async function peerName')] + src[src.index('  async function startHost'):]
    src = src[:src.index('  async function hostDirect')] + src[src.index('  let offlineWait'):]
    src = change(src, '      if (!peer?.open || peer.disconnected) hostDirect();','')
    src = change(src, '      hostDirect();','')
    src = src[:src.index('    // The host has confirmed')] + """
    const failed = reason => {
      if (id === generation && running) retryGuest(id, reason || 'https');
    };
    watchdog = setTimeout(() => failed('timeout'), 22000);
    try {
      const session = await window.circleRelay({code, onFailure: () => failed()});
      if (id !== generation || !running) { session.stop(); return; }
      backup = session;
      attachGuest(session.guest, id, () => failed());
    } catch (e) { failed(e.message === 'relay-404' ? 'relay-404' : 'https'); }
  }
""" + src[src.index('  function acceptGuest'):]
    add('circle.js', src)
    prefix = (GAME / 'circle-relay.js').read_text('utf8').split('  function deadline')[0]
    add('circle-relay.js', prefix + change((HERE / 'transport.js').read_text('utf8'), 'RELAY_URL', json.dumps(relay)))
    add('archive.js', change((HERE / 'archive.js').read_text('utf8'), 'ARCHIVE_URL', json.dumps(archive)))
    with zipfile.ZipFile(out/'krug.zip', 'w', zipfile.ZIP_DEFLATED) as z:
        for name, value in files.items():
            z.writestr(name, value)
    for service in ('archive', 'relay'):
        with zipfile.ZipFile(out/(service+'.zip'), 'w', zipfile.ZIP_DEFLATED) as z:
            z.write(HERE / 'index.py', 'index.py')
            if service == 'archive':
                z.write(HERE / 'archive.py', 'archive.py')


if __name__ == '__main__':
    build(*sys.argv[1:])
