#pragma once

#include <cstdint>
#include <vector>
#include <memory>

/**
 * XCB-based screen capture using SHM for zero-copy performance.
 * Captures the entire primary screen as BGRA frames.
 */
class ScreenCapture {
public:
    ScreenCapture();
    ~ScreenCapture();

    // Non-copyable
    ScreenCapture(const ScreenCapture&) = delete;
    ScreenCapture& operator=(const ScreenCapture&) = delete;

    /// Initialize the capture (connect to X, setup SHM)
    bool init();

    /// Grab one frame. Returns pointer to BGRA pixel data.
    /// The pointer is valid until the next call to grab() or destruction.
    const uint8_t* grab();

    /// Get the current mouse cursor position
    void getCursorPosition(int& x, int& y);

    int width()  const { return width_; }
    int height() const { return height_; }
    int stride() const { return stride_; }

    int refreshRateHz() const { return refresh_rate_hz_; }

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;

    int width_  = 0;
    int height_ = 0;
    int stride_ = 0;
    int refresh_rate_hz_ = 0;
};
