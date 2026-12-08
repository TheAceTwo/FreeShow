import { execFile } from "child_process"
import { autoUpdater } from "electron-updater"
import path from "path"
import { isMac, isProd } from ".."

// this fork publishes its own releases; set it here too so a build without app-update.yml can't fall back to ChurchApps/FreeShow
const UPDATE_OWNER = "TheAceTwo"
const UPDATE_REPO = "FreeShow"

let checked = false

export default async function checkForUpdates() {
    if (!isProd || checked) return
    checked = true

    // macOS only lets an app replace itself when it's signed with an Apple Developer ID,
    // so unsigned Mac builds rely on the "new version" popup and a manual download instead
    if (isMac && !(await isDeveloperIdSigned())) return

    try {
        autoUpdater.setFeedURL({ provider: "github", owner: UPDATE_OWNER, repo: UPDATE_REPO })
        // only full (non-prerelease) GitHub releases are offered
        autoUpdater.allowPrerelease = false
        // download quietly in the background, then install the next time FreeShow is closed (never mid-service)
        autoUpdater.autoDownload = true
        autoUpdater.autoInstallOnAppQuit = true

        await autoUpdater.checkForUpdatesAndNotify()
    } catch (err) {
        console.error("Auto-update error:", err)
    }
}

function isDeveloperIdSigned(): Promise<boolean> {
    // process.execPath is .../FreeShow.app/Contents/MacOS/FreeShow
    const appBundle = path.resolve(process.execPath, "..", "..", "..")
    return new Promise((resolve) => {
        execFile("codesign", ["-dv", "--verbose=2", appBundle], (err, stdout, stderr) => {
            if (err) return resolve(false)
            resolve(`${stdout}${stderr}`.includes("Authority=Developer ID Application"))
        })
    })
}
