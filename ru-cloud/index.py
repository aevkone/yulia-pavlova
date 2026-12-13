"""Yandex Cloud Functions entry point. Only public keys and opaque packets go into YDB."""
import base64
import hashlib
import json
import os
import re
import secrets
import time
import urllib.error
import urllib.request

TABLE = "yulia_circle_v1"
ORIGIN = "https://pavlovajulia.ru"
HEX = r"[0-9a-f]{64}"
PUB = r"04[0-9a-f]{128}"
MESSAGE = r"[0-9]{20}-[0-9a-f]{24}"


class Reject(Exception):
    pass


def check(value, pattern):
    if not isinstance(value, str) or not re.fullmatch(pattern, value):
        raise Reject(400)
    return value


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def key(group, stamp):
    return {"boxId": {"S": group}, "stamp": {"S": stamp}}


def document(group, stamp, expiry, item):
    return {**key(group, stamp), "expires": {"N": str(expiry)},
            "payload": {"S": json.dumps(item, separators=(",", ":"))}}


def ydb(endpoint, token):
    check(endpoint, r"https://docapi[.](?:serverless[.])?yandexcloud[.]net/ru-central1/[a-z0-9-]+/[a-z0-9-]+/?")
    def call(action, **params):
        req = urllib.request.Request(endpoint, json.dumps({"TableName": TABLE, **params}).encode(), {
            "Content-Type": "application/x-amz-json-1.0",
            "X-Amz-Target": "DynamoDB_20120810." + action,
            "Authorization": "Bearer " + token,
        })
        try:
            with urllib.request.urlopen(req, timeout=4) as response:
                return json.loads(response.read() or b"{}")
        except urllib.error.HTTPError as error:
            if b"ConditionalCheckFailed" in error.read(2048):
                raise Reject(409) from None
            raise
    return call


def exchange(db, req):
    if not isinstance(req, dict):
        raise Reject(400)
    op = check(req.get("op"), "open|lookup|poll|send|renew|close")
    room = check(req.get("room"), HEX)
    secret = check(req.get("secret"), HEX)
    actor = digest(secret)
    now = int(time.time())
    registry = "r-" + room
    record = db("GetItem", Key=key(registry, "meta"), ConsistentRead=True).get("Item")
    meta = json.loads(record["payload"]["S"]) if record else None
    if op == "open":
        if meta and meta["owner"] != actor and int(record["expires"]["N"]) > now:
            raise Reject(409)
        auth = os.environ.get("OPEN_KEY_HASH")
        if auth and not secrets.compare_digest(auth, digest(check(req.get("openKey"), HEX))):
            raise Reject(403)
        new = dict(owner=actor, pub=check(req.get("pub"), PUB), proof=check(req.get("proof"), HEX))
        condition = ({"ConditionExpression": "#data = :old", "ExpressionAttributeNames": {"#data":"payload"},
                      "ExpressionAttributeValues": {":old": record["payload"]}}
                     if record else {"ConditionExpression": "attribute_not_exists(boxId)"})
        db("PutItem", Item=document(registry, "meta", now+120, new), **condition)
        return {}
    if not meta or int(record["expires"]["N"]) <= now:
        raise Reject(404)
    epoch = meta["pub"]
    host = secrets.compare_digest(actor, meta["owner"])
    if op == "lookup":
        return {"pub": epoch, "proof": meta["proof"]}
    if req.get("epoch") != epoch:
        raise Reject(409)
    if op in ("renew", "close"):
        if not host:
            raise Reject(403)
        extra = {"ConditionExpression": "#data = :old", "ExpressionAttributeNames": {"#data":"payload"},
                 "ExpressionAttributeValues": {":old": record["payload"]}}
        if op == "renew":
            db("PutItem", Item=document(registry, "meta", now+120, meta), **extra)
        else:
            db("DeleteItem", Key=key(registry, "meta"), **extra)
        return {}
    # Guest mailbox IDs are derived from random, per-connection capabilities.
    # A guest cannot name a different inbox, target another player or act as host.
    uid = "host" if host else actor
    prefix = digest(room + epoch) + "-"
    if op == "send":
        dest = check(req.get("to"), HEX if host else "host")
        pub = check(req.get("pub"), PUB)
        if host and pub != epoch:
            raise Reject(403)
        cipher = check(req.get("box"), r"[A-Za-z0-9+/]{36,64000}={0,2}")
        stamp = f"{time.time_ns():020d}-" + secrets.token_hex(12)
        item = {"sender": uid, "pub": pub, "box": cipher}
        db("PutItem", Item=document(prefix+dest, stamp, now+90, item))
        return {}
    group = prefix + uid
    ack = req.get("ack", [])
    if not isinstance(ack, list) or len(ack)>8:
        raise Reject(400)
    for stamp in ack:
        db("DeleteItem", Key=key(group, check(stamp, MESSAGE)))
    # Keep a hard delivery cutoff even if YDB has not swept expired items yet.
    lower = f"{(now-90)*10**9:020d}-"
    result = db("Query", KeyConditionExpression="boxId = :box AND stamp > :cut",
                ExpressionAttributeValues={":box": {"S": group}, ":cut": {"S": lower}},
                ConsistentRead=True, Limit=8, ScanIndexForward=True)
    return {"rows": [dict(json.loads(r["payload"]["S"]), stamp=r["stamp"]["S"])
                     for r in result.get("Items", []) if int(r["expires"]["N"]) > now]}


def handler(event, context):
    archive = os.environ.get("MODE") == "archive"
    allowed = os.environ.get("SITE_ORIGIN", ORIGIN).split(",")
    sender = next((v for k,v in (event.get("headers") or {}).items() if k.lower() == "origin"), "")
    origin = sender if sender in allowed else ORIGIN if ORIGIN in allowed else allowed[0]
    headers = {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS",
               "Access-Control-Allow-Headers": "Content-Type", "Cache-Control": "no-store",
               "Content-Type": "application/json"}
    def response(code, value):
        return {"statusCode": code, "headers": headers, "body": json.dumps(value)}
    try:
        request_headers = {k.lower(): v for k,v in (event.get("headers") or {}).items()}
        if request_headers.get("origin") != origin:
            raise Reject(403)
        if event.get("httpMethod") == "OPTIONS":
            return response(200, {})
        if event.get("httpMethod") != "POST":
            raise Reject(405)
        data = event.get("body") or ""
        if len(data) > (4000000 if archive else 92000):
            raise Reject(413)
        if event.get("isBase64Encoded"):
            data = base64.b64decode(data, validate=True)
        request = json.loads(data)
        db = ydb(os.environ["DOC_ENDPOINT"], context.token["access_token"])
        if archive:
            from archive import deliver
            if not isinstance(request, dict):
                raise Reject(400)
            return response(200, deliver(db, request))
        return response(200, exchange(db, request))
    except Reject as err:
        return response(err.args[0], {})
    except (ValueError, TypeError):
        return response(400, {})
    except Exception:
        # Never log the request, bearer token or packet contents.
        return response(503, {})
