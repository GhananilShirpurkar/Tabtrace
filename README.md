# TabTrace

> Visual session tree tracer. Track and visualize tab parent-child relationships as an interactive tree.

![demo](assets/demo.png)

---

## What it does

When researching, your tabs spawn recursively: you search on Google, click three links, open more links from those pages, and quickly lose track of how you got where.

TabTrace monitors tab parent-child relationships and visualizes your browsing paths as a horizontal, interactive tree map. See exactly how you got from a Google search to a Stack Overflow answer to a GitHub fix, helping you retrace your steps or save your research journeys.

---

## Install

> Load manually in Developer Mode:

1. Download the extension source files
2. Go to `chrome://extensions` → enable **Developer Mode** (top right)
3. Click **Load unpacked** → select the `tabtrace` subdirectory containing `manifest.json`

Done. Open the side panel to view your active tree.

---

## Features

- Active contextual tab linker — tracks tab creations, mapping parent-child relationships via opener IDs or active contexts
- Horizontal layout tree — maps sibling tabs vertically and layers levels horizontally from left to right
- Orthogonal line routing — draws clean right-angle connectors to link nodes without diagonal clutter
- Interactive SVG viewport — native drag-to-pan, mousewheel zoom, and overlay buttons to zoom and reset the layout
- Quick Peek drawer — a slide-up panel showing full page titles, URLs, and opened/closed timestamps of clicked nodes
- Reopen & focus controls — click to focus an active tab or reopen closed tabs directly from their visual node
- Lineage unlinking — break a parent-child relationship on any node, promoting its subtree to a new independent root
- Saved journeys — name and archive trees, view saved trees in read-only mode, and export paths as indented Markdown lists

---

## Stack

`Vanilla JS` · `Manifest V3` · `SVG Viewport Engine` · `Chrome Side Panel API` · `Chrome Storage API`

---

## License

MIT
