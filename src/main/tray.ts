import { join } from 'node:path'
import { Menu, nativeImage, Tray } from 'electron'

interface TrayOptions {
  /** Folder with the tray images. */
  resources: string
  onOpen: () => void
  onQuit: () => void
}

/** The icon beside the clock. Its light is red while an app is watching, as on a real camera. */
export class TrayIcon {
  private readonly tray: Tray
  private readonly images

  constructor(private readonly options: TrayOptions) {
    const image = (name: string) => nativeImage.createFromPath(join(options.resources, `${name}.png`))
    this.images = { idle: image('tray'), live: image('tray-live') }
    this.tray = new Tray(this.images.idle)
    this.tray.on('click', options.onOpen)
    this.update()
  }

  update(watchedBy?: string): void {
    const status = watchedBy ? `On air in ${watchedBy}` : undefined
    this.tray.setImage(watchedBy ? this.images.live : this.images.idle)
    this.tray.setToolTip(status ? `Remotia: ${status}` : 'Remotia')
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        ...(status ? [{ label: status, enabled: false }] : []),
        { label: 'Open Remotia', click: this.options.onOpen },
        { type: 'separator' },
        { label: 'Quit Remotia', click: this.options.onQuit },
      ]),
    )
  }

  destroy(): void {
    this.tray.destroy()
  }
}
