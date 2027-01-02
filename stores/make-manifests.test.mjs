// node --test stores/make-manifests.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseTag, pickFiles, build } from './make-manifests.mjs';

const cfg = JSON.parse(readFileSync(new URL('./apps.json', import.meta.url), 'utf8'));
const SHA = 'ab'.repeat(32);
const asset = (name, digest = 'sha256:' + SHA) => ({ name, digest, size: 1, browser_download_url: `https://example.test/${name}` });
const release = (tag, names, extra = {}) => ({ tag_name: tag, html_url: `https://github.com/r/releases/tag/${tag}`, draft: false, prerelease: false, assets: names.map(n => asset(n)), ...extra });

test('parseTag splits slug and version', () => {
  assert.deepEqual(parseTag('cypher-music-v2.141'), { slug: 'cypher-music', version: '2.141' });
  assert.deepEqual(parseTag('cypher-printers-v1.0.0'), { slug: 'cypher-printers', version: '1.0.0' });
  assert.throws(() => parseTag('cypher-bot-voices-v'));
  assert.throws(() => parseTag(''));
});

test('apps nobody listed, drafts and pre-releases produce nothing', async () => {
  for (const r of [release('cypher-hr-v1.920.1004', ['CypherHR-Setup-1.920.1004.zip', 'CypherHR-1.920.1004-linux.tar.gz']),
                   release('cypher-music-v2.142', ['CypherMusic-Setup-2.142.exe'], { prerelease: true })]) {
    const out = await build(cfg, r);
    assert.equal(out.listed, false, r.tag_name);
    assert.deepEqual(out.files, {});
  }
});

test('an Inno installer gets WinGet manifests and a Chocolatey package with uninstall', async () => {
  const out = await build(cfg, release('cypher-music-v2.141', ['CypherMusic-Setup-2.141.exe', 'CypherMusic-Setup-2.141.exe.sha256', 'CypherMusic-2.141.apk', 'CypherMusic-2.141-x86_64.AppImage']));
  assert.equal(out.listed, true);
  assert.deepEqual([out.exe, out.appimage, out.apk], [true, true, true]);
  const inst = out.files['winget/manifests/k/Kencypher/CypherMusic/2.141/Kencypher.CypherMusic.installer.yaml'];
  assert.match(inst, /InstallerType: inno/);
  assert.match(inst, new RegExp(`InstallerSha256: ${SHA.toUpperCase()}`));
  assert.match(inst, /Architecture: x64/);
  assert.ok(out.files['chocolatey/cypher-music/tools/chocolateyuninstall.ps1']);
  assert.match(out.files['chocolatey/cypher-music/tools/chocolateyinstall.ps1'], /\/VERYSILENT \/SUPPRESSMSGBOXES \/NORESTART \/SP-/);
  assert.match(out.files['chocolatey/cypher-music/cypher-music.nuspec'], /<version>2\.141<\/version>/);
  assert.match(out.files['chocolatey/cypher-music/cypher-music.nuspec'], /<authors>Muhammad Waleed Amjad \(Kencypher\)<\/authors>/);
  assert.match(out.files['winget/manifests/k/Kencypher/CypherMusic/2.141/Kencypher.CypherMusic.locale.en-US.yaml'], /Author: "Muhammad Waleed Amjad \(Kencypher\)"\nPackageName/);
});

test('an exe on hold is prepared but sent to no Windows store', async () => {
  const held = structuredClone(cfg);
  held.apps['cypher-cv'].exe.hold = 'not yet tested on Windows';
  const out = await build(held, release('cypher-cv-v1.0.0', ['CypherCV-1.0.0.exe', 'CypherCV-1.0.0-x86_64.AppImage']));
  assert.equal(out.exe, true);
  assert.equal(out.wingetId, '');
  assert.equal(out.chocoId, '');
  assert.equal(out.exeHold, true);
  assert.match(out.files['summary.md'], /Windows stores on hold/);
  assert.ok(out.files['winget/manifests/k/Kencypher/CypherCV/1.0.0/Kencypher.CypherCV.installer.yaml']);
});

test('a portable exe gets a portable manifest and a shim, no uninstaller', async () => {
  const out = await build(cfg, release('cypher-cv-v1.0.0', ['CypherCV-1.0.0.exe', 'CypherCV-1.0.0-x86_64.AppImage']));
  const inst = out.files['winget/manifests/k/Kencypher/CypherCV/1.0.0/Kencypher.CypherCV.installer.yaml'];
  assert.match(inst, /InstallerType: portable\nCommands:\n- cypher-cv/);
  assert.equal(out.files['chocolatey/cypher-cv/tools/chocolateyuninstall.ps1'], undefined);
  assert.match(out.files['chocolatey/cypher-cv/tools/chocolateyinstall.ps1'], /\.gui/);
});

