# JARVIS

A desktop voice assistant: Electron, TypeScript and Three.js. You choose the AI (Claude, Groq, Gemini, OpenAI, NVIDIA or OpenRouter) and the voice (his own free one, ElevenLabs or Fish Audio).

## Start

Run `JARVIS-Setup-<version>.exe`, or run from source with Node 22 or newer:

    npm install
    npm run dev      # develop
    npm test         # unit tests
    npm run build    # installer in dist/

Keep the project in a short path such as `C:\Projects\jarvis`. In very deep folders (about 200 characters) Chromium's graphics process crashes, so JARVIS himself is missing, and the installer cannot be built.

## Keys

Open **Settings > AI and voice**, choose an AI and a voice, put in their API keys and the voice ID, and press **Save and test**. Buttons beside the fields open the right pages. The JARVIS voice needs no key.

| Service | Keys | Voice ID |
| --- | --- | --- |
| Claude | https://platform.claude.com/settings/keys | |
| Groq | https://console.groq.com/keys | |
| Gemini | https://aistudio.google.com/apikey | |
| OpenAI | https://platform.openai.com/api-keys | |
| NVIDIA | https://build.nvidia.com/settings/api-keys | |
| OpenRouter | https://openrouter.ai/settings/keys | |
| ElevenLabs | https://elevenlabs.io/app/settings/api-keys | https://elevenlabs.io/app/voice-library |
| Fish Audio | https://fish.audio/app/developers/ | https://fish.audio/app/my-voices/ |

Every service keeps its own key, so you can switch at any time, also by clicking its card in LLM Status. Keys are encrypted by the operating system and never leave the main process, except to the service they belong to. When running from source you can use a `.env` file instead (copy `.env.example`); it wins over saved keys, is ignored by Git and is never packaged.

**The JARVIS voice** speaks English and Ukrainian. The Ukrainian voice is a download of its own (77 MB) beside the English one, and he uses it whenever an answer is in Ukrainian. It is free and has no limit, because this computer makes it. Choose it in Settings > AI and voice and press "Download the voice" once (94 MB, from huggingface.co). After that he speaks without internet, and nothing he says leaves this computer for the voice. There are seven voices: Gentleman, Butler, Assistant, George, Fable, Daniel and Lewis. They speak English only; in other languages he shows his answers as text. A paired iPhone can use the same voice while it reaches this computer: choose it in the iPhone app, in Settings, under Voice. While he talks he uses about half of the processor and about 500 MB of memory, which he gives back after ten quiet minutes. In heavy games an online voice may be smoother.

**Listening** needs no choice. JARVIS uses the chosen AI if it can hear. Claude cannot, so then another saved key does it, at the latest the one of your voice. If one fails, the next takes over.

## Without any key

Clear English commands are carried out on this computer at once, for free: "set a timer for 10 minutes", "remind me every weekday at 8 am to take my bag", "snooze", "add milk to my tasks", "open YouTube", "volume 30", "what is 15% of 240", "will it rain tomorrow", "what's the news", "brief me", "start focus for 45 minutes". Type them, because speech needs a listening key. Anything else goes to the chosen AI. The rules are in `src/main/instant.ts`.

## Everyday

