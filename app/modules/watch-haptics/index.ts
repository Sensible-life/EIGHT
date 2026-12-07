import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
export interface WatchHapticsNative {
  readonly commandWakeSupported?: boolean;
  addListener?(event: 'onCommandsReady', listener: (event: { session: string }) => void): { remove(): void };
  now(): number;
  connect(): Promise<{ name: string; roundTripMs: number }>;
  prepare(pattern: string): Promise<void>;
  sync(state: string): Promise<void>;
  stop(): Promise<void>;
  test(): Promise<void>;
  mixer(state: string): Promise<string>;
}
export default Platform.OS === 'android' ? requireOptionalNativeModule<WatchHapticsNative>('WatchHaptics') : null;
