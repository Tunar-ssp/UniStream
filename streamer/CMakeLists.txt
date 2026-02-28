cmake_minimum_required(VERSION 3.16)
project(unistream_streamer LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

option(UNISTREAM_NO_CONSOLE "Build Windows streamer with no console window" OFF)

# ── Find dependencies ─────────────────────────────────────────────
if(WIN32)
    # Use vcpkg-friendly CONFIG mode
    find_package(LibDataChannel CONFIG REQUIRED)
    
    # Try to find x264 via vcpkg/cmake config or fallback
    find_package(x264 CONFIG QUIET)
    if(NOT x264_FOUND)
        find_path(X264_INCLUDE_DIR x264.h)
        find_library(X264_LIBRARY NAMES x264 libx264)
        if(NOT X264_INCLUDE_DIR OR NOT X264_LIBRARY)
            message(FATAL_ERROR "x264 not found. Please ensure it is installed via vcpkg or provided in paths.")
        endif()
    endif()
else()
    find_package(PkgConfig REQUIRED)

    # libdatachannel
    find_package(LibDataChannel QUIET)
    if(NOT LibDataChannel_FOUND)
        pkg_check_modules(DATACHANNEL REQUIRED libdatachannel)
    endif()

    # x264
    pkg_check_modules(X264 REQUIRED x264)

    # XCB and X11 extensions (screen capture, remote control, cursor)
    pkg_check_modules(XCB REQUIRED xcb xcb-shm x11 xtst xfixes)
endif()

# pthreads
find_package(Threads REQUIRED)

# ── Sources ───────────────────────────────────────────────────────
add_executable(unistream
    src/main.cpp
    src/screen_capture.cpp
    src/encoder.cpp
    src/streamer.cpp
    src/input_controller.cpp
)

if(WIN32 AND UNISTREAM_NO_CONSOLE)
    set_target_properties(unistream PROPERTIES WIN32_EXECUTABLE TRUE)
    if(MSVC)
        target_link_options(unistream PRIVATE "/SUBSYSTEM:WINDOWS" "/ENTRY:mainCRTStartup")
    endif()
endif()

target_include_directories(unistream PRIVATE
    src
)

if(WIN32)
    target_include_directories(unistream PRIVATE ${X264_INCLUDE_DIR})
else()
    target_include_directories(unistream PRIVATE
        ${DATACHANNEL_INCLUDE_DIRS}
        ${X264_INCLUDE_DIRS}
        ${XCB_INCLUDE_DIRS}
    )
endif()

if(NOT WIN32)
    target_link_directories(unistream PRIVATE
        ${DATACHANNEL_LIBRARY_DIRS}
        ${X264_LIBRARY_DIRS}
        ${XCB_LIBRARY_DIRS}
    )
endif()

target_link_libraries(unistream PRIVATE
    Threads::Threads
)

if(WIN32)
    if(TARGET x264::x264)
        target_link_libraries(unistream PRIVATE x264::x264)
    else()
        target_include_directories(unistream PRIVATE ${X264_INCLUDE_DIR})
        target_link_libraries(unistream PRIVATE ${X264_LIBRARY})
    endif()
    
    target_link_libraries(unistream PRIVATE
        LibDataChannel::LibDataChannel
        d3d11
        dxgi
    )
else()
    target_link_libraries(unistream PRIVATE
        ${DATACHANNEL_LIBRARIES}
        ${X264_LIBRARIES}
        ${XCB_LIBRARIES}
    )
endif()

# If libdatachannel was found via cmake config
if(LibDataChannel_FOUND AND NOT WIN32)
    target_link_libraries(unistream PRIVATE LibDataChannel::LibDataChannel)
endif()

if(NOT WIN32)
    target_compile_options(unistream PRIVATE -Wall -Wextra -O2)
endif()
