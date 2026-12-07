import { createContext, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import type { Library } from '../state/model';
import { analyzeTimelineLayers, timelineLayerJob, type TimelineLayerAnalysis } from './timelineLayerAlignment';

const Context = createContext<Record<string, TimelineLayerAnalysis>>({});
export const useLayerAnalyses = () => useContext(Context);

/** Derived results live in memory; trajectories and music features persist in the library.
 * Rebuild in small asynchronous batches after saves/edits without blocking capture or playback. */
export function LayerAnalysisProvider({data, children}: PropsWithChildren<{data:Library}>) {
  const [results, setResults] = useState<Record<string, TimelineLayerAnalysis>>({});
  const cache = useRef(results);
  const motifs = data.extras?.motifs, timelines = data.extras?.timelines, rhythms = data.extras?.layerRhythms;
  const jobs = useMemo(() => (timelines ?? []).map(t => timelineLayerJob(motifs ?? [], t, rhythms?.find(r => r.projectId === t.projectId))), [motifs, timelines, rhythms]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      for (const job of jobs) {
        if (cancelled) return;
        if (cache.current[job.projectId]?.revision === job.revision) continue;
        const result = await analyzeTimelineLayers(job, () => cancelled);
        if (result && !cancelled) {
          cache.current = {...cache.current, [job.projectId]:result};
          setResults(cache.current);
        }
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
    })().catch(error => console.warn('Layer alignment analysis failed', error));
    return () => { cancelled = true; };
  }, [jobs]);
  // Hide stale results immediately on an edit, before its replacement finishes.
  const current = Object.fromEntries(jobs.flatMap(job => results[job.projectId]?.revision === job.revision ? [[job.projectId, results[job.projectId]]] : []));
  return <Context.Provider value={current}>{children}</Context.Provider>;
}
