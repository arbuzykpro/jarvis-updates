/** The apps that can be connected. The iPhone app has the same list. */
export type AppAction = 'read' | 'search' | 'send' | 'add' | 'done' | 'play' | 'pause' | 'next' | 'control'
export interface AppField { id: string; label: string; secret?: boolean; optional?: boolean }
export interface AppInfo { id: string; name: string; group: AppGroup; about: string; steps: string; help: string; fields: AppField[]; actions: AppAction[]; example: string; words?: string[] }
export const APP_GROUPS = ['Mail and calendar', 'Video and music', 'Tasks and notes', 'Messages', 'Games', 'Home and more'] as const
export type AppGroup = (typeof APP_GROUPS)[number]

const secret = (id: string, label: string): AppField => ({ id, label, secret: true })
const plain = (id: string, label: string, optional = false): AppField => ({ id, label, ...(optional ? { optional } : {}) })
const mail = (id: string, name: string, help: string, steps: string, words: string[]): AppInfo => ({ id, name, group: 'Mail and calendar', about: 'Reads new mail, searches it and sends mail after your yes.', steps, help, fields: [plain('user', 'Email address'), secret('password', 'App password')], actions: ['read', 'search', 'send'], example: `Read my ${words[0]}`, words })
const calendar = (id: string, name: string, help: string, steps: string): AppInfo => ({ id, name, group: 'Mail and calendar', about: 'Tells you what is coming up. It can only read.', steps, help, fields: [secret('url', 'Secret address (ends in .ics)')], actions: ['read', 'search'], example: `What is on my ${name}?` })

