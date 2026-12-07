import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch
import numpy as np
from fastapi import HTTPException
from app.layer_rhythm import layer_onsets
from app.jobs import layer_rhythm
from app.display.layer_alignment import parse_alignment, handle_layer_alignment


class RhythmTests(unittest.TestCase):
    def test_silence_and_impulses(self):
        sr = 22050
        self.assertEqual(layer_onsets(np.zeros(sr), sr), [])
        self.assertEqual(layer_onsets(np.array([float('nan')] * 3000), sr), [])
        signal = np.zeros(sr * 4, dtype=np.float32)
        for t in (.5, 1.4, 2.7):
            n = int(t * sr)
            signal[n:n + 600] = np.random.default_rng(17).normal(size=600) * np.exp(-np.arange(600) / 150)
        events = layer_onsets(signal, sr)
        for t in (.5, 1.4, 2.7):
            self.assertTrue(any(abs(e['t'] - t) < .12 for e in events), (t, events))
        self.assertTrue(all(0 < e['strength'] <= 1 for e in events))

    def test_enrichment_cache_preserves_analysis(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp) / 'job1'
            directory.mkdir()
            original = json.dumps({'tempo':120, 'mood':{'label':'calm'}})
            (directory / 'analysis.json').write_text(original)
            (directory / 'bass.mp3').touch()
            with patch.object(layer_rhythm, 'DATA_DIR', Path(tmp)), patch.dict(layer_rhythm.JOBS, {'job1': {'status':'done','stems':['bass']}}), patch.object(layer_rhythm, 'load_audio', return_value=np.zeros(22050)) as load:
                first = layer_rhythm.enrich_layer_rhythm('job1')
                second = layer_rhythm.enrich_layer_rhythm('job1')
                self.assertEqual(first, second)
                self.assertEqual(load.call_count, 1)
                self.assertEqual((directory / 'analysis.json').read_text(), original)
                self.assertFalse((directory / 'layer-rhythm.tmp').exists())

    def test_missing_layer_does_not_write_success_cache(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / 'job1').mkdir()
            with patch.object(layer_rhythm, 'DATA_DIR', Path(tmp)), patch.dict(layer_rhythm.JOBS, {'job1': {'status':'done','stems':['bass']}}):
                with self.assertRaises(HTTPException): layer_rhythm.enrich_layer_rhythm('job1')
                self.assertFalse((Path(tmp) / 'job1' / 'layer-rhythm.json').exists())
        with self.assertRaises(HTTPException): layer_rhythm.enrich_layer_rhythm('../invalid')


def packet():
    return {'version':1, 'projectId':'p1', 'revision':'r1', 'status':'ready', 'windows':[
        {'part':'arm_l', 'start':10, 'end':12, 'sourceStart':0, 'sourceEnd':2,
         'confirmed':True, 'status':'candidate', 'reason':'Distinct rhythm', 'margin':.2,
         'scores':[{'stem':'bass', 'score':.8, 'shiftedScore':.3, 'offset':.04, 'pairs':[{'motion':10.1,'audio':10.06}]}]}]}


