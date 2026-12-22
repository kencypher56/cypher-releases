#!/usr/bin/env node
// Writes snap/snapcraft.yaml for one release: a strict snap on core24 with
// the GNOME extension, built from the release's AppImage (Electron apps) or
// Linux tar.gz (Cypher-ZKTeko). snapcraft builds it; this machine cannot, so
// the "Publish to stores" workflow does, on an Ubuntu runner.
//
//   node stores/make-snap.mjs cypher-cv-v1.0.1 [--out dir] [--release release.json]
//
// Apps without a "snap" entry in stores/apps.json are skipped. Trainer has
// none: it depends on the host's Steam and Proton, so it needs classic
// confinement, which Canonical's rules rule out. Printers is a strict snap that
// reaches CUPS through cups-control and leaves driver packages to the user.
// See "Snap Store" in stores/SUBMIT.md.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTag, pickFiles } from './make-manifests.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const q = s => JSON.stringify(String(s)); // a JSON string is a valid YAML double-quoted scalar
const compareVersions = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const block = (text, pad) => text.trim().split('\n').map(l => (l ? pad + l : '')).join('\n');

// Unpacks an Electron AppImage; AppRun names the executable as BIN="$APPDIR/<name>".
const fromAppImage = slug => `
f=$(ls *.AppImage | head -n1)
chmod +x "$f"
./"$f" --appimage-extract >/dev/null
root=squashfs-root
exe=$(sed -n 's|^BIN="$APPDIR/\\(.*\\)"$|\\1|p' "$root/AppRun" | head -n1)
[ -n "$exe" ] || exe=$(sed -n -E 's@^[[:space:]]*exec "\\$(APPDIR|HERE)/([^"]+)".*@\\2@p' "$root/AppRun" | head -n1)
desk=$(ls "$root"/*.desktop | head -n1)
icon=$(sed -n 's/^Icon=//p' "$desk" | head -n1)
test -n "$exe" && test -x "$root/$exe"
dest="$CRAFT_PART_INSTALL/opt/${slug}"
mkdir -p "$CRAFT_PART_INSTALL/opt" "$CRAFT_PART_INSTALL/usr/share/applications"
cp -a "$root" "$dest"
chmod -R go+rX "$dest"
rm -f "$dest/AppRun" "$dest/.DirIcon" "$dest"/*.desktop
cp -L "$root/$icon.png" "$dest/icon.png"
# Chromium's setuid sandbox cannot work inside a snap; snapd confines the app instead.
flag=""; [ -e "$root/$(dirname "$exe")/chrome-sandbox" ] && flag=" --no-sandbox"
printf '#!/bin/sh\\nexec "$SNAP/opt/${slug}/%s"%s "$@"\\n' "$exe" "$flag" > "$dest/launch"
chmod 755 "$dest/launch"
sed -E -e 's|^Exec=.*|Exec=${slug} %U|' -e 's|^Icon=.*|Icon=\${SNAP}/opt/${slug}/icon.png|' -e '/^X-AppImage-/d' -e '/^[a-z][^=]*=/d' \\
  "$desk" > "$CRAFT_PART_INSTALL/usr/share/applications/${slug}.desktop"
`;

// Copies the PyInstaller onedir build out of the unpacked tar.gz.
const fromTarball = (slug, app) => `
dir=$(dirname "$(find . -path "*/${app.linux.exe}/${app.linux.exe}" -type f | head -n1)")
png=$(find . -name "${slug}.png" -type f | head -n1)
test -x "$dir/${app.linux.exe}" && test -f "$png"
dest="$CRAFT_PART_INSTALL/opt/${slug}"
mkdir -p "$CRAFT_PART_INSTALL/opt" "$CRAFT_PART_INSTALL/usr/share/applications"
cp -dr --no-preserve=ownership "$dir" "$dest"
cp "$png" "$dest/icon.png"
printf '#!/bin/sh\\nexec "$SNAP/opt/${slug}/${app.linux.exe}" "$@"\\n' > "$dest/launch"
chmod 755 "$dest/launch"
cat > "$CRAFT_PART_INSTALL/usr/share/applications/${slug}.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=${app.name}
Comment=${app.short.replace(/\.$/, '')}
Exec=${slug}
Icon=\\\${SNAP}/opt/${slug}/icon.png
Terminal=false
Categories=${app.linux.categories}
DESKTOP
`;

