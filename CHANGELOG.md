# Changelog

JARVIS reads this file himself, so write it in plain words. The newest version comes first and must be the one in `package.json`.

## 1.20.2 (2026-12-30)

- With NVIDIA, JARVIS asks Nemotron 3 Ultra first, because it answers more reliably than GLM-5.3 Flash. That can save up to 20 seconds of waiting.

## 1.20.1 (2026-12-30)

- The Coding Agent and the Agent Team no longer make up prices, shops and links. The Coding Agent can search the web now, and has to look such things up or say on the page that it could not find them.
- Every page is checked for links that no search has returned. The agent has to correct them. If some remain, JARVIS warns you not to rely on that page.
- What the Research Agent found is kept, so "continue" works with the real facts after a limit has interrupted the team.

## 1.20.0 (2026-12-30)

- Two new AI services: NVIDIA (free, with a much bigger limit than Groq) and OpenRouter (free models such as GLM-5.3, 50 questions a day). Choose one in Settings and paste its key.
- When one of their models is full or does not answer, JARVIS tries the next model, and then another AI you have a key for.
- NVIDIA and OpenRouter cannot hear or search the web, so a Groq, Gemini or OpenAI key does that for them. Do not tell NVIDIA secrets: it may learn from what you say.

## 1.19.0 (2026-12-29)

- Fewer tabs: the bar on the left has nine buttons instead of 23. Everything is still there, as parts at the top of each tab: My day, Memory, Agents, Files, Apps, Map and Computer.
- The JARVIS voice speaks Ukrainian too. It is free, without limit, and works without internet after one download (77 MB) in Settings, under AI and voice.
- You can delete projects: press Delete twice under a project, or say "Delete the project Snake". It goes to the Recycle Bin, so you can still get it back. This works from the iPhone too.

## 1.18.0 (2026-12-29)

- **Connect apps:** a new tab links 24 apps, such as Gmail, calendars, YouTube, Spotify, Todoist, Notion, Discord, Telegram, Steam and Home Assistant. Each one shows the steps to get its key. I ask before I send anything.
- **Automatic rules:** "When I open Minecraft, turn on quiet mode for 1 hour". Programs, the battery, the charger or the time can start one.
- **Find my files:** "Find the PDF I downloaded yesterday".
- **Projects:** a gallery with a picture of everything the agents built. Open, change or undo each one.
- **Watch it build:** you see the page while the Coding Agent works, and can tell it "make it blue" in the middle.
- **Agent Team:** one researches, one builds, one checks. Say "Ask the agent team to…".
- **Smarter Research Agent:** it searches the real web, with shops and prices, and names its sources.
- **Limit meter:** AI and voice shows what is left today. When Groq is used up, another AI you have a key for helps out.
- **Weekly report:** screen time, tasks, habits and focus beside the week before.
- **PC doctor:** "Why is my laptop slow?" finds the cause and shows what helps.
- **From the iPhone:** JARVIS 1.21.0 there can use all of this too: build a game and play it on the phone, find files, set rules, connect apps.

## 1.17.1 (2026-12-29)

- The Coding Agent checks its work now. I open the page it built in a hidden window that is cut off from the internet and your files, look at it, and send it back up to three times when something is wrong. A cube that is really a flat square no longer gets through. The AI you picked gets two pictures of that page, nothing else from your screen.
- It remembers its last three tasks, so you can simply say what is wrong: "The colours are ugly".
- It thinks longer, and it can no longer replace your files with a note instead of code.
- Only web pages are opened this way. Other programs are checked for typing mistakes at most, so try them yourself.

## 1.17.0 (2026-12-29)

