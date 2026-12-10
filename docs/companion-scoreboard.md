# Stream Deck / Bitfocus Companion: scoreboard control

Every scoreboard control on the Macros page can also be run by a plain HTTP request. That means one
Stream Deck button can be one URL.

## Setup

1. In FreeShow, open **Settings > Connection** and turn on the **REST** API (port `5506`).
   If you set an API password, add `&key=YOUR_PASSWORD` to every URL below.
2. In Companion, add the **Generic: HTTP Requests** connection. Set its Base URL to
   `http://FREESHOW-COMPUTER-IP:5506`, or use `http://127.0.0.1:5506` when Companion runs on the same computer.
3. For each button, add the **GET** action and give it one of the paths below.

The scoreboard on air is used by default. Add `&scoreboard=Grayson` (a name or id) to control a different one.
`side` is `home` or `away`.

> The short form (`?action=...&side=home`) needs FreeShow restarted once after updating.
> The long form `?action=scoreboard_score&data={"side":"home","amount":6}` always works.

## Buttons

| Button | Path |
|---|---|
| Home touchdown (+6) | `/?action=scoreboard_score&side=home&amount=6` |
| Home PAT (+1) / 2pt (+2) / FG (+3) | `/?action=scoreboard_score&side=home&amount=1` (change the amount: `2`, `3`) |
| Home −1 (fix a mistake) | `/?action=scoreboard_score&side=home&amount=-1` |
| Set the home score | `/?action=scoreboard_score&side=home&value=21` |
| Undo the last change | `/?action=scoreboard_undo` |
| Undo the last change to the home score | `/?action=scoreboard_undo&field=score&side=home` |
| **Clock** start/stop | `/?action=scoreboard_clock&do=toggle` (or `do=start`, `do=stop`) |
| Clock −1 second / +1 second | `/?action=scoreboard_clock&do=add&seconds=-1` (use `seconds=1` for +1) |
| Set the clock | `/?action=scoreboard_clock&do=set&time=12:00` |
| Reset the clock | `/?action=scoreboard_clock&do=reset` |
| Next down / previous down | `/?action=scoreboard_down&direction=1` (use `direction=-1` for the previous one) |
| 1st & 10 | `/?action=scoreboard_down&value=1st %26 10` (`%26` is `&`) |
| Next quarter | `/?action=scoreboard_quarter&direction=1` |
| Halftime | `/?action=scoreboard_quarter&value=Half` |
| Ball to home / away / swap | `/?action=scoreboard_possession&side=home` (or `side=away`, `side=toggle`) |
| **FLAG** on/off | `/?action=scoreboard_flag` (or `&state=true` / `&state=false`) |
| **TIMEOUT** home (uses one) | `/?action=scoreboard_timeout&side=home` (press again to hide) |
| Timeout banner only (no timeout used) | `/?action=scoreboard_timeout&side=home&use=false` |
| Hide the timeout banner | `/?action=scoreboard_timeout&state=false` |
| Give a timeout back | `/?action=scoreboard_timeouts&side=home&direction=-1` |
| **FINAL** on/off | `/?action=scoreboard_final` (puts the quarter back when turned off) |
| **TOUCHDOWN** home / away | `/?action=scoreboard_touchdown&side=home` (press again while it's up to clear it) |
| **Clear the touchdown** (very fast fade) | `/?action=scoreboard_touchdown_clear` |
| Touchdown length | `/?action=scoreboard_touchdown&duration=6` (seconds on screen) |
| Scorebug on / off / toggle | `/?action=scoreboard_show`, `/?action=scoreboard_hide`, `/?action=scoreboard_visibility` |
| Ticker speed | `/?action=ticker_speed&value=120` (slow ≈ 70, fast ≈ 200) |
| Ticker faster / slower | `/?action=ticker_speed&amount=20` (use `amount=-20` for slower) |
| Ticker on / off / toggle | `/?action=ticker_show`, `/?action=ticker_hide`, `/?action=ticker_visibility` |
| Ticker text size | `/?action=ticker_font&size=40` (or `amount=2` / `amount=-2` to step) |
| Ticker font | `/?action=ticker_font&family=Arial` |
| Ticker label box (SCORES) on / off / toggle | `/?action=ticker_label&state=true`, `state=false`, or no state to toggle |
| New game (same teams) | `/?action=scoreboard_new_game&keepTeams=true` |
| New game with saved teams | `/?action=scoreboard_new_game&home=Grayson&away=Buford` |

Any field can be changed by its name, too:
`/?action=scoreboard_text&field=Game Label&value=SEMIFINALS`,
`/?action=scoreboard_preset&field=Game Label&direction=1`,
`/?action=scoreboard_number&field=Home Score&amount=1`.

## Button feedback (showing the score or clock on a button)

`/?action=get_scoreboard` returns the current values:

```json
{ "data": { "values": { "home_score": 14, "away_score": 7, "clock": "08:30", "clock_running": true,
  "quarter": "2 QTR", "down_and_distance": "3rd & 4", "possession": "home",
  "flag": false, "timeout": "", "final": false, "touchdown": "", "showing": true, "home_name": "GRAYSON", "away_name": "BUFORD" } } }
```

In Companion, use a **GET** action on that path with *JSON Response Data Variable* set to a custom variable (e.g. `fs`).
Put it on a trigger that runs every second. Then a button text such as
`$(internal:custom_fs)` with an expression like `jsonpath($(custom:fs), '$.data.values.home_score')` shows the live
value. Field names in `values` come from the scoreboard field names: `Home Score` becomes `home_score`.

## Operator notes

- **Flag, Timeout and Final** need adding once per scoreboard: Macros > *+ Add Flag / Timeout / Final*.
  The banners fade in and out. The fade time is under the buttons.
- **Touchdown**: the TOUCHDOWN button turns into CLEAR TOUCHDOWN while the effect is up. Clear fades it out in 0.15s;
  the normal end fades over 0.6s. The look is a normal overlay ("Touchdown - ..."), editable in the overlay editor.
  On a Stream Deck, put the touchdown URL on a button and use the same button again to clear it.
- **Crash recovery**: scores, clocks and the graphics on air are snapshotted about every second.
  If FreeShow crashes, they come back on the next start, and a running clock is moved on by the time it was down.
