// A camera for other apps to open, as a DirectShow source filter.
//
// This DLL is loaded twice. Remotia uses the camera* functions at the bottom to
// register the camera and to send pictures. Every app that opens the camera
// loads it as well, and gets those pictures through shared memory.

#include "frame.h"

#include <streams.h>

#include <initguid.h>

// {CE7A52C9-10F1-43ED-B25A-EB1805FDFC17}
DEFINE_GUID(CLSID_RemotiaCamera, 0xce7a52c9, 0x10f1, 0x43ed, 0xb2, 0x5a, 0xeb, 0x18, 0x05, 0xfd, 0xfc, 0x17);
DEFINE_GUID(SUBTYPE_NV12, 0x3231564e, 0x0000, 0x0010, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71);

namespace {

constexpr wchar_t NAME[] = L"Remotia Camera";
constexpr REFERENCE_TIME FRAME_TIME = UNITS / FRAMES_PER_SECOND;
/** How often a camera without pictures looks whether Remotia has started. */
constexpr ULONGLONG RETRY_MS = 500;
/** Longer than a picture lasts, so that one arriving a little late is not preceded by a copy of the last. */
constexpr DWORD LATE_MS = 100;

struct Format {
  const GUID* subtype;
  WORD bits;
  DWORD compression;
};
/** Best first. Apps differ in what they can read. */
const Format FORMATS[] = {
    {&SUBTYPE_NV12, 12, MAKEFOURCC('N', 'V', '1', '2')},
    {&MEDIASUBTYPE_YUY2, 16, MAKEFOURCC('Y', 'U', 'Y', '2')},
    {&MEDIASUBTYPE_RGB24, 24, BI_RGB},
};
constexpr int FORMAT_COUNT = sizeof(FORMATS) / sizeof(FORMATS[0]);

constexpr DWORD sizeOf(const Format& format) { return DWORD(WIDTH) * HEIGHT * format.bits / 8; }

HRESULT describe(const Format& format, CMediaType* type) {
  auto* info = reinterpret_cast<VIDEOINFOHEADER*>(type->AllocFormatBuffer(sizeof(VIDEOINFOHEADER)));
  if (!info) return E_OUTOFMEMORY;
  ZeroMemory(info, sizeof(*info));
  info->AvgTimePerFrame = FRAME_TIME;
  info->dwBitRate = sizeOf(format) * 8 * FRAMES_PER_SECOND;
  info->bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  info->bmiHeader.biWidth = WIDTH;
  info->bmiHeader.biHeight = HEIGHT;
  info->bmiHeader.biPlanes = 1;
  info->bmiHeader.biBitCount = format.bits;
  info->bmiHeader.biCompression = format.compression;
  info->bmiHeader.biSizeImage = sizeOf(format);
  type->SetType(&MEDIATYPE_Video);
  type->SetSubtype(format.subtype);
  type->SetFormatType(&FORMAT_VideoInfo);
  type->SetTemporalCompression(FALSE);
  type->SetSampleSize(sizeOf(format));
  return S_OK;
}

/** Position in FORMATS, or -1 when this is not something the camera can send. */
int formatOf(const AM_MEDIA_TYPE& type) {
  if (type.majortype != MEDIATYPE_Video || type.formattype != FORMAT_VideoInfo || !type.pbFormat ||
      type.cbFormat < sizeof(VIDEOINFOHEADER)) {
    return -1;
  }
  const BITMAPINFOHEADER& picture = reinterpret_cast<const VIDEOINFOHEADER*>(type.pbFormat)->bmiHeader;
  if (picture.biWidth != WIDTH || picture.biHeight != HEIGHT) return -1;
  for (int i = 0; i < FORMAT_COUNT; i++) {
    if (type.subtype == *FORMATS[i].subtype) return i;
  }
  return -1;
}

class CameraStream : public CSourceStream, public IAMStreamConfig, public IKsPropertySet {
 public:
  CameraStream(HRESULT* result, CSource* parent) : CSourceStream(NAME, result, parent, L"Capture") {}

  DECLARE_IUNKNOWN
  STDMETHODIMP NonDelegatingQueryInterface(REFIID id, void** object) override {
    if (id == IID_IAMStreamConfig) return GetInterface(static_cast<IAMStreamConfig*>(this), object);
    if (id == IID_IKsPropertySet) return GetInterface(static_cast<IKsPropertySet*>(this), object);
    return CSourceStream::NonDelegatingQueryInterface(id, object);
  }

  // What the camera can send

