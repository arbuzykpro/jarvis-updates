import { contextBridge, ipcRenderer } from 'electron'
import type { EyeOrder } from '../shared/watch'

const eye = {
  ready: () => ipcRenderer.send('eye:ready'),
  lost: () => ipcRenderer.send('eye:lost'),
  frame: (jpeg: Uint8Array) => ipcRenderer.send('eye:frame', jpeg),
  onOrder: (listener: (order: EyeOrder) => void) => void ipcRenderer.on('eye:order', (_e, order: EyeOrder) => listener(order))
}
export type EyeApi = typeof eye
contextBridge.exposeInMainWorld('eye', eye)
