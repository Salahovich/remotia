import { expect, test } from 'vitest'
import { appName } from '../src/main/apps'

test('names apps the way people do', () => {
  expect(appName('ms-teams.exe')).toBe('Microsoft Teams')
  expect(appName('Zoom.exe')).toBe('Zoom')
  expect(appName('ffmpeg.exe')).toBe('Ffmpeg')
})
