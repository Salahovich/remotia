import { expect, test } from 'vitest'
import { listReader, readPhones } from '../src/core/usb'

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

test('reads phones, also without a serial number', () => {
  const list = [
    'R58M12  device product:a model:Pixel_9 device:b transport_id:1',
    '(no serial number)     device product:CPH2825 model:CPH2825 device:OP62B1L1 transport_id:2',
    'R58M13  unauthorized transport_id:3',
    'R58M14  offline transport_id:4',
    '',
  ].join('\n')
  expect(readPhones(list)).toEqual([
    { id: '1', status: 'device', model: 'Pixel 9' },
    { id: '2', status: 'device', model: 'CPH2825' },
    { id: '3', status: 'unauthorized', model: 'Phone' },
  ])
})
