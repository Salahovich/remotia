/** Chromium only, so TypeScript does not know it. */
declare class MediaStreamTrackProcessor {
  constructor(options: { track: MediaStreamTrack })
  readonly readable: ReadableStream<VideoFrame>
}