  HRESULT GetMediaType(int position, CMediaType* type) override {
    if (position < 0) return E_INVALIDARG;
    // After an app has picked a format, that is the only one.
    if (chosen_ >= 0) return position == 0 ? describe(FORMATS[chosen_], type) : VFW_S_NO_MORE_ITEMS;
    return position < FORMAT_COUNT ? describe(FORMATS[position], type) : VFW_S_NO_MORE_ITEMS;
  }

  HRESULT CheckMediaType(const CMediaType* type) override {
    const int format = formatOf(*type);
    return format >= 0 && (chosen_ < 0 || chosen_ == format) ? S_OK : E_FAIL;
  }

  HRESULT DecideBufferSize(IMemAllocator* allocator, ALLOCATOR_PROPERTIES* wanted) override {
    const int format = formatOf(m_mt);
    if (format < 0) return E_UNEXPECTED;
    wanted->cBuffers = max(wanted->cBuffers, 3L);
    wanted->cbBuffer = max(wanted->cbBuffer, long(sizeOf(FORMATS[format])));
    ALLOCATOR_PROPERTIES actual;
    const HRESULT result = allocator->SetProperties(wanted, &actual);
    if (FAILED(result)) return result;
    return actual.cbBuffer < long(sizeOf(FORMATS[format])) ? E_FAIL : S_OK;
  }

  // Pictures

  HRESULT OnThreadCreate() override {
    startedAt_ = GetTickCount64();
    lastTime_ = -1;
    seen_ = 0;
    if (!picture_) picture_.reset(new uint8_t[NV12_SIZE]);
    showNothing();
    return S_OK;
  }

  HRESULT OnThreadDestroy() override {
    channel_.close();
    return S_OK;
  }

  HRESULT FillBuffer(IMediaSample* sample) override {
    // An app may switch formats while running. It says so on the first sample.
    AM_MEDIA_TYPE* changed = nullptr;
    if (sample->GetMediaType(&changed) == S_OK) {
      const int format = formatOf(*changed);
      if (format >= 0) SetMediaType(static_cast<CMediaType*>(changed));
      DeleteMediaType(changed);
      if (format < 0) return E_FAIL;
    }
    const int format = formatOf(m_mt);
    uint8_t* out;
    if (format < 0 || FAILED(sample->GetPointer(&out)) || sample->GetSize() < long(sizeOf(FORMATS[format]))) {
      return E_UNEXPECTED;
    }

    nextPicture();
    if (format == 0) std::memcpy(out, picture_.get(), NV12_SIZE);
    else if (format == 1) nv12ToYuy2(picture_.get(), out);
    else nv12ToRgb24(picture_.get(), out);

    CRefTime now;
    if (FAILED(m_pFilter->StreamTime(now))) now = REFERENCE_TIME(GetTickCount64() - startedAt_) * 10000;
    REFERENCE_TIME start = max(now.m_time, lastTime_ + 1);
    REFERENCE_TIME end = start + FRAME_TIME;
    lastTime_ = start;
    sample->SetTime(&start, &end);
    sample->SetSyncPoint(TRUE);
    sample->SetActualDataLength(sizeOf(FORMATS[format]));
    return S_OK;
  }

  /** Being late is not a reason to slow down: this is live. */
  STDMETHODIMP Notify(IBaseFilter*, Quality) override { return S_OK; }

  // IAMStreamConfig

  STDMETHODIMP SetFormat(AM_MEDIA_TYPE* type) override {
    CAutoLock lock(m_pFilter->pStateLock());
    if (!type) {
      chosen_ = -1;
      return S_OK;
    }
    const int format = formatOf(*type);
    if (format < 0) return VFW_E_INVALIDMEDIATYPE;
    if (IsConnected() && formatOf(m_mt) != format) {
      if (m_pFilter->IsActive()) return VFW_E_NOT_STOPPED;
      if (GetConnected()->QueryAccept(type) != S_OK) return VFW_E_INVALIDMEDIATYPE;
      chosen_ = format;
      return m_pFilter->GetFilterGraph()->Reconnect(this);
    }
    chosen_ = format;
    return S_OK;
  }

  STDMETHODIMP GetFormat(AM_MEDIA_TYPE** type) override {
    if (!type) return E_POINTER;
    CMediaType current;
    if (IsConnected()) current = m_mt;
    else if (FAILED(describe(FORMATS[max(chosen_, 0)], &current))) return E_OUTOFMEMORY;
    *type = CreateMediaType(&current);
    return *type ? S_OK : E_OUTOFMEMORY;
  }

