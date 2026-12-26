import type { Tool } from '../toolbox'

/** Every other file in this folder that has a default export is a tool. */
const files = import.meta.glob<{ default: Tool }>(['./*.ts', '!./index.ts'], { eager: true })
export const allTools: Tool[] = Object.values(files).map((file) => file.default)
