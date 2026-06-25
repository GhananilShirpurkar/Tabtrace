/**
 * Tabtrace Sidepanel Controller
 * Implements Left-to-Right layout logic, SVG rendering, zoom/pan operations,
 * session storage triggers, Markdown exporting, Quick Peek inspector, and unlinking.
 */

// Sizing metrics for the tree layout
const NODE_WIDTH = 140;
const NODE_HEIGHT = 46;
const LEVEL_WIDTH = 190;
const SIBLING_GAP = 14;

// Global tracking states
let currentWindowId = null;
let activeTreeData = null;
let currentViewTreeData = null;
let selectedNodeId = null;
let savedSessionsList = [];

// Pan & Zoom parameters for Active View
let activePanX = 20;
let activePanY = 40;
let activeScale = 1.0;
let isActiveDragging = false;
let dragStartX = 0;
let dragStartY = 0;

// Pan & Zoom parameters for Saved View
let savedPanX = 20;
let savedPanY = 40;
let savedScale = 1.0;
let isSavedDragging = false;
let savedDragStartX = 0;
let savedDragStartY = 0;

// DOM Elements
const activeTabBtn = document.getElementById('activeTabBtn');
const savedTabBtn = document.getElementById('savedTabBtn');
const activeSection = document.getElementById('activeSection');
const savedSection = document.getElementById('savedSection');
const savedTreeViewSection = document.getElementById('savedTreeViewSection');

const sessionNameInput = document.getElementById('sessionNameInput');
const saveSessionBtn = document.getElementById('saveSessionBtn');
const treeContainer = document.getElementById('treeContainer');
const savedTreeContainer = document.getElementById('savedTreeContainer');
const savedListContainer = document.getElementById('savedListContainer');

const closeSavedTreeBtn = document.getElementById('closeSavedTreeBtn');
const savedTreeTitle = document.getElementById('savedTreeTitle');
const savedTreeSub = document.getElementById('savedTreeSub');

// Zoom buttons
const zoomInBtn = document.getElementById('zoomInBtn');
const zoomOutBtn = document.getElementById('zoomOutBtn');
const zoomResetBtn = document.getElementById('zoomResetBtn');

const savedZoomInBtn = document.getElementById('savedZoomInBtn');
const savedZoomOutBtn = document.getElementById('savedZoomOutBtn');
const savedZoomResetBtn = document.getElementById('savedZoomResetBtn');

// Quick Peek DOM elements
const quickPeekDrawer = document.getElementById('quickPeekDrawer');
const peekTitle = document.getElementById('peekTitle');
const peekFavicon = document.getElementById('peekFavicon');
const peekStatusBadge = document.getElementById('peekStatusBadge');
const peekUrl = document.getElementById('peekUrl');
const peekTimestamps = document.getElementById('peekTimestamps');
const peekOpenBtn = document.getElementById('peekOpenBtn');
const peekUnlinkBtn = document.getElementById('peekUnlinkBtn');
const peekCloseBtn = document.getElementById('peekCloseBtn');

/**
 * Switch view tabs
 */
function switchTab(target) {
  closeQuickPeek();
  activeTabBtn.classList.remove('active');
  savedTabBtn.classList.remove('active');
  activeSection.classList.remove('active');
  savedSection.classList.remove('active');
  savedTreeViewSection.classList.remove('active');

  if (target === 'active') {
    activeTabBtn.classList.add('active');
    activeSection.classList.add('active');
    refreshActiveTree();
  } else if (target === 'saved') {
    savedTabBtn.classList.add('active');
    savedSection.classList.add('active');
    loadSavedSessions();
  }
}

/**
 * Truncate title strings to fit nodes
 */
function truncate(str, limit = 20) {
  if (!str) return 'Untitled';
  return str.length > limit ? str.substring(0, limit - 3) + '...' : str;
}

/**
 * Recursive Subtree Height calculation (for Horizontal spacing)
 */
function getSubtreeHeight(tabId, tree) {
  const node = tree.nodes[tabId];
  if (!node || !node.children || node.children.length === 0) {
    return NODE_HEIGHT;
  }
  let height = 0;
  node.children.forEach(childId => {
    height += getSubtreeHeight(childId, tree) + SIBLING_GAP;
  });
  return Math.max(NODE_HEIGHT, height - SIBLING_GAP);
}

