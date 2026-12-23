
#include "screen_capture.h"

#ifdef _WIN32

#define WIN32_LEAN_AND_MEAN
#include <Windows.h>

#include <d3d11.h>
#include <dxgi1_2.h>

#include <wrl/client.h>

#include <chrono>
#include <cstdio>
#include <cstring>
#include <vector>

using Microsoft::WRL::ComPtr;

struct ScreenCapture::Impl {
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> ctx;
    ComPtr<IDXGIOutputDuplication> duplication;
    ComPtr<ID3D11Texture2D> staging;
    std::vector<uint8_t> buffer;
    bool have_frame = false;
    std::chrono::steady_clock::time_point last_restart{};
};

ScreenCapture::ScreenCapture() : impl_(std::make_unique<Impl>()) {}
ScreenCapture::~ScreenCapture() = default;

static bool hr_ok(HRESULT hr, const char* msg) {
    if (SUCCEEDED(hr)) return true;
    fprintf(stderr, "[capture] %s (hr=0x%08lx)\n", msg, (unsigned long)hr);
    return false;
}

bool ScreenCapture::init() {
    UINT flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT;
#if defined(_DEBUG)
    flags |= D3D11_CREATE_DEVICE_DEBUG;
#endif

    D3D_FEATURE_LEVEL levels[] = {
        D3D_FEATURE_LEVEL_11_1,
        D3D_FEATURE_LEVEL_11_0,
    };
    D3D_FEATURE_LEVEL fl = D3D_FEATURE_LEVEL_11_0;

    HRESULT hr = D3D11CreateDevice(
        nullptr,
        D3D_DRIVER_TYPE_HARDWARE,
        nullptr,
        flags,
        levels,
        (UINT)(sizeof(levels) / sizeof(levels[0])),
        D3D11_SDK_VERSION,
        &impl_->device,
        &fl,
        &impl_->ctx);

    if (!hr_ok(hr, "D3D11CreateDevice failed")) return false;

    ComPtr<IDXGIDevice> dxgiDevice;
    hr = impl_->device.As(&dxgiDevice);
    if (!hr_ok(hr, "Query IDXGIDevice failed")) return false;

    ComPtr<IDXGIAdapter> adapter;
    hr = dxgiDevice->GetAdapter(&adapter);
    if (!hr_ok(hr, "GetAdapter failed")) return false;

    ComPtr<IDXGIOutput> output;
    hr = adapter->EnumOutputs(0, &output);
    if (!hr_ok(hr, "EnumOutputs(0) failed")) return false;

    ComPtr<IDXGIOutput1> output1;
    hr = output.As(&output1);
    if (!hr_ok(hr, "Query IDXGIOutput1 failed")) return false;

    ComPtr<IDXGIOutputDuplication> duplication;
    hr = output1->DuplicateOutput(impl_->device.Get(), &duplication);
    if (!hr_ok(hr, "DuplicateOutput failed")) return false;
    impl_->duplication = duplication;

    DXGI_OUTDUPL_DESC duplDesc{};
    impl_->duplication->GetDesc(&duplDesc);
    const auto& mode = duplDesc.ModeDesc;

    width_ = (int)mode.Width;
    height_ = (int)mode.Height;
    stride_ = width_ * 4;

    refresh_rate_hz_ = 0;
    if (mode.RefreshRate.Denominator != 0) {
        const double hz = (double)mode.RefreshRate.Numerator / (double)mode.RefreshRate.Denominator;
        if (hz > 1.0 && hz < 1000.0) refresh_rate_hz_ = (int)(hz + 0.5);
    }

    if (refresh_rate_hz_ > 0) printf("[capture] Screen: %dx%d @ %d Hz\n", width_, height_, refresh_rate_hz_);
    else printf("[capture] Screen: %dx%d\n", width_, height_);

    D3D11_TEXTURE2D_DESC desc{};
    desc.Width = mode.Width;
    desc.Height = mode.Height;
    desc.MipLevels = 1;
    desc.ArraySize = 1;
    desc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
    desc.SampleDesc.Count = 1;
    desc.Usage = D3D11_USAGE_STAGING;
    desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;

    hr = impl_->device->CreateTexture2D(&desc, nullptr, &impl_->staging);
    if (!hr_ok(hr, "CreateTexture2D(staging) failed")) return false;

    impl_->buffer.resize((size_t)stride_ * (size_t)height_);
    impl_->have_frame = false;
    return true;
}

