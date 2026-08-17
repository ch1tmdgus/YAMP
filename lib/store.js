const fs = require('fs');

function makeJsonStore(filePath, defaultValue) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (e) {
    data = defaultValue;
  }

  let saveTimer = null;
  function persist() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        fs.writeFileSync(filePath, JSON.stringify(data));
      } catch (e) {
        // 무시 - 다음 저장 때 다시 시도
      }
    }, 300);
  }

  return {
    get: () => data,
    set: (newData) => {
      data = newData;
      persist();
    }
  };
}

module.exports = { makeJsonStore };