/**
 * Recursive Left-to-Right Node position calculations
 */
function calculateLayout(tree) {
  const positions = {};
  if (!tree.roots || tree.roots.length === 0) return positions;

  function positionNode(tabId, x, y) {
    const node = tree.nodes[tabId];
    if (!node) return;

    positions[tabId] = { x, y };

    if (!node.children || node.children.length === 0) return;

    // Sum child heights
    const totalChildrenHeight = node.children.reduce((sum, childId) => {
      return sum + getSubtreeHeight(childId, tree) + SIBLING_GAP;
    }, -SIBLING_GAP);

    // Arrange kids centered along the Y axis
    let childY = y - totalChildrenHeight / 2;
    node.children.forEach(childId => {
      const childHeight = getSubtreeHeight(childId, tree);
      const targetY = childY + childHeight / 2;
      positionNode(childId, x + LEVEL_WIDTH, targetY);
      childY += childHeight + SIBLING_GAP;
    });
  }

  // Position multiple root nodes stacked vertically
  let currentY = 20;
  tree.roots.forEach(rootId => {
    const rootHeight = getSubtreeHeight(rootId, tree);
    positionNode(rootId, 20, currentY + rootHeight / 2);
    currentY += rootHeight + SIBLING_GAP * 2;
  });

  return positions;
}

/**
 * SVG Generation Engine
 */
function generateTreeSVG(tree, positions, isReadOnly = false, containerId = 'treeContainer') {
  const svgNS = 'http://www.w3.org/2000/svg';
  
  const allX = Object.values(positions).map(p => p.x);
  const allY = Object.values(positions).map(p => p.y);
  
  if (allX.length === 0) return null;

  const minX = Math.min(...allX) - 20;
  const maxX = Math.max(...allX) + NODE_WIDTH + 100;
  const minY = Math.min(...allY) - 50;
  const maxY = Math.max(...allY) + NODE_HEIGHT + 100;

  const width = Math.max(800, maxX - minX);
  const height = Math.max(500, maxY - minY);

  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.setAttribute('style', 'user-select: none; cursor: grab;');
  
  // Set initial viewBox mapping
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

  // Create Zoomable Group Layer
  const zoomG = document.createElementNS(svgNS, 'g');
  zoomG.setAttribute('class', 'zoom-layer');
  
  // Apply initial translations
  const px = containerId === 'treeContainer' ? activePanX : savedPanX;
  const py = containerId === 'treeContainer' ? activePanY : savedPanY;
  const sc = containerId === 'treeContainer' ? activeScale : savedScale;
  zoomG.setAttribute('transform', `translate(${px}, ${py}) scale(${sc})`);
  svg.appendChild(zoomG);

  // Close Quick Peek if clicking the blank background of the SVG canvas
  svg.addEventListener('click', (e) => {
    if (e.target === svg || e.target === zoomG) {
      closeQuickPeek();
    }
  });

  // 1. Draw Orthogonal Grid Connectors first (staircase lines)
  Object.entries(tree.nodes).forEach(([tabId, node]) => {
    if (!node.children) return;
    node.children.forEach(childId => {
      const from = positions[tabId];
      const to = positions[childId];
      if (!from || !to) return;

      const startX = from.x + NODE_WIDTH;
      const startY = from.y + NODE_HEIGHT / 2;
      const endX = to.x;
      const endY = to.y + NODE_HEIGHT / 2;

      // Calculate middle break point
      const midX = startX + (endX - startX) / 2;

      const path = document.createElementNS(svgNS, 'path');
      // Draw retro orthogonal stairs path: Move -> Horiz -> Vert -> Horiz
      path.setAttribute('d', `M ${startX} ${startY} H ${midX} V ${endY} H ${endX}`);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', '#cbd5e1'); // light grey line connector
      path.setAttribute('stroke-width', '2');
      zoomG.appendChild(path);
    });
  });

  // 2. Draw Nodes
  Object.entries(positions).forEach(([tabId, pos]) => {
    const node = tree.nodes[tabId];
    if (!node) return;

    const isSelected = (selectedNodeId === parseInt(tabId, 10));

    const g = document.createElementNS(svgNS, 'g');
    g.setAttribute('transform', `translate(${pos.x}, ${pos.y})`);
    g.setAttribute('class', `node-group ${node.isOpen ? 'open' : 'closed'} ${isSelected ? 'selected' : ''}`);
    g.setAttribute('data-id', tabId);

    // Node Box rect
    const rect = document.createElementNS(svgNS, 'rect');
    rect.setAttribute('width', NODE_WIDTH);
    rect.setAttribute('height', NODE_HEIGHT);
    rect.setAttribute('rx', '4');
    rect.setAttribute('fill', node.isOpen ? '#ffffff' : '#f1f5f9');
    rect.setAttribute('stroke', node.isOpen ? '#0f7a50' : '#94a3b8');
    rect.setAttribute('stroke-width', '2');
    g.appendChild(rect);

    // Render Favicon Image if exists
    if (node.favIconUrl && !node.favIconUrl.startsWith('chrome://')) {
      const img = document.createElementNS(svgNS, 'image');
      img.setAttribute('href', node.favIconUrl);
      img.setAttribute('x', '10');
      img.setAttribute('y', '15');
      img.setAttribute('width', '16');
      img.setAttribute('height', '16');
      img.addEventListener('error', () => {
        img.style.display = 'none';
      });
      g.appendChild(img);
    }

    // Node Title text
    const text = document.createElementNS(svgNS, 'text');
    text.setAttribute('x', node.favIconUrl ? '32' : '12');
    text.setAttribute('y', '27');
    text.setAttribute('fill', node.isOpen ? '#1e293b' : '#64748b');
    text.setAttribute('font-family', 'monospace');
    text.setAttribute('font-size', '10');
    text.setAttribute('font-weight', node.isOpen ? 'bold' : 'normal');
    text.textContent = truncate(node.title, 16);
    g.appendChild(text);

    // Active Highlight Indicator Dot
    if (node.isOpen) {
      const dot = document.createElementNS(svgNS, 'circle');
      dot.setAttribute('cx', NODE_WIDTH - 12);
      dot.setAttribute('cy', '12');
      dot.setAttribute('r', '3');
      dot.setAttribute('fill', '#22c55e');
      g.appendChild(dot);
    }

    // Click handler to open Quick Peek drawer instead of opening new tabs immediately
    g.addEventListener('click', (e) => {
      // Prevent drag operations from triggering clicks
      if (svg.dataset.dragged === 'true') return;
      
      e.stopPropagation();
      selectNode(parseInt(tabId, 10), node, isReadOnly);
    });

    // Native SVG hover details tooltip
    const tooltip = document.createElementNS(svgNS, 'title');
    tooltip.textContent = `Title: ${node.title}\nUrl: ${node.url}\nStatus: ${node.isOpen ? 'Active' : 'Closed'}`;
    g.appendChild(tooltip);

    zoomG.appendChild(g);
  });

  // 3. Pan & Zoom Canvas Event Listeners
  setupPanZoomHandlers(svg, zoomG, containerId);

  return svg;
}

