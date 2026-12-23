#include "encoder.h"

#include <x264.h>
#include <cstdio>
#include <cstring>

struct H264Encoder::Impl {
    x264_t*         encoder = nullptr;
    x264_param_t    params  = {};
    x264_picture_t  pic_in  = {};
    x264_picture_t  pic_out = {};

    int width  = 0;
    int height = 0;
    int64_t frame_num = 0;
    bool force_key = false;

    // Temp buffer for color conversion (BGRA → I420)
    std::vector<uint8_t> yuv_buf;

    // Reused NAL output to avoid per-frame allocations.
    std::vector<H264Encoder::NalUnit> out_nals;
};

H264Encoder::H264Encoder() : impl_(std::make_unique<Impl>()) {}

H264Encoder::~H264Encoder() {
    if (impl_->encoder) {
        x264_encoder_close(impl_->encoder);
    }
    x264_picture_clean(&impl_->pic_in);
}

bool H264Encoder::reinit(int width, int height, int fps, int bitrate_kbps) {
    if (impl_->encoder) {
        x264_encoder_close(impl_->encoder);
        impl_->encoder = nullptr;
    }
    x264_picture_clean(&impl_->pic_in);

    impl_->width  = width;
    impl_->height = height;

    // Configure x264 for low-latency streaming
    x264_param_default_preset(&impl_->params, "ultrafast", "zerolatency");

    impl_->params.i_csp            = X264_CSP_I420;
    impl_->params.i_width          = width;
    impl_->params.i_height         = height;
    impl_->params.i_fps_num        = fps;
    impl_->params.i_fps_den        = 1;
    // 0 lets x264 choose based on CPU.
    impl_->params.i_threads        = 0;
    impl_->params.i_slice_count    = 0;
    impl_->params.b_sliced_threads = 1;
    impl_->params.i_sync_lookahead = 0;
    impl_->params.rc.i_lookahead   = 0;
    impl_->params.b_vfr_input      = 0;

    // Bitrate control: Use CRF (Constant Rate Factor) for better quality/performance
    impl_->params.rc.i_rc_method   = X264_RC_CRF;
    impl_->params.rc.f_rf_constant = 24.0;
    impl_->params.rc.i_vbv_max_bitrate = bitrate_kbps;
    impl_->params.rc.i_vbv_buffer_size = bitrate_kbps / 2;

    // Keyframes
    impl_->params.i_keyint_max     = fps * 4;
    impl_->params.i_keyint_min     = fps;
    impl_->params.b_intra_refresh  = 0;

    // NAL unit output
    impl_->params.b_repeat_headers = 1;
    impl_->params.b_annexb         = 1;

    x264_param_apply_profile(&impl_->params, "baseline");

    if (x264_picture_alloc(&impl_->pic_in, X264_CSP_I420, width, height) < 0) {
        fprintf(stderr, "[encoder] Failed to allocate picture\n");
        return false;
    }

    impl_->encoder = x264_encoder_open(&impl_->params);
    if (!impl_->encoder) {
        fprintf(stderr, "[encoder] Failed to open x264 encoder\n");
        return false;
    }

    printf("[encoder] x264 (re)initialized: %dx%d @ %d fps\n", width, height, fps);
    return true;
}

void H264Encoder::forceKeyframe() { impl_->force_key = true; }

