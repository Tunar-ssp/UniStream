#pragma once

#include <cstdint>
#include <vector>
#include <memory>

/**
 * H264 encoder using x264.
 * Takes raw BGRA frames and produces H264 NAL units.
 */
class H264Encoder {
public:
    H264Encoder();
    ~H264Encoder();

    H264Encoder(const H264Encoder&) = delete;
    H264Encoder& operator=(const H264Encoder&) = delete;

    /// Re-initialize the encoder for new dimensions
    bool reinit(int width, int height, int fps = 30, int bitrate_kbps = 4000);

    /// Make the next encoded frame a keyframe, so a new viewer sees a picture at once.
    void forceKeyframe();

    /// Encode one BGRA frame. Returns encoded NAL unit data.
    /// @param source_width  The width of the input bgra buffer
    /// @param source_height The height of the input bgra buffer
    struct NalUnit {
        const uint8_t* data;
        int            size;
        bool           is_keyframe;
    };

    /// Encode frame, returns vector of NAL units
    /// Automatically scales from [source_width x source_height] to the initialized dimensions
    std::vector<NalUnit> encode(const uint8_t* bgra, int stride, int source_width, int source_height);

    /// Encode frame and return a reference to an internal vector reused across calls.
    /// The reference remains valid until the next encodeView() call.
    const std::vector<NalUnit>& encodeView(const uint8_t* bgra, int stride, int source_width, int source_height);

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};
