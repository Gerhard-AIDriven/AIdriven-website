#!/usr/bin/env bash
# Build assets/hero-background.mp4 from the heading-stepped frames written by
# tools/hero-capture.mjs (tools/frames/hero-frame-%04d.png).
#
# Seamless loop: capture a full circle with --headingSteps=240
# --headingDelta=1.5 (10 s at 24 fps) so the last frame continues exactly
# into the first. For a non-360 pan, use the ping-pong variant at the bottom.

set -euo pipefail
cd "$(dirname "$0")/.."

FRAMERATE=24

mkdir -p assets

ffmpeg -y \
  -framerate "$FRAMERATE" -start_number 0 \
  -i tools/frames/hero-frame-%04d.png \
  -c:v libx264 -profile:v high -pix_fmt yuv420p \
  -crf 28 -preset slow \
  -vf "scale=1280:720:flags=lanczos" \
  -movflags +faststart -an \
  assets/hero-background.mp4

# Ping-pong alternative (plays forward then reversed — seamless without a
# full-360 capture):
# ffmpeg -y -start_number 0 -framerate 24 -i tools/frames/hero-frame-%04d.png \
#   -filter_complex "[0:v]split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1:a=0" \
#   -c:v libx264 -pix_fmt yuv420p -crf 28 -movflags +faststart -an \
#   assets/hero-background.mp4
