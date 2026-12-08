// Where the live graphics are on the output, so the Macros page preview can zoom in on them
// instead of showing a mostly empty frame (e.g. a scorebug + ticker in the lower third).

import type { Item, Overlay } from "../../../types/Show"
import { encodeFilePath } from "../helpers/media"

export type Bounds = { x: number; y: number; width: number; height: number }

// visible (non transparent) part of an image, as fractions of its size
const alphaCache: { [path: string]: Promise<Bounds | null> } = {}

function getVisibleImageArea(path: string): Promise<Bounds | null> {
    if (!alphaCache[path]) {
        alphaCache[path] = new Promise((resolve) => {
            const img = new Image()
            img.onerror = () => resolve(null)
            img.onload = () => {
                try {
                    // a small copy is plenty to find the edges
                    const scale = Math.min(1, 400 / Math.max(img.naturalWidth, img.naturalHeight))
                    const w = Math.max(1, Math.round(img.naturalWidth * scale))
                    const h = Math.max(1, Math.round(img.naturalHeight * scale))
                    const canvas = document.createElement("canvas")
                    canvas.width = w
                    canvas.height = h
                    const ctx = canvas.getContext("2d", { willReadFrequently: true })
                    if (!ctx) return resolve(null)
                    ctx.drawImage(img, 0, 0, w, h)
                    const data = ctx.getImageData(0, 0, w, h).data

                    let minX = w
                    let minY = h
                    let maxX = -1
                    let maxY = -1
                    for (let y = 0; y < h; y++) {
                        for (let x = 0; x < w; x++) {
                            if (data[(y * w + x) * 4 + 3] < 10) continue
                            if (x < minX) minX = x
                            if (x > maxX) maxX = x
                            if (y < minY) minY = y
                            if (y > maxY) maxY = y
                        }
                    }
                    if (maxX < 0) return resolve(null)
                    resolve({ x: minX / w, y: minY / h, width: (maxX - minX + 1) / w, height: (maxY - minY + 1) / h })
                } catch {
                    // the pixels can't be read (e.g. a packaged build blocking local file reads):
                    // skip the image, the text on top of it still gives the area
                    resolve(null)
                }
            }
            img.src = encodeFilePath(path)
        })
    }
    return alphaCache[path]
}

function getBox(style: string): Bounds | null {
    const value = (key: string) => {
        const match = style.match(new RegExp(`(?:^|;)\\s*${key}\\s*:\\s*(-?[\\d.]+)px`))
        return match ? Number(match[1]) : null
    }
    const x = value("left")
    const y = value("top")
    const width = value("width")
    const height = value("height")
    if (x === null || y === null || !width || !height) return null
    return { x, y, width, height }
}

function hasVisibleText(item: Item) {
    const text = item.lines?.map((line) => line.text?.map((a) => a.value).join("")).join("") || ""
    return !!text.trim() || /background/.test(item.style || "")
}

async function getItemBounds(item: Item): Promise<Bounds | null> {
    const box = getBox(item.style || "")
    if (!box) return null

    const type = item.type || "text"
    if (type === "text") return hasVisibleText(item) ? box : null
    if (type === "media" && item.src) {
        const area = await getVisibleImageArea(item.src)
        if (!area) return null
        return { x: box.x + area.x * box.width, y: box.y + area.y * box.height, width: area.width * box.width, height: area.height * box.height }
    }
    return box
}

/** the area covered by these overlays on a canvas of the given size, with a little margin (null if nothing is showing) */
export async function getLiveGraphicsBounds(overlayIds: string[], allOverlays: { [id: string]: Overlay }, canvas: { width: number; height: number }): Promise<Bounds | null> {
    const items = overlayIds.flatMap((id) => allOverlays[id]?.items || [])
    const boxes = (await Promise.all(items.map(getItemBounds))).filter((a): a is Bounds => !!a)
    if (!boxes.length) return null

    const margin = canvas.height * 0.02
    const x = Math.max(0, Math.min(...boxes.map((a) => a.x)) - margin)
    const y = Math.max(0, Math.min(...boxes.map((a) => a.y)) - margin)
    const right = Math.min(canvas.width, Math.max(...boxes.map((a) => a.x + a.width)) + margin)
    const bottom = Math.min(canvas.height, Math.max(...boxes.map((a) => a.y + a.height)) + margin)
    if (right <= x || bottom <= y) return null

    // nearly the whole frame anyway: no point zooming
    if ((right - x) * (bottom - y) > canvas.width * canvas.height * 0.85) return null
    return { x, y, width: right - x, height: bottom - y }
}
