// New game setup: saved teams (name, rank, record, logo) and resetting the scoreboard for the next game.

import { get } from "svelte/store"
import { uid } from "uid"
import type { Item } from "../../../../types/Show"
import { special, variables } from "../../../stores"
import { findRole, setFlag, hideTimeout, setPossession, type Side } from "./gameControl"
import { getScoreboard, setNumber, setText, timerAction, updateScoreboard, type ScoreboardOverlay } from "./scoreboard"

export interface SavedTeam {
    id: string
    name: string
    rank?: string
    record?: string
    logo?: string // image path
}

export function getSavedTeams(updater = get(special)): SavedTeam[] {
    const teams = (updater?.scoreboardTeams || {}) as { [id: string]: SavedTeam }
    return Object.values(teams).sort((a, b) => a.name.localeCompare(b.name))
}

export function findSavedTeam(ref: string) {
    const wanted = String(ref || "").trim().toLowerCase()
    if (!wanted) return null
    const teams = getSavedTeams()
    return teams.find((a) => a.id === ref) || teams.find((a) => a.name.toLowerCase() === wanted) || teams.find((a) => a.name.toLowerCase().includes(wanted)) || null
}

export function saveTeam(team: Omit<SavedTeam, "id"> & { id?: string }) {
    if (!team.name?.trim()) return null
    // same name replaces the saved team
    const existing = getSavedTeams().find((a) => a.id === team.id || a.name.toLowerCase() === team.name.trim().toLowerCase())
    const id = existing?.id || team.id || uid()
    special.update((a) => {
        a.scoreboardTeams = { ...(a.scoreboardTeams || {}), [id]: { ...team, id, name: team.name.trim() } }
        return a
    })
    return id
}

export function deleteTeam(id: string) {
    special.update((a) => {
        if (a.scoreboardTeams) delete a.scoreboardTeams[id]
        return a
    })
}

// LOGOS: image items on the scoreboard other than the background, left half = home, right half = away

function itemCenterX(item: Item) {
    const style = item.style || ""
    const left = Number(style.match(/left:\s*(-?[\d.]+)px/)?.[1])
    const width = Number(style.match(/width:\s*(-?[\d.]+)px/)?.[1])
    return isNaN(left) ? 0 : left + (isNaN(width) ? 0 : width / 2)
}

function getLogoIndex(scoreboard: ScoreboardOverlay, side: Side) {
    const background = scoreboard.scoreboard.background
    const logos = scoreboard.items.map((item, index) => ({ item, index })).filter(({ item }) => item.type === "media" && item.src && item.src !== background)
    if (!logos.length) return -1
    const sorted = logos.sort((a, b) => itemCenterX(a.item) - itemCenterX(b.item))
    if (sorted.length === 1) return side === "home" ? sorted[0].index : -1
    return side === "home" ? sorted[0].index : sorted[sorted.length - 1].index
}

export function getSideLogo(scoreboard: ScoreboardOverlay, side: Side) {
    const index = getLogoIndex(scoreboard, side)
    return index < 0 ? "" : scoreboard.items[index].src || ""
}

function setSideLogo(overlayId: string, side: Side, path: string) {
    const scoreboard = getScoreboard(overlayId) as ScoreboardOverlay | null
    if (!scoreboard || !path) return
    const index = getLogoIndex(scoreboard, side)
    if (index < 0) return
    updateScoreboard(overlayId, (overlay) => {
        overlay.items[index].src = path
    })
}

/** the team currently on one side of the scoreboard */
export function getSideTeam(scoreboard: ScoreboardOverlay, side: Side): Omit<SavedTeam, "id"> {
    const text = (role: "team" | "rank" | "record") => {
        const field = findRole(scoreboard, role, side)
        return field ? get(variables)[field.variableId || ""]?.text || "" : ""
    }
    return { name: text("team"), rank: text("rank"), record: text("record"), logo: getSideLogo(scoreboard, side) }
}

/** save the team on one side of the scoreboard to the saved teams list */
export function saveSideTeam(overlayId: string, side: Side) {
    const scoreboard = getScoreboard(overlayId) as ScoreboardOverlay | null
    if (!scoreboard) return null
    return saveTeam(getSideTeam(scoreboard, side))
}

/** put a saved team on one side: name, rank, record and logo */
export function applyTeam(overlayId: string, side: Side, team: Omit<SavedTeam, "id">) {
    const scoreboard = getScoreboard(overlayId) as ScoreboardOverlay | null
    if (!scoreboard) return
    ;(["team", "rank", "record"] as const).forEach((role) => {
        const field = findRole(scoreboard, role, side)
        const value = role === "team" ? team.name : team[role]
        if (field && value !== undefined) setText(overlayId, field.id, value)
    })
    if (team.logo) setSideLogo(overlayId, side, team.logo)
}

export interface NewGameOptions {
    home?: string // saved team id or name
    away?: string
    keepTeams?: boolean // only reset the game values
}

/** reset scores, clock, quarter, down, timeouts, possession and banners, and optionally load two saved teams */
export function newGame(overlayId: string, options: NewGameOptions = {}) {
    const scoreboard = getScoreboard(overlayId) as ScoreboardOverlay | null
    if (!scoreboard) return { ok: false, error: "Scoreboard not found" }

    scoreboard.scoreboard.fields.forEach((field) => {
        if (field.type === "number") {
            const variable = get(variables)[field.variableId || ""]
            setNumber(overlayId, field.id, Number(variable?.default) || 0)
        } else if (field.type === "timer") timerAction(overlayId, field.id, "reset")
    })

    // quick value fields that track the game go back to their first value (1st & 10, 1 QTR, all timeouts)
    ;(["period", "down"] as const).forEach((role) => {
        const field = findRole(scoreboard, role)
        if (field?.presets?.length) setText(overlayId, field.id, field.presets[0])
    })
    ;(["home", "away"] as Side[]).forEach((side) => {
        const timeouts = findRole(scoreboard, "timeouts", side)
        if (timeouts?.presets?.length) setText(overlayId, timeouts.id, timeouts.presets[0])
    })

    setFlag(overlayId, false)
    hideTimeout(overlayId)
    setPossession(overlayId, "none")
    updateScoreboard(overlayId, (overlay) => {
        delete overlay.scoreboard.lastPeriod
    })

    const missing: string[] = []
    if (!options.keepTeams) {
        ;(["home", "away"] as Side[]).forEach((side) => {
            const ref = options[side as "home" | "away"]
            if (!ref) return
            const team = findSavedTeam(ref)
            if (team) applyTeam(overlayId, side, team)
            else {
                // not saved: just use it as the team name
                const field = findRole(scoreboard, "team", side)
                if (field) setText(overlayId, field.id, ref)
                missing.push(ref)
            }
        })
    }

    return { ok: true, ...(missing.length ? { notSaved: missing } : {}) }
}
