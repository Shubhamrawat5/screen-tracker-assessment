// background.js

// Helper: promisified storage get/set
function storageGet(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function storageSet(obj) {
  return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
}

function getTodayKey() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getDomain(url) {
  try {
    const u = new URL(url);
    return u.hostname;
  } catch (e) {
    return "unknown";
  }
}

// Initialize current state in storage
async function initState() {
  const { currentState } = await storageGet(["currentState"]);
  if (!currentState) {
    await storageSet({
      currentState: {
        tabId: null,
        windowId: null,
        url: null,
        domain: null,
        lastTimestamp: Date.now(),
        isWindowFocused: true,
        idleState: "active",
      },
    });
  }
}

// Update activity data for elapsed time
async function addActiveTime(elapsedMs) {
  if (elapsedMs <= 0) return;

  const { currentState, activityData } = await storageGet([
    "currentState",
    "activityData",
  ]);

  if (!currentState || !currentState.domain) return;
  if (currentState.idleState !== "active" || !currentState.isWindowFocused) {
    return;
  }

  const dateKey = getTodayKey();
  const domain = currentState.domain;

  const data = activityData || {};
  if (!data[dateKey]) {
    data[dateKey] = {
      totalMs: 0,
      domains: {},
    };
  }

  if (!data[dateKey].domains[domain]) {
    data[dateKey].domains[domain] = {
      domain,
      totalMs: 0,
      lastUrl: currentState.url,
    };
  }

  data[dateKey].totalMs += elapsedMs;
  data[dateKey].domains[domain].totalMs += elapsedMs;
  data[dateKey].domains[domain].lastUrl = currentState.url;

  await storageSet({
    activityData: data,
    currentState: {
      ...currentState,
      lastTimestamp: Date.now(),
    },
  });
}

// Periodic tick (every minute): attribute time to current active tab
async function handleTick() {
  const { currentState } = await storageGet(["currentState"]);
  if (!currentState) return;

  const now = Date.now();
  const elapsed = now - (currentState.lastTimestamp || now);

  // To avoid giant jumps if something went weird, clamp to 60s
  const clamped = Math.min(elapsed, 60 * 1000);

  await addActiveTime(clamped);
}

// When active tab changes
async function updateActiveTab(activeInfo) {
  const tab = await chrome.tabs.get(activeInfo.tabId);
  const url = tab.url || "";
  const domain = getDomain(url);

  const { currentState } = await storageGet(["currentState"]);
  const now = Date.now();
  let elapsed = 0;

  if (currentState && currentState.tabId === activeInfo.previousTabId) {
    elapsed = now - (currentState.lastTimestamp || now);
  }

  if (elapsed > 0) {
    await addActiveTime(elapsed);
  }

  await storageSet({
    currentState: {
      ...(currentState || {}),
      tabId: activeInfo.tabId,
      windowId: activeInfo.windowId,
      url,
      domain,
      lastTimestamp: now,
    },
  });
}

// Window focus
async function updateWindowFocus(windowId) {
  const { currentState } = await storageGet(["currentState"]);
  const now = Date.now();
  let elapsed = 0;

  if (currentState) {
    elapsed = now - (currentState.lastTimestamp || now);
  }

  if (elapsed > 0) {
    await addActiveTime(elapsed);
  }

  const isFocused = windowId !== chrome.windows.WINDOW_ID_NONE;

  await storageSet({
    currentState: {
      ...(currentState || {}),
      isWindowFocused: isFocused,
      lastTimestamp: now,
    },
  });
}

// Idle state changes (active/idle/locked)
async function updateIdleState(newState) {
  const { currentState } = await storageGet(["currentState"]);
  const now = Date.now();
  let elapsed = 0;

  if (currentState) {
    elapsed = now - (currentState.lastTimestamp || now);
  }

  if (elapsed > 0) {
    await addActiveTime(elapsed);
  }

  await storageSet({
    currentState: {
      ...(currentState || {}),
      idleState: newState,
      lastTimestamp: now,
    },
  });
}

// Tab URL updates (e.g., navigation inside same tab)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;

  const { currentState } = await storageGet(["currentState"]);
  if (!currentState || currentState.tabId !== tabId) return;

  const now = Date.now();
  const elapsed = now - (currentState.lastTimestamp || now);
  if (elapsed > 0) {
    await addActiveTime(elapsed);
  }

  const url = changeInfo.url;
  const domain = getDomain(url);

  await storageSet({
    currentState: {
      ...currentState,
      url,
      domain,
      lastTimestamp: now,
    },
  });
});

// Tab activation listener
chrome.tabs.onActivated.addListener((activeInfo) => {
  // Add previousTabId manually by keeping last known active tab
  // We can't actually get previousTabId from the event, so we just update state
  updateActiveTab({
    tabId: activeInfo.tabId,
    windowId: activeInfo.windowId,
    previousTabId: null,
  });
});

// Window focus listener
chrome.windows.onFocusChanged.addListener(updateWindowFocus);

// Idle detection
chrome.idle.setDetectionInterval(60); // 60 seconds
chrome.idle.onStateChanged.addListener(updateIdleState);

// Alarms: tick every minute
chrome.runtime.onInstalled.addListener(async () => {
  await initState();
  chrome.alarms.create("trackTime", { periodInMinutes: 1 });
});

chrome.runtime.onStartup.addListener(async () => {
  await initState();
  chrome.alarms.create("trackTime", { periodInMinutes: 1 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "trackTime") {
    handleTick();
  }
});
