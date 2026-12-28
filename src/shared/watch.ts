/** How the live picture of the screen is taken. */
export interface View { fps: number; width: number; quality: number }
/** What the hidden window that films the screen is told. */
export type EyeOrder = { source: string; width: number; height: number; view: View } | { view: View }
/** Who sees the screen right now. */
export interface Watching { jarvis: boolean; phone: boolean; /** What he waits for. */ until: string | null }
