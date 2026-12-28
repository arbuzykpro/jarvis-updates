/** Steps to pick from. The part in brackets is what the user changes. */
export const STEPS: [label: string, step: string][] = [
  ['Open an app', 'Open [Prism Launcher]'], ['Open a website', 'Open [youtube.com]'], ['Set the volume', 'Set the volume to [40]'], ['Play or pause music', 'Pause the music'],
  ['Start a timer', 'Set a timer for [2 hours]'], ['Quiet mode', 'Quiet mode for [45 minutes]'], ['Focus session', 'Start focus for [25 minutes]'], ['Remind me', 'Remind me in [30 minutes] to [take a break]'],
  ['Add a task', 'Add [homework] to my tasks'], ['Minimise everything', 'Minimise everything'], ['Read the weather', 'What is the weather'], ['Read my briefing', 'Brief me'], ['Ask the AI', '[Tell me a short joke]']
]
/** Ready to use, and easy to change. */
export const IDEAS: { name: string; steps: string[] }[] = [
  { name: 'Game time', steps: ['Open Prism Launcher', 'Set the volume to 40', 'Set a timer for 2 hours'] },
  { name: 'Study time', steps: ['Minimise everything', 'Set the volume to 10', 'Start focus for 45 minutes'] },
  { name: 'Lesson', steps: ['Quiet mode for 60 minutes'] },
  { name: 'Good night', steps: ['Pause the music', 'What is the weather', 'Set the volume to 10'] }
]
/** The step without its brackets, and where its first changeable part is. */
export function fillStep(step: string): { text: string; from: number; to: number } {
  const from = step.indexOf('[')
  return { text: step.replace(/[[\]]/g, ''), from: Math.max(0, from), to: from < 0 ? 0 : step.indexOf(']') - 1 }
}
