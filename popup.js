// popup.js

function msToHuman(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);

  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function storageGet(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function storageSet(obj) {
  return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
}

async function loadActivityData() {
  const { activityData } = await storageGet(["activityData"]);
  return activityData || {};
}

function populateDateSelect(activityData) {
  const select = document.getElementById("dateSelect");
  select.innerHTML = "";

  const dates = Object.keys(activityData).sort().reverse(); // latest first

  if (dates.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "No data";
    select.appendChild(opt);
    select.disabled = true;
    return null;
  }

  select.disabled = false;

  dates.forEach((d) => {
    const opt = document.createElement("option");
    opt.value = d;
    opt.textContent = d;
    select.appendChild(opt);
  });

  // Default: select latest day
  select.value = dates[0];
  return dates[0];
}

function renderDay(activityData, dateKey) {
  const summaryTotal = document.getElementById("totalTime");
  const tbody = document.querySelector("#domainTable tbody");
  tbody.innerHTML = "";

  const dayData = activityData[dateKey];
  if (!dayData) {
    summaryTotal.textContent = "0m";
    return;
  }

  summaryTotal.textContent = msToHuman(dayData.totalMs || 0);

  const domains = Object.values(dayData.domains || {}).sort(
    (a, b) => b.totalMs - a.totalMs
  );

  for (const entry of domains) {
    const tr = document.createElement("tr");

    const tdDomain = document.createElement("td");
    tdDomain.textContent = entry.domain;

    const tdTime = document.createElement("td");
    tdTime.textContent = msToHuman(entry.totalMs);

    tr.appendChild(tdDomain);
    tr.appendChild(tdTime);
    tbody.appendChild(tr);
  }
}

async function initPopup() {
  const activityData = await loadActivityData();
  const firstDate = populateDateSelect(activityData);

  if (firstDate) {
    renderDay(activityData, firstDate);
  }

  const dateSelect = document.getElementById("dateSelect");
  dateSelect.addEventListener("change", async (e) => {
    const dateKey = e.target.value;
    const data = await loadActivityData();
    renderDay(data, dateKey);
  });

  document.getElementById("clearToday").addEventListener("click", async () => {
    const today = new Date().toISOString().slice(0, 10); // yyyy-mm-dd
    const activityData = await loadActivityData();
    delete activityData[today];
    await storageSet({ activityData });
    const selectedDate = populateDateSelect(activityData);
    if (selectedDate) {
      renderDay(activityData, selectedDate);
    } else {
      renderDay({}, "");
    }
  });

  document.getElementById("clearAll").addEventListener("click", async () => {
    await storageSet({ activityData: {} });
    const activityData = {};
    const selectedDate = populateDateSelect(activityData);
    if (selectedDate) {
      renderDay(activityData, selectedDate);
    } else {
      renderDay({}, "");
    }
  });
}

document.addEventListener("DOMContentLoaded", initPopup);
