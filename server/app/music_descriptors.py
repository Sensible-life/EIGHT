"""Observable timbral and tonal summaries, plus explicitly tentative listening cues."""
from __future__ import annotations

import numpy as np
import librosa


def describe_music(mix, stems, sr, sections):
    """Summaries for the full song and each section; no emotional ground truth is implied."""
    regions = [(0.0, len(mix) / sr)] + [(float(s['start']), float(s['end'])) for s in sections]

    def calculate(signal):
        y = np.asarray(signal, dtype=np.float32)
        hop = 512
        spectrum = np.abs(librosa.stft(y, n_fft=2048, hop_length=hop))
        power = spectrum ** 2
        rms = librosa.feature.rms(S=spectrum, frame_length=2048)[0]
        centroid = librosa.feature.spectral_centroid(S=spectrum, sr=sr)[0]
        flatness = librosa.feature.spectral_flatness(S=power)[0]
        mfcc = librosa.feature.mfcc(S=librosa.power_to_db(librosa.feature.melspectrogram(S=power, sr=sr), ref=1.0), sr=sr, n_mfcc=13)
        chroma = librosa.feature.chroma_stft(S=power, sr=sr, n_fft=2048)
        times = librosa.frames_to_time(np.arange(len(rms)), sr=sr, hop_length=hop)
        chroma_norm = chroma / (chroma.sum(axis=0, keepdims=True) + 1e-12)
        flux = np.concatenate(([0.0], np.linalg.norm(np.diff(chroma_norm, axis=1), axis=0)))
        out = []
        for start, end in regions:
            mask = (times >= start) & (times < end) & (rms >= 0.001)
            if not np.any(mask):
                out.append(None)
                continue
            c = chroma_norm[:, mask].mean(axis=1)
            out.append({
                'activeFrameRatio': round(float(np.count_nonzero(mask) / max(1, np.count_nonzero((times >= start) & (times < end)))), 4),
                'rms': round(float(np.mean(rms[mask])), 5),
                'spectralCentroidHz': round(float(np.mean(centroid[mask])), 1),
                'spectralFlatness': round(float(np.mean(flatness[mask])), 4),
                'mfccMean': np.round(np.mean(mfcc[:, mask], axis=1), 3).astype(float).tolist(),
                'chromaMean': np.round(c, 4).astype(float).tolist(),
                'chromaChange': round(float(np.mean(flux[mask])), 4),
            })
        return out

    mix_regions = calculate(mix)
    stem_regions = {name: calculate(y) for name, y in stems.items()}
    def cues(features):
        if features is None:
            return None
        # These tags describe acoustic proxies, not listeners' emotions or a trained model.
        energy = 'stronger' if features['rms'] >= .1 else 'softer'
        brightness = 'brighter' if features['spectralCentroidHz'] >= 2500 else 'darker'
        texture = 'noisier' if features['spectralFlatness'] >= .2 else 'more_tonal'
        return {'energy': energy, 'brightness': brightness, 'texture': texture,
                'moodCandidates': [f'{energy}_energy', brightness],
                'tensionProxy': {'harmonicChange': features['chromaChange'], 'meaning': 'pitch_class_change_not_validated_emotional_tension'},
                'emotion': None,
                'interpretation': 'rule_based_acoustic_cues_not_emotion_detection'}
    def region(i):
        return {'mix': mix_regions[i], 'stems': {k: v[i] for k,v in stem_regions.items()}, 'cues': cues(mix_regions[i])}
    return {'version': 1, 'chromaOrder': ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'],
            'unitNotes': {'rms':'linear amplitude', 'spectralCentroidHz':'Hz', 'spectralFlatness':'0..1',
                          'chromaMean':'relative pitch-class energy', 'chromaChange':'frame-to-frame pitch-class change; not measured tension',
                          'mfccMean':'13 MFCC coefficients; dB mel spectrum'},
            'overall': region(0),
            'sections': [{'start':s['start'],'end':s['end'],'label':s['label'],**region(i+1)} for i,s in enumerate(sections)]}