/**
 * Handle node selection and open Quick Peek drawer
 */
function selectNode(tabId, node, isReadOnly) {
  selectedNodeId = tabId;

  // Visual selection highlighting in SVG elements
  document.querySelectorAll('.node-group').forEach(el => {
    el.classList.remove('selected');
    if (parseInt(el.getAttribute('data-id'), 10) === tabId) {
      el.classList.add('selected');
    }
  });

  // Populate drawer fields
  peekTitle.textContent = node.title || 'Untitled';
  if (node.favIconUrl && !node.favIconUrl.startsWith('chrome://')) {
    peekFavicon.src = node.favIconUrl;
    peekFavicon.style.display = 'block';
  } else {
    peekFavicon.style.display = 'none';
  }

  // Open vs Closed Badge styling
  peekStatusBadge.textContent = node.isOpen ? 'Active' : 'Closed';
  peekStatusBadge.className = `peek-status-badge ${node.isOpen ? 'active' : 'closed'}`;

  // URL link text
  peekUrl.textContent = node.url || 'about:blank';

  // Timestamps
  const openTimeStr = new Date(node.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const closeTimeStr = node.closedAt 
    ? new Date(node.closedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) 
    : 'N/A';
  peekTimestamps.textContent = `Opened: ${openTimeStr} • Closed: ${closeTimeStr}`;

  // Open button labeling
  if (node.isOpen) {
    peekOpenBtn.textContent = 'Switch to Tab';
  } else {
    peekOpenBtn.textContent = 'Reopen Tab';
  }

  // Unlink actions: only active trees (not read-only sessions) and if node has a parent opener Tab
  if (!isReadOnly && node.openerTabId) {
    peekUnlinkBtn.style.display = 'block';
  } else {
    peekUnlinkBtn.style.display = 'none';
  }

  // Slide up drawer
  quickPeekDrawer.classList.add('active');
}

/**
 * Close Quick Peek drawer
 */
function closeQuickPeek() {
  selectedNodeId = null;
  document.querySelectorAll('.node-group').forEach(el => {
    el.classList.remove('selected');
  });
  quickPeekDrawer.classList.remove('active');
}

/**
 * Setup Pan & Drag zoom events on SVG Canvas
 */
function setupPanZoomHandlers(svg, zoomG, containerId) {
  const isTargetActive = (containerId === 'treeContainer');
  
  svg.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return; // Left click only
    svg.style.cursor = 'grabbing';
    svg.dataset.dragged = 'false';
    
    if (isTargetActive) {
      isActiveDragging = true;
      dragStartX = e.clientX - activePanX;
      dragStartY = e.clientY - activePanY;
    } else {
      isSavedDragging = true;
      savedDragStartX = e.clientX - savedPanX;
      savedDragStartY = e.clientY - savedPanY;
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (isTargetActive && isActiveDragging) {
      svg.dataset.dragged = 'true';
      activePanX = e.clientX - dragStartX;
      activePanY = e.clientY - dragStartY;
      zoomG.setAttribute('transform', `translate(${activePanX}, ${activePanY}) scale(${activeScale})`);
    } else if (!isTargetActive && isSavedDragging) {
      svg.dataset.dragged = 'true';
      savedPanX = e.clientX - savedDragStartX;
      savedPanY = e.clientY - savedDragStartY;
      zoomG.setAttribute('transform', `translate(${savedPanX}, ${savedPanY}) scale(${savedScale})`);
    }
  });

  window.addEventListener('mouseup', () => {
    svg.style.cursor = 'grab';
    if (isTargetActive) {
      isActiveDragging = false;
    } else {
      isSavedDragging = false;
    }
  });

  // Mouse wheel zoom
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.05 : 0.95;
    
    if (isTargetActive) {
      activeScale = Math.min(Math.max(activeScale * zoomFactor, 0.2), 3.0);
      zoomG.setAttribute('transform', `translate(${activePanX}, ${activePanY}) scale(${activeScale})`);
    } else {
      savedScale = Math.min(Math.max(savedScale * zoomFactor, 0.2), 3.0);
      zoomG.setAttribute('transform', `translate(${savedPanX}, ${savedPanY}) scale(${savedScale})`);
    }
  }, { passive: false });
}

