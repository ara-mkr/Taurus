// Lens modes and their deep links (#lens/<mode>), kept apart so the route can read them without loading Lens.
export type LensMode = 'colour' | 'pulse' | 'scan';
export const lensMode = (hash: string): LensMode => { const m = hash.split('/')[1]; return m === 'pulse' || m === 'scan' ? m : 'colour'; };
