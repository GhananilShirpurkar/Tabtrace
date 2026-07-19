# TabTrace

**See where your browsing actually went.**

![demo](assets/demo.png)

---

You open Chrome, search something, click a link, open three tabs from that page, follow another link from one of those — and ten minutes later you have no idea how you ended up where you are. TabTrace watches how tabs spawn from each other and draws the whole thing as an interactive tree in your side panel. Every node is a tab. Every branch is a click that opened a new one.

---

## Install

1. Download or clone this repo
2. Open `chrome://extensions` → enable **Developer Mode** (top right)
3. Click **Load unpacked** → select the `tabtrace` folder (the one with `manifest.json`)

Click the TabTrace icon to open the side panel. Your current session tree starts building immediately.

---

## The tree view

The layout runs left-to-right. Each tab is a node box. Tabs that spawned from the same parent are stacked vertically; deeper levels extend to the right. Connectors use clean orthogonal routing — no diagonal lines cluttering the view.

**Navigating the canvas**
- **Drag** anywhere on the background to pan
- **Scroll wheel** to zoom in and out
- Use the **+**, **−**, and reset buttons in the corner for precise zoom control

**Node states**
- White box with green border = tab is still open
- Grey box = tab was closed (but stays in the tree so you don't lose your history)
- Green dot in the corner = currently active tab

---

## Features

**Active tree tracking**
- Background worker tracks every tab creation and maps it to its opener tab via Chrome's `openerTabId`
- If a tab is opened without a direct link (typed URL, bookmark, keyboard shortcut), TabTrace looks at the currently active tab in that window and uses it as the contextual parent
- Tab title, URL, and favicon update live as pages load
- Closed tabs stay in the tree with a `closedAt` timestamp — the history is never lost

**Quick Peek drawer**
Click any node to slide up the Quick Peek panel. It shows the full title, URL, open/closed status, and timestamps. From there you can:
- **Switch to Tab** — focuses the tab if it's still open, brings its window to the front
- **Reopen Tab** — opens a new tab to that URL if it was closed
- **Unlink** — breaks the parent-child relationship and promotes that node (and its whole subtree) to a new independent root

**Saved journeys**
Name and save the current tree as a journey snapshot. Saved journeys show up in the Saved tab as a card list with node count and date. Each one can be:
- **Viewed** — renders the full tree in a read-only interactive viewport
- **Exported as Markdown** — generates an indented list of the browsing path, with titles, URLs, and closed markers, ready to paste into notes
- **Deleted** when no longer needed

---

## Stack

`Vanilla JS` · `Manifest V3` · `SVG rendering engine` · `Chrome Side Panel API` · `Chrome Tabs API` · `Chrome Storage API`

---

## License

MIT
