# Chuck Planner

A small app for building Chuck Studios production-planning documents — a clean
modern redesign of the studio's Numbers/PDF plannings. Fill in a form, and it
generates a branded **cover page** + **two-month calendar pages** with
milestones, coloured phase bands, auto Dutch holidays, weekend shading and ISO
week numbers. Exports to **PDF** and a styled **.xlsx**.

## Run it

**Easiest:** double-click `Chuck Planner.app`. It opens the planner in your
default browser. (You can drag the `.app` to your Dock.)

Or open `index.html` directly in any browser.

> First launch: macOS may say the app is from an unidentified developer.
> Right-click the app → **Open** → **Open** to allow it once.

## Using it

- **✦ Draft from notes** (toolbar) — paste meeting notes (or upload a .txt) and
  AI fills in a first-draft planning — details, milestones and phases — which
  you then refine. Requires the deployed backend with an API key set; see
  `DEPLOY.md` → "Enabling AI drafting".

The editor's sections are collapsible — click a section header to fold it away.

- **Project** — the cover title. Leave it blank to derive it automatically from
  the product + project name in Details.
- **Options menu** (⚙ top-right) — the schedule label (defaults to *SCHEDULE*;
  switch to *PRODUCTION SCHEDULE* if needed) and the year.
- **Details** — the standard rows (product, project name, project number,
  client poc, account) are there by default. Remove any you don't need, rename
  them, or add custom rows; removed standard fields can be re-added in one click
  from the "Add standard" chips. This is what renders in the cover/header table.
- **Calendar** — *Auto date range from events* spans the earliest→latest entry,
  or switch it off to set the first/last month manually. Also toggles auto-fill
  of Dutch public holidays (marked red, computed for any year).
- **Milestones** — single-day dated entries (PPM, presentations, sign-offs…).
- **Phases** — multi-day coloured bands from the studio-standard palette; the
  legend builds itself from the phases you use.

### Edit directly in the calendar preview
- **Add an event** — double-click any day; type the name and press Enter
  (Escape or an empty name cancels).
- **Rename** — double-click an existing milestone chip.
- **Reschedule a milestone** — drag its chip to another day.
- **Move a phase** — drag the coloured band body to another day (keeps length).
- **Resize a phase** — drag the grip at the top (start) or bottom (end) edge.

All of these update the side form, date range, and exports automatically.
- **Save / Open** — saves to your browser's local storage and **auto-bumps the
  version** (v1 → v2 …) each time you re-save. Use the ⤓ in the library to
  download a `.json` backup, or **Import .json** to restore one.
- **Export ▾** — the menu offers two outputs:
  - **PDF** — opens the print dialog; choose **Save as PDF**. The cover prints
    A4 portrait and the calendar pages A4 landscape.
  - **Excel (.xlsx)** — downloads an editable spreadsheet (Cover + day-by-day
    Planning sheet) with the same colours; opens in Numbers or Excel.
  Filenames follow your convention: `YYMMDD_slug_vN`.

## Files

```
chuck-planner/
├── index.html          app shell
├── styles.css          screen UI + print (PDF) styles
├── js/
│   ├── app.js          state, editor, document rendering, exports, library
│   ├── holidays.js     Dutch public-holiday engine (computus)
│   └── xlsx-writer.js  dependency-free styled .xlsx writer
├── assets/             CHUCK logo
├── server.py           tiny static server (for the in-IDE live preview)
└── Chuck Planner.app   double-click launcher
```

No build step, no dependencies, no internet — pure HTML/CSS/JS.

## Phase 2 — native Tauri packaging (later)

When the output is dialled in, the exact same frontend can be wrapped in a
[Tauri](https://tauri.app) shell to produce a signed, native `.app`:

1. Install Rust (`rustup`) and Node.
2. `npm create tauri-app` → point the `frontendDist` at this folder.
3. Native "Save" dialogs can replace the browser download for PDF/.xlsx.

No rewrite — `app.js` / `styles.css` move over unchanged.
