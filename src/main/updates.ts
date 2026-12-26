import updaterModule, { type AppUpdater } from 'electron-updater'
import { app, net } from 'electron'
import type { AppEvent, Settings, UpdateStatus } from '../shared/types'

/** Only filled in builds made for the automated update test. */
declare const __TEST_FEED__: string

const EVERY = 6 * 60 * 60_000
type Reason = 'background' | 'user' | 'installer'

/** Looks for new versions in the user's GitHub repository, checks their checksum and installs them over the current one. */
export class Updates {
  status: UpdateStatus = { state: app.isPackaged ? 'idle' : 'unsupported', version: app.getVersion(), next: '', percent: 0, message: '' }
  private readonly updater: AppUpdater | null = app.isPackaged ? updaterModule.autoUpdater : null
  private reason: Reason = 'background'

  constructor(private readonly settings: () => Settings, private readonly emit: (event: AppEvent) => void) {
    const u = this.updater
    if (!u) return
    u.logger = null
    u.autoDownload = true
    u.autoInstallOnAppQuit = true
    u.on('download-progress', (p) => this.set({ state: 'downloading', percent: Math.round(p.percent) }))
    u.on('update-available', (info) => {
      this.set({ state: 'downloading', next: info.version, percent: 0 })
      if (this.reason !== 'background') this.say(`Version ${info.version} is available. I'm downloading it now.`)
    })
    u.on('update-not-available', () => {
      this.set({ state: 'current' })
      if (this.reason !== 'background') this.say(`JARVIS ${this.status.version} is already up to date.`)
    })
    u.on('update-downloaded', (info) => {
      this.set({ state: 'ready', next: info.version, percent: 100 })
      // Starting the installer was already a request to update.
      if (this.reason === 'installer') this.install()
      else this.emit({ type: 'notice', message: `Version ${info.version} is ready. It installs when you quit, or now.`, action: 'restart' })
    })
    u.on('error', () => this.failed())
    this.applySource()
    setTimeout(() => void this.check('background'), 15_000)
    setInterval(() => void this.check('background'), EVERY)
  }

  /** Called at the start and whenever the repository changes in Settings. */
  applySource(): void {
    const [owner, repo] = this.settings().updateRepo.split('/')
    if (!this.updater) return
    if (__TEST_FEED__) this.updater.setFeedURL({ provider: 'generic', url: __TEST_FEED__ })
    else if (owner && repo) this.updater.setFeedURL({ provider: 'github', owner, repo })
    else { this.set({ state: 'unset', message: '' }); return }
    if (this.status.state === 'unset') this.set({ state: 'idle' })
  }

  async check(reason: Reason): Promise<void> {
    if (!this.updater) { if (reason !== 'background') this.say('Updates work in the installed app, not while running from the source.'); return }
    if (this.status.state === 'unset') {
      if (reason === 'installer') this.emit({ type: 'notice', message: `JARVIS ${this.status.version} is installed, and this installer has nothing newer. To find new versions online, add your update repository in Settings.`, action: 'settings' })
      else if (reason === 'user') this.say('Add your update repository first, then I can look for new versions.')
      return
    }
    if (this.status.state === 'ready') { if (reason === 'installer') this.install(); return }
    // A request from the user takes over a check that is already running.
    if (reason !== 'background' || !['checking', 'downloading'].includes(this.status.state)) this.reason = reason
    if (['checking', 'downloading'].includes(this.status.state)) return
    this.set({ state: 'checking', message: '' })
    try {
      const result = await this.updater.checkForUpdates()
      await result?.downloadPromise
    } catch { this.failed() }
  }

  install(): void {
    if (this.status.state === 'ready') this.updater?.quitAndInstall(true, true)
  }

  private failed(): void {
    if (this.status.state === 'failed') return
    const message = net.isOnline() ? 'I could not find new versions there. Check the repository name, and that it has a published release with latest.yml.' : 'I could not look for a new version, because this computer is offline.'
    this.set({ state: 'failed', message })
    if (this.reason !== 'background') this.say(`JARVIS ${this.status.version} is installed. ${message}`)
  }
  private say(message: string): void { this.emit({ type: 'notice', message }) }
  private set(patch: Partial<UpdateStatus>): void {
    this.status = { ...this.status, ...patch }
    this.emit({ type: 'update', update: this.status })
  }
}
