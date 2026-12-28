# Third-party notices

Remotia itself is under the [MIT License](LICENSE). It includes the work of others, which stays under their own terms.

## VB-CABLE: not open source

The microphone needs VB-CABLE, a driver by VB-Audio, copyright Vincent Burel, all rights reserved. Remotia includes its package, unmodified, in `vendor/vb-cable` and in the installer. The MIT License does not cover it.

- The origin of VB-CABLE: [www.vb-cable.com](https://www.vb-cable.com)
- VB-CABLE is a donationware, all participations are welcome.

Its terms are in `vendor/vb-cable/readme.txt` and on [VB-Audio's licensing page](https://vb-audio.com/Services/licensing.htm). Use in a company may need paid licences. If you pass on a changed Remotia that includes VB-CABLE, those terms apply to you too. Everything but the microphone works without it.

## Microsoft DirectShow base classes

`native/camera/baseclasses`, from [Windows-classic-samples](https://github.com/microsoft/Windows-classic-samples), changed as its README says.

```text
The MIT License (MIT)

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Electron and Chromium

Their licences are in `LICENSE.electron.txt` and `LICENSES.chromium.html`, in the folder where Remotia is installed.
