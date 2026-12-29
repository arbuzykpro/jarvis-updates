/** The few main tabs. Each opens the first of its parts, and the others are one click away at the top. */
export interface Group { icon: string; label: string; parts: string[] }
export const GROUPS: Group[] = [
  { icon: 'list-checks', label: 'My day', parts: ['tasks', 'calendar', 'alerts', 'weather', 'report'] },
  { icon: 'brain', label: 'Memory', parts: ['memory', 'notes', 'talks'] },
  { icon: 'bot', label: 'Agents', parts: ['agents', 'projects', 'core'] },
  { icon: 'folder-search', label: 'Files', parts: ['files', 'documents', 'clips', 'interpreter'] },
  { icon: 'blocks', label: 'Apps', parts: ['apps', 'workflows', 'tools'] },
  { icon: 'map', label: 'Map', parts: ['map'] },
  { icon: 'cpu', label: 'Computer', parts: ['system', 'time'] }
]
export const groupOf = (view: string): Group | undefined => GROUPS.find((g) => g.parts.includes(view))
