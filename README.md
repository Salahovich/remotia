# Remotia

![Remotia showing the voice from a phone, on air in Zoom](docs/onair.webp)

Use your phone as the microphone and camera of your computer, over Wi-Fi or a cable. The phone needs no app: it opens a page in its browser.

**[Download for Windows](https://salahovich.github.io/remotia/)**

For now it runs on Windows 10 and 11, with Android phones. iPhones may work over Wi-Fi, but nobody has tried it.

## Try it

1. Download and run the installer. Windows warns about the setup because it is not signed: choose More info, then Run anyway.
2. If Remotia says that Windows Firewall is keeping phones out, press **Let phones in**.
3. Connect the phone:
   - **Wi-Fi:** scan the code with the phone's camera. The first time, tap Advanced, then Proceed.
   - **Cable:** turn on USB debugging on the phone and plug it in. The page opens by itself.
4. Allow the microphone on the phone.
5. The first time, press **Set up microphone** in Remotia and approve the driver it includes. It works right away, without a restart.
6. In Zoom, Teams or OBS, choose **CABLE Output** as the microphone.

To be seen as well, press **Start camera**, turn the phone sideways and choose **Remotia Camera** in the other app. While the camera is off, people see your voice move instead.

Leave your speakers as they are: the ones to choose in Windows are your own, never CABLE Input. If Windows switches to the cable anyway, your computer falls silent, and Remotia offers to undo it.

That driver is VB-CABLE by VB-Audio, from [www.vb-cable.com](https://www.vb-cable.com). VB-CABLE is a donationware, all participations are welcome. It stays installed when you remove Remotia, and has its own entry in Windows' list of apps.

Red always means the same thing: an app is listening or watching. You see it in the window, beside the clock and on the phone.

Keep the page open on the phone. Android stops a browser's microphone and camera when it leaves the screen, and Remotia tells you when that happens.

Closing the window keeps Remotia running beside the clock. Quit it from the icon there.

## Develop

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs with hot reload |
| `npm start` | Builds, then runs |
| `npm test`, `npm run typecheck` | Checks |
| `npm run dist` | Builds `dist/Remotia-Setup.exe` |
| `npm run native` | Builds the camera and the sound helper, needs MinGW-w64 `g++` |
| `npm run icons` | Draws the icons from `assets` |

`npm run dist` needs the native parts to be built first. After a change to the packages, `npm run notices` rewrites `THIRD-PARTY-NOTICES.md`.

### Release

1. Raise the version in `package.json`, and commit.
2. Tag it with the release notes as the message: `git tag -a v0.2.0`, then `git push origin v0.2.0`.

GitHub then builds the installer and publishes it. The button on the web page always points to the latest release, and the page shows its version and size.

The page itself is in `docs`. Every push to `master` puts it online within a minute or two.

## How it works

- `native/camera` is a DirectShow camera. Other apps load it, and it reads pictures from shared memory. It is registered for the current user only, so it needs no administrator.
- `native/audio` tells which app is recording from the cable, and changes the default speakers.
- `src/main` runs the app and writes pictures to the camera.
- `src/core` has the phone's web server, the certificates and the USB connection.
- `src/renderer` is the window. `engine.ts` receives the phone and works without React, also while the window is hidden.
- `src/phone` is the page on the phone. It starts with only the microphone, and really closes the camera when it is off.
- `promo` has the film on the web page, and what it was made from.
- `vendor/vb-cable` is VB-Audio's package (Driver Pack 46), which has to stay unmodified. [Their terms](https://vb-audio.com/Services/licensing.htm) allow including it as long as people can see whose it is and can donate. Companies that roll it out need licences.

Wi-Fi uses HTTPS and WebRTC. The cable uses `adb reverse`, so the page opens as `localhost`, with WebCodecs over a WebSocket. A phone has to know the key in the code before anything it sends is used.

## Licence

[MIT](LICENSE). VB-CABLE is not covered by it: it belongs to VB-Audio and stays under their terms. Those and the licences of the libraries are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
