---
order: 9
---

# For developers

For building Cave Notes yourself. The source is at [github.com/elvishcraftsman/cave-notes](https://github.com/elvishcraftsman/cave-notes); its `README.md` has the current build steps.

- [Packaging as an AppImage](developers/packaging.md): building the AppImage, its sandbox, desktop file and icon
- [Building the Android app](developers/android-build.md): building and signing the APK
- [The website](developers/website.md): building and publishing the home page and this documentation

Two things that help while working on the app:

- **Developer mode** shows the app's HTML and CSS; see [Themes and developer mode](the-app/developer-mode.md).
- **Trying a rule without changing anything:** call `automationRun(id, { dry: true })` in the worker. It reports what each action would do and writes nothing.
