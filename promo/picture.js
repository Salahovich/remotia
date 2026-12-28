// What the cameras in the film see: a person at a desk, and a cat. Drawn, so nobody real is in it.
// Everything is a function of the time in seconds, on a canvas of 1280 by 720.
// No red anywhere: in the film red means that an app is watching.

const fill = (c, color, path) => {
  c.fillStyle = color
  c.beginPath()
  path(c)
  c.fill()
}
const line = (c, color, width, path) => {
  c.strokeStyle = color
  c.lineWidth = width
  c.lineCap = c.lineJoin = 'round'
  c.beginPath()
  path(c)
  c.stroke()
}
const ellipse = (x, y, rx, ry, turn = 0) => (c) => c.ellipse(x, y, rx, ry, turn, 0, 7)
const box = (x, y, w, h, r = 0) => (c) => c.roundRect(x, y, w, h, r)
const curve = (x, y, ...parts) => (c) => {
  c.moveTo(x, y)
  for (const part of parts) c.bezierCurveTo(...part)
}
const smooth = (t, from, to) => {
  const u = Math.min(1, Math.max(0, (t - from) / (to - from)))
  return u * u * (3 - 2 * u)
}

function room(c) {
  fill(c, '#a3bab6', box(0, 0, 1280, 720))
  // Window light on the wall
  fill(c, '#b7cbc5', (p) => { p.moveTo(70, 0); p.lineTo(420, 0); p.lineTo(250, 720); p.lineTo(-100, 720) })
  fill(c, '#b7cbc5', (p) => { p.moveTo(480, 0); p.lineTo(560, 0); p.lineTo(390, 720); p.lineTo(310, 720) })
  // Picture on the wall
  fill(c, '#f0ead9', box(150, 96, 196, 244, 6))
  fill(c, '#dfe5dc', box(168, 114, 160, 208, 3))
  fill(c, '#e9c46a', ellipse(268, 182, 32, 32))
  fill(c, '#5f8a80', (p) => { p.moveTo(168, 270); p.quadraticCurveTo(220, 196, 262, 262); p.quadraticCurveTo(296, 226, 328, 268); p.lineTo(328, 322); p.lineTo(168, 322) })
  // Shelf
  fill(c, '#8b6f52', box(912, 336, 330, 16, 4))
  fill(c, '#789a94', box(912, 352, 330, 10))
  const books = [['#f0ead9', 26, 128], ['#3f6474', 34, 146], ['#e2b04a', 22, 118], ['#54756c', 30, 138]]
  let x = 1096
  for (const [color, w, h] of books) { fill(c, color, box(x, 336 - h, w, h, 3)); x += w + 3 }
  // Plant
  fill(c, '#ece4d2', (p) => { p.moveTo(948, 262); p.lineTo(1034, 262); p.lineTo(1022, 336); p.lineTo(960, 336) })
  for (const [turn, size, color] of [[-1.05, 104, '#3f6f5c'], [-0.55, 138, '#4d8069'], [0, 152, '#3f6f5c'], [0.5, 134, '#5a917a'], [1.0, 98, '#4d8069']]) {
    c.save(); c.translate(991, 266); c.rotate(turn)
    fill(c, color, curve(0, 0, [-34, -size * 0.35, -26, -size * 0.8, 0, -size], [26, -size * 0.8, 34, -size * 0.35, 0, 0]))
    c.restore()
  }
}