/**
 * Button-triggered zooms
 */
function applyManualZoom(direction, containerId) {
  const isTargetActive = (containerId === 'treeContainer');
  const zoomG = document.querySelector(`#${containerId} .zoom-layer`);
  if (!zoomG) return;

  const multiplier = direction === 'in' ? 1.2 : 0.8;
  
  if (isTargetActive) {
    activeScale = Math.min(Math.max(activeScale * multiplier, 0.2), 3.0);
    zoomG.setAttribute('transform', `translate(${activePanX}, ${activePanY}) scale(${activeScale})`);
  } else {
    savedScale = Math.min(Math.max(savedScale * multiplier, 0.2), 3.0);
    zoomG.setAttribute('transform', `translate(${savedPanX}, ${savedPanY}) scale(${savedScale})`);
  }
}

function resetZoom(containerId) {
  const isTargetActive = (containerId === 'treeContainer');
  const zoomG = document.querySelector(`#${containerId} .zoom-layer`);
  if (!zoomG) return;

  if (isTargetActive) {
    activePanX = 20;
    activePanY = 40;
    activeScale = 1.0;
    zoomG.setAttribute('transform', `translate(${activePanX}, ${activePanY}) scale(${activeScale})`);
  } else {
    savedPanX = 20;
    savedPanY = 40;
    savedScale = 1.0;
    zoomG.setAttribute('transform', `translate(${savedPanX}, ${savedPanY}) scale(${savedScale})`);
  }
}

/**
 * Refresh current active window session tree
 */
