# What is left to do, store by store

Everything that can be prepared without your accounts is here. Accounts, terms, passwords, API keys and publishing are yours. Store secrets only in GitHub Actions secrets: `gh secret set NAME --repo kencypher56/cypher-releases` asks for the value without echoing it.

Listing text, icons, screenshots and release notes for each app: `stores/listings/<app>.md`. Status of every app on every store: `stores/REPORT.md`.

Every listing names you as Muhammad Waleed Amjad (Kencypher). To keep an app's Windows build out of the stores later, add `"hold": "<reason>"` to its `exe` entry in `stores/apps.json`.

## WinGet (Windows)

1. Done on 2026-11-25: all nine pull requests are open (links in `stores/REPORT.md`). For a new app, run the script again. It is safe to repeat: it resumes where it stopped and brings open pull requests up to date.

   ```bash
   bash stores/submit-winget.sh
   ```

2. Sign Microsoft's CLA once, by commenting this on any one of your pull requests:

   ```text
   @microsoft-github-policy-service agree
   ```

   Until then they wait with the `Needs-CLA` label. After that, validation runs and a moderator merges them.
3. After the first versions are merged, later releases follow on their own. Create a *classic* token with `public_repo` and `workflow` scopes, then:

   ```bash
   gh secret set WINGET_TOKEN --repo kencypher56/cypher-releases
   ```

## Chocolatey (Windows)

1. Make an account at community.chocolatey.org and copy your API key from the account page.
2. Store it, then send all nine packages through the workflow:

   ```bash
   gh secret set CHOCO_API_KEY --repo kencypher56/cypher-releases
   ```

   ```bash
   for t in cypher-music-v2.141 cypher-contacts-v1.18 cypher-expenses-v3.11 cypher-bot-v1.123 cypher-tools-v1.1.0 cypher-share-v3.1.0 cypher-visualizer-v1.1.0 cypher-cv-v1.0.0 cypher-printers-v1.0.0; do gh workflow run "Publish to stores" --repo kencypher56/cypher-releases -f tag=$t; done
   ```

3. New packages wait for human moderation before they are public.

## SourceForge (not used)

SourceForge's Terms of Use (section 10) require everything uploaded through its file release system to be licensed under an OSI-approved open-source licence, granted to Slashdot Media and every downloader. The Cypher apps are proprietary freeware, so no project was created. `stores/submit-sourceforge.sh` and the workflow's SourceForge step stay idle while the SF_* secrets do not exist; use them only if an app becomes open source.

## AUR (Linux)

Eleven packages, all built with makepkg, checked with namcap, installed with pacman and removed again in a clean Arch system (2026-11-27):

- `<slug>-appimage` for the ten AppImage apps: the AppImage unchanged in `/opt`, with a command, a menu entry and an icon.
- `cypher-zkteko` from the Linux tar.gz: the app folder in `/opt`, using Arch's own X11 and font libraries (it was started from the package to check). No `-bin` suffix, as the AUR's non-free guidelines ask for an app with no public source.

