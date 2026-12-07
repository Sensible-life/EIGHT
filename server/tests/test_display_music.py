import unittest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.projection import router
from app.display.music import music_digest, parse_music

ROOM = '0123456789abcdef'
A = {'type': 'music', 'rev': 1, 'song': 'job_42', 'title': 'Midnight Run', 'playing': True, 'position': 84,
     'duration': 220, 'master': 80, 'layers': [
         {'stem': 'vocals', 'volume': 100, 'muted': False, 'solo': False},
         {'stem': 'drums', 'volume': 120, 'muted': False, 'solo': True},
         {'stem': 'bass', 'volume': 90, 'muted': True, 'solo': False}]}
B = {**A, 'title': '한밤의 달리기', 'layers': [{'stem': 'vocals', 'volume': 100, 'muted': False, 'solo': False}]}


def layer(**patch):
    return {**A, 'layers': [{**A['layers'][0], **patch}]}


def app():
    a = FastAPI()
    a.include_router(router)
    return a


class MusicDigestTest(unittest.TestCase):
    def test_digest_vectors(self):
        self.assertEqual(music_digest(A), '66b8f484')
        self.assertEqual(music_digest(B), '993c66fe')
        self.assertEqual(music_digest(None), 'd5a502e9')
        self.assertEqual(music_digest({'song': None}), 'd5a502e9')


class ParseMusicTest(unittest.TestCase):
    def test_parse_music(self):
        value, reason = parse_music({**A, 'x': 1})
        self.assertIsNone(reason)
        self.assertNotIn('x', value)
        self.assertEqual(value, A)
        many = {**A, 'layers': [{'stem': f's{i}', 'volume': 100, 'muted': False, 'solo': False} for i in range(17)]}
        for bad, why in (
            (layer(volume=151), 'layers'),
            (layer(muted=1), 'layers'),
            ({**A, 'layers': [A['layers'][0], A['layers'][0]]}, 'layers'),
            (many, 'layers'),
            (layer(stem='a\x00'), 'layers'),
            ({**A, 'master': 101}, 'master'),
            ({**A, 'title': 'x' * 101}, 'title'),
            ({**A, 'song': '../x'}, 'song'),
            ({**A, 'rev': True}, 'rev'),
            ({**A, 'position': float('nan')}, 'position'),
        ):
            self.assertEqual(parse_music(bad), (None, why))
        self.assertIsNone(parse_music(layer(stem='보컬'))[1])

    def test_imported_layer_names_pass(self):
        # Imported layers are named after their files: long names, odd spaces and emoji must not sink the whole panel.
        for stem in ('x' * 255, 'lead\u00a0vocal', '보컬\u3000코러스', '\u200elead', '👩\u200d🎤 singer'):
            self.assertIsNone(parse_music(layer(stem=stem))[1], repr(stem))
        for stem in ('x' * 256, '', 'a\x1f', 'a\nb', 'a\x7f'):
            self.assertEqual(parse_music(layer(stem=stem)), (None, 'layers'), repr(stem))

    def test_song_null_keeps_only_rev(self):
        self.assertEqual(parse_music({'type': 'music', 'rev': 3, 'song': None, 'title': 'x'}),
                         ({'type': 'music', 'rev': 3, 'song': None}, None))


class MusicRelayTest(unittest.TestCase):
    def test_forward_and_late_viewer(self):
        with TestClient(app()) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/view') as first:
                    phone.send_json(A)
                    self.assertEqual(first.receive_json(), A)
                    with client.websocket_connect(f'/projection/ws/{ROOM}/view') as late:
                        self.assertEqual(late.receive_json(), A)

    def test_check_ok_behind_rejected(self):
        with TestClient(app()) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                    phone.send_json(A)
                    viewer.receive_json()
                    phone.send_json({'type': 'music_check', 'rev': 1, 'song': 'job_42', 'digest': '66b8f484'})
                    self.assertEqual(viewer.receive_json(), {'type': 'music_check', 'rev': 1, 'song': 'job_42',
                                                             'digest': '66b8f484', 'server': 'ok'})
                    phone.send_json({'type': 'music_check', 'rev': 2, 'song': 'job_42', 'digest': '66b8f484'})
                    self.assertEqual(phone.receive_json(), {'type': 'music_resend'})
                    self.assertEqual(viewer.receive_json()['server'], 'behind')
                    phone.send_json({**layer(volume=151), 'rev': 3})
                    phone.send_json({'type': 'music_check', 'rev': 3, 'song': 'job_42', 'digest': '00000000'})
                    self.assertEqual(viewer.receive_json()['server'], 'rejected: layers')

    def test_rejected_other_song_clears_panel(self):
        # A song the server cannot take must not leave the previous song's layers up as if they were playing.
        with TestClient(app()) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                    phone.send_json(A)
                    viewer.receive_json()
                    phone.send_json({**layer(volume=151), 'rev': 2, 'song': 'job_43'})
                    self.assertEqual(viewer.receive_json(), {'type': 'music', 'rev': 0, 'song': None})
                    phone.send_json({'type': 'music_check', 'rev': 2, 'song': 'job_43', 'digest': '00000000'})
                    self.assertEqual(viewer.receive_json()['server'], 'rejected: layers')
                    with client.websocket_connect(f'/projection/ws/{ROOM}/view') as late:
                        late.send_json({'type': 'music_resend'})
                        phone.send_json(B)
                        self.assertEqual(late.receive_json(), B)

    def test_view_resend(self):
        with TestClient(app()) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                    phone.send_json(A)
                    viewer.receive_json()
                    viewer.send_json({'type': 'music_resend'})
                    self.assertEqual(viewer.receive_json(), A)

    def test_publisher_leaves_clears_music(self):
        with TestClient(app()) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                    phone.send_json(A)
                    viewer.receive_json()
                    # Close from inside: leaving the block also cancels the server's handler, which could cut its
                    # cleanup short in the test client (uvicorn lets it finish).
                    phone.close()
                    self.assertEqual(viewer.receive_json(), {'type': 'music', 'rev': 0, 'song': None})
                    self.assertEqual(viewer.receive_json(), {'active': False, 'cells': []})

    def test_publisher_replaced_clears_music(self):
        with TestClient(app()) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as old:
                    old.send_json(A)
                    viewer.receive_json()
                    with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as new:
                        self.assertEqual(viewer.receive_json(), {'type': 'music', 'rev': 0, 'song': None})
                        new.send_json(B)
                        self.assertEqual(viewer.receive_json(), B)

    def test_viewer_cannot_publish_music(self):
        with TestClient(app()) as client:
            with client.websocket_connect(f'/projection/ws/{ROOM}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{ROOM}/view') as other:
                    with client.websocket_connect(f'/projection/ws/{ROOM}/view') as viewer:
                        viewer.send_json(A)
                        phone.send_json(B)
                        self.assertEqual(other.receive_json(), B, 'the viewer\'s music never reached the room')


if __name__ == '__main__':
    unittest.main()
