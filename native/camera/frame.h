// The picture that Remotia shares with the apps that use its camera.
#pragma once

#include <atomic>
#include <cstdint>

#include <windows.h>

constexpr int WIDTH = 1280;
constexpr int HEIGHT = 720;
constexpr int FRAMES_PER_SECOND = 30;
constexpr size_t NV12_SIZE = size_t(WIDTH) * HEIGHT * 3 / 2;

/**
 * Lives in shared memory. The writer fills the slots in turn and counts up
 * afterwards, so readers never wait for it. A reader has two frames of time to
 * copy a slot before it is written again.
 */
struct Shared {
  static constexpr int SLOTS = 3;

  /** Frames written so far. The newest one is in slot (written - 1) % SLOTS. */
  std::atomic<uint64_t> written;
  /** GetTickCount64() of the last write and the last read. */
  std::atomic<uint64_t> writtenAt;
  std::atomic<uint64_t> readAt;
  /** The process that read last. */
  std::atomic<uint32_t> reader;
  alignas(64) uint8_t slots[SLOTS][NV12_SIZE];
};
static_assert(std::atomic<uint64_t>::is_always_lock_free);

/** Shared memory plus two events that take turns, so every waiting reader wakes up. */
class Channel {
 public:
  Channel() = default;
  Channel(const Channel&) = delete;
  ~Channel() { close(); }

  bool open(bool create);
  void close();
  bool isOpen() const { return shared_ != nullptr; }
  Shared* operator->() const { return shared_; }

  /** Shares a picture. Takes tightly packed RGBA. */
  void write(const uint8_t* rgba);
  /** Waits for a picture newer than `seen`. False when none came in time. */
  bool wait(uint64_t seen, DWORD milliseconds) const;
  /** Copies the newest picture and returns its number, or 0 when there is none. */
  uint64_t read(uint8_t* nv12) const;
  /** Whether Remotia is running and sending pictures. */
  bool isLive() const;

 private:
  HANDLE memory_ = nullptr;
  HANDLE events_[2] = {};
  Shared* shared_ = nullptr;
};

void rgbaToNv12(const uint8_t* rgba, uint8_t* nv12);
void nv12ToYuy2(const uint8_t* nv12, uint8_t* yuy2);
/** Bottom-up BGR, as Windows bitmaps are. */
void nv12ToRgb24(const uint8_t* nv12, uint8_t* bgr);
