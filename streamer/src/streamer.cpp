#include "streamer.h"
#include "input_controller.h"

#include <rtc/rtc.hpp>
#include <rtc/rtp.hpp>
#include "json_util.h"

#include <atomic>
#include <mutex>
#include <unordered_map>
#include <chrono>
#include <cstdio>
#include <vector>

// ── Viewer peer ──────────────────────────────────────────────────────
struct ViewerPeer {
    std::string                         id;
    std::shared_ptr<rtc::PeerConnection> pc;
    std::shared_ptr<rtc::Track>          video_track;
    std::shared_ptr<rtc::DataChannel>    dc_chat;
    std::shared_ptr<rtc::DataChannel>    dc_control;
    std::shared_ptr<rtc::RtpPacketizationConfig> rtp_config;
    bool                                 ready = false;

    uint32_t                             ssrc  = 0;
    uint16_t                             seq   = 0;
};

// ── Impl ─────────────────────────────────────────────────────────────
struct Streamer::Impl {
    std::shared_ptr<rtc::WebSocket>      ws;
    bool                                  ws_connected = false;

    std::mutex                            mtx;
    std::unordered_map<std::string, std::shared_ptr<ViewerPeer>> viewers;

    std::string                           signaling_url;
    std::unique_ptr<InputController>      input;
    bool                                  control_granted = false;
    std::atomic<bool>                     keyframe_wanted{false};

    uint32_t                              clock_rate = 90000;
    uint32_t                              start_ssrc = 42;

    std::function<void(const std::string&)> resolution_cb;
    std::function<void(int)>               fps_cb;
    std::function<void()>                  shutdown_cb;

    void onWsMessage(const std::string& raw);
    void createOffer(const std::string& viewer_id);
    void handleAnswer(const std::string& viewer_id, const std::string& sdp);
    void handleIce(const std::string& viewer_id, const std::string& candidate_json_str);
};

// ── Streamer ─────────────────────────────────────────────────────────
Streamer::Streamer() : impl_(std::make_unique<Impl>()) {
    impl_->input = std::make_unique<InputController>();
    impl_->input->init();
}
Streamer::~Streamer() {
    if (impl_->ws) {
        impl_->ws->close();
    }
}

void Streamer::setControlGranted(bool granted) {
    impl_->control_granted = granted;
}

bool Streamer::connect(const std::string& signaling_url) {
    impl_->signaling_url = signaling_url;

    impl_->ws = std::make_shared<rtc::WebSocket>();

    impl_->ws->onOpen([this]() {
        printf("[streamer] Connected to signaling server\n");
        impl_->ws_connected = true;

        // Identify as streamer
        SimpleJson msg;
        msg.set("type", "streamer");
        impl_->ws->send(msg.dump());
    });

    impl_->ws->onMessage([this](auto data) {
        if (std::holds_alternative<std::string>(data)) {
            impl_->onWsMessage(std::get<std::string>(data));
        }
    });

    impl_->ws->onClosed([this]() {
        printf("[streamer] Signaling connection closed\n");
        impl_->ws_connected = false;
    });

    impl_->ws->onError([](const std::string& error) {
        fprintf(stderr, "[streamer] WebSocket error: %s\n", error.c_str());
    });

    printf("[streamer] Connecting to %s\n", signaling_url.c_str());
    impl_->ws->open(signaling_url);

    return true;
}

void Streamer::Impl::onWsMessage(const std::string& raw) {
    auto msg = SimpleJson::parse(raw);

    std::string type = msg.get("type");

    if (type == "viewer-joined") {
        std::string vid = msg.get("viewerId");
        printf("[streamer] Viewer joined: %s\n", vid.c_str());
        createOffer(vid);
    }
    else if (type == "answer") {
        std::string source = msg.get("source");
        std::string sdp = msg.get("data");
        handleAnswer(source, sdp);
    }
    else if (type == "ice") {
        std::string source = msg.get("source");
        handleIce(source, msg.get("data"));
    }
    else if (type == "viewer-left") {
        std::string vid = msg.get("viewerId");
        printf("[streamer] Viewer left: %s\n", vid.c_str());
        std::lock_guard<std::mutex> lk(mtx);
        viewers.erase(vid);
    }
    else if (type == "set_resolution") {
        std::string res = msg.get("res");
        printf("[streamer] Resolution change requested: %s\n", res.c_str());
        if (resolution_cb) resolution_cb(res);
    }
    else if (type == "set_fps") {
        int fps = atoi(msg.get("fps").c_str());
        printf("[streamer] FPS change requested: %d\n", fps);
        if (fps_cb) fps_cb(fps);
    }
    else if (type == "shutdown") {
        printf("[streamer] Shutdown requested by server\n");
        if (shutdown_cb) shutdown_cb();
    }
}