test('an app covered by the public privacy page names it in its WinGet manifest; others do not', async () => {
  const locale = async (tag, exe) => {
    const out = await build(cfg, release(tag, [exe]));
    return out.files[Object.keys(out.files).find(f => f.endsWith('.locale.en-US.yaml'))];
  };
  for (const [tag, exe] of [['cypher-contacts-v1.20', 'CypherContacts-Setup-1.20.exe'], ['cypher-printers-v1.0.5', 'CypherPrinters-1.0.5.exe']]) {
    assert.match(await locale(tag, exe), /\nPrivacyUrl: https:\/\/cypherstore\.vercel\.app\/privacy\n/);
  }
  assert.doesNotMatch(await locale('cypher-bot-v1.133', 'CypherBot-Setup-1.133.exe'), /PrivacyUrl/);
});

test('a Linux-only release prepares only the Linux stores', async () => {
  const out = await build(cfg, release('cypher-share-v3.1.1', ['CypherShare-3.1.1-x86_64.AppImage', 'CypherShare-3.1.1-x86_64.AppImage.sha256']));
  assert.deepEqual([out.exe, out.appimage, out.apk], [false, true, false]);
  assert.equal(out.wingetId, '');
  assert.ok(!Object.keys(out.files).some(f => f.startsWith('winget/') || f.startsWith('chocolatey/')));
});

test('a missing digest falls back to the .sha256 file, and an unusable one fails', async () => {
  const r = release('cypher-store-v1.4.1', ['CypherStore-1.4.1.apk', 'CypherStore-1.4.1.apk.sha256']);
  r.assets[0].digest = null;
  const files = await pickFiles(r, async () => `${'cd'.repeat(32)}  CypherStore-1.4.1.apk\n`);
  assert.equal(files.apk.sha256, 'cd'.repeat(32));
  await assert.rejects(pickFiles(r, async () => 'not found'), /holds no SHA-256/);
  r.assets.pop();
  await assert.rejects(pickFiles(r, async () => ''), /neither a GitHub digest/);
});

