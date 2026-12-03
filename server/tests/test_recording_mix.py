import subprocess
import tempfile
import unittest
from pathlib import Path

import numpy as np
from fastapi import FastAPI
from fastapi.testclient import TestClient
import json

from app.choreography import render_take, validate_take_settings, router


class RecordingMixTest(unittest.TestCase):
    def test_pause_and_layer_mute_are_included_in_mp4(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            video, a, b, output = (folder / n for n in ('video.mp4', 'a.wav', 'b.wav', 'out.mp4'))
            def ffmpeg(*args):
                subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', *args], check=True, capture_output=True)
            ffmpeg('-f','lavfi','-i','color=black:s=64x64:r=10:d=3','-c:v','libx264','-pix_fmt','yuv420p',str(video))
            for path, freq in [(a,440),(b,880)]:
                ffmpeg('-f','lavfi','-i',f'sine=frequency={freq}:sample_rate=48000:duration=4','-c:a','pcm_s16le',str(path))
            settings = validate_take_settings({'rate':1, 'events':[
                {'at':0,'position':0,'playing':True,'gains':[1,0]},
                {'at':1,'position':1,'playing':False,'gains':[1,0]},
                {'at':2,'position':1,'playing':True,'gains':[0,1]},
            ]}, 2)
            render_take([a,b],video,settings,output)
            decoded = subprocess.run(['ffmpeg','-v','error','-i',str(output),'-map','0:a:0','-ac','1','-ar','48000','-f','f32le','-'],check=True,capture_output=True).stdout
            samples = np.frombuffer(decoded, dtype='<f4')
            def rms(start,end): return np.sqrt(np.mean(samples[int(start*48000):int(end*48000)]**2))
            self.assertGreater(rms(.2,.8),.03)
            self.assertGreater(rms(1.2,1.8),.03)
            def peak(start,end):
                x=samples[int(start*48000):int(end*48000)]
                return np.fft.rfftfreq(len(x), 1/48000)[np.argmax(np.abs(np.fft.rfft(x)))]
            self.assertAlmostEqual(peak(.2,.8),440,delta=5)
            self.assertAlmostEqual(peak(1.2,1.8),880,delta=5)
            self.assertLess(len(samples)/48000,2.1,'paused video/audio time is removed')

    def test_slow_practice_becomes_original_speed(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp); video,a,out=(folder / n for n in ('v.mp4','a.wav','out.mp4'))
            def ffmpeg(*args): subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y',*args],check=True,capture_output=True)
            ffmpeg('-f','lavfi','-i','testsrc=size=64x64:rate=30:duration=4','-c:v','libx264','-pix_fmt','yuv420p',str(video))
            ffmpeg('-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=4','-c:a','pcm_s16le',str(a))
            render_take([a],video,validate_take_settings({'rate':.75,'events':[{'at':0,'position':0,'playing':True,'gains':[1]}]},1),out)
            duration=float(subprocess.run(['ffprobe','-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',str(out)],check=True,capture_output=True,text=True).stdout)
            self.assertAlmostEqual(duration,3.0,delta=.12)
            raw=subprocess.run(['ffmpeg','-v','error','-i',str(out),'-map','0:a','-ac','1','-ar','48000','-f','f32le','-'],check=True,capture_output=True).stdout
            audio=np.frombuffer(raw,dtype='<f4')[:48000]
            peak=np.fft.rfftfreq(len(audio),1/48000)[np.argmax(np.abs(np.fft.rfft(audio)))]
            self.assertAlmostEqual(peak,440,delta=3, msg='audio uses original pitch and speed')

    def test_rejects_bad_timeline(self):
        with self.assertRaises(ValueError): validate_take_settings({'rate':1, 'events':[{'at':0,'position':0,'playing':True,'gains':[float('nan')]}]},1)
        with self.assertRaises(ValueError): validate_take_settings({'rate':1, 'events':[{'at':1,'position':0,'playing':True,'gains':[1]},{'at':0,'position':0,'playing':True,'gains':[1]}]},1)

    def test_upload_route_returns_a_combined_mp4(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp); video=root/'v.mp4'; audio=root/'a.wav'
            def ffmpeg(*args): subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y',*args],check=True,capture_output=True)
            ffmpeg('-f','lavfi','-i','color=black:s=64x64:r=10:d=1','-c:v','libx264','-pix_fmt','yuv420p',str(video))
            ffmpeg('-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=1','-c:a','pcm_s16le',str(audio))
            app=FastAPI(); app.include_router(router)
            settings={'rate':1,'events':[{'at':0,'position':0,'playing':True,'gains':[1]}]}
            with TestClient(app) as client:
                response=client.post('/choreography/render-take',files=[('audios',('a.wav',audio.read_bytes(),'audio/wav')),('video',('v.mp4',video.read_bytes(),'video/mp4'))],data={'settings':json.dumps(settings)})
                self.assertEqual(response.status_code,200,response.text if response.status_code!=200 else '')
                output=root/'response.mp4'; output.write_bytes(response.content)
                probe=subprocess.run(['ffprobe','-v','error','-show_entries','stream=codec_type','-of','csv=p=0',str(output)],check=True,capture_output=True,text=True).stdout
                self.assertIn('audio',probe); self.assertIn('video',probe)

if __name__ == '__main__': unittest.main()
