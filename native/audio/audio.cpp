// What Remotia needs to know from Windows about sound: which devices there are,
// which ones are used by default, and who is listening to the virtual cable.
//
// Built into remotia-audio.dll. The functions are plain C and are called from
// src/main/audio.ts.
#include <initguid.h>
#include <windows.h>
#include <audioclient.h>
#include <audiopolicy.h>
#include <endpointvolume.h>
#include <functiondiscoverykeys_devpkey.h>
#include <mmdeviceapi.h>

#include <string>

// How Windows' own sound settings change the default device. It is not
// documented, but has been the same since Windows 7, and there is no other way.
// Outside the namespace below, or the compiler concludes that nothing implements it.
const IID kPolicyConfig = {0xf8679f50, 0x850a, 0x41cf, {0x9c, 0x72, 0x43, 0x0f, 0x29, 0x02, 0x90, 0xc8}};
struct IPolicyConfig : public IUnknown {
  virtual HRESULT STDMETHODCALLTYPE Unused1() = 0;   // GetMixFormat
  virtual HRESULT STDMETHODCALLTYPE Unused2() = 0;   // GetDeviceFormat
  virtual HRESULT STDMETHODCALLTYPE Unused3() = 0;   // ResetDeviceFormat
  virtual HRESULT STDMETHODCALLTYPE Unused4() = 0;   // SetDeviceFormat
  virtual HRESULT STDMETHODCALLTYPE Unused5() = 0;   // GetProcessingPeriod
  virtual HRESULT STDMETHODCALLTYPE Unused6() = 0;   // SetProcessingPeriod
  virtual HRESULT STDMETHODCALLTYPE Unused7() = 0;   // GetShareMode
  virtual HRESULT STDMETHODCALLTYPE Unused8() = 0;   // SetShareMode
  virtual HRESULT STDMETHODCALLTYPE Unused9() = 0;   // GetPropertyValue
  virtual HRESULT STDMETHODCALLTYPE Unused10() = 0;  // SetPropertyValue
  virtual HRESULT STDMETHODCALLTYPE SetDefaultEndpoint(PCWSTR id, ERole role) = 0;
};
const CLSID kPolicyConfigClient = {0x870af99c, 0x171d, 0x4f9e, {0xaf, 0x0d, 0xe6, 0x3d, 0xf4, 0x0c, 0x2b, 0xc9}};

namespace {

template <class T>
class Ptr {
 public:
  Ptr() = default;
  Ptr(const Ptr&) = delete;
  ~Ptr() {
    if (p_) p_->Release();
  }
  T* operator->() const { return p_; }
  explicit operator bool() const { return p_; }
  T** out() { return &p_; }

 private:
  T* p_ = nullptr;
};

/** The thread may already have been set up in another way, which works too. */
bool createEnumerator(Ptr<IMMDeviceEnumerator>& devices) {
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  return SUCCEEDED(CoCreateInstance(__uuidof(MMDeviceEnumerator), nullptr, CLSCTX_ALL, IID_PPV_ARGS(devices.out())));
}

std::wstring idOf(IMMDevice* device) {
  LPWSTR text = nullptr;
  if (FAILED(device->GetId(&text))) return {};
  std::wstring id = text;
  CoTaskMemFree(text);
  return id;
}

std::wstring nameOf(IMMDevice* device) {
  Ptr<IPropertyStore> properties;
  PROPVARIANT value;
  PropVariantInit(&value);
  std::wstring name;
  if (SUCCEEDED(device->OpenPropertyStore(STGM_READ, properties.out())) &&
      SUCCEEDED(properties->GetValue(PKEY_Device_FriendlyName, &value)) && value.vt == VT_LPWSTR) {
    name = value.pwszVal;
  }
  PropVariantClear(&value);
  return name;
}

std::wstring defaultOf(IMMDeviceEnumerator* devices, EDataFlow flow) {
  Ptr<IMMDevice> device;
  return SUCCEEDED(devices->GetDefaultAudioEndpoint(flow, eConsole, device.out())) ? idOf(device.operator->()) : L"";
}

}  // namespace

/**
 * Writes one line for each device that is ready: "play" or "record", "1" when it
 * is the default, its id and its name, with tabs between them. Returns the
 * length, or -1 when it does not fit.
 */
extern "C" __declspec(dllexport) int audioDevices(wchar_t* text, int size) {
  Ptr<IMMDeviceEnumerator> devices;
  if (!createEnumerator(devices)) return -1;
  std::wstring lines;
  for (EDataFlow flow : {eRender, eCapture}) {
    Ptr<IMMDeviceCollection> list;
    UINT count = 0;
    if (FAILED(devices->EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE, list.out())) || FAILED(list->GetCount(&count))) continue;
    const std::wstring byDefault = defaultOf(devices.operator->(), flow);
    for (UINT i = 0; i < count; i++) {
      Ptr<IMMDevice> device;
      if (FAILED(list->Item(i, device.out()))) continue;
      const std::wstring id = idOf(device.operator->());
      lines += flow == eRender ? L"play\t" : L"record\t";
      lines += id == byDefault ? L"1\t" : L"0\t";
      lines += id + L"\t" + nameOf(device.operator->()) + L"\n";
    }
  }
  if (static_cast<int>(lines.size()) >= size) return -1;
  lines.copy(text, lines.size());
  text[lines.size()] = 0;
  return static_cast<int>(lines.size());
}

/** Makes a device the one that Windows uses for everything. */
extern "C" __declspec(dllexport) bool audioSetDefault(const wchar_t* id) {
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  Ptr<IPolicyConfig> policy;
  if (FAILED(CoCreateInstance(kPolicyConfigClient, nullptr, CLSCTX_ALL, kPolicyConfig, reinterpret_cast<void**>(policy.out())))) {
    return false;
  }
  bool done = true;
  for (ERole role : {eConsole, eMultimedia, eCommunications}) done &= SUCCEEDED(policy->SetDefaultEndpoint(id, role));
  return done;
}

/** The process that is recording from a device right now, or 0. */
extern "C" __declspec(dllexport) unsigned audioListener(const wchar_t* id) {
  Ptr<IMMDeviceEnumerator> devices;
  Ptr<IMMDevice> device;
  Ptr<IAudioSessionManager2> manager;
  Ptr<IAudioSessionEnumerator> sessions;
  int count = 0;
  if (!createEnumerator(devices) || FAILED(devices->GetDevice(id, device.out())) ||
      FAILED(device->Activate(__uuidof(IAudioSessionManager2), CLSCTX_ALL, nullptr, reinterpret_cast<void**>(manager.out()))) ||
      FAILED(manager->GetSessionEnumerator(sessions.out())) || FAILED(sessions->GetCount(&count))) {
    return 0;
  }
  for (int i = 0; i < count; i++) {
    Ptr<IAudioSessionControl> session;
    Ptr<IAudioSessionControl2> details;
    AudioSessionState state;
    DWORD process = 0;
    if (SUCCEEDED(sessions->GetSession(i, session.out())) && SUCCEEDED(session->GetState(&state)) &&
        state == AudioSessionStateActive && SUCCEEDED(session->QueryInterface(IID_PPV_ARGS(details.out()))) &&
        SUCCEEDED(details->GetProcessId(&process)) && process != 0) {
      return process;
    }
  }
  return 0;
}
