#!/usr/bin/env node
// Writes a Flatpak manifest and MetaInfo for one release, for a self-hosted
// .flatpak bundle (not for Flathub: Flathub bars AI-written manifests and
// AI-opened pull requests, so a Flathub listing needs a manifest you write).
//
//   node stores/make-flatpak.mjs cypher-cv-v1.0.1 [--out dir] [--release release.json]
//
// An Electron AppImage is built on org.electronjs.Electron2.BaseApp; a Linux
// tar.gz (a PyInstaller build) runs on the plain freedesktop runtime. Apps
// without a "flatpak" entry in stores/apps.json are skipped: Trainer starts the
// host's Steam, which a sandbox cannot. Printers reaches the host's CUPS through
// its socket and leaves driver packages to the user.

import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareVersions, parseTag, pickFiles } from './make-manifests.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNTIME = '25.08';
const q = s => JSON.stringify(String(s)); // a JSON string is a valid YAML double-quoted scalar
const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function metainfo(cfg, app, slug, id, version, release) {
  const date = (release.published_at || '').slice(0, 10);
  return `<?xml version="1.0" encoding="UTF-8"?>
<component type="desktop-application">
  <id>${id}</id>
  <name>${xml(app.name)}</name>
  <summary>${xml(app.short.replace(/\.$/, ''))}</summary>
  <metadata_license>CC0-1.0</metadata_license>
  <project_license>LicenseRef-proprietary=${xml(cfg.licenseUrl)}</project_license>
  <developer id="io.github.kencypher56">
    <name>${xml(cfg.author)}</name>
  </developer>
  <description>
    <p>${xml(app.flatpak.description || app.description)}</p>
  </description>
  <launchable type="desktop-id">${id}.desktop</launchable>
  <url type="homepage">${xml(`${cfg.site}/projects/${slug}`)}</url>
  <url type="bugtracker">${xml(cfg.supportUrl)}</url>
  <content_rating type="oars-1.1"/>
  <releases>
    <release version="${xml(version)}"${date ? ` date="${date}"` : ''}/>
  </releases>
</component>
`;
}

export function flatpakFiles(cfg, release, files) {
  const { slug, version } = parseTag(release.tag_name);
  const app = cfg.apps[slug];
  if (!app) return { skip: `${slug} is not in stores/apps.json` };
  if (!app.flatpak) return { skip: `${slug} has no flatpak entry in stores/apps.json` };
  const { id, permissions, since, modules = [] } = app.flatpak;
  // Below this version the app does not know it runs in a Flatpak.
  if (since && compareVersions(version, since) < 0) return { skip: `${slug} is a Flatpak from ${since} on` };
  const appimage = !!files.appimage;
  // Electron AppImages build on the Electron base app; others (Share is PyInstaller) do not.
  const electron = appimage && app.linux?.electron !== false;
  const src = files.appimage || (app.linux?.exe && files.tarball);
  if (!src) return { skip: `${release.tag_name} has no AppImage or Linux tar.gz` };

  const finish = ['--share=ipc', '--socket=x11', '--device=dri', ...permissions.filter(p => p !== '--device=dri')];
  const lines = [
    `app-id: ${id}`,
    `runtime: org.freedesktop.Platform`,
    `runtime-version: '${RUNTIME}'`,
    `sdk: org.freedesktop.Sdk`,
    ...(electron ? [`base: org.electronjs.Electron2.BaseApp`, `base-version: '${RUNTIME}'`] : []),
    `command: ${slug}`,
    `separate-locales: false`,
    `finish-args:`,
    ...[...new Set(finish)].map(a => `  - ${a}`),
    `modules:`,
    ...modules.map(m => `  - ${m}`),
    `  - name: ${slug}`,
    `    buildsystem: simple`,
    `    sources:`,
    ...(appimage
      ? [`      - type: file`, `        url: ${q(src.url)}`, `        sha256: ${src.sha256}`, `        dest-filename: app.AppImage`]
      : [`      - type: archive`, `        url: ${q(src.url)}`, `        sha256: ${src.sha256}`, `        strip-components: 1`]),
    `      - type: file`,
    `        path: ${id}.metainfo.xml`,
    `      - type: file`,
    `        path: ${appimage ? 'install-appimage.sh' : 'install-tarball.sh'}`,
    `    build-commands:`,
    appimage
      ? `      - ${q(`sh install-appimage.sh ${slug} ${id}`)}`
      : `      - ${q(`sh install-tarball.sh ${slug} ${id} ${app.linux.exe} '${app.name}' '${app.short.replace(/\.$/, '').replace(/'/g, '')}' '${app.linux.categories}'`)}`,
    ''
  ];
  return {
    id,
    modules,
    script: appimage ? 'install-appimage.sh' : 'install-tarball.sh',
    files: { [`${id}.yml`]: lines.join('\n'), [`${id}.metainfo.xml`]: metainfo(cfg, app, slug, id, version, release) }
  };
}

async function main(argv) {
  const tag = argv.find(a => !a.startsWith('--'));
  const opt = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  if (!tag) throw new Error('Usage: make-flatpak.mjs <tag> [--out dir] [--release release.json]');
  const cfg = JSON.parse(readFileSync(join(HERE, 'apps.json'), 'utf8'));
  let release;
  if (opt('--release')) release = JSON.parse(readFileSync(opt('--release'), 'utf8'));
  else {
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'cypher-store-flatpak' };
    if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    const res = await fetch(`https://api.github.com/repos/${cfg.repo}/releases/tags/${encodeURIComponent(tag)}`, { headers });
    if (!res.ok) throw new Error(`Release ${tag}: HTTP ${res.status}`);
    release = await res.json();
  }
  if (release.draft || release.prerelease) return console.log(`Skipped ${tag}: draft or pre-release`);
  const out = flatpakFiles(cfg, release, await pickFiles(release));
  if (out.skip) return console.log(`Skipped ${tag}: ${out.skip}`);
  const dir = join(opt('--out') || 'flatpak-out', out.id);
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(out.files)) writeFileSync(join(dir, name), text);
  for (const name of [out.script, ...out.modules]) copyFileSync(join(HERE, 'flatpak', name), join(dir, name));
  console.log(`${out.id}: ${dir}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1); });
}
