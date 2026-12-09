export interface DemoRunMsg { type: 'run'; frames: { planes: Float32Array[]; w: number; h: number }[]; linear: boolean; options: { removeTrails: boolean; flattenBackground: boolean }; name: string }
export type DemoOutMsg =
  | { type: 'stage'; stage: string; progress: number }
  | { type: 'done'; blobs: { before: Blob; after: Blob; provenance: Blob; uncertainty: Blob; background: Blob; fits: Blob }; width: number; height: number; report: Record<string, number | string | number[]> }
  | { type: 'error'; message: string };