void Streamer::Impl::createOffer(const std::string& viewer_id) {
    rtc::Configuration config;
    config.iceServers.emplace_back("stun:stun.l.google.com:19302");
    config.iceServers.emplace_back("stun:stun1.l.google.com:19302");
    // Creating a data channel would otherwise start negotiation before
    // onLocalDescription is registered, and the offer could be lost.
    config.disableAutoNegotiation = true;

    auto peer = std::make_shared<ViewerPeer>();
    peer->id   = viewer_id;
    peer->ssrc = start_ssrc++;
    peer->pc   = std::make_shared<rtc::PeerConnection>(config);

    // Add H264 video track
    rtc::Description::Video media("video", rtc::Description::Direction::SendOnly);
    media.addH264Codec(96);  // payload type 96
    media.addSSRC(peer->ssrc, "video-stream");

    auto track = peer->pc->addTrack(media);

    // Configure RTP
    auto rtp_config = std::make_shared<rtc::RtpPacketizationConfig>(
        peer->ssrc,           // ssrc
        "video-stream",       // cname
        96,                   // payload type
        rtc::H264RtpPacketizer::ClockRate  // 90000
    );

    auto packetizer = std::make_shared<rtc::H264RtpPacketizer>(
        // x264 emits both 3- and 4-byte start codes within one frame.
        rtc::H264RtpPacketizer::Separator::StartSequence,
        rtp_config
    );

    // Browsers ask for a keyframe (PLI) or a resend (NACK) when packets get lost.
    packetizer->addToChain(std::make_shared<rtc::RtcpSrReporter>(rtp_config));
    packetizer->addToChain(std::make_shared<rtc::RtcpNackResponder>());
    packetizer->addToChain(std::make_shared<rtc::PliHandler>([this]() { keyframe_wanted = true; }));

    track->setMediaHandler(packetizer);

    peer->video_track = track;
    peer->rtp_config  = rtp_config;

    track->onOpen([this, peer]() {
        printf("[streamer] Track open for %s\n", peer->id.c_str());
        peer->ready = true;
        keyframe_wanted = true;
    });

    track->onClosed([peer]() {
        printf("[streamer] Track closed for %s\n", peer->id.c_str());
        peer->ready = false;
    });

    // Add Data Channels
    peer->dc_chat = peer->pc->createDataChannel("chat");
    peer->dc_chat->onMessage([peer](auto data) {
        if (std::holds_alternative<std::string>(data)) {
            printf("[chat %s] %s\n", peer->id.c_str(), std::get<std::string>(data).c_str());
        }
    });

    peer->dc_control = peer->pc->createDataChannel("control");
    peer->dc_control->onMessage([this, peer](auto data) {
        if (!control_granted || !std::holds_alternative<std::string>(data)) return;
        
        auto str = std::get<std::string>(data);
        auto msg = SimpleJson::parse(str);
        std::string type = msg.get("type");

        if (type == "mousemove") {
            int x = std::stoi(msg.get("x", "0"));
            int y = std::stoi(msg.get("y", "0"));
            input->moveMouse(x, y);
        } else if (type == "mousedown") {
            int btn = std::stoi(msg.get("button", "1"));
            input->clickMouse(btn, true);
        } else if (type == "mouseup") {
            int btn = std::stoi(msg.get("button", "1"));
            input->clickMouse(btn, false);
        } else if (type == "scroll") {
            int delta = std::stoi(msg.get("delta", "0"));
            input->scrollMouse(delta);
        } else if (type == "keydown") {
            input->keyPress(msg.get("key"), true);
        } else if (type == "keyup") {
            input->keyPress(msg.get("key"), false);
        }
    });

    // ICE candidate → send to viewer via signaling
    peer->pc->onLocalCandidate([this, viewer_id](rtc::Candidate candidate) {
        SimpleJson nested;
        nested.set("candidate", std::string(candidate));
        nested.set("sdpMid", candidate.mid());

        SimpleJson msg;
        msg.set("type", "ice");
        msg.set("target", viewer_id);
        msg.set("_nested_data_", "");

        if (ws && ws_connected) ws->send(msg.dumpWithNestedData(nested.dump()));
    });

    // State change
    peer->pc->onStateChange([viewer_id](rtc::PeerConnection::State state) {
        printf("[streamer] Peer %s state: %d\n", viewer_id.c_str(), (int)state);
    });

    // Gathering state → send offer when complete (or trickle)
    peer->pc->onLocalDescription([this, viewer_id](rtc::Description desc) {
        SimpleJson msg;
        msg.set("type", "offer");
        msg.set("target", viewer_id);
        msg.set("data", std::string(desc));
        if (ws && ws_connected) ws->send(msg.dump());
        printf("[streamer] Sent offer to %s\n", viewer_id.c_str());
    });

    peer->pc->setLocalDescription();

    // Store
    {
        std::lock_guard<std::mutex> lk(mtx);
        viewers[viewer_id] = peer;
    }
}

