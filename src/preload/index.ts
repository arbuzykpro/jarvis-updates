import { contextBridge, ipcRenderer } from 'electron'
import type { AppEvent, JarvisApi } from '../shared/types'

const api: JarvisApi = {
  init: () => ipcRenderer.invoke('init'),
  ready: () => ipcRenderer.send('ready'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  saveKeys: (keys) => ipcRenderer.invoke('keys:save', keys),
  removeKeys: (names) => ipcRenderer.invoke('keys:remove', names),
  testKeys: (names) => ipcRenderer.invoke('keys:test', names),
  listener: () => ipcRenderer.invoke('listener'),
  downloadVoice: () => ipcRenderer.send('voice:download'),
  tryVoice: () => ipcRenderer.send('voice:try'),
  sendText: (text) => ipcRenderer.send('chat:text', text),
  sendVoice: (wav) => ipcRenderer.send('chat:voice', wav),
  hear: (wav) => ipcRenderer.invoke('hear', wav),
  played: (turn) => ipcRenderer.send('chat:played', turn),
  cancel: (spoken) => ipcRenderer.send('chat:cancel', spoken),
  requestMicrophone: () => ipcRenderer.invoke('microphone:request'),
  snapshot: () => ipcRenderer.invoke('snapshot'),
  change: (change) => ipcRenderer.invoke('change', change),
  tell: (what) => ipcRenderer.send('tell', what),
  document: (doc) => ipcRenderer.invoke('document', doc),
  askDocument: (question) => ipcRenderer.send('document:ask', question),
  interpret: (pair) => ipcRenderer.send('interpret', pair),
  findPlace: (name) => ipcRenderer.invoke('map:find', name),
  checkForUpdates: () => ipcRenderer.send('update:check'),
  installUpdate: () => ipcRenderer.send('update:install'),
  editPersonality: () => ipcRenderer.send('personality:edit'),
  openLink: (link) => ipcRenderer.send('link:open', link),
  windowAction: (action) => ipcRenderer.send('window:action', action),
  focus: () => ipcRenderer.send('focus'),
  programs: () => ipcRenderer.invoke('programs'),
  closeProgram: (process) => ipcRenderer.invoke('program:close', process),
  clips: () => ipcRenderer.invoke('clips'),
  clip: (action, id) => ipcRenderer.invoke('clip', { action, id }),
  toured: (done) => ipcRenderer.send('toured', done),
  quiet: (minutes) => ipcRenderer.send('quiet', minutes),
  backup: (action) => ipcRenderer.invoke('backup', action),
  phone: (action) => ipcRenderer.invoke('phone', action),
  onEvent: (listener) => void ipcRenderer.on('event', (_e, event: AppEvent) => listener(event))
}

contextBridge.exposeInMainWorld('jarvis', api)
