#!/usr/bin/env sh
# With a Bloodshot PNG directory, encode both formats from the same masters.
# Without arguments, refresh public AVIFs from their WebP fallbacks and update icons.
set -eu
cd "${1:-$(dirname "$0")/../public}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
source_ext=webp
cover_quality=60
sheet_quality=60
if [ "$#" -gt 0 ]; then
  source_ext=png
  cover_quality=54
  sheet_quality=56
  for source in cover.png sectors.png story/*.png; do
    magick "$source" -strip -quality 84 -define webp:method=6 "${source%.png}.webp"
  done
fi
encode_avif() {
  src=$1 dst=$2 q=$3
  shift 3
  # Preserve the color metadata of the original WebP artwork.
  if [ "$source_ext" = png ]; then set -- "$@" -strip -depth 8; fi
  magick "$src" "$@" "$tmp/in.png"
  avifenc -q "$q" -s 4 -j all "$tmp/in.png" "$dst" >/dev/null
}
cover="cover.$source_ext"
encode_avif "$cover" cover.avif "$cover_quality"
# Same visible area as the full cover with background-position: 66% center.
width=$(magick identify -format '%w' "$cover")
height=$(magick identify -format '%h' "$cover")
left=$(( ((width - height) * 66 + 50) / 100 ))
encode_avif "$cover" cover-portrait.avif "$cover_quality" -crop "${height}x${height}+${left}+0" +repage
encode_avif "sectors.$source_ext" sectors.avif "$sheet_quality"
for f in story/*."$source_ext"; do encode_avif "$f" "${f%.*}.avif" "$sheet_quality"; done
ls -l cover*.avif sectors.avif story/*.avif
if [ "$#" -gt 0 ]; then exit 0; fi

# App icons for the web app manifest and iOS, from the brand mark on the boot background.
icon() { # size mark% file
  magick -background '#090f13' -density 1200 mark.svg -resize "$(($1 * $2 / 100))x$(($1 * $2 / 100))" \
    -gravity center -extent "$1x$1" -strip -depth 8 -colors 64 "PNG8:icons/$3"
}
mkdir -p icons
icon 192 72 icon-192.png
icon 512 72 icon-512.png
icon 512 56 maskable-512.png
icon 180 70 apple-touch-icon.png
ls -l icons
