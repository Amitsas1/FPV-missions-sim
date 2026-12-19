# Setting up the PC for the Unreal version

Everything here is free. Do the steps in order; the long downloads (Visual Studio and Unreal) can run
at the same time. When you are done, Claude works on the project from the cloud session through the
Claude desktop app on this PC (step G), or from a session opened on the PC itself.

PC: Windows, folder `C:\Users\User\Projects\Unreal-FPV-Missions`, branch `Unreal-FPV-missions`.

## A. Check the PC (5 min)

- Windows 10 or 11, 64-bit (x64).
- At least **200 GB free on an SSD**: Unreal about 60–100 GB, Visual Studio about 40 GB, and the
  rest for the project and its caches.
- Update the graphics driver (NVIDIA App or AMD Adrenalin) and run Windows Update.

## B. Git for Windows (5 min)

1. Download from https://git-scm.com/downloads/win and install with the default options
   (they include Git LFS and Git Credential Manager).
2. Open a **new** terminal (PowerShell) and tell Git who you are:

   ```bash
   git config --global user.name "Your Name"
   ```

   ```bash
   git config --global user.email "you@example.com"
   ```

## C. Node.js LTS (3 min)

1. Download the **LTS** installer from https://nodejs.org and install with the defaults.
2. In a new terminal, check it works:

   ```bash
   node -v
   ```

## D. Visual Studio 2022 Community (30–60 min, mostly download)

1. Download **Visual Studio 2022 Community** from https://visualstudio.microsoft.com (version 17.14
   or newer, the minimum for Unreal 5.9; Visual Studio 2026 also works).
2. In the installer, tick these **Workloads**:
   - **Game development with C++**
   - **Desktop development with C++**
   - **.NET desktop development**
3. In the right-hand panel under *Game development with C++*, make sure these are ticked:
   - **Unreal Engine installer**
   - **Windows 11 SDK** (10.0.22621 or newer)
   - **MSVC v143 – VS 2022 C++ x64/x86 build tools (latest)**
   - **C++ profiling tools**
4. Install. Visual Studio does not need to be opened afterwards.

## E. Epic Games Launcher and Unreal Engine 5.9 (1–3 h, mostly download)

1. Download the Epic Games Launcher from https://www.unrealengine.com/download and install it.
2. Sign in, or create a free Epic Games account.
3. **Unreal Engine** tab → **Library** → the **+** next to *Engine Versions* → choose **5.9.x** →
   **Install**, onto the SSD.
4. Before it starts, open the install **Options**:
   - keep **Core Components**, **Starter Content**, **Templates and Feature Packs**
   - tick **Engine Source**
   - leave **Editor symbols for debugging** off (it is very large)
   - no extra target platforms
5. When it has finished, click **Launch** once, wait for the project browser to appear, then close it.
   That proves the engine runs.

## F. The project folder (5 min)

If `C:\Users\User\Projects\Unreal-FPV-Missions` is missing or empty, open a terminal in
`C:\Users\User\Projects` and run:

```bash
git clone -b Unreal-FPV-missions https://github.com/Amitsas1/FPV-missions-sim.git Unreal-FPV-Missions
```

If the folder already has files in it, don't clone over it: tell Claude what is in it.

The first time Claude pushes from the PC, a GitHub sign-in window opens (Git Credential Manager).
Sign in once; it remembers you.

## G. Let the cloud session use this PC (10 min)

1. In the Claude desktop app: **Help → Check for Updates…**. A cloud session can use a Windows
   computer from version **19.28495.0** onwards (Windows support is still rolling out gradually).
2. **Settings → Claude Code** (or **Settings → Code**), in the **Remote Control** group:
   - **Use Remote Control from your phone and other devices** → **Continue and start new sessions**
   - under **Cloud sessions on this computer**, turn on **Let cloud sessions use this computer**,
     then click **Allow**
   - under **Folders**, `Unreal-FPV-Missions` should be listed (otherwise **Add folder** and pick it).
     If a line under it says why it can't be used, send that line to Claude.
3. Leave the desktop app open while Claude works. On Windows its commands run without a sandbox.

## H. In the Claude session (2 min)

- Approve the **repository trust** card that Claude shows (in the Claude app, on a trusted device).
- Set the permission mode dropdown next to the prompt box to **Auto**.
- Tell Claude **"PC is ready"**.

## If the folder still isn't offered to the cloud session

In the desktop app on the PC, open the **Code** tab, start a **Local** session in
`C:\Users\User\Projects\Unreal-FPV-Missions`, and ask it to continue `unreal/PLAN.md` from
milestone 1. It is the same plan, just driven from the PC.
