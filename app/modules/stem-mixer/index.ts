import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export type MixerSnapshot = { position: number; playing: boolean; ended: boolean; error: string | null; underruns: number };
export interface StemMixerNative {
  open(files: Record<string, string>): Promise<{ id: string; duration: number }>;
  play(id: string, from: number | null): void;
  pause(id: string): void;
  seek(id: string, position: number): void;
  rate(id: string, rate: number): void;
  loop(id: string, start: number | null, end: number | null): void;
  gain(id: string, stem: string, gain: number): void;
  master(id: string, gain: number): void;
  snapshot(id: string): MixerSnapshot;
  close(id: string): void;
}
export const sharedMixerRequired = Platform.OS === 'android';
export default sharedMixerRequired ? requireOptionalNativeModule<StemMixerNative>('StemMixer') : null;
