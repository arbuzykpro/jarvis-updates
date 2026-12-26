# JARVIS

A desktop voice assistant: Electron, TypeScript and Three.js. You choose the AI (Claude, Groq, Gemini or OpenAI) and the voice (ElevenLabs or Fish Audio).

## Start

Run `JARVIS-Setup-<version>.exe`, or run from source with Node 22 or newer:

    npm install
    npm run dev      # develop
    npm test         # unit tests
    npm run build    # installer in dist/

Keep the project in a short path such as `C:\Projects\jarvis`. In very deep folders (about 200 characters) Chromium's graphics process crashes, so the globe is missing, and the installer cannot be built.

## Keys

Open **Settings > AI and voice**, choose an AI and a voice, paste their keys and the voice ID, and press **Save and test**. Buttons beside the fields open the right pages.

| Service | Keys | Voice ID |
| --- | --- | --- |
| Claude | https://platform.claude.com/settings/keys | |
| Groq | https://console.groq.com/keys | |
| Gemini | https://aistudio.google.com/apikey | |
| OpenAI | https://platform.openai.com/api-keys | |
| ElevenLabs | https://elevenlabs.io/app/settings/api-keys | https://elevenlabs.io/app/voice-library |
| Fish Audio | https://fish.audio/app/developers/ | https://fish.audio/app/my-voices/ |

Every service keeps its own key, so you can switch at any time, also by clicking its card in LLM Status. Keys are encrypted by the operating system and never leave the main process, except to the service they belong to. When running from source you can use a `.env` file instead (copy `.env.example`); it wins over saved keys, is ignored by Git and is never packaged.

**Listening** needs no choice. JARVIS uses the chosen AI if it can hear. Claude cannot, so then another saved key does it, at the latest the one of your voice. If one fails, the next takes over.

## Updates

The installer does everything: it installs JARVIS, updates an older version in place, or, if nothing in it is newer, opens JARVIS, which then looks online. Keys, settings and memory are stored elsewhere (`%APPDATA%\JARVIS`) and stay.

To let JARVIS find new versions online, once:

1. Create a free, **public** GitHub repository, for example `jarvis-updates`. It holds only installers, never keys or memory.
2. In JARVIS, enter `yourname/jarvis-updates` under **Settings > Updates**.

For each new version:

1. Raise `version` in `package.json` and run `npm run build`.
2. On GitHub, choose **Releases > Draft a new release**, with the tag `v` plus the version, such as `v1.2.0`.
3. Add these files from `dist/`: `JARVIS-Setup-<version>.exe`, its `.exe.blockmap`, and `latest.yml`. Then **Publish release**.

JARVIS checks at the start, every six hours, when you press **Check for updates**, and when you run any JARVIS installer. The installer is not code-signed, so whoever controls that repository controls what is installed: protect the account with two-factor sign-in.

## Controls

| Action | How |
| --- | --- |
| Talk, finish early, or interrupt | `Ctrl/Cmd+Shift+J` anywhere (configurable), the microphone, or the Talk to JARVIS bar |
| Wake word | Say "Hey Jarvis" (off by default, Settings > Talking) |
| Type | `Ctrl/Cmd+K` |
| Search everything stored | `Ctrl/Cmd+F`. Enter opens the first result, or asks JARVIS if there is none |
| Stop, or leave a tab | `Esc` |
| Full screen | `F11` |
| Mute the microphone and voice | Focus Mode or the tray menu |
| Preview states (source only) | `Ctrl/Cmd+1` to `6`: boot, idle, listening, thinking, speaking, error. `0` returns to normal |

Closing the window hides it in the tray. Quit from the tray menu.

## Agents

Each agent is the chosen AI with its own instructions and a few of JARVIS's tools, working in the background. The Research Agent reads Wikipedia, not the whole web. The Coding Agent writes code as text and does not touch your files. No agent can delete anything, close programs or shut down. The AI service charges for their work as for any other question.

## Change things

- **Personality:** `prompts/jarvis.md`, or Settings > Edit personality.
- **Models:** `config/models.json`.
- **Interface:** in `src/renderer/src/`: `hud.ts` (Command Center), `views.ts` (tabs), `hud.css` (style), `core.ts` (globe), `lights.ts` (moving light), `stage.ts` (states).
- **Services:** `src/main/chat.ts` (AIs), `listen.ts`, `speak.ts`. **Agents:** `agents.ts`. **Feed and briefing:** `feed.ts`.

### Add a tool

Create one file in `src/main/tools/`. It is picked up automatically and appears under Tools & Skills.

```ts
import { z } from 'zod'
import { defineTool } from '../toolbox'

export default defineTool({
  name: 'flip_coin',
  description: 'Flip a coin.',
  input: z.object({}),
  async run() {
    return { result: Math.random() < 0.5 ? 'heads' : 'tails' }
  }
})
```

For anything destructive, return `new NeedsConfirmation('What will happen', async () => { ... })`. The action runs only after the user agrees in a later message. Start other programs only through the fixed scripts in `src/main/os.ts`.

## Privacy

Speech is sent to the listening service only after you press talk or say the wake word; the wake word and speech detection run on this computer. What you say, your memories and recent conversation go to the chosen AI, and text to be spoken goes to the chosen voice. The city goes to Open-Meteo, and looked-up topics go to Wikipedia. Memories, notes, tasks and history are plain JSON files in the app's data folder.

Claude Opus 5.6 requires Anthropic to keep requests for 30 days. Gemini's free tier may use what you send to improve Google's products.

## Licences

The bundled "Hey Jarvis" model comes from openWakeWord, whose pre-trained models are licensed CC BY-NC-SA 4.0 (non-commercial). Replace it before any commercial use.
