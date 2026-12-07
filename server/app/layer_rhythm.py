"""Per-stem acoustic accents, in original-song seconds (not mixer/listening time)."""
import librosa
import numpy as np

VERSION = 1


def layer_onsets(signal, sr):
    signal = np.asarray(signal, dtype=np.float32)
    if signal.ndim > 1:
        signal = signal.mean(axis=0)
    if signal.size < 2048 or not np.isfinite(signal).all() or np.max(np.abs(signal)) < 1e-5:
        return []
    hop = 256
    strength = librosa.onset.onset_strength(y=signal, sr=sr, hop_length=hop)
    peaks = librosa.onset.onset_detect(onset_envelope=strength, sr=sr, hop_length=hop, units='frames')
    if not len(peaks):
        return []
    scale = max(float(np.percentile(strength[peaks], 95)), 1e-6)
    rms = librosa.feature.rms(y=signal, hop_length=hop)[0]
    # Exclude separation residue in very quiet passages; keep stronger/lower accents alike.
    floor = max(1e-5, float(np.max(rms)) * .015)
    return [{'t': round(float(p * hop / sr), 4), 'strength': round(min(1., float(strength[p]) / scale), 4)}
            for p in peaks if strength[p] / scale >= .12 and rms[min(p, len(rms) - 1)] >= floor]


def analyze_layer_rhythm(stems, sr):
    return {'version': VERSION, 'method': 'spectral_flux_onsets',
            'stems': {name: layer_onsets(audio, sr) for name, audio in stems.items()}}
