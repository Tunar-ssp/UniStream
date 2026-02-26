#pragma once

#include <string>
#include <memory>

/**
 * InputController: Uses X11 XTest extension to simulate
 * remote mouse movements, clicks, and keystrokes.
 */
class InputController {
public:
    InputController();
    ~InputController();

    InputController(const InputController&) = delete;
    InputController& operator=(const InputController&) = delete;

    bool init();

    // Mouse control
    void moveMouse(int x, int y);
    void clickMouse(int button, bool down);
    void scrollMouse(int delta);

    // Keyboard control
    void keyPress(const std::string& key, bool down);

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};
