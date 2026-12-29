import { contextBridge, ipcRenderer } from 'electron'
import type { IphoneTexts, MirrorPart } from '../shared/mirror'

const on = <T>(name: string) => (listener: (value: T) => void) => void ipcRenderer.on(name, (_e, value: T) => listener(value))
const iphone = {
  ready: () => ipcRenderer.send('iphone:ready'),
  whole: () => ipcRenderer.send('iphone:whole'),
  top: (on: boolean) => ipcRenderer.send('iphone:top', on),
  post: (kind: 'send' | 'ask', text: string): Promise<string> => ipcRenderer.invoke('iphone:post', { kind, text }),
  onStart: on<{ texts: IphoneTexts; theme: Record<string, string> }>('iphone:start'),
  onLive: on<boolean>('iphone:live'),
  onPart: on<MirrorPart>('iphone:part')
}
export type IphoneApi = typeof iphone
contextBridge.exposeInMainWorld('iphone', iphone)
