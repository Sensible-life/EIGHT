import { useCallback, useEffect, useRef, useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { api, type Job, type LalalStem } from '../../api';
import { useLibrary } from '../../state/LibraryProvider';
import { displayMessage } from '../../ui/displayMessage';
const defaults: LalalStem[] = ['vocals', 'drum', 'bass', 'electric_guitar', 'piano'];
export function useProjectCreation() {
  const { data, select, start } = useLibrary();
  const { missionId, missionTitle } = useLocalSearchParams<{ missionId?: string; missionTitle?: string }>();
  const [file, setFile] = useState<DocumentPicker.DocumentPickerAsset | null>(null);
  const [stems, setStems] = useState<LalalStem[]>(defaults);
  const [job, setJob] = useState<Job | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [phase, setPhase] = useState<'choose' | 'upload' | 'process' | 'save'>('choose');
  const [error, setError] = useState('');
  const active = useRef(true), locked = useRef(false), upload = useRef<AbortController | null>(null);
  useEffect(() => { active.current = true; return () => { active.current = false; upload.current?.abort(); }; }, []);
  const finish = useCallback(async (ready: Job, server = data.server) => {
    setPhase('save');
    try {
      const id = await select(ready, server);
      if (!active.current) return;
      if (missionId && missionTitle) router.replace({ pathname: '/session', params: { id: start(id, undefined, undefined, undefined, { id: missionId, title: missionTitle }) } });
      else router.replace({ pathname: '/project', params: { id } });
    } catch (e) { if (active.current) { setError(displayMessage(e)); setPhase('choose'); } }
  }, [data.server, select, start, missionId, missionTitle]);
  const refresh = useCallback(async () => {
    setError('');
    try { const items = await api.jobs(data.server); if (active.current) setJobs(items); }
    catch (e) { if (active.current) setError(displayMessage(e)); }
  }, [data.server]);
  const pick = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true, base64: false });
      if (result.canceled || !active.current) return;
      setFile(result.assets[0]); setJob(null); setError(''); setStems(defaults);
    } catch (e) { setError(displayMessage(e)); }
  };
  const create = async () => {
    if (locked.current) return;
    if (job?.status === 'done') { locked.current = true; try { await finish(job); } finally { locked.current = false; } return; }
    if (!file || !stems.length) return;
    locked.current = true; setError(''); setPhase('upload');
    upload.current = new AbortController();
    try {
      const health = await api.health(data.server);
      if (!active.current) return;
      if (!health.providers?.lalal?.ready) throw new Error('Music separation is unavailable. Check the server connection in Settings.');
      const created = await api.upload(data.server, file, { provider: 'lalal', model: 'htdemucs', shifts: 1, lalalMode: 'multistem', lalalStems: stems, splitVocals: false }, upload.current.signal);
      if (active.current) { setJob(created); setPhase('process'); }
    } catch (e) { if (active.current) { setError(displayMessage(e)); setPhase('choose'); } }
    finally { locked.current = false; }
  };
  useEffect(() => {
    if (phase !== 'process' || !job) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const current = await api.job(data.server, job.id);
        if (cancelled) return;
        setJob(current); setError('');
        if (current.status === 'done') { await finish(current); return; }
        if (current.status === 'error') { setError(displayMessage(current.error || 'Separation failed. Choose music to try again.')); setPhase('choose'); return; }
      } catch (e) { if (!cancelled) setError(`Connection interrupted. Retrying… ${displayMessage(e)}`); }
      if (!cancelled) timer = setTimeout(poll, 1500);
    };
    void poll();
    return () => { cancelled = true; clearTimeout(timer); };
    // Poll a single job until it completes; progress updates must not restart the effect.
  }, [phase, job?.id, data.server, finish]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = async (existing: Job, server?: string) => {
    if (locked.current) return;
    locked.current = true; setError(''); setJob(existing);
    try {
      if (existing.status === 'done') await finish(existing, server);
      else if (existing.status === 'error') setError(displayMessage(existing.error));
      else setPhase('process');
    } finally { locked.current = false; }
  };
  return { file, stems, setStems, job, jobs, phase, error, data, pick, create, open, refresh,
    continueLater: () => { upload.current?.abort(); setPhase('choose'); router.replace('/workspace'); },
    clear: () => { setFile(null); setJob(null); setError(''); }, busy: phase !== 'choose' };
}
