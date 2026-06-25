/**
 * Tabtrace Background Service Worker
 * Tracks tab histories, relationships, active windows, and storage states
 */

// In-memory active session trees per window
// Structure: { [windowId]: { nodes: { [tabId]: nodeData }, roots: [tabId] } }
let sessionTrees = {};

/**
 * Ensures tree structure is initialized for the given window ID
 */
function getOrCreateTree(windowId) {
  if (!sessionTrees[windowId]) {
    sessionTrees[windowId] = { nodes: {}, roots: [] };
  }
  return sessionTrees[windowId];
}

/**
 * Persist active session tree to session storage so it survives worker dormancy
 */
async function persistTree(windowId) {
  try {
    const key = `tree_${windowId}`;
    await chrome.storage.session.set({ [key]: sessionTrees[windowId] });
  } catch (err) {
    console.error('[Tabtrace] Storage persistence error:', err);
  }
}

/**
 * Re-hydrate in-memory state from session storage
 */
async function loadPersistedTrees() {
  try {
    const result = await chrome.storage.session.get(null);
    Object.entries(result).forEach(([key, value]) => {
      if (key.startsWith('tree_')) {
        const windowId = parseInt(key.replace('tree_', ''), 10);
        if (!isNaN(windowId)) {
          sessionTrees[windowId] = value;
        }
      }
    });
  } catch (err) {
    console.error('[Tabtrace] Failed to restore persisted state:', err);
  }
}

/**
 * Broadcast tree updates to side panel if active
 */
function broadcastTreeUpdate(windowId) {
  persistTree(windowId);
  chrome.runtime.sendMessage({
    action: 'treeUpdated',
    windowId
  }).catch(() => {
    // Silence errors: fires when sidepanel is not open/active, which is expected
  });
}

// Startup Initialization
chrome.runtime.onStartup.addListener(loadPersistedTrees);
chrome.runtime.onInstalled.addListener(async () => {
  await loadPersistedTrees();
  
  // Set Side Panel behavior: Open panel when user clicks extension icon in toolbar
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch((err) => {
      console.error('[Tabtrace] Failed to set sidepanel behavior:', err);
    });
  }
});

/**
 * Tab Creation Listener (Tracks Parent-Child links)
 */
chrome.tabs.onCreated.addListener(async (tab) => {
  const windowId = tab.windowId;
  const tree = getOrCreateTree(windowId);
  
  let parentId = tab.openerTabId || null;
  
  // Contextual Parent Fallback:
  // If Chrome does not provide an openerTabId (e.g. user typed a URL or opened bookmark in new tab),
  // set parent to the active page in the window at that millisecond.
  if (!parentId) {
    try {
      const activeTabs = await chrome.tabs.query({ active: true, windowId });
      if (activeTabs && activeTabs.length > 0) {
        const activeTab = activeTabs[0];
        // Ensure parent is not themselves, and is already tracked in active window tree
        if (activeTab.id !== tab.id && tree.nodes[activeTab.id]) {
          // Verify we aren't linking to blank pages or chrome system tabs
          const parentUrl = tree.nodes[activeTab.id].url;
          if (parentUrl && !parentUrl.startsWith('chrome://')) {
            parentId = activeTab.id;
          }
        }
      }
    } catch (e) {
      // Handle chrome querying issues silently
    }
  }

  const node = {
    tabId: tab.id,
    windowId: windowId,
    url: tab.url || 'about:blank',
    title: tab.title || 'New Tab',
    favIconUrl: tab.favIconUrl || '',
    openerTabId: parentId,
    openedAt: Date.now(),
    closedAt: null,
    isOpen: true,
    children: []
  };

  tree.nodes[tab.id] = node;

  if (parentId && tree.nodes[parentId]) {
    // Append child relation to parent
    if (!tree.nodes[parentId].children.includes(tab.id)) {
      tree.nodes[parentId].children.push(tab.id);
    }
  } else {
    // Treat as separate root node
    if (!tree.roots.includes(tab.id)) {
      tree.roots.push(tab.id);
    }
  }

  broadcastTreeUpdate(windowId);
});

