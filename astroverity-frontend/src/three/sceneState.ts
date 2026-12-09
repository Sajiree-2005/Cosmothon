/** Mutable values read every frame by the 3D sky (no React re-renders). */
export const sceneState = {
  scroll: 0, px: 0, py: 0, split: 0.5, splitTarget: 0.5, clean: 0, cleanTarget: 0, progress: 0, wave: 0, intensity: 1,
  mode: 'hero' as 'hero' | 'calm' | 'processing' | 'done',
};