  STDMETHODIMP GetNumberOfCapabilities(int* count, int* size) override {
    if (!count || !size) return E_POINTER;
    *count = FORMAT_COUNT;
    *size = sizeof(VIDEO_STREAM_CONFIG_CAPS);
    return S_OK;
  }

  STDMETHODIMP GetStreamCaps(int index, AM_MEDIA_TYPE** type, BYTE* details) override {
    if (!type || !details) return E_POINTER;
    if (index < 0) return E_INVALIDARG;
    if (index >= FORMAT_COUNT) return S_FALSE;
    CMediaType described;
    if (FAILED(describe(FORMATS[index], &described))) return E_OUTOFMEMORY;
    *type = CreateMediaType(&described);
    if (!*type) return E_OUTOFMEMORY;
    auto* caps = reinterpret_cast<VIDEO_STREAM_CONFIG_CAPS*>(details);
    ZeroMemory(caps, sizeof(*caps));
    const SIZE size = {WIDTH, HEIGHT};
    caps->guid = FORMAT_VideoInfo;
    caps->InputSize = caps->MinCroppingSize = caps->MaxCroppingSize = size;
    caps->MinOutputSize = caps->MaxOutputSize = size;
    caps->CropGranularityX = caps->CropGranularityY = caps->CropAlignX = caps->CropAlignY = 1;
    caps->OutputGranularityX = caps->OutputGranularityY = 1;
    caps->MinFrameInterval = caps->MaxFrameInterval = FRAME_TIME;
    caps->MinBitsPerSecond = caps->MaxBitsPerSecond = LONG(sizeOf(FORMATS[index]) * 8 * FRAMES_PER_SECOND);
    return S_OK;
  }

  // IKsPropertySet, which is how apps ask whether this pin is a camera

  STDMETHODIMP Set(REFGUID, DWORD, void*, DWORD, void*, DWORD) override { return E_NOTIMPL; }

  STDMETHODIMP Get(REFGUID set, DWORD id, void*, DWORD, void* data, DWORD size, DWORD* returned) override {
    const HRESULT supported = QuerySupported(set, id, nullptr);
    if (FAILED(supported)) return supported;
    if (!data && !returned) return E_POINTER;
    if (returned) *returned = sizeof(GUID);
    if (!data) return S_OK;
    if (size < sizeof(GUID)) return E_UNEXPECTED;
    *static_cast<GUID*>(data) = PIN_CATEGORY_CAPTURE;
    return S_OK;
  }

  STDMETHODIMP QuerySupported(REFGUID set, DWORD id, DWORD* support) override {
    if (set != AMPROPSETID_Pin) return E_PROP_SET_UNSUPPORTED;
    if (id != AMPROPERTY_PIN_CATEGORY) return E_PROP_ID_UNSUPPORTED;
    if (support) *support = KSPROPERTY_SUPPORT_GET;
    return S_OK;
  }

 private:
  /** Leaves the picture to send in picture_. Returns at about the camera's frame rate. */
  void nextPicture() {
    const ULONGLONG now = GetTickCount64();
    if (!channel_.isOpen() && now >= retryAt_) {
      channel_.open(false);
      retryAt_ = now + RETRY_MS;
    }
    if (!channel_.isOpen()) return Sleep(1000 / FRAMES_PER_SECOND);
    if (channel_.wait(seen_, LATE_MS)) seen_ = channel_.read(picture_.get());
    else if (!channel_.isLive()) showNothing();
  }

  /** Dark grey: the camera works, but Remotia is not running. */
  void showNothing() {
    std::memset(picture_.get(), 32, size_t(WIDTH) * HEIGHT);
    std::memset(picture_.get() + size_t(WIDTH) * HEIGHT, 128, size_t(WIDTH) * HEIGHT / 2);
  }

  std::unique_ptr<uint8_t[]> picture_;
  Channel channel_;
  uint64_t seen_ = 0;
  ULONGLONG retryAt_ = 0;
  ULONGLONG startedAt_ = 0;
  REFERENCE_TIME lastTime_ = -1;
  int chosen_ = -1;
};

class Camera : public CSource {
 public:
  static CUnknown* WINAPI create(IUnknown* outer, HRESULT* result) {
    auto* camera = new Camera(outer);
    // The base class keeps the stream and deletes it.
    new CameraStream(result, camera);
    return camera;
  }

 private:
  explicit Camera(IUnknown* outer) : CSource(NAME, outer, CLSID_RemotiaCamera) {}
};

HMODULE thisModule() {
  HMODULE module = nullptr;
  GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                     reinterpret_cast<LPCWSTR>(&thisModule), &module);
  return module;
}