- **Reminders** can repeat daily, on weekdays or weekly, and offer a 10-minute snooze.
- **Focus Mode** counts down (25 minutes by default) and keeps reminders and finished agents for afterwards. Timers still ring.
- **Quiet mode** is for a lesson, a meeting or sleep: press the button on the home screen and choose how long, or say "quiet mode for 45 minutes" or "quiet mode until 10:30". He is silent and shows no pop-ups, not even for timers, and afterwards tells you what you missed.
- **Automatic rules:** say "When I open Minecraft, turn on quiet mode for 1 hour", "When the battery is under 20%, tell me on my iPhone" or "Every weekday at 21:00, pause the music". You find them in the Shortcuts tab.
- **Find my files:** "Find the PDF I downloaded yesterday". He looks at names, sizes and dates in Desktop, Documents, Downloads, Pictures, Videos and Music, never inside the files. Programs are only shown in their folder, not started.
- **Where things are:** the bar on the left has Home, My day (Tasks, Calendar, Alerts, Weather, Weekly report), Memory (Memory, Notes, Conversations), Agents (Agents, Projects, AI and voice), Files (Files, Documents, Clipboard, Interpreter), Apps (Connect apps, Shortcuts, Tools), Map, Computer (This computer, Screen time) and Settings. The parts of each are buttons at the top.
- **Weekly report:** the Weekly report tab, or "Weekly report". It compares screen time, tasks, habits and focus with the week before. On Sunday evening he says when it is ready.
- **PC doctor** (Windows): "Why is my laptop slow?" measures for a few seconds and shows the causes with buttons that help.
- **Projects:** the gallery of everything the agents built, with pictures. Open, Change, Undo, Folder and Delete are under each one. Delete asks first and moves the project to the Recycle Bin. You can also say "Delete the project Snake". While an agent builds, the picture changes live, and you can tell it more, such as "make it blue".
- **Agent Team:** "Ask the agent team to make a page about electric bikes". One researches, one builds and one checks.
- **Limits:** AI and voice shows how much of today's limits is left. When one is used up, another AI with a key helps out. Settings > General decides which: only free ones, any, or none.
- **Voice shortcuts (routines):** say "When I say good night, set the volume to 10 and pause the music", or write one in the Shortcuts tab, where you find ready ideas and a list of steps. Say "what are my shortcuts" or "delete the shortcut good night". Clear steps run without a key.
- **Personality:** in the Memory tab, choose the classic butler, dry humour or a strict coach, and ready-made wishes such as "Short and friendly" or "Step by step". They shape answers from the AI, not fixed lines.
- **Habits:** "Track a habit called drink water", then simply say "I drank water". The Tasks tab shows streaks and the last two weeks. No key needed.
- **Evening review:** say "evening review" to hear what you finished, what is left and what tomorrow brings. Put it in a routine with a time to hear it every evening. No key needed.
- **Documents:** open a PDF, a photo of a page or a text file in the Documents tab, or drop it on the window, and ask about it. It is read on this computer. Only when you ask do the parts needed go to the AI you picked. Word files have to be saved as PDF first.
- **Interpreter:** "Interpret between English and Polish". He translates both ways until you say "stop interpreting".
- **Accent:** in Settings, under Accent, choose the accent you speak with. He then expects its typical mix-ups and works out what you mean. The test shows how many words he understands, a longer pause stops him from cutting you off, and under **Misheard words** you can say once what he always gets wrong. If you choose an accent while the speech language is Automatic, it changes to English.
- **Screen time** (Windows): press **Start counting** in the Screen time tab to see how long you use each program. Then ask "How long was I on my computer today?" or say "Limit Steam to 1 hour a day". At a limit he tells you once; nothing is closed. He notes only the name of the program in front, keeps 30 days on this computer, and does not count when you are away.
- **Shortcuts** can run by themselves at a set time while JARVIS is open or in the tray. Steps he cannot do by himself use the AI key. If the computer was off for more than two hours after that time, the run is skipped.
- **Daily briefing** is spoken once a day, at the first start or unlock. Turn it off in Settings.
- **Memory suggestions:** when you mention a lasting fact, JARVIS may suggest it in the Memory tab. Nothing is kept until you press **Remember**. Passwords and card numbers are never suggested.
- **Memory** shows a map of memories and notes. Those that share words are joined.
- **Small orb:** the picture-in-picture button at the top shrinks JARVIS to an orb above all windows. Click it to talk; double-click it or use its corner button to return.
- **Live screen** is off until you allow it in Settings, under General: "May look at the screen". When you ask about your screen he watches it live, and goes on for 5 minutes after your last question. The small panel in the corner shows it, and **Stop** or "stop watching" ends it. The chosen AI gets pictures only when you ask: the screen now and up to two from the seconds before. With "Watch my screen and tell me when the download is finished" he also checks by himself, at most every 20 seconds and only while something on the screen changes, for up to an hour. That uses your AI key. Nothing is stored. While he watches, his own window is left out of screenshots and recordings.
- **Control the computer** (Windows) is off until you allow it in Settings. JARVIS can then list and arrange windows, read what is in them, click, type and press shortcuts. He asks before Enter, Delete, Alt+F4 and buttons such as Send, Buy or Delete. He never types into terminals, and Windows keeps him out of programs that run as administrator. This needs an AI key.
- **Closing programs:** he checks whether it really closed and says so if not. "Force close Notepad" ends it completely, after asking.
- **Settings** also holds ten colour themes, a theme maker, interface sounds, and **Your data** for saving and restoring a backup, or clearing everything he knows. A backup never contains keys, but it is not encrypted.

