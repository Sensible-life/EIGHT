"""Bounded, beat-aligned comparison diagnostics. Scores are not probabilities."""
import math

METHOD = 'beat_aligned_kinematics_v4'

def valid_counts(value):
    def number(x, low, high):
        return type(x) in (int, float) and math.isfinite(x) and low <= x <= high
    if not isinstance(value, list) or len(value) != 4: return False
    for q, item in enumerate(value):
        if not isinstance(item, dict) or set(item) != {'count','sample','phase','pose','framePose','motion','score','currentMusic','previousMusic'}: return False
        if item['count'] != q+1 or type(item['sample']) is not int or not q*6 <= item['sample'] < (q+1)*6: return False
        if not number(item['phase'],0,4) or abs(item['phase']-item['sample']/23*4) > .001: return False
        if not all(number(item[k],0,1) for k in ('pose','framePose','motion','score')): return False
        if not all(number(item[k],0,86400) for k in ('currentMusic','previousMusic')): return False
    return True