// Fast Bilinear Scaling BGRA → I420
static void bgra_to_i420_scaled(const uint8_t* bgra, int stride,
                                uint8_t* y_plane, uint8_t* u_plane, uint8_t* v_plane,
                                int y_stride, int uv_stride,
                                int src_w, int src_h,
                                int dst_w, int dst_h) {
    if (src_w == dst_w && src_h == dst_h) {
        // Fast path: No scaling
        for (int row = 0; row < dst_h; row++) {
            const uint8_t* src = bgra + row * stride;
            uint8_t* y = y_plane + row * y_stride;
            for (int col = 0; col < dst_w; col++) {
                y[col] = (uint8_t)(((66 * src[col*4+2] + 129 * src[col*4+1] + 25 * src[col*4+0] + 128) >> 8) + 16);
            }
        }
        for (int row = 0; row < dst_h; row += 2) {
            const uint8_t* src0 = bgra + row * stride;
            const uint8_t* src1 = bgra + (row+1) * stride;
            uint8_t* u = u_plane + (row/2) * uv_stride;
            uint8_t* v = v_plane + (row/2) * uv_stride;
            for (int col = 0; col < dst_w; col += 2) {
                int b = (src0[col*4+0] + src0[(col+1)*4+0] + src1[col*4+0] + src1[(col+1)*4+0]) >> 2;
                int g = (src0[col*4+1] + src0[(col+1)*4+1] + src1[col*4+1] + src1[(col+1)*4+1]) >> 2;
                int r = (src0[col*4+2] + src0[(col+1)*4+2] + src1[col*4+2] + src1[(col+1)*4+2]) >> 2;
                u[col/2] = (uint8_t)(((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128);
                v[col/2] = (uint8_t)(((112 * r - 94 * g - 18 * b + 128) >> 8) + 128);
            }
        }
        return;
    }

    // Fixed-point scaling (16.16)
    uint32_t x_step = (uint32_t)((((uint64_t)src_w) << 16) / dst_w);
    uint32_t y_step = (uint32_t)((((uint64_t)src_h) << 16) / dst_h);

    for (int i = 0; i < dst_h; i++) {
        uint32_t sy_fp = i * y_step;
        uint32_t sy = sy_fp >> 16;
        uint32_t fy = sy_fp & 0xFFFF;
        uint32_t sy1 = std::min(sy + 1, (uint32_t)src_h - 1);

        const uint8_t* src0_row = bgra + sy * stride;
        const uint8_t* src1_row = bgra + sy1 * stride;
        uint8_t* y_row = y_plane + i * y_stride;

        for (int j = 0; j < dst_w; j++) {
            uint32_t sx_fp = j * x_step;
            uint32_t sx = sx_fp >> 16;
            uint32_t fx = sx_fp & 0xFFFF;
            uint32_t sx1 = std::min(sx + 1, (uint32_t)src_w - 1);

            auto sample = [&](int off) {
                int p00 = src0_row[sx * 4 + off], p10 = src0_row[sx1 * 4 + off];
                int p01 = src1_row[sx * 4 + off], p11 = src1_row[sx1 * 4 + off];
                int top = p00 + (((p10 - p00) * (int)fx) >> 16);
                int bot = p01 + (((p11 - p01) * (int)fx) >> 16);
                return (uint8_t)(top + (((bot - top) * (int)fy) >> 16));
            };

            uint8_t b = sample(0), g = sample(1), r = sample(2);
            y_row[j] = (uint8_t)(((66 * r + 129 * g + 25 * b + 128) >> 8) + 16);

            if (i % 2 == 0 && j % 2 == 0) {
                u_plane[(i/2) * uv_stride + (j/2)] = (uint8_t)(((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128);
                v_plane[(i/2) * uv_stride + (j/2)] = (uint8_t)(((112 * r - 94 * g - 18 * b + 128) >> 8) + 128);
            }
        }
    }
}

const std::vector<H264Encoder::NalUnit>& H264Encoder::encodeView(const uint8_t* bgra, int stride, int src_w, int src_h) {
    impl_->out_nals.clear();
    if (!impl_->encoder) return impl_->out_nals;

    // Convert & Scale BGRA → I420 into x264's picture planes
    bgra_to_i420_scaled(bgra, stride,
                        impl_->pic_in.img.plane[0],
                        impl_->pic_in.img.plane[1],
                        impl_->pic_in.img.plane[2],
                        impl_->pic_in.img.i_stride[0],
                        impl_->pic_in.img.i_stride[1],
                        src_w, src_h,
                        impl_->width, impl_->height);

    impl_->pic_in.i_pts = impl_->frame_num++;
    impl_->pic_in.i_type = impl_->force_key ? X264_TYPE_IDR : X264_TYPE_AUTO;
    impl_->force_key = false;

    // Encode
    x264_nal_t* nals = nullptr;
    int num_nals = 0;
    int frame_size = x264_encoder_encode(impl_->encoder, &nals, &num_nals,
                                          &impl_->pic_in, &impl_->pic_out);

    if (frame_size < 0) {
        fprintf(stderr, "[encoder] Encode error\n");
        return impl_->out_nals;
    }

    for (int i = 0; i < num_nals; i++) {
        impl_->out_nals.push_back({
            nals[i].p_payload,
            nals[i].i_payload,
            impl_->pic_out.b_keyframe != 0,
        });
    }

    return impl_->out_nals;
}

std::vector<H264Encoder::NalUnit> H264Encoder::encode(const uint8_t* bgra, int stride, int src_w, int src_h) {
    const auto& view = encodeView(bgra, stride, src_w, src_h);
    return std::vector<NalUnit>(view.begin(), view.end());
}
