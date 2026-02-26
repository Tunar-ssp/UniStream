
#include "input_controller.h"

#ifdef _WIN32

#include <cstdio>

struct InputController::Impl {
    int unused = 0;
};

InputController::InputController() : impl_(std::make_unique<Impl>()) {}
InputController::~InputController() = default;

bool InputController::init() {
    printf("[input] Windows input control disabled (streaming-only)\n");
    return true;
}

void InputController::moveMouse(int, int) {}
void InputController::clickMouse(int, bool) {}
void InputController::scrollMouse(int) {}
void InputController::keyPress(const std::string&, bool) {}

#else

#include <X11/Xlib.h>
#include <X11/keysym.h>
#include <X11/extensions/XTest.h>

#include <cstdio>
#include <cstring>

struct InputController::Impl {
    Display* display = nullptr;
};

InputController::InputController() : impl_(std::make_unique<Impl>()) {}

InputController::~InputController() {
    if (impl_->display) {
        XCloseDisplay(impl_->display);
    }
}

bool InputController::init() {
    impl_->display = XOpenDisplay(nullptr);
    if (!impl_->display) {
        fprintf(stderr, "[input] Failed to open X display for XTest\n");
        return false;
    }

    int event_base, error_base, major, minor;
    if (!XTestQueryExtension(impl_->display, &event_base, &error_base, &major, &minor)) {
        fprintf(stderr, "[input] XTest extension not supported\n");
        XCloseDisplay(impl_->display);
        impl_->display = nullptr;
        return false;
    }

    printf("[input] XTest initialized\n");
    return true;
}

void InputController::moveMouse(int x, int y) {
    if (!impl_->display) return;
    XTestFakeMotionEvent(impl_->display, -1, x, y, CurrentTime);
    XFlush(impl_->display);
}

void InputController::clickMouse(int button, bool down) {
    if (!impl_->display) return;
    XTestFakeButtonEvent(impl_->display, button, down, CurrentTime);
    XFlush(impl_->display);
}

void InputController::scrollMouse(int delta) {
    if (!impl_->display) return;
    // X11 button 4 = scroll up, 5 = scroll down
    int button = (delta > 0) ? 4 : 5;
    XTestFakeButtonEvent(impl_->display, button, True, CurrentTime);
    XTestFakeButtonEvent(impl_->display, button, False, CurrentTime);
    XFlush(impl_->display);
}

void InputController::keyPress(const std::string& key, bool down) {
    if (!impl_->display) return;

    // Very basic key mapping for now
    KeySym sym = XStringToKeysym(key.c_str());
    if (sym == NoSymbol) {
        if (key.length() == 1) {
            sym = key[0];
        } else {
            return;
        }
    }

    KeyCode code = XKeysymToKeycode(impl_->display, sym);
    if (code != 0) {
        XTestFakeKeyEvent(impl_->display, code, down, CurrentTime);
        XFlush(impl_->display);
    }
}

#endif
