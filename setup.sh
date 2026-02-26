#!/bin/bash
# UniStream V2 Setup Script
set -e

echo "--- Installing Python Dependencies ---"
python3 -m pip install -r requirements.txt

echo "--- Building C++ Streamer ---"
cd streamer
mkdir -p build
cd build
cmake ..
make -j$(nproc)
cd ../..

echo "Setup Complete!"