const uint8_t* ScreenCapture::grab() {
    // Windows only delivers a frame when something on the screen changes. Repeat
    // the last one, or a student who joins during a still slide sees nothing.
    const auto last_frame = [this]() -> const uint8_t* {
        return impl_->have_frame ? impl_->buffer.data() : nullptr;
    };

    if (!impl_->duplication) {
        const auto now = std::chrono::steady_clock::now();
        if (now - impl_->last_restart > std::chrono::milliseconds(500)) {
            impl_->last_restart = now;
            if (init()) printf("[capture] Restarted\n");
        }
        if (!impl_->duplication) return last_frame();
    }

    DXGI_OUTDUPL_FRAME_INFO info{};
    ComPtr<IDXGIResource> res;

    HRESULT hr = impl_->duplication->AcquireNextFrame(5, &info, &res);
    if (hr == DXGI_ERROR_WAIT_TIMEOUT) {
        return last_frame();
    }
    if (!hr_ok(hr, "AcquireNextFrame failed")) {
        // Happens on the lock screen, UAC prompts and display changes.
        impl_->duplication.Reset();
        return last_frame();
    }

    ComPtr<ID3D11Texture2D> frame;
    hr = res.As(&frame);
    if (!hr_ok(hr, "AcquireNextFrame resource is not texture2D")) {
        impl_->duplication->ReleaseFrame();
        return nullptr;
    }

    impl_->ctx->CopyResource(impl_->staging.Get(), frame.Get());

    D3D11_MAPPED_SUBRESOURCE mapped{};
    hr = impl_->ctx->Map(impl_->staging.Get(), 0, D3D11_MAP_READ, 0, &mapped);
    if (!hr_ok(hr, "Map(staging) failed")) {
        impl_->duplication->ReleaseFrame();
        return nullptr;
    }

    const auto* src = static_cast<const uint8_t*>(mapped.pData);
    const size_t dstStride = (size_t)stride_;
    const size_t srcStride = (size_t)mapped.RowPitch;

    if (srcStride == dstStride) {
        memcpy(impl_->buffer.data(), src, dstStride * (size_t)height_);
    } else {
        for (int y = 0; y < height_; ++y) {
            memcpy(impl_->buffer.data() + (size_t)y * dstStride, src + (size_t)y * srcStride, dstStride);
        }
    }

    impl_->ctx->Unmap(impl_->staging.Get(), 0);
    impl_->duplication->ReleaseFrame();
    impl_->have_frame = true;

    return impl_->buffer.data();
}

void ScreenCapture::getCursorPosition(int& x, int& y) {
    POINT p{};
    if (GetCursorPos(&p)) {
        x = (int)p.x;
        y = (int)p.y;
    } else {
        x = 0;
        y = 0;
    }
}

#else

#include <xcb/xcb.h>
#include <xcb/shm.h>

#include <sys/ipc.h>
#include <sys/shm.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <algorithm>

struct ScreenCapture::Impl {
    xcb_connection_t* conn   = nullptr;
    xcb_screen_t*     screen = nullptr;

    // SHM
    int               shm_id  = -1;
    uint8_t*          shm_ptr = nullptr;
    xcb_shm_seg_t     shm_seg = 0;
    bool              use_shm = false;

    // Fallback buffer (no SHM)
    std::vector<uint8_t> fallback_buf;
};

ScreenCapture::ScreenCapture() : impl_(std::make_unique<Impl>()) {}

ScreenCapture::~ScreenCapture() {
    if (impl_->use_shm && impl_->conn) {
        xcb_shm_detach(impl_->conn, impl_->shm_seg);
    }
    if (impl_->shm_ptr && impl_->shm_ptr != (uint8_t*)-1) {
        shmdt(impl_->shm_ptr);
    }
    if (impl_->shm_id >= 0) {
        shmctl(impl_->shm_id, IPC_RMID, nullptr);
    }
    if (impl_->conn) {
        xcb_disconnect(impl_->conn);
    }
}

