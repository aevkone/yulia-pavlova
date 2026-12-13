"""Small DocAPI stand-in for tests. Never connects to a real chat."""
import json
import os
import unittest
from unittest.mock import patch
import archive
import index


class Table:
    def __init__(self):
        self.items = {}

    def __call__(self, action, **args):
        if action == 'Query':
            vals = args['ExpressionAttributeValues']
            rows = [v for (k, s), v in sorted(self.items.items())
                    if k == vals[':box']['S'] and s > vals[':cut']['S']]
            return {'Items': rows[:args['Limit']]}
        item = args.get('Item') or args['Key']
        key = (item['boxId']['S'], item['stamp']['S'])
        old = self.items.get(key)
        if action == 'GetItem':
            return {'Item': old}
        if 'ConditionExpression' in args:
            expected = args.get('ExpressionAttributeValues', {}).get(':old')
            if (old or {}).get('payload') != expected:
                raise index.Reject(409)
        if action == 'PutItem':
            self.items[key] = item
        elif action == 'DeleteItem':
            self.items.pop(key, None)
        else:
            raise AssertionError(action)
        return {}


ENV = {'ARCHIVE_ID': '-100123456789', 'ARCHIVE_TITLE': 'Test only',
       'ARCHIVE_KEY_HASH': index.digest('f'*64), 'DOC_ENDPOINT': 'fake'}


def fake_telegram(sent):
    def call(method, fields, attachment=None):
        assert fields['chat_id'] == ENV['ARCHIVE_ID']
        group = {'id': int(ENV['ARCHIVE_ID']), 'title': ENV['ARCHIVE_TITLE'], 'type':'supergroup'}
        if method == 'getChat':
            return group
        if method == 'getChatMemberCount':
            return 3
        assert method == 'sendDocument' and fields['protect_content'] == 'true'
        sent.append(attachment)
        return {'chat': group, 'message_id': 1}
    return call


class Tests(unittest.TestCase):
    def test_isolation(self):
        db = Table()
        host = dict(room='1'*64, secret='2'*64, epoch='04'+'0'*128)
        guest = dict(host, secret='3'*64)
        index.exchange(db, dict(host, op='open', pub=host['epoch'], proof='0'*64))
        with self.assertRaises(index.Reject):
            index.exchange(db, dict(guest, op='close'))
        with self.assertRaises(index.Reject):
            index.exchange(db, dict(guest, op='send', to='4'*64, pub='04'+'5'*128, box='A'*100))
        index.exchange(db, dict(guest, op='send', to='host', pub='04'+'5'*128, box='A'*100))
        self.assertFalse(index.exchange(db, dict(guest, op='poll'))['rows'])
        item, = index.exchange(db, dict(host, op='poll'))['rows']
        self.assertFalse(index.exchange(db, dict(host, op='poll', ack=[item['stamp']]))['rows'])

    @patch.dict(os.environ, ENV)
    def test_archive(self):
        sent, db = [], Table()
        req = dict(key='f'*64, id='2'*64, consent='archive-v1', report='Разбор для Юлии · Тест\n'+'Ю'*5000)
        with patch.object(archive, 'telegram', fake_telegram(sent)):
            for bad in [dict(req,key='a'*64), dict(req,consent='')]:
                with self.assertRaises(index.Reject):
                    archive.deliver(db,bad)
            for _ in range(2):
                self.assertTrue(archive.deliver(db,req)['sent'])
            self.assertEqual(sent,[req['report']])
            self.assertNotIn('Тест', str(db.items))
        with patch.object(archive, 'telegram', return_value={'id':0}):
            with self.assertRaises(index.Reject):
                archive.deliver(db,dict(req,id='3'*64))


if __name__ == '__main__':
    unittest.main()