async function refreshActiveTree() {
  if (!currentWindowId) {
    const win = await chrome.windows.getCurrent();
    currentWindowId = win.id;
  }

  chrome.runtime.sendMessage({ action: 'getTree', windowId: currentWindowId }, (tree) => {
    activeTreeData = tree;
    currentViewTreeData = tree;
    if (!tree || !tree.roots || tree.roots.length === 0) {
      treeContainer.innerHTML = '<div class="hud-message">No active tab journeys recorded. Open new websites to map your navigation.</div>';
      return;
    }

    const positions = calculateLayout(tree);
    const svg = generateTreeSVG(tree, positions, false, 'treeContainer');
    
    treeContainer.innerHTML = '';
    if (svg) {
      treeContainer.appendChild(svg);
    } else {
      treeContainer.innerHTML = '<div class="hud-message">Unable to render the journey map.</div>';
    }
  });
}

/**
 * Load saved sessions registry from Local Storage
 */
function loadSavedSessions() {
  chrome.runtime.sendMessage({ action: 'getSavedSessions' }, (sessions) => {
    savedSessionsList = sessions || [];
    
    if (savedSessionsList.length === 0) {
      savedListContainer.innerHTML = '<div class="hud-message">No saved journeys found.</div>';
      return;
    }

    savedListContainer.innerHTML = '';
    savedSessionsList.forEach(session => {
      const card = document.createElement('div');
      card.className = 'saved-card';
      
      const nodeCount = Object.keys(session.tree.nodes).length;
      const formattedDate = new Date(session.savedAt).toLocaleDateString() + ' ' + new Date(session.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      card.innerHTML = `
        <div class="card-info">
          <h4 class="session-card-title">${session.name}</h4>
          <span class="session-card-meta">${nodeCount} tabs • Saved ${formattedDate}</span>
        </div>
        <div class="card-actions">
          <button class="btn-sm btn-view" data-id="${session.id}">View</button>
          <button class="btn-sm btn-export" data-id="${session.id}">Export Markdown</button>
          <button class="btn-sm btn-delete" data-id="${session.id}">Delete</button>
        </div>
      `;

      // Bind actions
      card.querySelector('.btn-view').addEventListener('click', () => viewSavedSessionDetail(session));
      card.querySelector('.btn-export').addEventListener('click', () => exportSavedSessionMarkdown(session));
      card.querySelector('.btn-delete').addEventListener('click', () => deleteSavedSession(session.id));

      savedListContainer.appendChild(card);
    });
  });
}

/**
 * Renders the detail tree for a saved history path
 */
function viewSavedSessionDetail(session) {
  // Toggle panels
  savedSection.classList.remove('active');
  savedTreeViewSection.classList.add('active');

  savedTreeTitle.textContent = session.name;
  const nodeCount = Object.keys(session.tree.nodes).length;
  const formattedDate = new Date(session.savedAt).toLocaleDateString();
  savedTreeSub.textContent = `${nodeCount} tabs • Saved on ${formattedDate}`;

  // Reset zoom metrics for this view
  savedPanX = 20;
  savedPanY = 40;
  savedScale = 1.0;

  currentViewTreeData = session.tree;

  const positions = calculateLayout(session.tree);
  const svg = generateTreeSVG(session.tree, positions, true, 'savedTreeContainer');

  savedTreeContainer.innerHTML = '';
  if (svg) {
    savedTreeContainer.appendChild(svg);
  } else {
    savedTreeContainer.innerHTML = '<div class="hud-message">Unable to render the saved journey map.</div>';
  }
}

/**
 * Recursive markdown generator
 */
function generateMarkdownText(session) {
  const tree = session.tree;
  const lines = [
    `# ${session.name}`,
    `**Saved At**: ${new Date(session.savedAt).toLocaleString()}`,
    `**Total Tabs**: ${Object.keys(tree.nodes).length}`,
    `\n## Research Path\n`
  ];

  function buildPath(tabId, depth) {
    const node = tree.nodes[tabId];
    if (!node) return;
    const indent = '  '.repeat(depth);
    const status = node.isOpen ? '' : ' *(closed)*';
    lines.push(`${indent}- [${node.title || 'Untitled'}](${node.url})${status}`);
    if (node.children) {
      node.children.forEach(childId => buildPath(childId, depth + 1));
    }
  }

  tree.roots.forEach(rootId => buildPath(rootId, 0));
  return lines.join('\n');
}

/**
 * Trigger File Download in Side Panel
 */
function exportSavedSessionMarkdown(session) {
  const markdownText = generateMarkdownText(session);
  const blob = new Blob([markdownText], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${session.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_path.md`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Delete a Saved Session
 */
function deleteSavedSession(sessionId) {
  if (confirm('Are you sure you want to permanently delete this saved tree?')) {
    chrome.runtime.sendMessage({ action: 'deleteSession', sessionId }, (success) => {
      if (success) {
        loadSavedSessions();
      }
    });
  }
}

/**
 * Save current active session
 */
async function triggerSaveSession() {
  const name = sessionNameInput.value.trim();
  if (!name) {
    alert('Please enter a session name.');
    return;
  }

  if (!currentWindowId) {
    const win = await chrome.windows.getCurrent();
    currentWindowId = win.id;
  }

  chrome.runtime.sendMessage({
    action: 'saveSession',
    windowId: currentWindowId,
    name
  }, (session) => {
    if (session) {
      sessionNameInput.value = '';
      saveSessionBtn.textContent = 'Saved ✓';
      setTimeout(() => {
        saveSessionBtn.textContent = 'Save Journey';
      }, 2000);
      
      // Reload panels
      loadSavedSessions();
    } else {
      alert('Could not save session. (No active tree registered)');
    }
  });
}

// Bind panel listeners
document.addEventListener('DOMContentLoaded', () => {
  // Tab triggers
  activeTabBtn.addEventListener('click', () => switchTab('active'));
  savedTabBtn.addEventListener('click', () => switchTab('saved'));

  // Save session triggers
  saveSessionBtn.addEventListener('click', triggerSaveSession);

  // Close Detail Viewer
  closeSavedTreeBtn.addEventListener('click', () => {
    closeQuickPeek();
    savedTreeViewSection.classList.remove('active');
    savedSection.classList.add('active');
    loadSavedSessions();
  });

  // Zoom control bounds
  zoomInBtn.addEventListener('click', () => applyManualZoom('in', 'treeContainer'));
  zoomOutBtn.addEventListener('click', () => applyManualZoom('out', 'treeContainer'));
  zoomResetBtn.addEventListener('click', () => resetZoom('treeContainer'));

  savedZoomInBtn.addEventListener('click', () => applyManualZoom('in', 'savedTreeContainer'));
  savedZoomOutBtn.addEventListener('click', () => applyManualZoom('out', 'savedTreeContainer'));
  savedZoomResetBtn.addEventListener('click', () => resetZoom('savedTreeContainer'));

  // Quick Peek Actions
  peekCloseBtn.addEventListener('click', closeQuickPeek);

  peekOpenBtn.addEventListener('click', () => {
    if (!selectedNodeId) return;

    let node = null;
    if (currentViewTreeData) {
      node = currentViewTreeData.nodes[selectedNodeId];
    }

    if (!node) return;

    if (node.isOpen) {
      // Switch focus to existing active tab
      try {
        chrome.tabs.get(node.tabId, (tab) => {
          if (chrome.runtime.lastError || !tab) {
            // Reopen if closed or not found
            chrome.tabs.create({ url: node.url });
          } else {
            chrome.tabs.update(node.tabId, { active: true });
            chrome.windows.update(tab.windowId, { focused: true });
          }
        });
      } catch (err) {
        chrome.tabs.create({ url: node.url });
      }
    } else {
      // Open new tab
      chrome.tabs.create({ url: node.url });
    }
  });

  peekUnlinkBtn.addEventListener('click', () => {
    if (!selectedNodeId || !currentWindowId) return;
    if (confirm('Are you sure you want to unlink this page from its parent tree lineage?')) {
      chrome.runtime.sendMessage({
        action: 'unlinkNode',
        windowId: currentWindowId,
        tabId: selectedNodeId
      }, (success) => {
        if (success) {
          closeQuickPeek();
          refreshActiveTree();
        }
      });
    }
  });

  // Initialize active window tracking
  chrome.windows.getCurrent((win) => {
    currentWindowId = win.id;
    refreshActiveTree();
  });
});

// Listener for background updates to active window tree
chrome.runtime.onMessage.addListener((message) => {
  if (message.action === 'treeUpdated' && message.windowId === currentWindowId) {
    if (activeSection.classList.contains('active')) {
      refreshActiveTree();
    }
  }
});
