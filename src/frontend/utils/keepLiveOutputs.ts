// Keep what's live on the outputs (overlays, slide, background...) when the main window reloads,
// e.g. a dev hot reload or Ctrl+R, so scoreboards/tickers don't drop off air.
// sessionStorage survives a reload of the same window but not an app restart, so a fresh start is still clean.

import { get } from "svelte/store"
import { outputs } from "../stores"

const KEY = "freeshow_live_outputs"

export function rememberLiveOutputsOnReload() {
    window.addEventListener("beforeunload", () => {
        try {
            const live: { [id: string]: any } = {}
            Object.entries(get(outputs)).forEach(([id, output]) => {
                if (output?.out) live[id] = output.out
            })
            sessionStorage.setItem(KEY, JSON.stringify(live))
        } catch (err) {
            console.warn("Could not remember live outputs", err)
        }
    })
}

/** the live output content from before the reload (only once) */
export function takeLiveOutputsFromReload(): { [id: string]: any } {
    try {
        const saved = sessionStorage.getItem(KEY)
        sessionStorage.removeItem(KEY)
        return saved ? JSON.parse(saved) : {}
    } catch {
        return {}
    }
}
