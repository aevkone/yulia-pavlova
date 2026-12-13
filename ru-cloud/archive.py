"""One private Telegram document per participant. No message content is persisted here."""
import json
import os
import secrets
import time
import urllib.parse
import urllib.request

from index import Reject, check, digest, document, key, HEX


def telegram(method, fields, attachment=None):
    if attachment is None:
        body = urllib.parse.urlencode(fields).encode()
        mime = "application/x-www-form-urlencoded"
    else:
        boundary = secrets.token_hex(24)
        mime = "multipart/form-data; boundary=" + boundary
        parts = [f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'
                 for k, v in fields.items()]
        parts += [f'--{boundary}\r\nContent-Disposition: form-data; name="document"; filename="report.txt"\r\n'
                  'Content-Type: text/plain; charset=utf-8\r\n\r\n', attachment, f'\r\n--{boundary}--\r\n']
        body = ''.join(parts).encode()
    url = 'https://api.telegram.org/bot' + os.environ['ARCHIVE_TOKEN'] + '/' + method
    req = urllib.request.Request(url, body, {'Content-Type': mime})
    with urllib.request.urlopen(req, timeout=9) as res:
        data = json.load(res)
        if not data.get("ok"):
            raise Reject(502)
        return data["result"]


def deliver(db, request):
    secret = check(request.get("key"), HEX)
    if not secrets.compare_digest(digest(secret), os.environ['ARCHIVE_KEY_HASH']):
        raise Reject(403)
    report_id = check(request.get('id'), HEX)
    text = check(request.get('report'), r"Разбор для Юлии · [\s\S]{1,950000}")
    if request.get('consent') != 'archive-v1':
        raise Reject(400)
    group = check(os.environ['ARCHIVE_ID'], r'-100[0-9]{6,16}')
    address = key('sent-v1', report_id)
    row = db('GetItem', Key=address, ConsistentRead=True).get('Item')
    if row:
        if json.loads(row['payload']['S']) == 'sent':
            return {"sent": True}
        # Telegram cannot guarantee idempotency following a network timeout.
        raise Reject(409)
    chat = telegram("getChat", {"chat_id": group})
    if (str(chat['id']) != group or chat['type'] != 'supergroup' or chat.get('username')
            or chat.get('active_usernames') or chat.get('title') != os.environ["ARCHIVE_TITLE"]
            or telegram("getChatMemberCount", {"chat_id": group}) != 3):
        raise Reject(403)
    expiry = int(time.time()) + 90 * 86400
    def mark(status):
        return document('sent-v1', report_id, expiry, status)
    db('PutItem', Item=mark('pending'), ConditionExpression='attribute_not_exists(boxId)')
    result = telegram("sendDocument", {
        "chat_id": group, "protect_content": "true", "disable_content_type_detection": "true",
        "caption": "@YUA1325 · Игра в кругу\n" + text.split('\n', 1)[0][:90] + "\n" +
                   text.partition('Главная линия разбора\n')[2].split('\n', 1)[0][:500]
    }, text)
    if str(result["chat"]["id"]) != group or not result.get("message_id"):
        raise Reject(502)
    db("PutItem", Item=mark('sent'))
    return {"sent": True}