constexpr wchar_t CLASS_KEY[] = L"Software\\Classes\\CLSID\\{CE7A52C9-10F1-43ED-B25A-EB1805FDFC17}";

HRESULT setText(HKEY root, const std::wstring& key, const wchar_t* name, const std::wstring& value) {
  return HRESULT_FROM_WIN32(RegSetKeyValueW(root, key.c_str(), name, REG_SZ, value.c_str(),
                                            DWORD((value.size() + 1) * sizeof(wchar_t))));
}

/** Runs with this process seeing the user's own classes in place of the computer's. */
template <typename Action>
HRESULT withUserClasses(Action action) {
  const HRESULT started = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  IFilterMapper2* mapper = nullptr;
  HRESULT result =
      CoCreateInstance(CLSID_FilterMapper2, nullptr, CLSCTX_INPROC_SERVER, IID_IFilterMapper2, (void**)&mapper);
  if (SUCCEEDED(result)) {
    HKEY classes = nullptr;
    result = HRESULT_FROM_WIN32(
        RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Classes", 0, nullptr, 0, KEY_ALL_ACCESS, nullptr, &classes, nullptr));
    if (SUCCEEDED(result)) {
      result = HRESULT_FROM_WIN32(RegOverridePredefKey(HKEY_CLASSES_ROOT, classes));
      if (SUCCEEDED(result)) result = action(mapper);
      RegOverridePredefKey(HKEY_CLASSES_ROOT, nullptr);
      RegCloseKey(classes);
    }
    mapper->Release();
  }
  if (SUCCEEDED(started)) CoUninitialize();
  return result;
}

Channel sender;

}  // namespace

CFactoryTemplate g_Templates[] = {{NAME, &CLSID_RemotiaCamera, Camera::create, nullptr, nullptr}};
int g_cTemplates = 1;

extern "C" BOOL WINAPI DllEntryPoint(HINSTANCE, ULONG, LPVOID);

extern "C" BOOL WINAPI DllMain(HINSTANCE module, DWORD reason, LPVOID reserved) {
  return DllEntryPoint(module, reason, reserved);
}

/** Adds the camera for the current user, which needs no administrator. */
STDAPI DllRegisterServer() {
  wchar_t path[MAX_PATH];
  const DWORD length = GetModuleFileNameW(thisModule(), path, MAX_PATH);
  if (length == 0 || length == MAX_PATH) return E_FAIL;
  const std::wstring server = std::wstring(CLASS_KEY) + L"\\InprocServer32";
  HRESULT result = setText(HKEY_CURRENT_USER, CLASS_KEY, nullptr, NAME);
  if (SUCCEEDED(result)) result = setText(HKEY_CURRENT_USER, server, nullptr, path);
  if (SUCCEEDED(result)) result = setText(HKEY_CURRENT_USER, server, L"ThreadingModel", L"Both");
  if (FAILED(result)) return result;
  return withUserClasses([](IFilterMapper2* mapper) {
    const REGPINTYPES types[] = {{&MEDIATYPE_Video, &SUBTYPE_NV12}};
    const REGFILTERPINS2 pins[] = {{REG_PINFLAG_B_OUTPUT, 1, 1, types, 0, nullptr, &PIN_CATEGORY_CAPTURE}};
    REGFILTER2 filter = {};
    filter.dwVersion = 2;
    filter.dwMerit = MERIT_DO_NOT_USE;
    filter.cPins2 = 1;
    filter.rgPins2 = pins;
    return mapper->RegisterFilter(CLSID_RemotiaCamera, NAME, nullptr, &CLSID_VideoInputDeviceCategory, NAME, &filter);
  });
}

STDAPI DllUnregisterServer() {
  const HRESULT result = withUserClasses([](IFilterMapper2* mapper) {
    return mapper->UnregisterFilter(&CLSID_VideoInputDeviceCategory, NAME, CLSID_RemotiaCamera);
  });
  RegDeleteTreeW(HKEY_CURRENT_USER, CLASS_KEY);
  return result;
}

// What Remotia calls

/** Starts sharing pictures. */
extern "C" bool cameraOpen() { return sender.open(true); }

extern "C" void cameraClose() { sender.close(); }

/** Sends a picture of WIDTH by HEIGHT in RGBA. */
extern "C" void cameraWrite(const uint8_t* rgba) {
  if (sender.isOpen()) sender.write(rgba);
}

/** The process that is using the camera, or 0. */
extern "C" uint32_t cameraReader() {
  return sender.isOpen() && GetTickCount64() - sender->readAt < 1000 ? sender->reader.load() : 0;
}
