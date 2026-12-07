import { useEffect, useState } from 'react';
export type ExploreVideo = {
  id: string;
  title: string;
  creator?: string;
  tags?: string[];
};
export function useExploreVideos(base: string) {
  const [items, setItems] = useState<ExploreVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) {
        setLoading(true);
        setError('');
      }
    });
    void fetch(`${base}/mock/explore`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const result: unknown = await response.json();
        if (
          !Array.isArray(result) ||
          !result.every(
            (x) =>
              x &&
              typeof x.id === 'string' &&
              /^[a-f0-9]{24}$/.test(x.id) &&
              typeof x.title === 'string',
          )
        )
          throw new Error();
        if (!controller.signal.aborted)
          setItems(
            result.map((x) => ({
              id: x.id,
              title: x.title,
              ...(typeof x.creator === 'string' ? { creator: x.creator } : {}),
              tags: Array.isArray(x.tags)
                ? x.tags.filter((t: unknown) => typeof t === 'string')
                : [],
            })),
          );
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setItems([]);
          setError('Could not load videos. Check the server connection.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [base, revision]);
  return { items, loading, error, retry: () => setRevision((n) => n + 1) };
}
