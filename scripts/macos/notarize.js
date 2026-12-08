// From https://github.com/simonw/til/blob/main/electron/sign-notarize-electron-macos.md
// Based on https://kilianvalkhof.com/2019/electron/notarizing-your-electron-application/

const { notarize } = require("@electron/notarize")
const { execFileSync } = require("child_process")

exports.default = async function notarizing(context) {
    const { electronPlatformName, appOutDir } = context
    if (electronPlatformName !== "darwin") return

    const appName = context.packager.appInfo.productFilename
    const appPath = `${appOutDir}/${appName}.app`

    // unsigned builds (no Apple Developer account set up yet) can't be notarized
    if (!process.env.APPLE_ID || !process.env.APPLE_APP_SPECIFIC_PASSWORD || !process.env.APPLE_TEAM_ID) {
        console.log("Skipping notarization: Apple credentials are not set")
        // Apple Silicon won't run an app with a broken signature, so give unsigned builds an ad-hoc one
        if (!process.env.CSC_LINK) {
            console.log("Ad-hoc signing " + appPath)
            execFileSync("codesign", ["--force", "--deep", "--sign", "-", appPath], { stdio: "inherit" })
        }
        return
    }

    return await notarize({
        appBundleId: "app.freeshow",
        appPath,
        appleId: process.env.APPLE_ID,
        appleIdPassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
        teamId: process.env.APPLE_TEAM_ID
    })
}
