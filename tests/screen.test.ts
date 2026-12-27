import type { BrowserWindow } from 'electron'
import { expect, test, vi } from 'vitest'
import { captureForPhone } from '../src/main/screen'

vi.mock('electron', () => ({ desktopCapturer: {}, screen: {} }))

const window = (state: { destroyed?: boolean; visible?: boolean; minimized?: boolean; focused?: boolean } = {}) => ({
  isDestroyed: () => state.destroyed ?? false, isVisible: () => state.visible ?? true,
  isMinimized: () => state.minimized ?? false, isFocused: () => state.focused ?? true
}) as BrowserWindow

test.each([
  ['in front', {}, false],
  ['hidden', { visible: false }, true],
  ['minimised', { minimized: true }, true],
  ['behind another program', { focused: false }, true],
  ['gone', { destroyed: true }, true]
])('a picture for the iPhone is always announced: window %s', async (_name, state, outside) => {
  const steps: unknown[] = []
  const picture = await captureForPhone(window(state), (message, out) => steps.push(message, out), async () => { steps.push('taken'); return Buffer.from('jpeg') })
  expect(picture.toString()).toBe('jpeg')
  // Only after the picture, or the notification would be in it.
  expect(steps).toEqual(['taken', 'Your iPhone just took one picture of this screen.', outside])
})
test('nothing is announced when no picture was taken, and none is sent when it cannot be announced', async () => {
  const tell = vi.fn()
  await expect(captureForPhone(window(), tell, async () => { throw new Error('No screen') })).rejects.toThrow('No screen')
  expect(tell).not.toHaveBeenCalled()
  await expect(captureForPhone(window(), () => { throw new Error('No notice') }, async () => Buffer.from('x'))).rejects.toThrow('No notice')
})
