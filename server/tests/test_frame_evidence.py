import asyncio
import tempfile
import subprocess
import unittest
from pathlib import Path
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.display.evidence import router, extract_frames
from app.display.state import rooms

ROOM='1234567890abcdef'
class Publisher:
    async def send_text(self, text): self.text=text

class EvidenceTests(unittest.TestCase):
    def setUp(self):
        app=FastAPI(); app.include_router(router);self.client=TestClient(app)
        counts=[{'count':i+1,'sample':i*6,'phase':i*6/23*4,'pose':1,'framePose':1,'motion':1,'score':1,'currentMusic':4+i,'previousMusic':20+i} for i in range(4)]
        group={'musicStart':4,'musicEnd':8,'matches':[{'motifId':'old','musicStart':20,'musicEnd':24,'part':'arm_r','currentPart':'arm_l','counts':counts}]}
        rooms[ROOM]={'publisher':Publisher(),'timeline_repetition':{'revision':'abcd','status':'ready','current':{'motifId':'new'},'groups':[group]}}
    def tearDown(self): rooms.pop(ROOM,None)
    def test_revision_and_snapshot(self):
        url=f'/projection/evidence/{ROOM}'
        self.assertEqual(self.client.post(url,json={'revision':'stale','group':0,'match':0}).status_code,409)
        response=self.client.post(url,json={'revision':'abcd','group':0,'match':0});self.assertEqual(response.status_code,200)
        token=response.json()['token']; data=self.client.get(f'{url}/{token}').json()
        self.assertEqual(data['sources'][1]['motifId'],'old')
        self.assertEqual(data['sources'][1]['part'],'arm_r')
        self.assertEqual(data['sources'][0]['samples'],[0,6,12,18])
        self.assertEqual(data['sources'][1]['musicTimes'],[20,21,22,23])
        rooms[ROOM]['timeline_repetition']={'revision':'changed'}
        self.assertEqual(self.client.get(f'{url}/{token}').json()['revision'],'abcd')
        self.assertEqual(self.client.get(f'{url}/unknown').status_code,404)
        self.client.post(f'{url}/{token}/error');self.assertEqual(self.client.get(f'{url}/{token}').json()['status'],'error')
    def test_real_frames_and_aspect(self):
        import base64
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'test.mp4'
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=red:s=320x240:d=1','-y',str(path)],check=True)
            frames=extract_frames(path,[0,.5,.9]);self.assertEqual(len(frames),3)
            url=f'/projection/evidence/{ROOM}'
            token=self.client.post(url,json={'revision':'abcd','group':0,'match':0}).json()['token']
            for side in (0,1):
                response=self.client.post(f'{url}/{token}/{side}',data={'times':'[0,0.25,0.5,0.9]'},files={'video':('take.mp4',path.read_bytes(),'video/mp4')})
                self.assertEqual(response.status_code,200,response.text)
            ready=self.client.get(f'{url}/{token}').json()
            self.assertEqual(ready['status'],'ready');self.assertEqual(len(ready['frames']['1']),4)
            for f in frames:self.assertTrue(base64.b64decode(f['image'].split(',')[1]).startswith(b'\xff\xd8'))
            with self.assertRaises((ValueError, subprocess.CalledProcessError)):extract_frames(path,[10])
if __name__=='__main__':unittest.main()
