import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import koffi from 'koffi'

/** The camera other apps see. The work happens in native/camera. */
export class VirtualCamera {
  private readonly library
  private readonly writePicture: (rgba: Uint8Array) => void
  private readonly readerId: () => number

  constructor(source: string, dataDir: string) {
    // Apps keep the file open while they use the camera, so every version gets
    // its own copy and an update never has to replace one that is in use.
    const version = createHash('sha256').update(readFileSync(source)).digest('hex').slice(0, 12)
    const path = join(dataDir, `remotia-camera-${version}.dll`)
    if (!existsSync(path)) {
      mkdirSync(dataDir, { recursive: true })
      copyFileSync(source, path)
    }
    this.library = koffi.load(path)
    const register = this.library.func('int DllRegisterServer()')
    const result = register() as number
    if (result < 0) throw new Error(`Windows refused the camera (0x${(result >>> 0).toString(16)})`)
    if (!this.library.func('bool cameraOpen()')()) throw new Error('The camera could not start')
    this.writePicture = this.library.func('void cameraWrite(const uint8_t *rgba)') as never
    this.readerId = this.library.func('uint32_t cameraReader()') as never
  }

  /** Takes 1280 by 720 pixels in RGBA. */
  write(rgba: Uint8Array): void {
    if (rgba.byteLength !== 1280 * 720 * 4) throw new RangeError('Wrong picture size')
    this.writePicture(rgba)
  }

  /** The process that is using the camera, if any. */
  get reader(): number | undefined {
    return this.readerId() || undefined
  }

  close(): void {
    this.library.func('void cameraClose()')()
  }
}
