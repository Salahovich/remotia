#!/bin/sh
# Builds out/remotia-camera.dll with MinGW-w64.
set -e
cd "$(dirname "$0")"
mkdir -p out/obj
flags="-std=c++17 -O2 -ftree-vectorize -DUNICODE -D_UNICODE -DNDEBUG -include mingw.h -isystem baseclasses"
for file in baseclasses/*.cpp; do
  object="out/obj/$(basename "$file" .cpp).o"
  [ "$object" -nt "$file" ] && [ "$object" -nt mingw.h ] || g++ $flags -w -fpermissive -c "$file" -o "$object" &
done
wait
g++ $flags -Wall -c frame.cpp -o out/obj/frame.o
g++ $flags -Wall -Wno-unknown-pragmas -fpermissive -c camera.cpp -o out/obj/camera.o
g++ -shared -static -s -o out/remotia-camera.dll out/obj/*.o camera.def \
  -lstrmiids -lole32 -loleaut32 -luuid -lwinmm -ladvapi32 -luser32
echo "Built out/remotia-camera.dll"