export const APPS: AppInfo[] = [
  mail('gmail', 'Gmail', 'https://myaccount.google.com/apppasswords', 'Google gives apps a password of their own. Switch on 2-Step Verification, open the page, type JARVIS and copy the 16 letters. School accounts do not allow it.', ['Gmail', 'google mail']),
  mail('icloud', 'iCloud Mail', 'https://account.apple.com/account/manage', 'Open the page, choose App-Specific Passwords, make one called JARVIS and copy it.', ['iCloud mail', 'icloud']),
  mail('yahoo', 'Yahoo Mail', 'https://login.yahoo.com/account/security', 'Open the page, choose Generate app password, call it JARVIS and copy it.', ['Yahoo mail', 'yahoo']),
  calendar('google-calendar', 'Google Calendar', 'https://calendar.google.com/calendar/u/0/r/settings', 'On the left, choose your calendar, scroll to Integrate calendar and copy the secret address in iCal format.'),
  calendar('outlook-calendar', 'Outlook Calendar', 'https://outlook.live.com/calendar/0/options/calendar/SharedCalendars', 'Under Publish a calendar, choose yours with all details, press Publish and copy the ICS link.'),
  calendar('apple-calendar', 'Apple Calendar', 'https://www.icloud.com/calendar', 'Press the share icon beside a calendar, switch on Public Calendar and copy the link. Anybody with that link can read it.'),
  { id: 'youtube', name: 'YouTube', group: 'Video and music', about: 'Finds and opens videos, and tells you what your channels have uploaded.', steps: 'Open the page, create a project, enable the YouTube Data API v3 and create an API key. It is free.', help: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com', fields: [secret('key', 'API key'), plain('channels', 'Channels, for example @MrBeast, @mkbhd', true)], actions: ['read', 'search', 'play'], example: 'Play lofi music on YouTube' },
  { id: 'spotify', name: 'Spotify', group: 'Video and music', about: 'Plays what you ask for and says what is playing. Spotify needs Premium for this.', steps: 'Open the page, create an app, tick Web API and enter http://127.0.0.1:47831/callback as the redirect address. Then copy the Client ID. After Connect, Spotify asks for your permission in the browser.', help: 'https://developer.spotify.com/dashboard', fields: [plain('client', 'Client ID')], actions: ['read', 'play', 'pause', 'next'], example: 'Play Blinding Lights on Spotify' },
  { id: 'lastfm', name: 'Last.fm', group: 'Video and music', about: 'Tells you what you have listened to.', steps: 'Open the page, fill in only the name and copy the API key.', help: 'https://www.last.fm/api/account/create', fields: [plain('user', 'User name'), secret('key', 'API key')], actions: ['read'], example: 'What did I listen to on Last.fm?', words: ['last.fm', 'last fm', 'lastfm'] },
  { id: 'todoist', name: 'Todoist', group: 'Tasks and notes', about: 'Reads, adds and finishes tasks.', steps: 'Open the page, choose Developer and copy the API token.', help: 'https://app.todoist.com/app/settings/integrations/developer', fields: [secret('token', 'API token')], actions: ['read', 'search', 'add', 'done'], example: 'Add buy milk tomorrow to Todoist' },
  { id: 'notion', name: 'Notion', group: 'Tasks and notes', about: 'Finds pages and adds new ones.', steps: 'Open the page, create an internal integration and copy its secret. Then open a page in Notion and add the integration there under Connections. New pages go into that page.', help: 'https://www.notion.so/profile/integrations', fields: [secret('token', 'Integration secret')], actions: ['read', 'search', 'add'], example: 'Search Notion for homework' },
  { id: 'trello', name: 'Trello', group: 'Tasks and notes', about: 'Reads your boards and adds cards.', steps: 'Open the page, create a Power-Up, make an API key and press the Token link beside it.', help: 'https://trello.com/power-ups/admin', fields: [secret('key', 'API key'), secret('token', 'Token'), plain('board', 'Name of the board')], actions: ['read', 'add'], example: 'Add fix the bike to Trello' },
  { id: 'github', name: 'GitHub', group: 'Tasks and notes', about: 'Reads your notifications and finds projects.', steps: 'Open the page, make a classic token, tick only notifications and copy it.', help: 'https://github.com/settings/tokens/new?description=JARVIS&scopes=notifications', fields: [secret('token', 'Token')], actions: ['read', 'search'], example: 'What is new on GitHub?' },
  { id: 'discord', name: 'Discord', group: 'Messages', about: 'Sends messages to one channel after your yes. Discord does not let apps read your chats.', steps: 'In your server, open the settings of a channel, then Integrations, Webhooks, New Webhook, Copy Webhook URL.', help: 'https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks', fields: [secret('url', 'Webhook URL')], actions: ['send'], example: 'Send I am online to Discord' },
  { id: 'telegram', name: 'Telegram', group: 'Messages', about: 'Sends messages through your own bot, and reads what is written to it.', steps: 'Write /newbot to BotFather, copy the token, then write any message to your new bot before you press Connect.', help: 'https://t.me/BotFather', fields: [secret('token', 'Bot token')], actions: ['read', 'send'], example: 'Send hello to Telegram' },
  { id: 'slack', name: 'Slack', group: 'Messages', about: 'Sends messages to one channel after your yes.', steps: 'Open the page, create an app, switch on Incoming Webhooks, add one to a channel and copy its address.', help: 'https://api.slack.com/apps', fields: [secret('url', 'Webhook URL')], actions: ['send'], example: 'Send I am late to Slack' },
  { id: 'bluesky', name: 'Bluesky', group: 'Messages', about: 'Reads your notifications and posts after your yes.', steps: 'Open the page, add an app password called JARVIS and copy it.', help: 'https://bsky.app/settings/app-passwords', fields: [plain('user', 'Handle, for example me.bsky.social'), secret('password', 'App password')], actions: ['read', 'send'], example: 'What is new on Bluesky?' },
  { id: 'steam', name: 'Steam', group: 'Games', about: 'Tells you what you have played, and which friends are online.', steps: 'Open the page and copy the key (any domain name will do). Your Steam ID has 17 digits and is in your account details. Your profile must be public.', help: 'https://steamcommunity.com/dev/apikey', fields: [secret('key', 'Web API key'), plain('user', 'Steam ID (17 digits)')], actions: ['read'], example: 'What did I play on Steam?' },
  { id: 'chess', name: 'Chess.com', group: 'Games', about: 'Tells you your ratings and results.', steps: 'Only your user name is needed, no password.', help: 'https://www.chess.com/settings', fields: [plain('user', 'User name')], actions: ['read'], example: 'What is my rating on Chess.com?', words: ['chess.com', 'chess com'] },
  { id: 'lichess', name: 'Lichess', group: 'Games', about: 'Tells you your ratings and how many games you have played.', steps: 'Only your user name is needed, no password.', help: 'https://lichess.org/account/profile', fields: [plain('user', 'User name')], actions: ['read'], example: 'How am I doing on Lichess?' },
  { id: 'home', name: 'Home Assistant', group: 'Home and more', about: 'Switches lamps and other devices, and says how they are.', steps: 'In Home Assistant, open your profile, Security, and make a long-lived access token.', help: 'https://my.home-assistant.io/redirect/profile_security/', fields: [plain('url', 'Address, for example http://homeassistant.local:8123'), secret('token', 'Access token')], actions: ['read', 'control'], example: 'Turn off the desk lamp with Home Assistant' },
  { id: 'feed', name: 'News feeds (RSS)', group: 'Home and more', about: 'Reads the newest from any website with a feed.', steps: 'Copy the address of the feed. Many websites have one under /feed or /rss.', help: 'https://en.wikipedia.org/wiki/RSS', fields: [plain('url', 'Address of the feed')], actions: ['read', 'search'], example: 'Read my feed', words: ['feed', 'rss'] },
  { id: 'ntfy', name: 'ntfy', group: 'Home and more', about: 'Sends notices to any phone with the free ntfy app.', steps: 'Install ntfy on the phone, subscribe to a topic with a name nobody can guess, and enter that name here.', help: 'https://docs.ntfy.sh/subscribe/phone/', fields: [secret('topic', 'Topic')], actions: ['send'], example: 'Send dinner is ready to ntfy' },
  { id: 'webhook', name: 'Webhook (Zapier, Make, IFTTT)', group: 'Home and more', about: 'Hands a text to thousands of other apps through Zapier, Make or IFTTT.', steps: 'Create a flow there that starts with a webhook, and copy its address.', help: 'https://zapier.com/apps/webhook/integrations', fields: [secret('url', 'Webhook address')], actions: ['send'], example: 'Send start to my webhook', words: ['webhook', 'zapier', 'ifttt'] }
]
export const APP_IDS = APPS.map((a) => a.id)
export const appOf = (id: string): AppInfo | undefined => APPS.find((a) => a.id === id)
const namesOf = (a: AppInfo) => [a.name, a.id, ...(a.words ?? [])].map((n) => n.toLowerCase())
export const findApp = (name: string): AppInfo | undefined => { const n = name.toLowerCase().replace(/^(?:my|the) /, '').trim(); return APPS.find((a) => namesOf(a).includes(n)) ?? APPS.find((a) => n.length > 3 && namesOf(a).some((x) => x.includes(n))) }

export interface AppRequest { app: string; action: AppAction; text: string; to?: string }
const APP = `(${APPS.flatMap(namesOf).sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`
const re = (source: string) => new RegExp(`^${source.replace('APP', () => APP)}$`, 'i')
const PATTERNS: [RegExp, AppAction, app: number, text: number][] = [
  [re('(?:play|put on) (.{2,120}?) (?:on|in|with|from) (?:my )?APP'), 'play', 2, 1],
  [re('(?:pause|stop) (?:my |the music on )?APP'), 'pause', 1, 0], [re('(?:resume|continue|play) (?:my )?APP'), 'play', 1, 0],
  [re('(?:skip|next)(?: song| track| the song)? (?:on|in) (?:my )?APP'), 'next', 1, 0],
  [re('(?:search|look in|look through) (?:my )?APP for (.{2,120})'), 'search', 1, 2], [re('(?:search|look|find) (?:for )?(.{2,120}?) (?:on|in) (?:my )?APP'), 'search', 2, 1],
  [re('(?:add|put) (.{2,300}?) (?:to|on|in|into) (?:my )?APP'), 'add', 2, 1],
  [re('(?:complete|finish|tick off|check off|mark) (.{2,200}?)(?: as done)? (?:on|in) (?:my )?APP'), 'done', 2, 1],
  [re('(?:send|post|write|say) (.{1,1000}?) (?:to|on|in|via|with) (?:my )?APP'), 'send', 2, 1],
  [re('((?:turn|switch) (?:on|off) .{2,80}?) (?:with|in|on|via) (?:my )?APP'), 'control', 2, 1],
  [re("(?:check|read|open up|show(?: me)?)(?: me)? (?:my |the )?(?:new |unread |latest |newest )?(?:notifications on |news on |messages (?:on|in) |tasks (?:on|in) |e?mails? (?:on|in|from) )?(?:my )?APP(?: e?mails?| messages| tasks| inbox| notifications| calendar)?"), 'read', 1, 0],
  [re("what(?:'s| is| are| did i| do i have)(?: new| up| on| coming up| playing| there| my ratings?| my tasks?| play| listen to| have)?(?: on| in| to on) (?:my )?APP(?: today| now| right now)?"), 'read', 1, 0],
  [re('how am i doing on APP'), 'read', 1, 0]
]
/** Clear wishes about an app: "Play lofi on YouTube", "Search Gmail for tickets". */
export function readApp(sentence: string): AppRequest | null {
  const s = sentence.trim().replace(/[.!?]+$/, '')
  for (const [pattern, action, app, text] of PATTERNS) {
    const m = pattern.exec(s), info = m && findApp(m[app]!)
    if (info && info.actions.includes(action)) return { app: info.id, action, text: text ? m[text]!.trim() : '' }
  }
  return null
}
