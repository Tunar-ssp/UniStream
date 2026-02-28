/**
 * UniStream — Screen Sharing Streamer
 *
 * Captures the screen, encodes to H264, and streams via WebRTC
 * to browser viewers through a signaling server.
 *
 * Usage: unistream [signaling_url]
 *   Default: ws://localhost:8080/ws
 */

#include "screen_capture.h"
#include "encoder.h"
#include "streamer.h"

#include <chrono>
#include <thread>
#include <csignal>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

static volatile bool g_running = true;
static std::string g_target_res = "1080p";
static bool g_res_changed = false;
static bool g_use_pacing = true;

void signal_handler(int) { g_running = false; }

int main(int argc, char* argv[]) {
    std::string signaling_url = "ws://localhost:8080/ws";
    int target_fps  = 60;
    int bitrate_kbps = 8000;

    // Parse args
    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--fps") == 0 && i + 1 < argc) {
            target_fps = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--bitrate") == 0 && i + 1 < argc) {
            bitrate_kbps = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--help") == 0 || strcmp(argv[i], "-h") == 0) {
            printf("Usage: %s [ws://host:port/ws] [--fps N] [--bitrate KBPS]\n", argv[0]);
            printf("  Default: ws://localhost:8080/ws --fps 60 --bitrate 8000\n");
            return 0;
        } else {
            signaling_url = argv[i];
        }
    }

    signal(SIGINT, signal_handler);
    signal(SIGTERM, signal_handler);

    printf("╔══════════════════════════════════════════╗\n");
    printf("║         UniStream Screen Sharer          ║\n");
    printf("╠══════════════════════════════════════════╣\n");
    printf("║  Signaling: %-28s║\n", signaling_url.c_str());
    printf("║  FPS:       %-28d║\n", target_fps);
    printf("║  Bitrate:   %-25d kbps║\n", bitrate_kbps);
    printf("╚══════════════════════════════════════════╝\n");

    // ── 1. Screen capture ────────────────────────────────────
    ScreenCapture capture;
    if (!capture.init()) {
        fprintf(stderr, "Failed to initialize screen capture\n");
        return 1;
    }

    // Default FPS: follow monitor refresh when available (e.g., 165/240 Hz)
    if (capture.refreshRateHz() > 0) {
        target_fps = capture.refreshRateHz();
    }

    // ── 2. H264 encoder ──────────────────────────────────────
    H264Encoder encoder;
    g_target_res = "1080p"; // Force default to 1080p instead of 6K
    int init_w = 1920, init_h = 1080;
    
    if (!encoder.reinit(init_w, init_h, target_fps, bitrate_kbps)) {
        fprintf(stderr, "Failed to initialize encoder\n");
        return 1;
    }

    // ── 3. WebRTC streamer ───────────────────────────────────
    Streamer streamer;
    streamer.onResolutionChange([](const std::string& res) {
        g_target_res = res;
        g_res_changed = true;
    });

    streamer.onFpsChange([&](int fps) {
        // fps == 0 means "native" (follow display refresh when known; otherwise no forced pacing)
        if (fps <= 0) {
            const int hz = capture.refreshRateHz();
            if (hz > 0) {
                target_fps = hz;
                g_use_pacing = true;
                printf("[main] FPS set to native (%d Hz)\n", target_fps);
                encoder.reinit(init_w, init_h, target_fps, bitrate_kbps);
            } else {
                g_use_pacing = false;
                printf("[main] FPS set to native (pacing disabled)\n");
            }
            return;
        }

        g_use_pacing = true;
        target_fps = fps;
        encoder.reinit(init_w, init_h, target_fps, bitrate_kbps);
    });

    streamer.onShutdown([]() {
        g_running = false;
    });

    if (!streamer.connect(signaling_url)) {
        fprintf(stderr, "Failed to connect to signaling server\n");
        return 1;
    }

    // Wait for signaling connection
    printf("[main] Waiting for signaling server...\n");
    for (int i = 0; i < 50 && !streamer.isConnected() && g_running; i++) {
        std::this_thread::sleep_for(std::chrono::milliseconds(100));
    }
    if (!streamer.isConnected()) {
        fprintf(stderr, "Could not connect to signaling server\n");
        return 1;
    }

    // ── 4. Main capture/encode/stream loop ───────────────────
    printf("[main] Streaming started. Press Ctrl+C to stop.\n");

    auto frame_duration = std::chrono::microseconds(1000000 / std::max(1, target_fps));
    auto start_time = std::chrono::steady_clock::now();
    uint64_t frame_count = 0;
    auto fps_timer = start_time;

    std::vector<uint8_t> annexb;
    annexb.reserve((size_t)init_w * (size_t)init_h); // best-effort initial reserve

    while (g_running) {
        // If nobody is watching, avoid burning CPU on capture/encode.
        if (streamer.viewerCount() == 0) {
            std::this_thread::sleep_for(std::chrono::milliseconds(10));
            continue;
        }

        if (g_res_changed) {
            g_res_changed = false;
            int dw = capture.width(), dh = capture.height();
            if (g_target_res == "4k") { dw = 3840; dh = 2160; }
            else if (g_target_res == "2k") { dw = 2560; dh = 1440; }
            else if (g_target_res == "1080p") { dw = 1920; dh = 1080; }
            else if (g_target_res == "720p") { dw = 1280; dh = 720; }
            else if (g_target_res == "480p") { dw = 854; dh = 480; }
            else { dw = capture.width(); dh = capture.height(); } // Native
            
            printf("[main] RE-INITIALIZING ENCODER: %dx%d (Target: %s)\n", dw, dh, g_target_res.c_str());
            
            // Adjust for aspect ratio if source is much wider than target
            // Actually, keep it simple for now as requested
            dw &= ~1; dh &= ~1;
            encoder.reinit(dw, dh, target_fps, bitrate_kbps);
        }

        if (g_use_pacing) {
            frame_duration = std::chrono::microseconds(1000000 / std::max(1, target_fps));
        }

        auto frame_start = std::chrono::steady_clock::now();

        // Capture
        const uint8_t* frame = capture.grab();
        if (!frame) {
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
            continue;
        }

        // Encode (with scaling)
        const auto& nals = encoder.encodeView(frame, capture.stride(), capture.width(), capture.height());

        // Compute timestamp
        auto elapsed = std::chrono::duration_cast<std::chrono::microseconds>(
            frame_start - start_time);

        // Concatenate all NAL units into one Annex B buffer for the streamer
        if (!nals.empty()) {
            size_t total = 0;
            bool is_key = false;
            for (auto& nal : nals) total += (size_t)nal.size;

            if (annexb.capacity() < total) annexb.reserve(total);
            annexb.resize(total);
            size_t off = 0;
            for (auto& nal : nals) {
                memcpy(annexb.data() + off, nal.data, (size_t)nal.size);
                off += (size_t)nal.size;
                if (nal.is_keyframe) is_key = true;
            }

            // Get cursor position only when we are actually sending.
            int cursor_x = 0, cursor_y = 0;
            capture.getCursorPosition(cursor_x, cursor_y);

            streamer.sendFrame(annexb.data(), (int)annexb.size(),
                               elapsed.count(), is_key, cursor_x, cursor_y);
        }

        frame_count++;

        // FPS logging every 5 seconds
        auto now = std::chrono::steady_clock::now();
        auto dt = std::chrono::duration_cast<std::chrono::seconds>(now - fps_timer);
        if (dt.count() >= 5) {
            double actual_fps = (double)frame_count / dt.count();
            printf("[main] %.1f FPS | %d viewer(s)\n", actual_fps, streamer.viewerCount());
            frame_count = 0;
            fps_timer = now;
        }

        // Frame pacing (disabled when using native FPS)
        if (g_use_pacing) {
            auto frame_end = std::chrono::steady_clock::now();
            auto frame_time = frame_end - frame_start;
            if (frame_time < frame_duration) {
                std::this_thread::sleep_for(frame_duration - frame_time);
            }
        }
    }

    printf("\n[main] Shutting down...\n");
    return 0;
}