/**
 * Tab Update Listener (Tracks title/URL navigations)
 */
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const windowId = tab.windowId;
  const tree = getOrCreateTree(windowId);
  let updated = false;

  // Edge case: if service worker was inactive and missed tab open, initialize it on update
  if (!tree.nodes[tabId]) {
    tree.nodes[tabId] = {
      tabId: tab.id,
      windowId: windowId,
      url: tab.url || 'about:blank',
      title: tab.title || 'New Tab',
      favIconUrl: tab.favIconUrl || '',
      openerTabId: tab.openerTabId || null,
      openedAt: Date.now(),
      closedAt: null,
      isOpen: true,
      children: []
    };
    
    if (tab.openerTabId && tree.nodes[tab.openerTabId]) {
      tree.nodes[tab.openerTabId].children.push(tab.id);
    } else {
      tree.roots.push(tab.id);
    }
    updated = true;
  }

  const node = tree.nodes[tabId];
  
  if (changeInfo.url && changeInfo.url !== node.url) {
    node.url = changeInfo.url;
    updated = true;
  }
  if (changeInfo.title && changeInfo.title !== node.title) {
    node.title = changeInfo.title;
    updated = true;
  }
  if (changeInfo.favIconUrl && changeInfo.favIconUrl !== node.favIconUrl) {
    node.favIconUrl = changeInfo.favIconUrl;
    updated = true;
  }

  if (updated) {
    broadcastTreeUpdate(windowId);
  }
});

/**
 * Tab Closed Listener (Keeps node in trace tree but flags closed status)
 */
chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
  const windowId = removeInfo.windowId;
  const tree = sessionTrees[windowId];
  
  if (tree && tree.nodes[tabId]) {
    tree.nodes[tabId].isOpen = false;
    tree.nodes[tabId].closedAt = Date.now();
    broadcastTreeUpdate(windowId);
  }
});

/**
 * Save Active Window Session to Persistent Local Storage
 */
async function saveSession(windowId, name) {
  const tree = sessionTrees[windowId];
  if (!tree) return null;

  const session = {
    id: 'session_' + Date.now(),
    name: name || `Session ${new Date().toLocaleDateString()}`,
    savedAt: Date.now(),
    tree: JSON.parse(JSON.stringify(tree)) // deep copy
  };

  const data = await chrome.storage.local.get({ savedSessions: [] });
  data.savedSessions.unshift(session);
  await chrome.storage.local.set({ savedSessions: data.savedSessions });
  return session;
}

/**
 * Delete a Saved Session by ID
 */
async function deleteSession(sessionId) {
  const data = await chrome.storage.local.get({ savedSessions: [] });
  const filtered = data.savedSessions.filter(s => s.id !== sessionId);
  await chrome.storage.local.set({ savedSessions: filtered });
  return true;
}

/**
 * Messaging API Bridge between background service worker and sidepanel UI
 */
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getTree') {
    const tree = sessionTrees[request.windowId] || { nodes: {}, roots: [] };
    sendResponse(tree);
    return true;
  }
  
  if (request.action === 'saveSession') {
    saveSession(request.windowId, request.name).then(session => {
      sendResponse(session);
    });
    return true;
  }

  if (request.action === 'getSavedSessions') {
    chrome.storage.local.get({ savedSessions: [] }, (result) => {
      sendResponse(result.savedSessions || []);
    });
    return true;
  }

  if (request.action === 'deleteSession') {
    deleteSession(request.sessionId).then(success => {
      sendResponse(success);
    });
    return true;
  }

  if (request.action === 'unlinkNode') {
    unlinkNode(request.windowId, request.tabId).then(success => {
      sendResponse(success);
    });
    return true;
  }
});

/**
 * Manual lineage override: Unlinks a node from its parent, making it a root
 */
async function unlinkNode(windowId, tabId) {
  const tree = sessionTrees[windowId];
  if (!tree || !tree.nodes[tabId]) return false;

  const node = tree.nodes[tabId];
  const parentId = node.openerTabId;

  if (parentId && tree.nodes[parentId]) {
    // Remove tabId from parent's children array
    tree.nodes[parentId].children = tree.nodes[parentId].children.filter(id => id !== tabId);
  }

  // Clear parent link
  node.openerTabId = null;

  // Add to roots if not already present
  if (!tree.roots.includes(tabId)) {
    tree.roots.push(tabId);
  }

  broadcastTreeUpdate(windowId);
  return true;
}