test('an AppImage release becomes an AUR package; others are skipped', async () => {
  const { aurPackage } = await import('./make-aur.mjs');
  const r = release('cypher-music-v2.141', ['CypherMusic-2.141-x86_64.AppImage', 'CypherMusic-Setup-2.141.exe']);
  const out = aurPackage(cfg, r, await pickFiles(r), 'cd'.repeat(32));
  assert.equal(out.pkgname, 'cypher-music-appimage');
  assert.match(out.files.PKGBUILD, /^pkgver=2\.141$/m);
  assert.match(out.files.PKGBUILD, new RegExp(`sha256sums=\\('${SHA}'`));
  assert.match(out.files['.SRCINFO'], /^\tsource = CypherMusic-2\.141-x86_64\.AppImage::https:\/\/example\.test\//m);
  const apkOnly = release('cypher-store-v1.4.1', ['CypherStore-1.4.1.apk']);
  assert.match(aurPackage(cfg, apkOnly, await pickFiles(apkOnly), 'x').skip, /no AppImage/);
  const hr = release('cypher-hr-v1.920.1004', ['CypherHR-1.920.1004-x86_64.AppImage']);
  assert.match(aurPackage(cfg, hr, await pickFiles(hr), 'x').skip, /not in stores\/apps\.json/);
});

test('a Linux tar.gz release becomes an AUR package that installs under /opt', async () => {
  const { aurPackage } = await import('./make-aur.mjs');
  const r = release('cypher-zkteko-v2.0.7', ['CypherZKTeko-Setup-2.0.7.zip', 'CypherZKTeko-2.0.7-linux.tar.gz']);
  const built = await build(cfg, r);
  assert.deepEqual([built.listed, built.exe, built.appimage, built.tarball], [true, false, false, true]);
  assert.equal(built.wingetId, '');
  assert.equal(built.sourceforge, '');
  const out = aurPackage(cfg, r, await pickFiles(r), 'cd'.repeat(32));
  assert.equal(out.pkgname, 'cypher-zkteko');
  assert.match(out.files.PKGBUILD, /^pkgver=2\.0\.7$/m);
  assert.match(out.files.PKGBUILD, /^_exe=Cypher-ZKTeko$/m);
  assert.match(out.files.PKGBUILD, /ln -s "\/opt\/\$\{_name\}\/\$\{_exe\}" "\$\{pkgdir\}\/usr\/bin\/\$\{_name\}"/);
  assert.doesNotMatch(out.files.PKGBUILD, /fuse2|AppImage/);
  assert.match(out.files['.SRCINFO'], /^\tsource = CypherZKTeko-2\.0\.7-linux\.tar\.gz::https:\/\/example\.test\//m);
  assert.match(out.files['.SRCINFO'], /^pkgname = cypher-zkteko$/m);
});

test('an Electron AppImage becomes a Flatpak on the Electron base app, with its own permissions', async () => {
  const { flatpakFiles } = await import('./make-flatpak.mjs');
  const r = release('cypher-cv-v1.0.1', ['CypherCV-1.0.1.exe', 'CypherCV-1.0.1-x86_64.AppImage']);
  const out = flatpakFiles(cfg, r, await pickFiles(r));
  assert.equal(out.id, 'io.github.kencypher56.CypherCV');
  const yml = out.files['io.github.kencypher56.CypherCV.yml'];
  assert.match(yml, /^base: org\.electronjs\.Electron2\.BaseApp$/m);
  assert.match(yml, /^command: cypher-cv$/m);
  assert.match(yml, new RegExp(`sha256: ${SHA}`));
  assert.match(yml, /- --filesystem=home$/m);
  assert.match(yml, /- "sh install-appimage\.sh cypher-cv io\.github\.kencypher56\.CypherCV"$/m);
  assert.equal(out.script, 'install-appimage.sh');
  assert.match(out.files['io.github.kencypher56.CypherCV.metainfo.xml'], /<release version="1\.0\.1"/);
  assert.match(out.files['io.github.kencypher56.CypherCV.metainfo.xml'], /<project_license>LicenseRef-proprietary/);
});

test('Printers becomes a Flatpak that reaches CUPS and carries its command-line tools, from the version made for it', async () => {
  const { flatpakFiles } = await import('./make-flatpak.mjs');
  const r = release('cypher-printers-v1.0.5', ['CypherPrinters-1.0.5.exe', 'CypherPrinters-1.0.5-x86_64.AppImage']);
  const out = flatpakFiles(cfg, r, await pickFiles(r));
  const yml = out.files['io.github.kencypher56.CypherPrinters.yml'];
  assert.match(yml, /^  - --socket=cups$/m);
  assert.match(yml, /^modules:\n  - cups-tools\.yml\n  - name: cypher-printers$/m);
  assert.deepEqual(out.modules, ['cups-tools.yml']);
  assert.match(out.files['io.github.kencypher56.CypherPrinters.metainfo.xml'], /A Flatpak cannot install system packages/);
  const tools = readFileSync(new URL('./flatpak/cups-tools.yml', import.meta.url), 'utf8');
  for (const t of ['lpadmin', 'lpinfo', 'lpstat', 'lpoptions', 'lp', 'cancel', 'cupsaccept', 'cupsenable', 'cupsdisable', 'cupsreject']) {
    assert.match(tools, new RegExp(`\\b${t}\\b`), t);
  }
  const older = release('cypher-printers-v1.0.4', ['CypherPrinters-1.0.4-x86_64.AppImage']);
  assert.match(flatpakFiles(cfg, older, await pickFiles(older)).skip, /is a Flatpak from 1\.0\.5 on/);
});

test('a Linux tar.gz becomes a Flatpak without the Electron base; sandbox-hostile apps get none', async () => {
  const { flatpakFiles } = await import('./make-flatpak.mjs');
  const zk = release('cypher-zkteko-v2.0.7', ['CypherZKTeko-2.0.7-linux.tar.gz']);
  const out = flatpakFiles(cfg, zk, await pickFiles(zk));
  const yml = out.files[`${out.id}.yml`];
  assert.doesNotMatch(yml, /Electron2/);
  assert.match(yml, /Cypher-ZKTeko/);
  assert.match(yml, /- --device=all$/m);
  const sh = release('cypher-share-v3.1.1', ['CypherShare-3.1.1-x86_64.AppImage']);
  const share = flatpakFiles(cfg, sh, await pickFiles(sh));
  assert.doesNotMatch(share.files[`${share.id}.yml`], /Electron2/, 'Share is PyInstaller, not Electron');
  assert.equal(share.script, 'install-appimage.sh');
  const tr = release('cypher-trainer-v1.0.2', ['CypherTrainer-1.0.2-x86_64.AppImage']);
  assert.match(flatpakFiles(cfg, tr, await pickFiles(tr)).skip, /no flatpak entry/);
});

test('an AppImage or Linux tar.gz becomes a strict snap with the app\'s own plugs', async () => {
  const { snapFiles } = await import('./make-snap.mjs');
  const r = release('cypher-share-v3.1.1', ['CypherShare-3.1.1-x86_64.AppImage']);
  const out = snapFiles(cfg, r, await pickFiles(r));
  const y = out.files['snap/snapcraft.yaml'];
  assert.equal(out.name, 'cypher-share');
  assert.match(y, /^name: cypher-share$/m);
  assert.match(y, /^version: '3\.1\.1'$/m);
  assert.match(y, /^confinement: strict$/m);
  assert.match(y, new RegExp(`source-checksum: sha256/${SHA}`));
  assert.match(y, /plugs: \[network, network-bind, home, removable-media\]/);
  assert.ok(/^summary: (.*)$/m.exec(y)[1].length <= 78);
  // electron-builder AppImages unpack to a 0700 root, which snap pack rejects.
  assert.match(y, /cp -a "\$root" "\$dest"\n\s*chmod -R go\+rX "\$dest"/);
  const zk = release('cypher-zkteko-v2.0.7', ['CypherZKTeko-2.0.7-linux.tar.gz']);
  assert.match(snapFiles(cfg, zk, await pickFiles(zk)).files['snap/snapcraft.yaml'], /source-type: tar/);
});

test('Trainer gets no snap: Canonical does not support classic confinement for it', async () => {
  const { snapFiles } = await import('./make-snap.mjs');
  const r = release('cypher-trainer-v1.0.2', ['CypherTrainer-1.0.2-x86_64.AppImage']);
  assert.match(snapFiles(cfg, r, await pickFiles(r)).skip, /has no snap entry/);
});

test('Printers is a strict snap that carries the CUPS tools, from the first version that supports it', async () => {
  const { snapFiles } = await import('./make-snap.mjs');
  const at = async v => { const r = release(`cypher-printers-v${v}`, [`CypherPrinters-${v}-x86_64.AppImage`]); return snapFiles(cfg, r, await pickFiles(r)); };
  assert.match((await at('1.0.3')).skip, /from 1\.0\.4 on/);
  assert.ok((await at('1.0.10')).files, '1.0.10 is newer than 1.0.4');
  const y = (await at('1.0.4')).files['snap/snapcraft.yaml'];
  assert.match(y, /^confinement: strict$/m);
  assert.match(y, /plugs: \[network, network-bind, cups-control, hardware-observe, home, removable-media\]/);
  assert.match(y, /stage-packages: \[libnss3, .*, cups-client, libcupsfilters2-common\]/);
  assert.match(y, /^description: .*sudo snap connect cypher-printers:cups-control/m);
  assert.doesNotMatch(y, /through your package manager on Linux/, 'the snap cannot install packages');
  assert.ok(/^summary: (.*)$/m.exec(y)[1].length <= 78);
});

test('a classic entry becomes a classic snap: no sandbox, host libraries, like its AppImage', async () => {
  const { snapFiles } = await import('./make-snap.mjs');
  const app = { ...cfg.apps['cypher-trainer'], snap: { summary: 'An app with a classic snap', confinement: 'classic' } };
  const classicCfg = { ...cfg, apps: { ...cfg.apps, 'cypher-trainer': app } };
  const tr = release('cypher-trainer-v1.0.1', ['CypherTrainer-1.0.1-x86_64.AppImage']);
  const y = snapFiles(classicCfg, tr, await pickFiles(tr)).files['snap/snapcraft.yaml'];
  assert.match(y, /^confinement: classic$/m);
  assert.doesNotMatch(y, /extensions:|plugs:|stage-packages:|TMPDIR/);
  assert.match(y, /^lint:\n {2}ignore: \[classic, library\]$/m);
  assert.match(y, /--no-sandbox/);
  assert.ok(/^summary: (.*)$/m.exec(y)[1].length <= 78);
});

test('two files of one kind is an error, not a guess', async () => {
  await assert.rejects(build(cfg, release('cypher-tools-v1.1.0', ['A.exe', 'B.exe'])), /2 exe files/);
});
