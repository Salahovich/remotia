#include "frame.h"

namespace {

constexpr wchar_t MEMORY_NAME[] = L"Local\\RemotiaCamera.1";
constexpr const wchar_t* EVENT_NAMES[] = {L"Local\\RemotiaCamera.1.even", L"Local\\RemotiaCamera.1.odd"};
constexpr uint64_t STALE_MS = 2000;

uint8_t clamp(int value) { return uint8_t(value < 0 ? 0 : value > 255 ? 255 : value); }

}  // namespace

bool Channel::open(bool create) {
  if (shared_) return true;
  memory_ = create ? CreateFileMappingW(INVALID_HANDLE_VALUE, nullptr, PAGE_READWRITE, 0, sizeof(Shared), MEMORY_NAME)
                   : OpenFileMappingW(FILE_MAP_ALL_ACCESS, FALSE, MEMORY_NAME);
  if (memory_) shared_ = static_cast<Shared*>(MapViewOfFile(memory_, FILE_MAP_ALL_ACCESS, 0, 0, sizeof(Shared)));
  for (int i = 0; i < 2 && shared_; i++) {
    events_[i] = create ? CreateEventW(nullptr, TRUE, FALSE, EVENT_NAMES[i])
                        : OpenEventW(SYNCHRONIZE, FALSE, EVENT_NAMES[i]);
    if (!events_[i]) close();
  }
  if (!shared_) close();
  return shared_ != nullptr;
}

void Channel::close() {
  if (shared_) UnmapViewOfFile(shared_);
  for (HANDLE& event : events_) {
    if (event) CloseHandle(event);
    event = nullptr;
  }
  if (memory_) CloseHandle(memory_);
  shared_ = nullptr;
  memory_ = nullptr;
}

void Channel::write(const uint8_t* rgba) {
  const uint64_t count = shared_->written.load(std::memory_order_relaxed);
  rgbaToNv12(rgba, shared_->slots[count % Shared::SLOTS]);
  shared_->writtenAt = GetTickCount64();
  // The event of the picture after this one has to be off before readers can see this one.
  ResetEvent(events_[count % 2]);
  shared_->written.store(count + 1, std::memory_order_release);
  SetEvent(events_[(count + 1) % 2]);
}

bool Channel::wait(uint64_t seen, DWORD milliseconds) const {
  if (shared_->written.load(std::memory_order_acquire) > seen) return true;
  WaitForSingleObject(events_[(seen + 1) % 2], milliseconds);
  return shared_->written.load(std::memory_order_acquire) > seen;
}

uint64_t Channel::read(uint8_t* nv12) const {
  shared_->reader = GetCurrentProcessId();
  shared_->readAt = GetTickCount64();
  for (;;) {
    const uint64_t count = shared_->written.load(std::memory_order_acquire);
    if (count == 0) return 0;
    std::memcpy(nv12, shared_->slots[(count - 1) % Shared::SLOTS], NV12_SIZE);
    std::atomic_thread_fence(std::memory_order_acquire);
    // Try again if the writer came round to this slot in the meantime.
    if (shared_->written.load(std::memory_order_relaxed) < count + Shared::SLOTS - 1) return count;
  }
}

bool Channel::isLive() const { return shared_ && GetTickCount64() - shared_->writtenAt < STALE_MS; }

// BT.601 with limited range, which is what apps expect from a webcam.

void rgbaToNv12(const uint8_t* rgba, uint8_t* nv12) {
  for (int i = 0; i < WIDTH * HEIGHT; i++) {
    const uint8_t* p = rgba + i * 4;
    nv12[i] = uint8_t((66 * p[0] + 129 * p[1] + 25 * p[2] + 4224) >> 8);
  }
  uint8_t* uv = nv12 + WIDTH * HEIGHT;
  for (int y = 0; y < HEIGHT; y += 2) {
    const uint8_t* top = rgba + size_t(y) * WIDTH * 4;
    const uint8_t* bottom = top + WIDTH * 4;
    for (int x = 0; x < WIDTH / 2; x++) {
      const int r = top[x * 8] + top[x * 8 + 4] + bottom[x * 8] + bottom[x * 8 + 4];
      const int g = top[x * 8 + 1] + top[x * 8 + 5] + bottom[x * 8 + 1] + bottom[x * 8 + 5];
      const int b = top[x * 8 + 2] + top[x * 8 + 6] + bottom[x * 8 + 2] + bottom[x * 8 + 6];
      uv[x * 2] = uint8_t((-38 * r - 74 * g + 112 * b + 131584) >> 10);
      uv[x * 2 + 1] = uint8_t((112 * r - 94 * g - 18 * b + 131584) >> 10);
    }
    uv += WIDTH;
  }
}

void nv12ToYuy2(const uint8_t* nv12, uint8_t* yuy2) {
  for (int y = 0; y < HEIGHT; y++) {
    const uint8_t* luma = nv12 + size_t(y) * WIDTH;
    const uint8_t* uv = nv12 + size_t(HEIGHT + y / 2) * WIDTH;
    for (int x = 0; x < WIDTH; x += 2) {
      yuy2[0] = luma[x];
      yuy2[1] = uv[x];
      yuy2[2] = luma[x + 1];
      yuy2[3] = uv[x + 1];
      yuy2 += 4;
    }
  }
}

void nv12ToRgb24(const uint8_t* nv12, uint8_t* bgr) {
  for (int y = 0; y < HEIGHT; y++) {
    const uint8_t* luma = nv12 + size_t(y) * WIDTH;
    const uint8_t* uv = nv12 + size_t(HEIGHT + y / 2) * WIDTH;
    uint8_t* out = bgr + size_t(HEIGHT - 1 - y) * WIDTH * 3;
    for (int x = 0; x < WIDTH; x++) {
      const int c = 298 * (luma[x] - 16) + 128;
      const int u = uv[x & ~1] - 128;
      const int v = uv[x | 1] - 128;
      *out++ = clamp((c + 516 * u) >> 8);
      *out++ = clamp((c - 100 * u - 208 * v) >> 8);
      *out++ = clamp((c + 409 * v) >> 8);
    }
  }
}
