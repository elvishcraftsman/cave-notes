---
order: 1
---

# Updating the app

A Cave Notes AppImage can look for a newer version of itself and put it in its own place. This page says how that works, what it touches, and how to point it at somewhere other than the project's GitHub page.

## What happens

About once a day (and shortly after the app starts, if a day has passed), Cave Notes asks where its releases are kept whether there is a newer version than the one that runs. Nothing about you, your notes or your computer is sent: it is an ordinary request for a public page.

When there is a newer version, what happens next depends on **Preferences → Updates**:

| Setting | What it does |
|---|---|
| **Install updates by itself** (the default) | Downloads the new AppImage and puts it in place of the old one. A message offers *Restart now*; until then the old version keeps running. |
| **Only tell me** | Says that a newer version exists, with an *Install* button. |
| **Never look** | Does not contact anything. *Check for updates* (in Preferences → Updates and in Help → About) still works whenever you press it. |

## How the file is replaced

The new file is saved **next to the old one**, with a temporary name, then checked:

- it must be as big as the server said it would be, and match its checksum when the source gives one (GitHub does);
- it must really be an AppImage (not an error page);
- it must **start**. Cave Notes runs the new file once with `--self-test`: it loads its own program parts, opens a window out of sight and starts a workspace in a throw-away folder, all without touching your settings or your notes. If that does not work within about a minute and a half, the file is thrown away, the version you have stays as it is, and the message under **Check for updates** says why;
- the old file is copied next to the AppImage as `Cave_Notes-previous-<version>.AppImage` (see below);
- then the new file is **renamed over the old one**. That is one step for the file system, so there is never a moment with half a file, and the program that is running (which has the old file open) is not disturbed.

The result has **exactly the same file name and place** as before (`Cave_Notes-0.1.0-x86_64.AppImage` stays that, whatever version it now holds), so launchers, shortcuts and "Open With" entries keep working. The folder must be one you can write to; if it is not (for example `/opt`), Cave Notes says so and leaves everything as it was.

Only an AppImage can replace itself. A copy started some other way (from source, or unpacked) is only told that a newer version exists.

Which file of a release is taken: the project makes three kinds of AppImage, which differ in how they start (see [Packaging](../developers/packaging.md)). Cave Notes picks the same kind as the one that runs, for the same processor.

## The earlier version

Each update leaves the version it replaced **next to the AppImage**, as a program of its own: `Cave_Notes-previous-0.21.2.AppImage` (with `-uruntime` or `-type2` in the name for those kinds). It is an ordinary AppImage: double-click it, or run it from a terminal, and you have the old version, with all your notes and settings as they are.

**Preferences → Updates → Earlier versions to keep** sets how many are kept: none, the last one (the default) or the last two or three. Older copies are removed by the next update; only files with exactly this name pattern are ever removed. Each AppImage is around 100 MB, so keep fewer if the folder is small. The list under that setting shows what is kept, with *Show in folder*.

## When the new version does not start

Even a version that passed its test can fail on one computer (a missing library, a graphics driver). Cave Notes has two safety nets for that.

**The program starts but its window does not work.** If the window's page has not come up within 30 seconds, or the window's process stops, or the page cannot be loaded, a dialog says so (it does not depend on the page, so it shows even when the page is broken). It offers:

- **Reload the window**;
- **Restart in safe mode** (see [Troubleshooting](troubleshooting.md#when-cave-notes-does-not-start-properly));
- **Go back to version …**, when an earlier version is kept: that version becomes the main AppImage again, and the version that failed is kept as `Cave_Notes-failed-<version>.AppImage` (for a bug report). Cave Notes then does not offer that version again; the next newer one is offered as usual;
- **Show the log**.

**The program does not start at all** (it ends before it could show anything; no dialog can come from it). The AppImage's start script (`AppRun`) watches for this: if the program ends with an error within two minutes of starting and never reached its window, it says so and offers the earlier version.

- Started **from a terminal**, it prints the message and asks: `[1]` go back to the earlier version, `[2]` run it just this once, `[3]` quit.
- Started **from the application grid or a file manager**, it asks in a dialog (with `zenity` or `kdialog`, whichever is installed). With neither, and when the failing version is one that was *just* installed by an update, it goes back to the earlier version by itself and says so in a notification. If it is not a just-installed version, it only tells you where the earlier version is.

*Go back* never removes anything of yours. It swaps the two AppImage files, as described above, and leaves the earlier file where it is.

The start script keeps its notes in `~/.local/state/cave-notes/` (or `$XDG_STATE_HOME/cave-notes/`): `previous` (where the kept versions are), `pending` (an update that has not yet shown that it starts) and `skip-version` (a version that was given up on). They are plain text and safe to delete. To turn the watch off, set `CAVE_NO_FAILSAFE=1` in the environment. A scripted answer to the question can be given with `CAVE_FAILSAFE_ANSWER=restore`, `once` or `quit`.

## Looking somewhere else

**Preferences → Updates → Update address** takes any of these:

- **A GitHub repository**: `https://github.com/owner/name`. Its latest release is used (a release marked as a draft or pre-release is not).
- **A small JSON file** you keep anywhere on the web, with the version and where the AppImage is:

  ```json
  {
    "version": "0.3.0",
    "url": "https://example.org/files/Cave_Notes-0.3.0-x86_64.AppImage",
    "sha256": "…the file's SHA-256, optional but wise…"
  }
  ```

  A relative `url` is read from the JSON file's own address. Use the same file name pattern as the releases, or point `url` at the right kind of AppImage yourself.
- **The address of an AppImage** whose file name has the version in it (`…/Cave_Notes-0.3.0-x86_64.AppImage`).

Addresses must start with `https://` (`http://` is accepted only for this computer itself, to try things out). An empty box means the project's releases.

## When it goes wrong

The message under **Check for updates** says what happened: no network, a repository with no releases, a release with no AppImage of your kind, a file that did not match its checksum. After a failed look the app tries again in an hour; after a successful one, in about a day. **Help → Logs** has the details.

To go back to the previous version by hand, close Cave Notes and start the `Cave_Notes-previous-<version>.AppImage` next to it, or copy that file over the main AppImage. (Before version 0.22 the old file was kept in the app's data folder, in `previous-appimage/`; that folder is no longer used and can be deleted.)

## On Android

Android does not let an app replace itself, so the update is two taps instead of none. About once a day, and whenever you press **Check for updates** in *Help → About*, the app looks at the newest release of the project on GitHub for an `.apk` file. When it finds a newer version than the one you have, the About page says so and offers **Install**: that opens the download in the phone's browser, and a tap on the downloaded file installs it over the old one. Your notes, which are files in your folders, are not touched. Android may ask once to let the browser install apps; that permission is the phone's own and can be turned off again afterwards.

An update only installs over the app if both were signed with the same key, so a copy built on another computer cannot update one built on yours: uninstall first (your notes stay where they are) or build both on the same computer.
