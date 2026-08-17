const fs = require('fs');
const path = require('path');

let metaCache = {};
let metaFile = null;
let saveTimer = null;

function initCache(dataDir) {
  metaFile = path.join(dataDir, 'meta-cache.json');
  try {
    metaCache = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  } catch (e) {
    metaCache = {};
  }
}

function getCache(key) {
  return metaCache[key];
}

function setCache(key, value) {
  metaCache[key] = value;
  persist();
}

function persist() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.writeFileSync(metaFile, JSON.stringify(metaCache));
    } catch (e) {
      // 무시 - 다음 저장 때 다시 시도
    }
  }, 1500);
}

function loadIndex(dataDir) {
  const p = path.join(dataDir, 'library-index.json');
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    return { videos: [], scannedAt: 0 };
  }
}

function saveIndex(dataDir, index) {
  const p = path.join(dataDir, 'library-index.json');
  try {
    fs.writeFileSync(p, JSON.stringify(index));
  } catch (e) {
    // 무시
  }
}

module.exports = { initCache, getCache, setCache, loadIndex, saveIndex };
