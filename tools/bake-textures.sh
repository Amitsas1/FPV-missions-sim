#!/bin/bash
# tools/bake-textures.sh RAW_DIR OUT_DIR
# Turns ambientCG 1K-JPG sets (unzipped, one folder per asset in RAW_DIR) into the
# small WebP detail maps and bump maps in public/textures. Needs ImageMagick 6.
# Not run by the build: the baked files are committed.
set -euo pipefail
RAW=$1; OUT=$2; TMP=$(dirname "$0")/work; mkdir -p "$TMP"
bake() { # name assetId
  local name=$1 id=$2 dir="$RAW/$2"
  local col="$dir/${id}_1K-JPG_Color.jpg" ao="$dir/${id}_1K-JPG_AmbientOcclusion.jpg" nrm="$dir/${id}_1K-JPG_NormalGL.jpg"
  # linear colour, with ambient occlusion baked in where there is one
  if [ -f "$ao" ]; then
    convert "$col" -colorspace RGB \( "$ao" -colorspace RGB \) -compose Multiply -composite "$TMP/$name.tif"
  else
    convert "$col" -colorspace RGB "$TMP/$name.tif"
  fi
  # brightness only (the town's own colours give the hue), linear
  convert "$TMP/$name.tif" -set colorspace RGB -intensity Rec709Luminance -grayscale Rec709Luminance "$TMP/$name-g.tif"
  local m k
  m=$(convert "$TMP/$name-g.tif" -format "%[fx:mean]\n" info:)
  k=$(python3 -c "print(0.5/$m)")
  # average becomes 0.5 (linear); the game multiplies by 2 x the surface colour
  convert "$TMP/$name-g.tif" -evaluate multiply "$k" -set colorspace Gray -depth 8 "$TMP/$name-d.png"
  echo "  luminance mean $m, x$k"
  convert "$TMP/$name-d.png" -strip -quality 82 "$OUT/$name.webp"
  convert "$TMP/$name-d.png" -strip -resize 50% -quality 82 "$OUT/$name-512.webp"
  convert "$nrm" -strip -resize 50% -quality 88 "$OUT/$name-n.webp"
  echo "$name ($id)"
}
bake plaster Plaster003
bake stone Bricks083
bake roof RoofingTiles012A
bake paving PavingStones150
bake asphalt Asphalt031
bake concrete Concrete034
bake wood WoodFloor051
bake ground Ground109
bake grass Grass004
bake drystone Bricks089
bake rock Rock051
bake sandstone Bricks100
rm -rf "$TMP"
