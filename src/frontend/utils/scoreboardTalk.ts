import { get } from "svelte/store"
import { SCOREBOARD } from "../../types/Channels"
import { changeNumber, getScoreboardsData, resetScoreboard, setNumber, setText, setToggle, timerAction, toggleScoreboard } from "../components/drawer/scoreboard/scoreboard"
import { activeTimers, connections, outputs, overlays, timers, variables } from "../stores"
import { hasNewerUpdate } from "./common"
import { send } from "./request"

// messages from the Scoreboard web controller (ScoreShow)
export const receiveSCOREBOARD = {
    GET_SCOREBOARDS: (msg: any) => {
        return { ...msg, channel: "SCOREBOARDS", data: getScoreboardsData() }
    },
    FIELD: ({ data }: any) => {
        const { scoreboardId, fieldId, action, value } = data || {}
        if (!scoreboardId || !fieldId) return

        if (action === "add") changeNumber(scoreboardId, fieldId, Number(value) || 0)
        else if (action === "set") setNumber(scoreboardId, fieldId, Number(value) || 0)
        else if (action === "text") setText(scoreboardId, fieldId, String(value ?? ""))
        else if (action === "indicator") setToggle(scoreboardId, fieldId, typeof value === "boolean" ? value : null)
        else if (["toggle", "play", "pause", "reset"].includes(action)) timerAction(scoreboardId, fieldId, action)
    },
    TOGGLE: ({ data }: any) => {
        if (!data?.scoreboardId) return
        toggleScoreboard(data.scoreboardId, typeof data.state === "boolean" ? data.state : null)
    },
    RESET: ({ data }: any) => {
        if (!data?.scoreboardId) return
        resetScoreboard(data.scoreboardId)
    }
}

// push the latest values to all connected web controllers
export async function sendScoreboardsToClients() {
    if (!Object.keys(get(connections).SCOREBOARD || {}).length) return
    if (await hasNewerUpdate("LISTENER_SCOREBOARD", 30)) return

    send(SCOREBOARD, ["SCOREBOARDS"], getScoreboardsData())
}

let subscribed = false
export function scoreboardSubscriber() {
    if (subscribed) return
    subscribed = true

    overlays.subscribe(sendScoreboardsToClients)
    variables.subscribe(sendScoreboardsToClients)
    timers.subscribe(sendScoreboardsToClients)
    activeTimers.subscribe(sendScoreboardsToClients)
    outputs.subscribe(sendScoreboardsToClients)
    connections.subscribe(sendScoreboardsToClients)
}