/** `wave` is when the person lifts a hand, `quiet` when they stop talking. */
function person(c, t, { wave = -10, quiet = [] } = {}) {
  const sway = Math.sin(t * 1.15) * 7 + Math.sin(t * 0.53) * 6
  const nod = Math.sin(t * 2.1) * 3 + Math.sin(t * 0.9) * 3
  const tilt = Math.sin(t * 0.8 + 1) * 0.028
  const breath = Math.sin(t * 1.7) * 2
  const silent = quiet.some(([from, to]) => t > from && t < to)
  const skin = '#c68e66', shade = '#ab7450', hair = '#2e2723', wool = '#dba63f', fold = '#bf8b2b'

  c.save()
  c.translate(640 + sway * 0.45, breath)
  // Hair behind
  c.save(); c.translate(sway * 0.5, nod); c.rotate(tilt)
  fill(c, hair, curve(-128, 300, [-168, 420, -150, 500, -112, 540], [-40, 566, 40, 566, 112, 540], [150, 500, 168, 420, 128, 300]))
  c.restore()
  // Shoulders
  fill(c, wool, curve(-322, 740, [-318, 590, -236, 552, -120, 524], [-60, 508, 60, 508, 120, 524], [236, 552, 318, 590, 322, 740]))
  line(c, fold, 6, curve(-196, 740, [-198, 690, -204, 660, -216, 634]))
  line(c, fold, 6, curve(196, 740, [198, 690, 204, 660, 216, 634]))
  // Neck and collar
  fill(c, shade, curve(-52, 420, [-50, 480, -56, 510, -78, 528], [-40, 572, 40, 572, 78, 528], [56, 510, 50, 480, 52, 420]))
  line(c, fold, 20, curve(-86, 526, [-46, 584, 46, 584, 86, 526]))
  line(c, wool, 11, curve(-86, 522, [-46, 579, 46, 579, 86, 522]))

  c.translate(sway * 0.5, nod)
  c.rotate(tilt)
  // Head
  fill(c, skin, ellipse(-117, 318, 20, 30, 0.1))
  fill(c, skin, ellipse(117, 318, 20, 30, -0.1))
  fill(c, skin, curve(-116, 270, [-118, 380, -78, 462, 0, 464], [78, 462, 118, 380, 116, 270], [112, 150, -112, 150, -116, 270]))
  // Fringe and bun
  fill(c, hair, ellipse(6, 118, 62, 52))
  fill(c, hair, curve(-124, 312, [-150, 150, -70, 118, 4, 120], [92, 120, 146, 168, 124, 312], [116, 270, 104, 236, 70, 214], [20, 244, -60, 246, -92, 226], [-110, 250, -118, 280, -124, 312]))
  line(c, '#4a3f38', 5, curve(-60, 160, [-20, 142, 30, 142, 66, 164]))
  line(c, '#4a3f38', 5, curve(-26, 98, [0, 84, 30, 90, 40, 106]))

  // Face
  const blink = [1.3, 4.1, 6.9, 9.2, 12.6, 14.9, 17.4, 19.2, 22.7, 25.1, 27.6, 30.3].some((at) => Math.abs(t - at) < 0.075)
  const look = Math.sin(t * 0.7) * 4
  for (const side of [-1, 1]) {
    line(c, hair, 9, curve(side * 26, 268, [side * 40, 256, side * 62, 256, side * 74, 268]))
    if (blink) line(c, '#3a2c25', 6, curve(side * 34, 312, [side * 42, 318, side * 58, 318, side * 66, 312]))
    else {
      fill(c, '#fffaf0', ellipse(side * 50, 308, 21, 17))
      fill(c, '#33261f', ellipse(side * 50 + look, 308, 11, 12))
      fill(c, '#fffaf0', ellipse(side * 50 + look + 4, 303, 3.4, 3.4))
    }
    line(c, '#39434a', 6, ellipse(side * 50, 310, 39, 37))
  }
  line(c, '#39434a', 6, curve(-12, 304, [-6, 298, 6, 298, 12, 304]))
  line(c, shade, 6, curve(2, 330, [12, 348, 14, 358, -4, 360]))
  // Talking, in short phrases with a smile between them
  const phrase = Math.max(0, Math.sin(t * 1.6) + 0.55) / 1.55
  const open = silent ? 0 : Math.abs(Math.sin(t * 9.3) * 0.6 + Math.sin(t * 14.1) * 0.4) * Math.min(1, phrase * 1.6)
  if (open > 0.12) {
    fill(c, '#4c2f25', curve(-32, 398, [-16, 392, 16, 392, 32, 398], [24, 404 + 34 * open, -24, 404 + 34 * open, -32, 398]))
    fill(c, '#fffaf0', curve(-22, 397, [-10, 393, 10, 393, 22, 397], [12, 404, -12, 404, -22, 397]))
  } else line(c, '#6b4433', 7, curve(-34, 396, [-16, 412, 16, 412, 34, 396]))
  c.restore()

  // The hand
  const up = smooth(t, wave, wave + 0.4) * (1 - smooth(t, wave + 2.0, wave + 2.5))
  if (up > 0) {
    c.save()
    c.translate(930, 760 + 330 * (1 - up))
    c.rotate(0.1 + Math.sin((t - wave) * 11) * 0.13 * up)
    fill(c, fold, box(-58, -160, 116, 330, 40))
    fill(c, wool, box(-64, -174, 128, 54, 24))
    fill(c, skin, box(-40, -232, 80, 90, 30))
    fill(c, skin, box(-56, -312, 112, 112, 44))
    for (const [x, top, turn] of [[-43, -374, -0.12], [-15, -396, -0.03], [14, -392, 0.05], [42, -366, 0.15]]) {
      c.save(); c.translate(x, -270); c.rotate(turn); fill(c, skin, box(-13, top + 270, 26, -top - 230, 13)); c.restore()
    }
    c.save(); c.translate(-44, -240); c.rotate(-0.85); fill(c, skin, box(-14, -76, 28, 96, 14)); c.restore()
    line(c, shade, 4, curve(-30, -240, [-14, -262, 16, -262, 34, -246]))
    c.restore()
  }
}

