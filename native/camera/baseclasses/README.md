Microsoft's DirectShow base classes, from [Windows-classic-samples](https://github.com/microsoft/Windows-classic-samples/tree/main/Samples/Win7Samples/multimedia/directshow/baseclasses) (MIT license, Copyright (c) Microsoft Corporation), by way of [Softcam](https://github.com/tshino/softcam) 1.8.1.

Changed for MinGW: `0I64` is now `0LL` in `refclock.h`, and `dllentry.cpp` no longer calls `__security_init_cookie`. Left out because nothing here needs them: `amvideo.cpp` and `winutil.cpp`. What else MinGW needs is in `../mingw.h`.
