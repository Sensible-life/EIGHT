import { ScreenState } from '../components/shared/ScreenState';
import { displayMessage } from '../ui/displayMessage';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Job } from '../api';
import { resolveMedia, saveMedia } from '../storage/media';
import PlayerScreen from './PlayerScreen';
import { useLibrary } from '../state/LibraryProvider';
import { PlaybackSnapshot } from '../state/model';
import { Empty } from '../components/shared/EmptyState';
import { Page } from '../components/layout/Page';
import { clipsWithin, fillFreeSpace, placeRecordedTake, type TimelineClip } from '../editor/timeline';
import { deleteVideoMedia, storeRemoteStrip } from '../editor/filmstrip';
import type { Filmstrip } from '../editor/timelineView';
import type { Motif } from '../state/extras';
export default function SessionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, checkpoint, updateExtras } = useLibrary();
  const session = data.sessions.find((s) => s.id === id);
  const project = data.projects.find((p) => p.id === session?.projectId);
  const [initial] = useState(session);
  const [resolved, setResolved] = useState<Job | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    const releases: (() => void)[] = [];
    (async () => {
      if (!project) return;
      try {
        const files: Record<string, string> = {};
        for (const [stem, uri] of Object.entries(project.job.files ?? {})) {
          const media = await resolveMedia(uri);
          if (!alive) {
            media.release();
            return;
          }
          releases.push(media.release);
          files[stem] = media.uri;
        }
        if (alive) setResolved({ ...project.job, files });
      } catch (e) {
        if (alive) setError(displayMessage(e));
      }
    })();
    return () => {
      alive = false;
      releases.forEach((fn) => fn());
    };
  }, [project]);
  const snapshot = useCallback(
    (value: PlaybackSnapshot) => checkpoint(id, value),
    [checkpoint, id],
  );
  const finish = useCallback(
    (value: PlaybackSnapshot) => {
      checkpoint(id, value, true);
      router.replace('/workspace');
    },
    [checkpoint, id],
  );
  if (!session || !project)
    return (
      <Page>
        <Empty
          title={'Reopen the session'}
          detail={'Choose music from your workspace.'}
          action={'Workspace'}
          onPress={() => router.replace('/workspace')}
        />
      </Page>
    );
  if (!resolved || error) return <ScreenState
    loading={!error}
    icon="alert-circle-outline"
    title={error ? 'Check your music files' : 'Preparing saved files'}
    detail={error || 'Opening layers saved on this device.'}
    back={{title:'Back to project', onPress:() => router.replace({pathname:'/project',params:{id:project.id}})}}
  />;
  return (
    <PlayerScreen
      onSaveVideo={async (take) => {
        if ((data.extras?.motifs.length ?? 0) >= 1000) throw new Error('The project library is full. Remove an unused video before saving another.');
        // The silent camera video; the music stays its own audio layer and plays alongside it.
        const video = await saveMedia(take.url, '.mp4');
        let strip: Filmstrip | undefined;
        try { if (take.strip) strip = await storeRemoteStrip(take.strip); } catch { strip = undefined; } // thumbnails are optional
        const motifId = `video-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        let replaced: TimelineClip[] = [];
        updateExtras((e) => {
          const old = e.timelines.find(t => t.projectId === project.id) ?? { id:`draft-${project.id}`, projectId:project.id, name:project.job.name.replace(/\.[^.]+$/, ''), updatedAt:Date.now(), clips:[] };
          const recordedAt = new Map(e.motifs.map(m => [m.id, m.recordedAt]));
          const incoming = { id:`clip-${motifId}`, motifId, start: take.start, sourceStart: 0, duration: take.end - take.start };
          replaced = clipsWithin(old.clips, take.start, take.end);
          return {
          ...e,
          motifs: [
            {
              id: motifId,
              projectId: project.id,
              sessionId: id,
              name: `${project.job.name} · movement video`,
              createdAt: Date.now(),
              recordedAt: take.recordedAt,
              start: take.start,
              end: take.end,
              eightIndex: null,
              mix: take.mix,
              video,
              // Video seconds = videoOffset + music seconds since `start` / videoRate (pauses ended the take).
              videoOffset: take.videoOffset,
              videoRate: take.videoRate,
              recordingAnalysis: take.audioTimeline,
              ...(strip ? { strip } : {}),
            },
            ...e.motifs,
          ].slice(0, 1000),
          // Saves can finish out of order: the most recently recorded take keeps overlapping time.
          timelines:[{...old,updatedAt:Date.now(),clips:placeRecordedTake(old.clips, incoming, take.recordedAt, m => recordedAt.get(m))},...e.timelines.filter(t=>t.projectId!==project.id)],
        }; });
        return { motifId, replaced };
      }}
      onRemoveVideo={(motifId, replaced) => {
        let motif: Motif | undefined;
        updateExtras((e) => {
          motif = e.motifs.find(m => m.id === motifId);
          const exists = new Set(e.motifs.filter(m => m.id !== motifId).map(m => m.id));
          return {
            ...e,
            motifs: e.motifs.filter(m => m.id !== motifId),
            // What the take replaced comes back where the timeline is still free.
            timelines: e.timelines.map(t => t.projectId !== project.id ? t : { ...t, updatedAt: Date.now(),
              clips: fillFreeSpace(t.clips.filter(c => c.motifId !== motifId), Array.isArray(replaced) ? replaced as TimelineClip[] : [], c => exists.has(c.motifId)) }),
          };
        });
        if (motif) void deleteVideoMedia(motif);
      }}
      onSaveMotif={(motif) =>
        updateExtras((e) => ({
          ...e,
          motifs: [
            {
              ...motif,
              id: `motif-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              projectId: project.id,
              sessionId: id,
              name: `${project.job.name} · ${motif.eightIndex !== null ? `#${motif.eightIndex + 1} ` : ''}8-count`,
              createdAt: Date.now(),
            },
            ...e.motifs,
          ].slice(0, 1000),
        }))
      }
      key={id}
      projectId={project.id}
      sessionId={id}
      server={project.server}
      job={resolved}
      missionTitle={session.missionTitle}
      initialSnapshot={initial}
      onSnapshot={snapshot}
      onFinish={finish}
      onBack={() => router.canGoBack() ? router.back() : router.replace({pathname:'/project',params:{id:project.id}})}
    />
  );
}