class RelayTests(unittest.TestCase):
    def test_explicit_fields_and_invalid_inputs(self):
        value = packet(); value['private'] = 'do not forward'
        value['windows'][0]['landmarks'] = [1,2,3]
        parsed = parse_alignment(value)
        self.assertNotIn('private', parsed)
        self.assertNotIn('landmarks', parsed['windows'][0])
        for field, invalid in [('margin', float('nan')), ('end', 5), ('part','face'), ('confirmed',1), ('reason','x'*201)]:
            bad=packet(); bad['windows'][0][field]=invalid
            self.assertIsNone(parse_alignment(bad))
        bad=packet(); bad['windows']*=9
        self.assertIsNone(parse_alignment(bad))
        # Maximum actual evidence packet still fits the publisher's 16 KiB bound.
        full=packet(); full['windows']*=8
        for row in full['windows']:
            row['reason']='x'*200
            row['scores']=[{'stem':'x'*64,'score':.9999,'shiftedScore':.8888,'offset':.04,
                           'pairs':[{'motion':86400.1234,'audio':86400.1234}]*8} for _ in range(3)]
        self.assertLess(len(json.dumps({'type':'layer_alignment','value':full},separators=(',',':'))),16384)

    def test_full_summary_round_trip_and_validation(self):
        value = packet()
        value['reason'] = 'Full current timeline'
        value['summary'] = {'observed':80, 'matched':40, 'ambiguous':40, 'coverage':.5,
                            'windowCount':40, 'confirmedWindows':20, 'clippedWindows':1,
                            'layers':[{'stem':'bass','seconds':40,'share':1}]}
        self.assertEqual(parse_alignment(value), value)
        value['summary']['matched'] = 90
        self.assertIsNone(parse_alignment(value))
        value['summary']['matched'] = 40
        value['summary']['coverage'] = float('nan')
        self.assertIsNone(parse_alignment(value))

    def test_websocket_summary_replays_after_browser_refresh(self):
        from fastapi.testclient import TestClient
        from app.main import app
        room = 'aabbccdd11223344'
        value = packet()
        value['reason'] = 'Full timeline ready'
        value['summary'] = {'observed':80, 'matched':40, 'ambiguous':40, 'coverage':.5,
                            'windowCount':40, 'confirmedWindows':20, 'clippedWindows':1,
                            'layers':[{'stem':'bass','seconds':40,'share':1}]}
        with TestClient(app) as client:
            with client.websocket_connect(f'/projection/ws/{room}/publish') as phone:
                with client.websocket_connect(f'/projection/ws/{room}/view') as viewer:
                    phone.send_json({'type':'layer_alignment','value':value})
                    self.assertEqual(viewer.receive_json()['value'], value)
                with client.websocket_connect(f'/projection/ws/{room}/view') as refreshed:
                    self.assertEqual(refreshed.receive_json()['value'], value)
                    pending = {**value, 'status':'pending', 'reason':'Recomputing', 'windows':[]}
                    phone.send_json({'type':'layer_alignment','value':pending})
                    self.assertEqual(refreshed.receive_json()['value']['status'], 'pending')

    def test_mix_and_dynamics_evidence_is_preserved(self):
        value = packet()
        row = value['windows'][0]
        row.update(basis='mix_only', mixKnownFraction=1)
        score = row['scores'][0]
        score.update(rhythmScore=.6, dynamicsScore=.9, dynamicsControl=.4,
                     dynamicsChannel='speed_energy', enabledFraction=1, audibleFraction=.75,
                     gain=.8, priority=.08, eligible=True, basis='dynamics', offset=.1)
        value['summary'] = {'observed':80, 'matched':40, 'ambiguous':40, 'coverage':.5,
                            'windowCount':40, 'confirmedWindows':10, 'clippedWindows':1,
                            'signalMatched':20, 'mixInferred':20, 'inferredWindows':10,
                            'layers':[{'stem':'bass','seconds':40,'share':1,'signalSeconds':20,'mixSeconds':20}]}
        self.assertEqual(parse_alignment(value),value)
        score['dynamicsScore'] = float('nan')
        self.assertIsNone(parse_alignment(value))

    def test_larger_layer_packet_reaches_viewer(self):
        from fastapi.testclient import TestClient
        from app.main import app
        value = packet()
        value['reason'] = 'x' * 400
        value['projectId'] = 'x' * 160
        value['revision'] = 'r' * 160
        row = value['windows'][0]
        row['reason'] = 'x' * 200
        row.update(basis='dynamics', mixKnownFraction=1)
        score = row['scores'][0]
        score.update(stem='x'*64, rhythmScore=.8, dynamicsScore=.9, dynamicsControl=.4,
                     dynamicsChannel='speed_energy', enabledFraction=1, audibleFraction=.75,
                     gain=.8, priority=.08, eligible=True, basis='dynamics', offset=.1,
                     pairs=[{'motion':1234.1234,'audio':1234.1234}] * 8)
        row['scores'] = [score] * 3
        value['windows'] = [row] * 6
        value['summary'] = {'observed':80, 'matched':40, 'ambiguous':40, 'coverage':.5,
                            'windowCount':40, 'confirmedWindows':20, 'clippedWindows':1,
                            'signalMatched':20, 'mixInferred':20, 'inferredWindows':10,
                            'layers':[{'stem':'x'*64,'seconds':1.25,'share':.03125,'signalSeconds':.625,'mixSeconds':.625}] * 32}
        message = {'type':'layer_alignment','value':value}
        size = len(json.dumps(message,separators=(',',':')))
        self.assertGreater(size,16384)
        self.assertLess(size,32768)
        with TestClient(app) as client:
            with client.websocket_connect('/projection/ws/aabbccdd11223355/publish') as phone:
                with client.websocket_connect('/projection/ws/aabbccdd11223355/view') as viewer:
                    phone.send_json(message)
                    self.assertEqual(viewer.receive_json()['value'],value)

    def test_only_publisher_and_pending_clear(self):
        async def run():
            viewer=AsyncMock(); state={'viewers':{viewer}}
            value=packet()
            await handle_layer_alignment(state,'view',{'type':'layer_alignment','value':value})
            viewer.send_text.assert_not_called()
            await handle_layer_alignment(state,'publish',{'type':'layer_alignment','value':value})
            self.assertEqual(json.loads(state['layer_alignment'])['value'],value)
            pending={**value,'status':'pending','windows':[]}
            await handle_layer_alignment(state,'publish',{'type':'layer_alignment','value':pending})
            self.assertEqual(json.loads(state['layer_alignment'])['value']['windows'],[])
            self.assertEqual(viewer.send_text.call_count,2)
        asyncio.run(run())
