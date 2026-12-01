#!/bin/sh
# Runs inside flatpak-builder. Unpacks an AppImage (app.AppImage) into
# /app/<slug> and adds the command, the menu entry, the icons and the
# MetaInfo under the Flatpak app ID.
#   sh install-appimage.sh <slug> <app-id>
set -eu
slug=$1
id=$2
chmod +x app.AppImage
./app.AppImage --appimage-extract >/dev/null
root=squashfs-root
desk=$(ls "$root"/*.desktop | head -n1)
icon=$(sed -n 's/^Icon=//p' "$desk" | head -n1)
# The executable AppRun starts: electron-builder writes BIN="$APPDIR/<path>",
# other AppImages exec "$HERE/<path>" or "$APPDIR/<path>" directly.
exe=$(sed -n 's|^BIN="$APPDIR/\(.*\)"$|\1|p' "$root/AppRun" | head -n1)
[ -n "$exe" ] || exe=$(sed -n -E 's@^[[:space:]]*exec "\$(APPDIR|HERE)/([^"]+)".*@\2@p' "$root/AppRun" | head -n1)
if [ -z "$exe" ] || [ ! -x "$root/$exe" ]; then
  echo "AppRun names no executable" >&2; exit 1
fi

mkdir -p /app/bin /app/share/applications
cp -a "$root" "/app/$slug"
rm -f "/app/$slug/AppRun" "/app/$slug/.DirIcon" "/app/$slug"/*.desktop
if [ -e "$root/$(dirname "$exe")/chrome-sandbox" ]; then
  # An Electron app: zypak gives Chromium its sandbox inside Flatpak's.
  printf '#!/bin/sh\nexec zypak-wrapper "/app/%s/%s" "$@"\n' "$slug" "$exe" > "/app/bin/$slug"
else
  printf '#!/bin/sh\nexec "/app/%s/%s" "$@"\n' "$slug" "$exe" > "/app/bin/$slug"
fi
chmod 755 "/app/bin/$slug"
# Lower-case keys are not desktop-entry keys (one AppImage carries entry=[object Object]).
sed -E -e "s|^Exec=.*|Exec=$slug %U|" -e "s|^Icon=.*|Icon=$id|" -e '/^X-AppImage-/d' -e '/^[a-z][^=]*=/d' \
  "$desk" > "/app/share/applications/$id.desktop"

found=0
for png in "$root"/usr/share/icons/hicolor/*/apps/"$icon".png; do
  [ -e "$png" ] || continue
  size=$(basename "$(dirname "$(dirname "$png")")")
  [ "${size%%x*}" -le 512 ] 2>/dev/null || continue   # Flatpak refuses icons over 512x512
  install -Dm644 "$png" "/app/share/icons/hicolor/$size/apps/$id.png"
  found=1
done
if [ "$found" = 0 ] && [ -e "$root/$icon.png" ]; then
  # Only the top-level icon: file it under its real pixel size.
  src="$root/$icon.png"
  px=$(python3 -c 'import struct,sys; print(struct.unpack(">I", open(sys.argv[1],"rb").read(24)[16:20])[0])' "$src")
  if [ "$px" -gt 512 ]; then
    gdk-pixbuf-thumbnailer -s 512 "$src" icon-512.png && src=icon-512.png && px=512
  fi
  install -Dm644 "$src" "/app/share/icons/hicolor/${px}x${px}/apps/$id.png"
  found=1
fi
if [ "$found" = 0 ]; then echo "the AppImage has no $icon icon" >&2; exit 1; fi
install -Dm644 "$id.metainfo.xml" "/app/share/metainfo/$id.metainfo.xml"