## Languages, tour, memory guard and clipboard

- **Languages:** Settings, General, Language changes the buttons, his fixed lines and the clear commands to Ukrainian, German or Spanish. English commands always work. Tool descriptions, the changelog and facts on the map stay English. The language you speak to him in is a separate setting, under Talking.
- **Welcome tour:** he introduces himself on the first start. Settings, General, "Show the welcome tour" opens it again.
- **Performance guard:** he warns you when memory stays nearly full. Ask "what is using my memory", or open the tab This computer, where you can close a program after confirming. Switch the warning off in Settings, under General.
- **Clipboard history:** off until you switch it on in the Clipboard tab. It keeps up to 100 copied texts for 7 days, encrypted, on this computer only, and no AI sees them. Texts that look like passwords, codes or card numbers are left out, but he may not recognise every one. Say "show my clipboard" or "find the link I copied".

## Updates

The installer does everything: it installs JARVIS, updates an older version in place, or, if nothing in it is newer, opens JARVIS, which then looks online. Keys, settings and memory are stored elsewhere (`%APPDATA%\JARVIS`) and stay.

To let JARVIS find new versions online, once:

1. Create a free, **public** GitHub repository, for example `jarvis-updates`. It holds only installers, never keys or memory.
2. In JARVIS, enter `yourname/jarvis-updates` under **Settings > Updates**.

For each new version:

1. Raise `version` in `package.json`, describe the changes in `CHANGELOG.md` and run `npm run build`.
2. On GitHub, choose **Releases > Draft a new release**, with the tag `v` plus the version, such as `v1.2.0`.
3. Add these files from `dist/`: `JARVIS-Setup-<version>.exe`, its `.exe.blockmap`, and `latest.yml`. Then **Publish release**.

JARVIS checks at the start, every six hours, when you press **Check for updates**, and when you run any JARVIS installer. The installer is not code-signed, so whoever controls that repository controls what is installed: protect the account with two-factor sign-in.

## Controls

| Action | How |
| --- | --- |
| Talk, finish early, or interrupt | `Ctrl/Cmd+Shift+J` anywhere (configurable), the microphone, or the Talk to JARVIS bar |
| Wake words | Say "Hey Jarvis", or teach him up to five words of your own by saying each three times (off by default, Settings > Talking) |
| Map | "Open the map", "show me Mount Everest on the map", or ask about an event or a journey: he opens the map and follows the story |
| Time travel | "Show me Europe in 1648", "go back in time to 500 BC", or **Time travel** on the map. Old borders are incomplete |
| Live world | "Where is the space station?", "any earthquakes today?", "show day and night", or the buttons at the top of the map |
| Themes | "Switch to the sunset theme", "make a theme like a sunset over Tokyo" (needs an AI key), or Settings > General |
| Space and atoms | "Show me the solar system", "zoom out to the universe", "show me an atom", or scroll on the map: from the whole universe down to quarks |
| Windows | "Minimise everything", "minimise Chrome", "bring everything back" |
| Screen | "What is on my screen?", "Watch my screen", "Watch my screen and tell me when the download is finished", "Stop watching" (Settings > allow him to see the screen) |
| Type | `Ctrl/Cmd+K` |
| Search everything stored | `Ctrl/Cmd+F`. Enter opens the first result, or asks JARVIS if there is none |
| Stop, or leave a tab | `Esc` |
| Full screen | `F11` |
| Mute the microphone and voice | `Ctrl/Cmd+M`, Settings or the tray menu |
| Preview states (source only) | `Ctrl/Cmd+1` to `6`: boot, idle, listening, thinking, speaking, error. `0` returns to normal |