bool ScreenCapture::init() {
    // Connect to X server
    int screen_num = 0;
    impl_->conn = xcb_connect(nullptr, &screen_num);
    if (xcb_connection_has_error(impl_->conn)) {
        fprintf(stderr, "[capture] Failed to connect to X server\n");
        return false;
    }

    // Get the screen
    const xcb_setup_t* setup = xcb_get_setup(impl_->conn);
    xcb_screen_iterator_t iter = xcb_setup_roots_iterator(setup);
    for (int i = 0; i < screen_num; i++) {
        xcb_screen_next(&iter);
    }
    impl_->screen = iter.data;

    width_  = impl_->screen->width_in_pixels;
    height_ = impl_->screen->height_in_pixels;
    stride_ = width_ * 4;  // BGRA

    printf("[capture] Screen: %dx%d\n", width_, height_);

    // Try to set up SHM for faster capture
    size_t buf_size = (size_t)stride_ * height_;

    // Check SHM extension
    xcb_shm_query_version_reply_t* shm_reply =
        xcb_shm_query_version_reply(impl_->conn,
            xcb_shm_query_version(impl_->conn), nullptr);

    if (shm_reply) {
        free(shm_reply);

        impl_->shm_id = shmget(IPC_PRIVATE, buf_size, IPC_CREAT | 0600);
        if (impl_->shm_id >= 0) {
            impl_->shm_ptr = (uint8_t*)shmat(impl_->shm_id, nullptr, 0);
            if (impl_->shm_ptr != (uint8_t*)-1) {
                impl_->shm_seg = xcb_generate_id(impl_->conn);
                xcb_shm_attach(impl_->conn, impl_->shm_seg, impl_->shm_id, 0);
                xcb_flush(impl_->conn);
                impl_->use_shm = true;
                printf("[capture] Using SHM for capture\n");
            }
        }
    }

    if (!impl_->use_shm) {
        printf("[capture] SHM not available, using fallback\n");
        impl_->fallback_buf.resize(buf_size);
    }

    return true;
}

const uint8_t* ScreenCapture::grab() {
    xcb_drawable_t root = impl_->screen->root;

    if (impl_->use_shm) {
        // SHM get image — fast path
        auto cookie = xcb_shm_get_image(impl_->conn, root,
            0, 0, width_, height_, ~0, XCB_IMAGE_FORMAT_Z_PIXMAP,
            impl_->shm_seg, 0);

        auto* reply = xcb_shm_get_image_reply(impl_->conn, cookie, nullptr);
        if (!reply) {
            fprintf(stderr, "[capture] SHM get_image failed\n");
            return nullptr;
        }
        free(reply);
        return impl_->shm_ptr;
    } else {
        // Fallback: xcb_get_image
        auto cookie = xcb_get_image(impl_->conn, XCB_IMAGE_FORMAT_Z_PIXMAP,
            root, 0, 0, width_, height_, ~0);

        auto* reply = xcb_get_image_reply(impl_->conn, cookie, nullptr);
        if (!reply) {
            fprintf(stderr, "[capture] get_image failed\n");
            return nullptr;
        }

        uint8_t* data = xcb_get_image_data(reply);
        int len = xcb_get_image_data_length(reply);
        memcpy(impl_->fallback_buf.data(), data, std::min((size_t)len, impl_->fallback_buf.size()));
        free(reply);
        return impl_->fallback_buf.data();
    }
}

void ScreenCapture::getCursorPosition(int& x, int& y) {
    x = 0; y = 0;
    if (!impl_->conn || !impl_->screen) return;

    auto cookie = xcb_query_pointer(impl_->conn, impl_->screen->root);
    auto reply = xcb_query_pointer_reply(impl_->conn, cookie, nullptr);
    if (reply) {
        x = reply->root_x;
        y = reply->root_y;
        free(reply);
    }
}

#endif