- See your iPhone's screen here, live, whichever app is open on it: say "Show me my iPhone", or use Settings, iPhone, "Show my iPhone", or the tray menu. You start it on the iPhone yourself with Start Broadcast. The video comes straight from your iPhone, encrypted, and is not saved.
- From that window, or by voice, you can send texts, links and commands to the iPhone: "Tell my iPhone to set a timer for 10 minutes". A text lands on its clipboard and a link opens. iOS lets this happen only while JARVIS is open there, so otherwise it waits.
- Tapping and typing on the iPhone from here is not possible, because iOS does not let any app do that.
- The iPhone app needs version 1.19.0 and its new IPA.
- The Coding Agent now builds real files: games, websites, scripts and programs. Each project gets its own folder in Documents, JARVIS Projects, and the Agents tab has buttons to open it. Say "Build me a snake game", or give it a task in the Agents tab. It cannot run or test what it builds, and it can only write in that folder.
- When an agent has finished, JARVIS asks whether to say what it answered. Say yes or no, or ask later: "What did the agent say?"

## 1.16.0 (2026-12-29)

- The live screen on your iPhone is real video now: about 50 pictures a second instead of 30 when measured on a laptop, with about a tenth of the data, so it also stays smooth away from home. The iPhone app needs version 1.18.0 or newer. A computer or iPhone that cannot do it goes on with pictures as before.
- The installer is larger, because the free video tool ffmpeg comes with it.

## 1.15.1 (2026-12-29)

- The live screen on your iPhone is faster again: up to 30 pictures a second at home, and it finds the right size for a slower connection sooner. The iPhone app needs version 1.17.1 or newer.

## 1.15.0 (2026-12-29)

- The live screen on your iPhone is much faster: it comes as one stream instead of single pictures, and fits its sharpness to the connection. The iPhone app needs version 1.17.0 or newer.
- "Groq is asking us to slow down" appears far less. Each question sends much less, other Groq models take over when one has reached its limit, and otherwise he waits up to 40 seconds and goes on by himself.
- With Groq he looks at one picture of the screen instead of three, because Groq's free plan allows little per minute.

## 1.14.0 (2026-12-28)

- Live screen: when you ask about your screen, he watches it live instead of taking one picture. He goes on for 5 minutes after your last question, so he also sees what changes. A small live panel shows it, with a Stop button.
- "Watch my screen and tell me when the download is finished": he keeps looking and speaks up by himself, for up to an hour.
- Your iPhone can show this screen live, also above the touchpad. The iPhone app needs version 1.14.0 or newer.

## 1.13.1 (2026-12-28)

- In Ukrainian, German and Spanish, the list after "Still needed" on the home screen is now translated completely.

## 1.13.0 (2026-12-28)

- The iPhone can speak with the JARVIS voice too: this computer makes the speech and sends it over the encrypted link. Download the voice here first, in Settings, under AI and voice. The iPhone app needs version 1.13.0 or newer.

## 1.12.0 (2026-12-28)

- The JARVIS voice: a voice of his own that is free, has no limit and needs no key. This computer makes it, so it also works without internet. Choose it in Settings, under AI and voice, and download it once (94 MB).
- Seven ways to sound: Gentleman, Butler, Assistant, George, Fable, Daniel and Lewis. Press "Hear him" to compare them. They speak English only; other languages are shown as text.

## 1.11.0 (2026-12-28)

- Quiet mode: press the button, choose how long, and he is silent and shows no pop-ups. Afterwards he tells you what you missed. You can also say "quiet mode for 45 minutes" or "quiet mode until 10:30".
- Languages: the buttons, his fixed lines and clear commands also work in Ukrainian, German and Spanish. Choose one in Settings, under General.
- Welcome tour: on the first start he introduces himself and helps with keys, microphone and iPhone. You find it again in Settings, under General.
- Performance guard: he warns you when memory runs short, says which programs use the most, and you can close them in the tab This computer.
- Clipboard history: find texts you copied in the last 7 days. It is off until you switch it on, stays encrypted on this computer, and leaves out passwords he recognises.
- Voice shortcuts: the Workflows tab is now called Shortcuts, with ready ideas and a list of steps to choose from. Say "what are my shortcuts" or "delete the shortcut game time".

## 1.10.1 (2026-12-28)

- When the graphics card drops out, the window stays dark and readable. Before, the background turned white.

## 1.10.0 (2026-12-28)

