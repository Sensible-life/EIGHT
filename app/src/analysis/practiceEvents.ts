export type PracticeEvent = { at: number; position: number; type: 'seek' | 'loop' | 'loop_wrap' | 'recording' | 'discard' | 'saved' | 'suggestion_response' | 'suggestion_shown'; value?: string; start?: number; end?: number; proposalId?: string;
  /** Webcam take id: takes overlap (one records while earlier ones still save), so their events are matched by id. */
  take?: string };

export type MovementSample = { at: number; position: number; recording: boolean; speed: number; extent: number | null; parts: Record<string, number>; alignment: 'approximate' };