Closing the window hides it in the tray. Quit from the tray menu.

## Connected apps

The Connect apps tab links 24 apps: Gmail, iCloud Mail, Yahoo Mail, Google, Outlook and Apple calendars, YouTube, Spotify, Last.fm, Todoist, Notion, Trello, GitHub, Discord, Telegram, Slack, Bluesky, Steam, Chess.com, Lichess, Home Assistant, news feeds, ntfy, and webhooks for Zapier, Make and IFTTT. Press Connect, follow the steps there, and paste the key the app gives you. Then say for example "Read my Gmail", "Play lofi on YouTube" or "Add buy milk to Todoist".

Keys are encrypted and stay on this computer. JARVIS asks for a yes before he sends mail or messages, posts, or adds a page to Notion. Mail is opened for reading only, so nothing gets marked as read. Discord and Slack can only send, because they do not let apps like this read your chats.

## Agents

Each agent is the chosen AI with its own instructions and a few of JARVIS's tools, working in the background. The Research Agent searches the web through your AI service and names its sources. The Coding Agent builds real files in `Documents\JARVIS Projects`, one folder for each project. It can only write and read there, keeps the old version of a file it changes in `.old`, and has no way to run programs. JARVIS opens a finished web page in a hidden window without internet or access to other files, looks at it, and sends it back up to three times if something is wrong. Try other programs yourself. When an agent has finished, JARVIS asks whether to say its answer. No agent can delete anything, close programs or shut down. The AI service charges for their work as for any other question.

## Working on JARVIS with Claude

JARVIS cannot read or change his own code. That happens in the Claude app, in its **Code** tab, in a chat about JARVIS: Claude has the code, can explain how something works, fix faults, add features, test them and build a new installer.

- **Pass a wish on:** say "Ask Claude to" and what you want, for example "Ask Claude to add a dark red theme". JARVIS writes the request, copies it and opens the Claude app. Paste it into the chat and send it. He never sends it himself.
- **Describe a fault well:** say what you did, what happened and what you expected, and add a screenshot if you can.
- **Only one chat at a time** should change the code. Tell the other one to wait until the new version is on `main`.
- **Get the new version:** Claude builds `JARVIS-Setup-<version>.exe`. Run it to update; keys, settings and memory stay.
- **What changed:** ask JARVIS "What's new in this version?" or "What changed in 1.7?", or open **What's new** in Settings > Updates. Every version is described in `CHANGELOG.md`.

## Change things

- **Personality:** `prompts/jarvis.md`, or Settings > Edit personality.
- **Models:** `config/models.json`.
- **Interface:** in `src/renderer/src/`: `hud.ts` (home screen), `views.ts` (tabs), `style.css` and `hud.css` (style and colours), `light.ts` and `shaders.ts` (JARVIS himself and the 24-hour ring), `stage.ts` (states).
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

Speech is sent to the listening service only after you press talk or say the wake word; the wake word and speech detection run on this computer. The names of your installed apps go along with your speech, so that they are understood, except to ElevenLabs. Switch off the ability to open apps to stop that. What you say, your memories and recent conversation go to the chosen AI, and text to be spoken goes to the chosen voice, unless it is the JARVIS voice, which stays on this computer. The city goes to Open-Meteo, looked-up topics go to Wikipedia, and headlines come from the BBC. Places on the map are looked up with Photon, or with Nominatim when Photon does not answer, and the map itself comes from OpenFreeMap; both use OpenStreetMap data and need no key. Old borders come from OpenHistoricalMap (public domain), and only when you use time travel. The live world comes from the US Geological Survey and wheretheiss.at, which learn nothing about you. Your corrections go along with your speech as hints. Screen time stays in `screen-time.json` on this computer; it goes to the chosen AI only when you ask about it in your own words, and to your paired iPhone when you ask there. Your own wake words are stored as sound patterns, not as recordings, and never leave this computer. JARVIS reads a web page only if you gave its address or it is in his headlines, and never an address in your home network. A screen picture is sent only if you allowed it and asked. If you allow computer control, the text of the windows he works in goes to the chosen AI. Unexpected errors are written to `log.txt` in the data folder, without keys. Memories, notes, tasks and history are plain JSON files in the app's data folder.

