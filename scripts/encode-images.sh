#!/usr/bin/env sh
# Re-encode the WebP art in public/ as AVIF next to it (the WebP stays as the fallback),
# plus a portrait crop of the cover for phones. Needs avifenc (libavif) and ImageMagick. Run after changing art.
set -eu
cd "$(dirname "$0")/../public"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
encode() { # src.webp dst.avif quality [magick operations...]
  src=$1 dst=$2 q=$3
  shift 3
  magick "$src" "$@" "$tmp/in.png"
  avifenc -q "$q" -s 4 -j all "$tmp/in.png" "$dst" >/dev/null
}
encode cover.webp cover.avif 60
# Portrait screens (aspect <= 1) show only this square of the cover: at background-position
# 66% (base.css) a square from x = (1672 - 941) * 0.66 frames exactly what the full image shows,
# at the same pixels per CSS px.
encode cover.webp cover-portrait.avif 60 -crop 941x941+482+0 +repage
encode sectors.webp sectors.avif 60
for f in story/*.webp; do encode "$f" "${f%.webp}.avif" 60; done
ls -l cover*.avif sectors.avif story/*.avif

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
