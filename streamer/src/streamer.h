#include <string>
#include <functional>
#include <memory>
#include <cstdint>

class InputController;

/**
 * WebRTC streamer using libdatachannel.
 * Manages peer connections and data channels for all viewers.
 * Connects to signaling server via WebSocket.
 */
class Streamer {
public:
    Streamer();
    ~Streamer();

    Streamer(const Streamer&) = delete;
    Streamer& operator=(const Streamer&) = delete;

    /// Connect to the signaling server
    bool connect(const std::string& signaling_url);

    /// Set control permission
    void setControlGranted(bool granted);

    /// Send an encoded H264 frame (all NAL units for one frame) to all viewers.
    /// Also broadcasts the teacher's cursor coordinates.
    void sendFrame(const uint8_t* data, int size, uint64_t timestamp_us, bool is_keyframe, int cursor_x = 0, int cursor_y = 0);

    /// Process events (non-blocking). Call periodically.
    void poll();

    /// Callback for when a viewer (teacher) requests a resolution change
    void onResolutionChange(std::function<void(const std::string&)> cb);

    /// Callback for when server requests FPS change
    void onFpsChange(std::function<void(int)> cb);

    /// Callback for when server requests streamer shutdown
    void onShutdown(std::function<void()> cb);

    /// True once after a viewer connects or reports lost video.
    bool takeKeyframeRequest();

    /// Number of connected viewers
    int viewerCount() const;

    /// Is connected to signaling server?
    bool isConnected() const;

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};