export function snapFiles(cfg, release, files) {
  const { slug, version } = parseTag(release.tag_name);
  const app = cfg.apps[slug];
  if (!app) return { skip: `${slug} is not in stores/apps.json` };
  if (!app.snap) return { skip: `${slug} has no snap entry in stores/apps.json` };
  const appimage = !!files.appimage;
  const electron = appimage && app.linux?.electron !== false;
  const classic = app.snap.confinement === 'classic';
  const src = files.appimage || (app.linux?.exe && files.tarball);
  if (!src) return { skip: `${release.tag_name} has no AppImage or Linux tar.gz` };
  // Below this version the app does not know it runs in a snap.
  if (app.snap.since && compareVersions(version, app.snap.since) < 0) return { skip: `${slug} is a snap from ${app.snap.since} on` };
  const stage = [
    ...(electron && !classic ? ['libnss3', 'libnspr4', 'libxss1', 'libasound2t64', 'libgbm1', 'libsecret-1-0'] : []),
    ...(app.snap.stagePackages || []),
  ];

  const yaml = `name: ${slug}
title: ${q(app.name)}
base: core24
version: '${version}'
summary: ${q(app.snap.summary)}
description: ${q(app.snap.description || app.description)}
grade: stable
confinement: ${classic ? 'classic' : 'strict'}
license: Proprietary
website: ${q(`${cfg.site}/projects/${slug}`)}
issues: ${q(cfg.supportUrl)}
contact: ${q(cfg.supportUrl)}
platforms:
  amd64:
${classic ? 'lint:\n  ignore: [classic, library]\n' : ''}
apps:
  ${slug}:
    command: opt/${slug}/launch
    desktop: usr/share/applications/${slug}.desktop
${classic ? '' : `    extensions: [gnome]\n    plugs: [${app.snap.plugs.join(', ')}]\n`}${electron && !classic ? '    environment:\n      TMPDIR: $XDG_RUNTIME_DIR\n' : ''}
parts:
  ${slug}:
    plugin: nil
    source: ${q(src.url)}
    source-type: ${appimage ? 'file' : 'tar'}
    source-checksum: sha256/${src.sha256}
${stage.length ? `    stage-packages: [${stage.join(', ')}]\n` : ''}    override-build: |
${block(appimage ? fromAppImage(slug) : fromTarball(slug, app), '      ')}
`;
  return { name: slug, files: { 'snap/snapcraft.yaml': yaml } };
}

async function main(argv) {
  const tag = argv.find(a => !a.startsWith('--'));
  const opt = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  if (!tag) throw new Error('Usage: make-snap.mjs <tag> [--out dir] [--release release.json]');
  const cfg = JSON.parse(readFileSync(join(HERE, 'apps.json'), 'utf8'));
  let release;
  if (opt('--release')) release = JSON.parse(readFileSync(opt('--release'), 'utf8'));
  else {
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'cypher-store-snap' };
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const res = await fetch(`https://api.github.com/repos/${cfg.repo}/releases/tags/${encodeURIComponent(tag)}`, { headers });
    if (!res.ok) throw new Error(`Release ${tag}: HTTP ${res.status}`);
    release = await res.json();
  }
  if (release.draft || release.prerelease) return console.log(`Skipped ${tag}: draft or pre-release`);
  const out = snapFiles(cfg, release, await pickFiles(release));
  if (out.skip) return console.log(`Skipped ${tag}: ${out.skip}`);
  const dir = join(opt('--out') || 'snap-out', out.name);
  for (const [rel, text] of Object.entries(out.files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  console.log(`${out.name}: ${dir}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
}
