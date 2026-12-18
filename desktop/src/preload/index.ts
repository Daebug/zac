import { contextBridge, ipcRenderer } from 'electron'

// The only bridge between the window and the main process (see src/shared/api.ts)
contextBridge.exposeInMainWorld('zac', {
  call: (method: string, arg?: unknown) => ipcRenderer.invoke('zac', method, arg),
  onChanged: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('zac:changed', listener)
    return () => { ipcRenderer.removeListener('zac:changed', listener) }
  },
})
