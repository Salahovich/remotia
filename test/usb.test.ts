import { expect, test } from 'vitest'
import { listReader } from '../src/core/usb'

const list = (text: string): string => text.length.toString(16).padStart(4, '0') + text

test('reads lists that arrive in pieces', () => {
  const read = listReader()
  const text = list('abc\tdevice\n') + list('')
  expect(read(text.slice(0, 6))).toEqual([])
  expect(read(text.slice(6))).toEqual(['abc\tdevice\n', ''])
})

test('ignores the line ends Windows adds, which the lengths do not count', () => {
  const read = listReader()
  expect(read(list('abc\tdevice\n').replace('\n', '\r\n') + list('x\n'))).toEqual(['abc\tdevice\n', 'x\n'])
})

test('gives up when it is out of step, instead of waiting forever', () => {
  expect(listReader()('error: no server\n')).toBeUndefined()
})
