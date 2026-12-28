#!/bin/sh
# Builds out/remotia-audio.dll with MinGW-w64.
set -e
cd "$(dirname "$0")"
mkdir -p out
g++ -std=c++17 -O2 -Wall -DUNICODE -D_UNICODE -shared -static -s -o out/remotia-audio.dll audio.cpp -lole32 -luuid
echo "Built out/remotia-audio.dll"