void Streamer::Impl::handleAnswer(const std::string& viewer_id, const std::string& sdp) {
    std::lock_guard<std::mutex> lk(mtx);
    auto it = viewers.find(viewer_id);
    if (it == viewers.end()) return;

    rtc::Description answer(sdp, "answer");
    it->second->pc->setRemoteDescription(answer);
    printf("[streamer] Set answer from %s\n", viewer_id.c_str());
}

void Streamer::Impl::handleIce(const std::string& viewer_id, const std::string& candidate_json_str) {
    std::lock_guard<std::mutex> lk(mtx);
    auto it = viewers.find(viewer_id);
    if (it == viewers.end()) return;

    auto candidate_json = SimpleJson::parse(candidate_json_str);
    std::string cand = candidate_json.get("candidate");
    std::string mid  = candidate_json.get("sdpMid");

    if (!cand.empty()) {
        it->second->pc->addRemoteCandidate(rtc::Candidate(cand, mid));
    }
}

void Streamer::sendFrame(const uint8_t* data, int size, uint64_t timestamp_us, bool /*is_keyframe*/, int cursor_x, int cursor_y) {
    // Convert timestamp to RTP units (90kHz clock)
    uint32_t rtp_ts = (uint32_t)(timestamp_us * 90 / 1000);  // us → 90kHz ticks

    // Snapshot ready peers under lock, then release lock while sending.
    std::vector<std::shared_ptr<ViewerPeer>> ready;
    ready.reserve(8);
    {
        std::lock_guard<std::mutex> lk(impl_->mtx);
        for (auto& kv : impl_->viewers) {
            const auto& peer = kv.second;
            if (peer && peer->ready) ready.push_back(peer);
        }
    }

    // Throttle cursor updates (they don't need to be sent every video frame).
    static auto last_cursor_send = std::chrono::steady_clock::now();
    const auto now = std::chrono::steady_clock::now();
    const bool send_cursor = (now - last_cursor_send) >= std::chrono::milliseconds(33); // ~30Hz
    std::string cursor_msg;
    if (send_cursor) {
        last_cursor_send = now;
        cursor_msg.reserve(64);
        cursor_msg = std::string("{\"type\":\"cursor\",\"x\":\"") + std::to_string(cursor_x) + "\",\"y\":\"" + std::to_string(cursor_y) + "\"}";
    }

    for (auto& peer : ready) {
        try {
            if (send_cursor && peer->dc_control && peer->dc_control->isOpen()) {
                peer->dc_control->send(cursor_msg);
            }

            if (peer->video_track) {
                peer->rtp_config->timestamp = rtp_ts;
                peer->video_track->send(reinterpret_cast<const std::byte*>(data), size);
            }
        } catch (const std::exception& e) {
            fprintf(stderr, "[streamer] Send error: %s\n", e.what());
        }
    }
}

void Streamer::poll() {
    // libdatachannel uses its own event loop — nothing needed here
}

void Streamer::onResolutionChange(std::function<void(const std::string&)> cb) {
    impl_->resolution_cb = cb;
}

void Streamer::onFpsChange(std::function<void(int)> cb) {
    impl_->fps_cb = cb;
}

void Streamer::onShutdown(std::function<void()> cb) {
    impl_->shutdown_cb = cb;
}


bool Streamer::takeKeyframeRequest() {
    return impl_->keyframe_wanted.exchange(false);
}

int Streamer::viewerCount() const {
    std::lock_guard<std::mutex> lk(impl_->mtx);
    int count = 0;
    for (auto& [_, p] : impl_->viewers) {
        if (p->ready) count++;
    }
    return count;
}

bool Streamer::isConnected() const {
    return impl_->ws_connected;
}