/** The camera on the front of the phone. */
export function front(c, t, cues, lower = 0) {
  room(c)
  c.translate(0, lower)
  person(c, t, cues)
}

const small = () => Object.assign(document.createElement('canvas'), { width: 1280, height: 720 })
const spare = globalThis.document && small()
const rough = globalThis.document && Object.assign(small(), { width: 176, height: 99 })
/** The camera in the laptop: from below, dark, coarse, and slow. */
export function laptop(c, time) {
  const t = Math.floor(time * 10) / 10
  const big = spare.getContext('2d')
  big.setTransform(1.25, 0, 0, 1.25, -190, 0)
  front(big, t, {}, 74)
  big.resetTransform()
  const low = rough.getContext('2d', { willReadFrequently: true })
  low.imageSmoothingQuality = 'high'
  low.drawImage(spare, 0, 0, 176, 99)
  const pixels = low.getImageData(0, 0, 176, 99)
  let seed = 1 + Math.round(t * 10) * 7919
  const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5
  for (let i = 0; i < pixels.data.length; i += 4) {
    const [r, g, b] = pixels.data.subarray(i, i + 3)
    const grey = 0.3 * r + 0.59 * g + 0.11 * b
    const noise = chance() * 20
    // Little contrast, little colour, and a greenish cast
    const dull = (value, cast) => (grey + (value - grey) * 0.4) * 0.6 + 18 + cast + noise
    pixels.data[i] = dull(r, -4)
    pixels.data[i + 1] = dull(g, 3)
    pixels.data[i + 2] = dull(b, -2)
  }
  low.putImageData(pixels, 0, 0)
  c.imageSmoothingEnabled = true
  c.imageSmoothingQuality = 'low'
  c.drawImage(rough, 0, 0, 1280, 720)
}