1. Make an account at https://aur.archlinux.org/register.
2. Make a key just for the AUR, then paste the contents of `~/.ssh/aur.pub` (the public half only) into My Account > SSH Public Key:

   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/aur -C aur && printf 'Host aur.archlinux.org\n  User aur\n  IdentityFile ~/.ssh/aur\n' >> ~/.ssh/config
   ```

3. Publish all eleven from this folder. It commits as your git identity and pushes each package:

   ```bash
   bash stores/submit-aur.sh
   ```

4. So that later releases update the AUR by themselves, put the key in GitHub's secrets (read from the file, never printed). Compare the printed fingerprints with the ones on aur.archlinux.org before the second command:

   ```bash
   ssh-keyscan aur.archlinux.org > /tmp/aur_hosts && ssh-keygen -lf /tmp/aur_hosts
   gh secret set AUR_SSH_KEY --repo kencypher56/cypher-releases < ~/.ssh/aur && gh secret set AUR_KNOWN_HOSTS --repo kencypher56/cypher-releases < /tmp/aur_hosts && rm /tmp/aur_hosts
   ```

## Uptodown (Windows and Android)

There is no upload API. Sign up in the Developers Console (en.uptodown.com/developers-console), then upload each app's `.exe` and `.apk` by hand, with the text from its listing file.

## Huawei AppGallery (Android)

Drafts exist for Cypher Contacts, Cypher Expenses, Cypher Tools and CYPHER-SHARE (Huawei wants the name inside the APK, and Share's is CYPHER-SHARE). Music (YouTube downloads), BOT (celebrity voices) and Store (installs other apps) are left out.

All four drafts are complete: descriptions, category, compatible device (phone), icon, screenshots, APK (SHA-256 checked before upload), countries (all except the Chinese mainland, which needs a software copyright certificate), the privacy policy URL, privacy tags (no personal data collected), the AI declaration, reviewer notes and the age rating (Contacts, Tools and Share 3+, Expenses 16+, which is Huawei's rating for finance apps).

All four were submitted for review on 2026-11-27 and show Reviewing. Nothing is left for you until Huawei replies; answer any reviewer question in AppGallery Connect.

## Samsung Galaxy Store (skipped)

Skipped at your request on 2026-11-27: the Seller Portal sign-up asked for fees.

## Snap Store (Linux)

Ten strict snaps: Music, Contacts, Expenses, BOT, Tools, Share, Visualizer, CV, Cypher-ZKTeko and, from 1.0.4, Printers (`stores/make-snap.mjs`). Snaps cannot be built on this PC (no snapd), so the "Publish to stores" workflow builds them on GitHub's Ubuntu runners.

Printers works inside the sandbox from 1.0.4: it sets printers up through CUPS with the drivers the system already has, and shows the command for a driver package instead of installing it. Users connect it once with `sudo snap connect cypher-printers:cups-control` (Snap does not connect that automatically; auto-connection can be asked for on the Snap Store forum). An earlier upload of Printers as a *classic* snap waits in the review queue; reject it at https://dashboard.snapcraft.io/snaps/cypher-printers/ first, because the store holds later uploads behind it.

Trainer is left out. It must run inside the game's own Proton session, with the Steam and Proton installed on the host, which needs classic confinement and falls under [reasons Canonical does not support](https://snapcraft.io/docs/reference/administration/reviewing-classic-confinement-snaps/). It stays available as an AppImage.

1. Sign in at https://snapcraft.io with an Ubuntu One account and register the nine names at https://snapcraft.io/register-snap: cypher-music, cypher-contacts, cypher-expenses, cypher-bot, cypher-tools, cypher-share, cypher-visualizer, cypher-cv, cypher-zkteko.
2. Make upload credentials. This needs snapcraft, which on Deepin means installing snapd first (your machine, your call):

   ```bash
   sudo apt install snapd && sudo snap install snapcraft --classic && snapcraft export-login --acls package_access,package_push,package_update,package_release /tmp/snap.cred && gh secret set SNAPCRAFT_STORE_CREDENTIALS --repo kencypher56/cypher-releases < /tmp/snap.cred && rm /tmp/snap.cred
   ```

3. Build and publish the current versions (each run also builds without the secret, as an artifact, if you want to try them first):

   ```bash
   for t in cypher-music-v2.141 cypher-contacts-v1.18 cypher-expenses-v3.11 cypher-bot-v1.131 cypher-tools-v1.1.0 cypher-share-v3.1.1 cypher-visualizer-v1.1.0 cypher-cv-v1.0.1 cypher-zkteko-v2.0.7; do gh workflow run "Publish to stores" --repo kencypher56/cypher-releases -f tag=$t; done
   ```

Visualizer's `audio-record` plug is not connected automatically: users run `snap connect cypher-visualizer:audio-record`, or you ask for auto-connection on the Snap Store forum.

## Flatpak (Linux)

Self-hosted `.flatpak` bundles for ten apps (every desktop app but Trainer), built with flatpak-builder on the freedesktop 25.08 runtime and the Electron base app, installed and started to check (`stores/make-flatpak.mjs`). They are attached to each GitHub release; users install one with `flatpak install --user <file>.flatpak`, which fetches the runtime from Flathub. Bundles do not update through `flatpak update`. Inside a Flatpak the app's own update check opens its Cypher Store page, where the new bundle is (Printers from 1.0.5; the other apps get this with their next release, and until then download an AppImage that cannot replace the installed app).

Printers is a Flatpak from 1.0.5 on. It reaches the computer's CUPS through `--socket=cups` and carries the CUPS command-line tools, which the runtime lacks (`stores/flatpak/cups-tools.yml`). It cannot install driver packages, so it shows the command instead. A computer without CUPS has no socket to hand over: the app then says to start CUPS and open it again.

Later releases get their bundle from the workflow's flatpak job, automatically.

**Flathub** is a separate matter: it bars manifests written or assisted by AI, and AI-opened submission pull requests, so the manifests here cannot be submitted there. A Flathub listing means writing the manifest and the pull request yourself (https://docs.flathub.org/docs/for-app-authors/submission).

## When a listing goes live

1. WinGet, the AUR, the Snap Store and Uptodown need nothing: every site build (daily, and on each release) asks those stores which listings are live, and the app page then shows the listing and its install command (`portfolio/site/marketplaces.js`, `STORE_APPS`). Huawei AppGallery and any other store whose page a build cannot check: add the listing to `LISTINGS` in that file.
2. Change its row in `stores/REPORT.md` to Published, with the URL.
