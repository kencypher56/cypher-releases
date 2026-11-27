#!/bin/sh
# Runs inside flatpak-builder, in the unpacked Linux tar.gz (which holds
# <exe>/ as a PyInstaller onedir build and <slug>.png). Installs it into
# /app/<slug> with a command, a menu entry, the icon and the MetaInfo.
#   sh install-tarball.sh <slug> <app-id> <exe> <name> <comment> <categories>
set -eu
slug=$1 id=$2 exe=$3 name=$4 comment=$5 categories=$6
[ -x "$exe/$exe" ] || { echo "the archive has no $exe/$exe" >&2; exit 1; }

mkdir -p /app/bin /app/share/applications
cp -a "$exe" "/app/$slug"
printf '#!/bin/sh\nexec "/app/%s/%s" "$@"\n' "$slug" "$exe" > "/app/bin/$slug"
chmod 755 "/app/bin/$slug"
cat > "/app/share/applications/$id.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=$name
Comment=$comment
Exec=$slug
Icon=$id
Terminal=false
Categories=$categories
DESKTOP
size=$(python3 -c 'import struct,sys; d=open(sys.argv[1],"rb").read(24); print(struct.unpack(">I",d[16:20])[0])' "$slug.png")
install -Dm644 "$slug.png" "/app/share/icons/hicolor/${size}x${size}/apps/$id.png"
install -Dm644 "$id.metainfo.xml" "/app/share/metainfo/$id.metainfo.xml"
