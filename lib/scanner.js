const fs = require('fs');
const path = require('path');

const VIDEO_EXTS = new Set([
  '.mp4', '.mkv', '.avi', '.mov', '.webm', '.m4v', '.ts', '.wmv', '.flv', '.mpg', '.mpeg'
]);

function isVideoFile(name) {
  return VIDEO_EXTS.has(path.extname(name).toLowerCase());
}

function toRel(p) {
  return p.split(path.sep).join('/');
}

function safeResolve(root, relPath) {
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(path.join(resolvedRoot, relPath || ''));
  if (target !== resolvedRoot && !target.startsWith(resolvedRoot + path.sep)) {
    throw new Error('잘못된 경로입니다.');
  }
  return target;
}

// 라이브러리 전체를 재귀적으로 훑어서 영상 파일의 flat 리스트를 만든다 (랜덤 추천용 인덱스)
function scanLibrary(root) {
  const results = [];

  function walk(dir, relDir) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      const rel = path.join(relDir, entry.name);
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile() && isVideoFile(entry.name)) {
        let stat;
        try {
          stat = fs.statSync(full);
        } catch (e) {
          continue;
        }
        results.push({
          relPath: toRel(rel),
          name: entry.name,
          folder: toRel(relDir),
          size: stat.size,
          mtime: stat.mtimeMs
        });
      }
    }
  }

  walk(root, '');
  return results;
}

// 특정 폴더의 "바로 아래" 내용물(하위 폴더 + 영상 파일)만 가져온다 (폴더 탐색용)
function getFolderContents(root, relPath) {
  const target = safeResolve(root, relPath);
  const entries = fs.readdirSync(target, { withFileTypes: true });

  const folders = [];
  const videos = [];

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const rel = toRel(path.join(relPath || '', entry.name));

    if (entry.isDirectory()) {
      folders.push({ name: entry.name, path: rel });
    } else if (entry.isFile() && isVideoFile(entry.name)) {
      const full = path.join(target, entry.name);
      let stat;
      try {
        stat = fs.statSync(full);
      } catch (e) {
        continue;
      }
      videos.push({
        relPath: rel,
        name: entry.name,
        folder: relPath || '',
        size: stat.size,
        mtime: stat.mtimeMs
      });
    }
  }

  folders.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  videos.sort((a, b) => a.name.localeCompare(b.name, 'ko'));

  return { folders, videos };
}

// 사이드바용: 특정 폴더의 하위 폴더 이름만 가볍게 가져온다 (지연 로딩)
function getSubfolders(root, relPath) {
  const target = safeResolve(root, relPath);
  const entries = fs.readdirSync(target, { withFileTypes: true });
  const folders = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => ({ name: e.name, path: toRel(path.join(relPath || '', e.name)) }));
  folders.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  return folders;
}

module.exports = { scanLibrary, getFolderContents, getSubfolders, isVideoFile, safeResolve };