Claude Opus 5.6 requires Anthropic to keep requests for 30 days. Gemini's free tier may use what you send to improve Google's products. NVIDIA's free service is a trial meant for testing and development, and may learn from what you send. Some free models on OpenRouter do too; what you allow is set under Privacy in your OpenRouter account.

## Licences

The bundled "Hey Jarvis" model comes from openWakeWord, whose pre-trained models are licensed CC BY-NC-SA 4.0 (non-commercial). Replace it before any commercial use.

The JARVIS voice is Kokoro 82M (Apache-2.0), downloaded from its own page. The Ukrainian voice is a Piper voice from rhasspy/piper-voices, made from a public domain (CC0) recording. Its engine is ONNX Runtime Web (MIT). The spelling into sounds uses phonemizer.js (Apache-2.0), which contains eSpeak NG (GPL-3.0). Whoever passes on the installer must therefore follow the GPL, which includes offering the source code. The rules for reading numbers follow kokoro-js (Apache-2.0).

## iPhone

**As a remote:** switch on "Use my iPhone as a remote" in Settings > iPhone. The paired iPhone then works as a touchpad, keyboard and presenter from its PC tab. It is off until you allow it, a message appears here whenever it starts, and it cannot control windows that run as administrator.

Open **Settings > iPhone** and press **Pair iPhone**, then scan the code in the PC tab of the iPhone app. The connection is off until you do this. It works on the home network, and from any other network once Tailscale (free) is installed on both and signed in to the same account; **Away from home** in the same section shows what is still missing. JARVIS must be running and the computer awake. Messages are encrypted with the key in the code, and the phone can only use a fixed list of actions (`src/main/phone.ts`). Closing apps, sleep, restart and shutdown ask on the phone first. **Lock out paired phones** makes a new code.

The live screen is sent as H.264 video. For that, `npm run build` puts the files from `vendor/ffmpeg` into the installer. They are not in Git: take `ffmpeg.exe`, all `.dll` files and `LICENSE.txt` out of `ffmpeg-n8.1-latest-win64-lgpl-shared-8.1.zip` from https://github.com/BtbN/FFmpeg-Builds/releases (LGPL, source code at https://ffmpeg.org). Without them everything still works, and the iPhone gets pictures instead of video.

The iPhone can show this screen live: say "Show me my screen", press **See the screen** in its PC tab, or open **Touchpad and keyboard**, where the live screen is above the touchpad. This works only while "May look at the screen" is on. The panel in the corner shows it as long as it lasts, with a **Stop** button, and a notice appears here when it starts: inside JARVIS, and also as a system notification without the picture when his window is hidden, minimised or not in front. If notifications are switched off for JARVIS, or Do not disturb is on, the system does not pop it up.

**Your iPhone's screen here:** say "Show me my iPhone", or press **Show my iPhone** in Settings > iPhone or in the tray menu, then open JARVIS on the iPhone and tap **Start Broadcast**. It can also be started from the PC tab there. A window shows the iPhone live, whichever app is open. The video comes straight from the iPhone, encrypted with a new key for every connection, and is not saved. Closing the window ends it on the iPhone too. The field below sends a text (to the iPhone's clipboard), a link (it opens) or, with **Do it there**, a command for JARVIS on the iPhone. These wait in memory for up to a day until JARVIS is open there. iOS does not let any app tap or type for you. Needs the iPhone app 1.19.0 with its new IPA.

**Files:** the iPhone app sends files to `Downloads/JARVIS` on this computer. In the other direction, say "Send a file to my iPhone" or use **Settings > iPhone**, choose the files, and get them in the PC tab of the app. Up to 200 MB each, encrypted, straight between the two.

**Alerts:** low battery, a full disk, lasting high load, finished agents and updates appear on the iPhone while its app is open, or when it is next opened. iOS pauses it in the background.
