import { useEffect, useMemo, useRef, useState } from 'react';
import { resolveMedia } from '../../storage/media';

/**
 * Stored media URIs made playable (on the web, stored files become object URLs; on phones they are used as they are).
 * Resolved once per URI and kept while it stays in the list, so players and images are not reloaded as the
 * list changes; released when dropped from the list or when the screen closes.
 */
export function useMediaUris(uris: (string | undefined)[]): Record<string, string> {
  const key = JSON.stringify([...new Set(uris.filter((uri): uri is string => !!uri))].sort());
  const wanted = useMemo(() => new Set<string>(JSON.parse(key)), [key]);
  const cache = useRef(new Map<string, { uri: string; release: () => void }>());
  const [resolved, setResolved] = useState<Record<string, string>>({});
  useEffect(() => {
    const held = cache.current;
    let alive = true;
    for (const [uri, entry] of held) if (!wanted.has(uri)) { entry.release(); held.delete(uri); }
    void (async () => {
      for (const uri of wanted) {
        if (held.has(uri)) continue;
        try {
          const media = await resolveMedia(uri);
          if (!alive) { media.release(); return; }
          held.set(uri, media);
        } catch { /* missing file: shown as unavailable */ }
      }
      if (alive) setResolved(Object.fromEntries([...held].map(([uri, entry]) => [uri, entry.uri])));
    })();
    return () => { alive = false; };
  }, [wanted]);
  useEffect(() => {
    const held = cache.current;
    return () => { for (const entry of held.values()) entry.release(); held.clear(); };
  }, []);
  return useMemo(() => Object.fromEntries(Object.entries(resolved).filter(([uri]) => wanted.has(uri))), [resolved, wanted]);
}
