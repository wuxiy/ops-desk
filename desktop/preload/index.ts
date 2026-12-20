import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge } from '../../core/commands.ts'

const bridge: Bridge = {
  begin: () => ipcRenderer.invoke('opsdesk:begin'),
  confirmTarget: (expected, observed) => ipcRenderer.invoke('opsdesk:confirmTarget', expected, observed),
  preview: (ticket, target) => ipcRenderer.invoke('opsdesk:preview', ticket, target),
  invalidate: () => ipcRenderer.invoke('opsdesk:invalidate'),
  copyPreview: id => ipcRenderer.invoke('opsdesk:copyPreview', id),
  copyHandoff: request => ipcRenderer.invoke('opsdesk:copyHandoff', request),
}
contextBridge.exposeInMainWorld('opsDesk', bridge)