- Accent settings: choose your accent, test how well he understands you, let him wait longer when you pause, and tell him which words he always gets wrong.
- Screen time: see how long you use each program, and get a reminder at a daily limit you choose. It is off until you start it, and stays on this computer.
- The map shows the live world: the space station moving in real time, the earthquakes of the last day, and where it is day and night.
- Theme maker: describe a theme, such as "make a theme like a sunset over Tokyo", or choose the colours yourself in Settings, under General.

## 1.9.1 (2026-12-28)

- He finds the right part of his guide more often, because "theme" and "themes" or "update" and "updates" now count as the same word, and so do "phone" and "iPhone".

## 1.9.0 (2026-12-28)

- JARVIS knows himself: ask how something works, what he can do or where a setting is, and he looks it up in his own guide.
- He knows this changelog: ask "what's new in this version" or "what changed in 1.7". It is also in Settings, under Updates.
- He knows that his code is worked on in the Claude app. Say "ask Claude to" and what you want changed: he writes the request, copies it and opens Claude, and you paste and send it.

## 1.8.1 (2026-12-28)

- Clear data also removes the alerts for the iPhone, the list of files waiting for it and the open document, and its warning names everything that goes.

## 1.8.0 (2026-12-27)

- The iPhone can be a touchpad, keyboard and presenter for this computer. This is off until you allow it.
- Documents: open a PDF, a photo of a page or a text file and ask about it.
- Habits with streaks and a chart.
- An evening review of what you finished, what is left and what tomorrow brings.
- An interpreter that translates both ways between two languages.
- Three personalities and ready-made wishes such as "Short and friendly", in the Memory tab.

## 1.7.0 (2026-12-27)

- Send files between the iPhone and this computer.
- Alerts on the iPhone, for example for a low battery or a finished agent.
- Time travel on the map, with the borders of earlier centuries.
- Your own routines: "When I say good night, set the volume to 10 and pause the music".
- Memory suggestions, kept only when you agree.

## 1.6.2 (2026-12-27)

- Minimise every window, or one program, and bring them back.

## 1.6.1 (2026-12-27)

- A Windows notification appears when the iPhone takes a picture of this screen, even while JARVIS is hidden.

## 1.6.0 (2026-12-27)

- One map from the whole universe down to quarks.
- The iPhone can look at this computer's screen, if you allow it.

## 1.5.0 (2026-12-27)

- A live map that follows what JARVIS is talking about.
- He can look at your screen when you ask, if you allow it.
- Wake words of your own.

## 1.4.1 (2026-12-27)

- He asks before risky buttons by their real name, so "click all" can no longer press "Delete all" unasked.

## 1.4.0 (2026-12-27)

- He can press buttons in other programs, if you allow it.
- Six new colour themes.

## 1.3.0 (2026-12-27)

- A new look with a living core and a ring that shows your day.

## 1.2.5 (2026-12-27)

- The iPhone app works away from home through Tailscale.

## 1.2.4 (2026-12-27)

- He understands speech better: you can choose the speech language, and he knows the names of your apps.

## 1.2.3 (2026-12-27)

- Pair an iPhone in Settings.

## 1.2.2 (2026-12-27)

- He checks whether a program really closed, and says so if it did not.
- Computer control, off until you allow it: list windows, read, click, type and press keys.
- Clear data in Settings.

## 1.2.1 (2026-12-27)

- Reminders are no longer cut off or lost, and a bad web page can no longer freeze him.

## 1.2.0 (2026-12-27)

- Clear commands work at once and without any key.
- Repeating reminders, snooze, focus sessions, a daily briefing, the news and a weather tab.
- A memory map, a small floating orb, sounds and colour themes.
- Backups of everything he knows.

## 1.1.0 (2026-12-26)

- Every tab and button works with real data.
- Choose the AI (Claude, Groq, Gemini or OpenAI) and the voice (ElevenLabs or Fish Audio).
- The installer updates JARVIS in place and keeps keys, settings and memory.

## 1.0.0 (2026-12-26)

- The first version: a voice assistant with tools, memory and the home screen.