/** The camera on the back of the phone. */
export function back(c, t) {
  fill(c, '#cfd8cf', box(0, 0, 1280, 720))
  fill(c, '#bccabf', box(0, 0, 1280, 96))
  // Window
  fill(c, '#f0ead9', box(110, -40, 420, 400, 8))
  fill(c, '#a9cbd8', box(134, -40, 176, 376))
  fill(c, '#a9cbd8', box(330, -40, 176, 376))
  fill(c, '#d9e9ec', ellipse(236, 190, 58, 22))
  fill(c, '#d9e9ec', ellipse(270, 176, 40, 26))
  fill(c, '#f0ead9', box(90, 352, 460, 22, 6))
  // Armchair
  fill(c, '#3f6474', box(420, 216, 640, 420, 90))
  fill(c, '#365665', box(470, 262, 540, 300, 60))
  fill(c, '#4a7486', box(470, 486, 540, 130, 40))
  fill(c, '#3f6474', box(356, 396, 150, 260, 62))
  fill(c, '#3f6474', box(974, 396, 150, 260, 62))
  fill(c, '#8f7a60', box(0, 640, 1280, 80))
  fill(c, '#2f4d5a', box(430, 640, 44, 34, 6))
  fill(c, '#2f4d5a', box(1006, 640, 44, 34, 6))

  // Cat
  const fur = '#56524f', dark = '#403c3a', pale = '#ece6da'
  const breath = Math.sin(t * 2.2) * 4
  const swish = Math.sin(t * 3.1) * 26
  line(c, fur, 34, curve(900, 540, [980, 560, 1010, 480 + swish * 0.4, 966 + swish * 0.5, 424]))
  line(c, dark, 34, curve(972 + swish * 0.45, 440, [970 + swish * 0.5, 432, 968 + swish * 0.5, 428, 966 + swish * 0.5, 424]))
  fill(c, fur, curve(560, 560, [560, 420 - breath, 700, 372 - breath, 800, 400 - breath], [930, 420, 960, 560, 900, 562]))
  for (const x of [760, 812, 864]) line(c, dark, 14, curve(x, 408 + (x - 760) * 0.16 - breath, [x + 12, 430, x + 14, 446, x + 10, 466]))
  fill(c, pale, box(560, 532, 130, 36, 18))
  fill(c, fur, box(600, 526, 120, 40, 20))
  const head = Math.sin(t * 1.1) * 4
  c.save(); c.translate(618, 424 + head); c.rotate(Math.sin(t * 0.9) * 0.05)
  const ear = Math.abs((t % 1.7) - 0.9) < 0.09 ? 8 : 0
  fill(c, fur, (p) => { p.moveTo(-88, -22); p.lineTo(-78, -112); p.lineTo(-14, -70) })
  fill(c, fur, (p) => { p.moveTo(88, -22); p.lineTo(78 + ear, -112 + ear); p.lineTo(14, -70) })
  fill(c, '#a98d7c', (p) => { p.moveTo(-72, -44); p.lineTo(-68, -90); p.lineTo(-34, -66) })
  fill(c, '#a98d7c', (p) => { p.moveTo(72, -44); p.lineTo(68 + ear, -90 + ear); p.lineTo(34, -66) })
  fill(c, fur, ellipse(0, 0, 98, 82))
  for (const x of [-22, 0, 22]) line(c, dark, 11, (p) => { p.moveTo(x, -74); p.lineTo(x * 0.8, -46) })
  fill(c, pale, ellipse(-18, 34, 32, 25))
  fill(c, pale, ellipse(18, 34, 32, 25))
  const shut = t % 2.3 < 0.13
  for (const side of [-1, 1]) {
    if (shut) line(c, dark, 7, curve(side * 28, -2, [side * 36, 6, side * 50, 6, side * 58, -2]))
    else {
      fill(c, '#d8c25a', ellipse(side * 43, -4, 20, 19))
      fill(c, '#262220', ellipse(side * 43, -4, 8, 16))
      fill(c, '#fffaf0', ellipse(side * 43 + 5, -11, 4, 4))
    }
    for (const lift of [-5, 9]) line(c, '#d8d2c6', 3, (p) => { p.moveTo(side * 44, 32 + lift * 0.4); p.lineTo(side * 122, 26 + lift * 1.8) })
  }
  fill(c, '#8a6a5c', (p) => { p.moveTo(-11, 16); p.lineTo(11, 16); p.lineTo(0, 28) })
  line(c, dark, 4, curve(0, 28, [0, 42, -20, 44, -22, 34]))
  line(c, dark, 4, curve(0, 28, [0, 42, 20, 44, 22, 34]))
  c.restore()
}
