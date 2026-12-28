# Promo film

`remotia-promo.mp4` is 16:9 and `remotia-reel.mp4` is 9:16. Both are 33 seconds, tell the same story and come from the same source. `poster.jpg` and `poster-tall.jpg` are one frame of each.

- `capture.cjs` takes the pictures from the built app and from the phone page, with a made-up computer, phone, address and key. Run it with Electron after `npm run build`. With `--video` it writes the moving pictures: the voice, drawn by the app's own `src/phone/voice.js`, and what the cameras see.
- `picture.js` draws the person, the room and the cat. Nobody in the film is real.
- `film.blood` is the film itself, with its sound, for Bloodshot, which is not part of this repository. `TALL` in the captured data chooses the shape.

Red is used only while an app is listening or watching.

Bloodshot's own sound encoding lets the peaks go above zero. The sound in these files was limited first: `alimiter=limit=0.65:attack=2:release=60:level=false` at 192 kHz, then AAC at 256 kbit/s, and joined to the rendered picture with ffmpeg.
