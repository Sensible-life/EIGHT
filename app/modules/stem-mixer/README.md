# Shared stem playback (Android)

The Android player reads every layer at one source-frame cursor, mixes stereo PCM,
then sends the mixed stream to **one AudioTrack**. PlaybackParams changes the speed
of that one stream with pitch fixed at 1. Layer clocks and time-stretch processors
cannot drift independently because they no longer exist.

- `PcmCache.kt`: MediaExtractor/MediaCodec decode one layer at a time into persistent
  internal `files/stem-pcm` storage. Cache keys include source path, size, modified
  time and format version. Incomplete writes are never reused. PCM occupies more
  disk than MP3; initial preparation checks available space and subsequent opens
  reuse the cache. Clearing app data removes the cache.
- `PcmStem.kt`: reads small windows; maps the shared 48 kHz output frame to each
  file's actual sample rate using absolute positions, without cumulative rounding.
- `SharedPcmMixer.kt`: one seek/loop cursor, individual gains, 20 ms volume ramps.
  A loop edge produces a short block followed immediately by the A position.
- `AudioTrackPlayer.kt`: bounded, nonblocking output queue on a native audio-priority
  thread. Partially written blocks are retained. UI work and JS timer delays do not
  drive audio scheduling. Position comes from consumed output frames, not wall time.
- `AndroidMixerOutput.kt`: single Android output; changing speed does not flush it.
- `StemMixerModule.kt` / `index.ts`: Expo bridge used by `src/audio/StemPlayer.ts`.

Seek discards the **one** pending output queue and fills it at the new shared
position. It has no fixed 300 ms wait. Rate changes preserve the queue. Editing a
loop rebuilds that queue once; crossing loop edges never pauses or restarts it.
If output stalls, all layers stall together. There is no periodic audible resync.
An output failure stops the group and is surfaced to the player screen.

Android requires local layer files and a **new development APK** containing this
module. An old APK shows an explicit rebuild message instead of silently using the
independent streaming engine. The app version is advanced to 0.1.1 for the existing
`appVersion` EAS runtime policy; rebuild before publishing an update for this runtime.
iOS/web retain the existing engine; this module does not claim to fix their native
output. The old file fallback no longer performs periodic re-seeks.

The mixer preserves alignment present in source files. It cannot infer/correct a
constant offset already introduced by a separator, different edits of a song, or
capture latency. It validates layer durations within 150 ms and uses the shortest
duration. This is a playback synchronization fix, not content-based stem alignment.

## Validation

From `app/`: `npm run test:audio`, `npm run typecheck`, `npm run lint`.
From `app/android/` with JDK 17+ and the Android SDK configured:
`./gradlew :stem-mixer:testDebugUnitTest`.

Native tests cover 10-layer phase cancellation after repeated seeks, rate-independent
transport, different source sample rates, partial writes/backpressure, repeated A–B
boundaries, pause/seek/rate/mute, output errors, end-of-file and incomplete caches.
The JS test exercises native bridge routing, disposal, UI clock and error handling.
These tests do not replace listening on the device: check 0.5/0.75/1/1.25/1.5×,
repeated seeks, A–B loops, mute/solo, webcam activity and headphone/Bluetooth routing.
