import { autoUpdater } from "electron-updater"
import { isProd } from ".."

// this fork publishes its own releases; set it here too so a build without app-update.yml can't fall back to ChurchApps/FreeShow
const UPDATE_OWNER = "TheAceTwo"
const UPDATE_REPO = "FreeShow"

let checked = false

export default async function checkForUpdates() {
    if (!isProd || checked) return
    checked = true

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
