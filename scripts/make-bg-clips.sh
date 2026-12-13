#!/bin/sh
# Makes public/games/<media>-bg.{webm,mp4} from public/games/<media>.mp4: the
# clip as the backdrops show it (home hero, game page headers), with their
# blur and saturation baked in, so the browser does not redo them on every
# frame at full screen size. The darkening stays CSS opacity, which is cheap.
# Bitrate is capped under the clips' own: they are only ever seen dimmed.
#
#   scripts/make-bg-clips.sh            every clip without a -bg yet
#   scripts/make-bg-clips.sh revc sm64  these clips, remade
set -e
cd "$(dirname "$0")/../public/games"

# CSS saturate(1.15) as its exact sRGB matrix (Filter Effects spec), then a
# blur of about the old CSS blur(1.5px-3px) once the clip is scaled up.
S=1.15
MIX=$(awk -v s=$S 'BEGIN {
  printf "rr=%.5f:rg=%.5f:rb=%.5f:gr=%.5f:gg=%.5f:gb=%.5f:br=%.5f:bg=%.5f:bb=%.5f",
    0.213+0.787*s, 0.715-0.715*s, 0.072-0.072*s,
    0.213-0.213*s, 0.715+0.285*s, 0.072-0.072*s,
    0.213-0.213*s, 0.715-0.715*s, 0.072+0.928*s }')
VF="format=rgb24,colorchannelmixer=$MIX,gblur=sigma=0.8,format=yuv420p"

if [ $# -eq 0 ]; then
  for f in *.mp4; do
    case $f in *-bg.mp4) continue ;; esac
    [ -e "${f%.mp4}-bg.webm" ] || set -- "$@" "${f%.mp4}"
  done
fi

for m in "$@"; do
  echo "== $m"
  ffmpeg -hide_banner -loglevel error -y -i "$m.mp4" -vf "$VF" -an \
    -c:v libx264 -crf 26 -maxrate 700k -bufsize 1400k -preset slow -movflags +faststart "$m-bg.mp4"
  ffmpeg -hide_banner -loglevel error -y -i "$m.mp4" -vf "$VF" -an \
    -c:v libvpx-vp9 -crf 38 -b:v 500k -cpu-used 2 -row-mt 1 "$m-bg.webm"
done
