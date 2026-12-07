import { Text } from '../../components/ui/text';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { startWatchPolling } from '../../audio/watchPolling';
import { Pressable, View } from 'react-native';
import WatchNative from '../../../modules/watch-haptics';
import {
  isWatchTransportCommand,
  isWatchReviewCommand,
  type WatchCaptureState,
  type WatchReviewAction,
  type WatchTransportState,
  type WatchTransportAction,
} from '../../audio/watchTransport';
import type { Mix } from '../../audio/mix';
import {
  isWatchMixerCommand,
  type WatchMixerCommand,
} from '../../audio/watchMixer';
import { C, STEM_LABELS } from '../../theme';
import { ui } from '../../ui/styles';
import { useDevice } from '../../state/DeviceProvider';

export default function WatchMixerCard({
  mix,
  master,
  onCommands,
  suggestion,
  notifySuggestion = false,
  onSuggestion,
  recordAvailable,
  recording,
  onRecord,
  transport,
  onTransport,
  capture,
  onReview,
}: {
  capture: WatchCaptureState;
  onReview: (id: string, action: WatchReviewAction) => void;
  mix: Mix;
  master: number;
  onCommands: (commands: WatchMixerCommand[]) => void;
  suggestion: { id: string; title: string } | null;
  notifySuggestion?: boolean;
  onSuggestion: (id: string, accept: boolean) => void;
  recordAvailable: boolean;
  recording: boolean;
  onRecord: () => void;
  transport: WatchTransportState;
  onTransport: (action: WatchTransportAction, value?: number) => void | Promise<void>;
}) {
  const { connected, status: connectionStatus, reportWatchError } = useDevice();
  const [linkTiming, setLinkTiming] = useState<{ roundTripMs: number; processingMs: number } | null>(null);
  const session = useRef(''),
    currentMix = useRef(mix),
    currentMaster = useRef(master),
    callback = useRef(onCommands),
    currentSuggestion = useRef(suggestion),
    suggestionCallback = useRef(onSuggestion);
  const reviewRef = useRef({ capture, onReview });
  useEffect(() => {
    reviewRef.current = { capture, onReview };
  }, [capture, onReview]);
  const transportRef = useRef({ transport, onTransport });
  useEffect(() => {
    transportRef.current = { transport, onTransport };
  }, [transport, onTransport]);
  const notified = useRef('');
  const currentRecording = useRef({ recordAvailable, recording, onRecord });
  useEffect(() => {
    currentRecording.current = { recordAvailable, recording, onRecord };
  }, [recordAvailable, recording, onRecord]);
  useEffect(() => {
    if (
      connected &&
      notifySuggestion &&
      suggestion &&
      notified.current !== suggestion.id &&
      WatchNative
    ) {
      notified.current = suggestion.id;
      void WatchNative.test().catch(reportWatchError);
    }
  }, [connected, notifySuggestion, suggestion, reportWatchError]);
  useEffect(() => {
    currentMix.current = mix;
    currentMaster.current = master;
    callback.current = onCommands;
    currentSuggestion.current = suggestion;
    suggestionCallback.current = onSuggestion;
  }, [mix, master, onCommands, suggestion, onSuggestion]);
  useEffect(() => {
    if (!connected || !WatchNative) return;
    session.current = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let cancelled = false;
    const poll = async () => {
      if (cancelled) return false;
      const sentAt = performance.now();
      try {
        const layers = Object.entries(currentMix.current).map(
          ([stem, layer]) => ({
            stem,
            label: STEM_LABELS[stem] ?? stem,
            percent: Math.round(layer.volume * 100),
            muted: layer.muted,
            solo: layer.solo,
          }),
        );
        const result = JSON.parse(
          await WatchNative!.mixer(
            JSON.stringify({
              session: session.current,
              controlsVersion: WatchNative!.commandWakeSupported ? 6 : 5,
              capture: reviewRef.current.capture,
              transport: transportRef.current.transport,
              masterPercent: Math.round(currentMaster.current * 100),
              layers,
              suggestion: currentSuggestion.current,
              recordAvailable: currentRecording.current.recordAvailable,
              recording: currentRecording.current.recording,
            }),
          ),
        );
        const receivedAt = performance.now();
        if (!cancelled && Array.isArray(result.commands)) {
          const commands = result.commands.filter((command: unknown) =>
            isWatchMixerCommand(command, session.current),
          );
          if (commands.length) callback.current(commands);
          for (const command of result.commands)
            if (
              command &&
              command.session === session.current &&
              typeof command.suggestionId === 'string' &&
              (command.choice === 'accept' || command.choice === 'dismiss')
            )
              suggestionCallback.current(
                command.suggestionId,
                command.choice === 'accept',
              );
          for (const command of result.commands) {
            if (
              isWatchReviewCommand(
                command,
                session.current,
                reviewRef.current.capture.review?.id,
              )
            )
              reviewRef.current.onReview(command.takeId, command.reviewAction);
            if (cancelled) break;
            if (isWatchTransportCommand(command, session.current))
              await transportRef.current.onTransport(command.transportAction, command.value);
          }
          for (const command of result.commands)
            if (
              command &&
              command.session === session.current &&
              command.action === 'record' &&
              currentRecording.current.recordAvailable
            )
              currentRecording.current.onRecord();
          if (!cancelled && result.commands.length) {
            setLinkTiming({ roundTripMs: Math.round(receivedAt - sentAt), processingMs: Math.round(performance.now() - receivedAt) });
            return true;
          }
        }
      } catch (error) {
        if (!cancelled) reportWatchError(error);
      }
      return false;
    };
    const polling = startWatchPolling(poll);
    const subscription = WatchNative.commandWakeSupported ? WatchNative.addListener?.('onCommandsReady', event => {
      if (event.session === session.current) polling.wake();
    }) : undefined;
    return () => {
      cancelled = true;
      subscription?.remove();
      polling.stop();
    };
  }, [connected, reportWatchError]);
  return (
    <View
      style={{
        backgroundColor: C.card,
        borderRadius: 18,
        padding: 18,
        marginTop: 18,
        gap: 8,
      }}
    >
      <Text style={ui.h3}>Control layers from watch</Text>
      {connected && linkTiming && <Text style={ui.small}>Last command · round trip {linkTiming.roundTripMs} ms · phone processing {linkTiming.processingMs} ms</Text>}
      <Text style={ui.body}>
        {WatchNative
          ? connected
            ? 'Adjust layer volume, mute, solo and master volume on your watch.'
            : `${connectionStatus} Open Settings to reconnect.`
          : 'Available in an Android development build.'}
      </Text>
      {!!WatchNative && !connected && (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/settings')}
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <Text style={ui.link}>Open device settings</Text>
        </Pressable>
      )}
      <Text style={ui.small}>
        Keep both apps open while using watch controls.
      </Text>
    </View>
  );
}
