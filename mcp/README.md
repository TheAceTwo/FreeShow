# FreeShow MCP connector

Lets Claude design in FreeShow: create and edit overlays, templates, show slides and scoreboards, then render previews to check the result.

It talks to FreeShow's API, so it needs a FreeShow build that includes the design API (`src/frontend/components/actions/apiDesign.ts`).

## Setup

1. In FreeShow, open **Settings > Connection** and turn on **API** (port 5505, REST on 5506).
2. Install the connector's dependencies:

   ```
   cd mcp
   npm install
   ```

3. Add it to Claude:

   - **Claude Code** in this repo: `.mcp.json` already registers it. Approve the `freeshow` server when asked.
   - **Claude Code** anywhere: `claude mcp add freeshow -- node C:/path/to/FreeShow/mcp/index.mjs`
   - **Claude Desktop**: add this to `claude_desktop_config.json` (Settings > Developer > Edit Config), then restart Claude:

     ```json
     {
         "mcpServers": {
             "freeshow": {
                 "command": "node",
                 "args": ["C:/path/to/FreeShow/mcp/index.mjs"]
             }
         }
     }
     ```

## Options (environment variables)

| Variable            | Default     | Use                                          |
| ------------------- | ----------- | -------------------------------------------- |
| `FREESHOW_HOST`     | `127.0.0.1` | FreeShow on another computer                 |
| `FREESHOW_PORT`     | `5506`      | REST port (the API port + 1)                 |
| `FREESHOW_PASSWORD` | (none)      | The API password, if you set one in FreeShow |

## Tools

| Tool                                                             | What it does                                                      |
| ---------------------------------------------------------------- | ----------------------------------------------------------------- |
| `list_designs`                                                   | Resolution, overlays, templates, shows and categories             |
| `get_design` / `create_design` / `update_design` / `delete_design` | Overlays and templates                                          |
| `preview`                                                        | Renders an overlay, template, slide, unsaved items or the live output to an image |
| `create_show` / `create_show_from_text` / `get_show` / `set_slide` | Shows and their slides                                          |
| `create_scoreboard`                                              | Scoreboard overlay from a background PNG (basic, football, basketball) |
| `show_overlay` / `hide_overlay`                                  | Put an overlay on or off the live output                          |
| `freeshow_action`                                                | Any other FreeShow API action                                     |
