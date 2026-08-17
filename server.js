require('dotenv').config();
const express = require('express');
const session = require('express-session');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { scanLibrary, getFolderContents, getSubfolders, safeResolve } = require('./lib/scanner');
const { getDuration, generateThumbnail } = require('./lib/media');
const { initCache, getCache, setCache, loadIndex, saveIndex } = require('./lib/cache');
const { makeJsonStore } = require('./lib/store');

const app = express();

const PORT = process.env.PORT || 3000;
const MEDIA_ROOT = process.env.MEDIA_ROOT || '/media';
const DATA_DIR = process.env.DATA_DIR || '/app/data';
// PASSWORD를 비워두면 로그인 없이 바로 접속됩니다. 비밀번호로 보호하려면 값을 채워주세요.
const PASSWORD = process.env.PASSWORD || '';
const AUTH_ENABLED = PASSWORD.length > 0;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SCAN_INTERVAL_MIN = parseInt(process.env.SCAN_INTERVAL_MIN || '30', 10);
// 동시에 ffmpeg/ffprobe를 몇 개까지 병렬로 돌릴지 (NAS 사양에 따라 조절 가능)
const META_CONCURRENCY = parseInt(process.env.META_CONCURRENCY || '4', 10);
// 사용자가 보지 않아도 백그라운드에서 라이브러리 전체를 미리 캐싱할 때 쓰는 동시성 (낮게 유지)
const BACKGROUND_CONCURRENCY = parseInt(process.env.BACKGROUND_CONCURRENCY || '2', 10);

const THUMB_DIR = path.join(DATA_DIR, 'thumbs');
fs.mkdirSync(THUMB_DIR, { recursive: true });
initCache(DATA_DIR);

// 즐겨찾기/시청기록은 서버(NAS)에 저장 - 같은 비밀번호를 쓰는 모든 기기에서 공유된다
const favoritesStore = makeJsonStore(path.join(DATA_DIR, 'favorites.json'), []);
const historyStore = makeJsonStore(path.join(DATA_DIR, 'history.json'), []);
const HISTORY_LIMIT = 150;
// 진행률이 영상 길이의 이 비율 이상이면 "다 봤다"고 간주하고 이어보기 지점을 초기화한다
const FINISHED_RATIO = 0.95;

function findHistory(relPath) {
  return historyStore.get().find((h) => h.relPath === relPath);
}

// 영상 목록에 시청 진행률(progress)/완료 여부(finished)를 붙여준다
// - 홈 화면(랜덤), 폴더 탐색 결과에서 이어보기 표시/진행률 바를 그리는 데 사용
function attachProgress(videos) {
  const hist = historyStore.get();
  const map = new Map(hist.map((h) => [h.relPath, h]));
  return videos.map((v) => {
    const h = map.get(v.relPath);
    if (!h) return v;
    return { ...v, progress: h.progress || 0, finished: !!h.finished };
  });
}

app.disable('x-powered-by');
app.use(express.json());
app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 24 * 30, httpOnly: true, sameSite: 'lax' }
  })
);

// ---------- 인증 ----------

app.post('/api/login', (req, res) => {
  if (!AUTH_ENABLED) return res.json({ ok: true });
  const { password } = req.body || {};
  if (typeof password === 'string' && password === PASSWORD) {
    req.session.authed = true;
    return res.json({ ok: true });
  }
  return res.status(401).json({ ok: false, error: '비밀번호가 올바르지 않습니다.' });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/session', (req, res) => {
  res.json({
    authRequired: AUTH_ENABLED,
    authed: AUTH_ENABLED ? !!(req.session && req.session.authed) : true
  });
});

function requireAuth(req, res, next) {
  if (req.session && req.session.authed) return next();
  return res.status(401).json({ error: 'unauthorized' });
}

app.use('/api', (req, res, next) => {
  if (!AUTH_ENABLED) return next(); // 비밀번호를 설정하지 않았다면 인증 없이 전체 API 개방
  const openPaths = ['/login', '/session'];
  if (openPaths.includes(req.path)) return next();
  return requireAuth(req, res, next);
});

// ---------- 라이브러리 인덱스 (랜덤 추천용) ----------

let libraryIndex = loadIndex(DATA_DIR);
let scanning = false;

function rescan() {
  if (scanning) return Promise.resolve();
  scanning = true;
  return new Promise((resolve) => {
    setImmediate(() => {
      try {
        const videos = scanLibrary(MEDIA_ROOT);
        libraryIndex = { videos, scannedAt: Date.now() };
        saveIndex(DATA_DIR, libraryIndex);
      } catch (e) {
        console.error('스캔 오류:', e.message);
      } finally {
        scanning = false;
        resolve();
        warmupLibrary(); // 스캔이 끝나면 백그라운드에서 캐시를 미리 채우기 시작 (완료를 기다리지 않음)
      }
    });
  });
}

rescan();
setInterval(rescan, SCAN_INTERVAL_MIN * 60 * 1000);

app.post('/api/rescan', (req, res) => {
  rescan();
  res.json({ ok: true });
});

app.get('/api/status', (req, res) => {
  res.json({
    scanning,
    total: libraryIndex.videos.length,
    scannedAt: libraryIndex.scannedAt,
    cache: { done: warmupState.done, total: warmupState.total, running: warmupState.running }
  });
});

// ---------- 동시성 제한 유틸 (원래 순서를 유지하며 병렬 처리) ----------

function mapLimit(items, limit, fn) {
  return new Promise((resolve) => {
    const results = new Array(items.length);
    if (items.length === 0) return resolve(results);
    let idx = 0;
    let active = 0;
    let done = 0;
    function next() {
      while (active < limit && idx < items.length) {
        const current = idx++;
        active++;
        Promise.resolve(fn(items[current], current))
          .then((r) => {
            results[current] = r;
          })
          .catch(() => {
            results[current] = null;
          })
          .finally(() => {
            active--;
            done++;
            if (done === items.length) resolve(results);
            else next();
          });
      }
    }
    next();
  });
}

// ---------- 메타데이터 (재생시간 + 썸네일, 지연 생성 후 캐시) ----------

// 같은 파일에 대해 여러 요청(사용자 요청 + 백그라운드 워밍업)이 동시에 들어와도
// ffmpeg/ffprobe를 한 번만 실행하도록 진행 중인 작업을 공유한다.
const pendingMeta = new Map();

async function ensureMeta(video) {
  const key = video.relPath;
  const cached = getCache(key);
  if (cached && cached.mtime === video.mtime) {
    return { ...video, duration: cached.duration, thumb: cached.thumb };
  }

  if (pendingMeta.has(key)) {
    const meta = await pendingMeta.get(key);
    return { ...video, duration: meta.duration, thumb: meta.thumb };
  }

  const job = (async () => {
    const fullPath = path.join(MEDIA_ROOT, video.relPath);
    let duration = 0;
    try {
      duration = await getDuration(fullPath);
    } catch (e) {
      duration = 0;
    }

    const hash = crypto.createHash('md5').update(video.relPath).digest('hex');
    const thumbFile = hash + '.jpg';
    const thumbPath = path.join(THUMB_DIR, thumbFile);
    if (!fs.existsSync(thumbPath)) {
      try {
        await generateThumbnail(fullPath, thumbPath, duration);
      } catch (e) {
        // 썸네일 생성 실패해도 계속 진행 (프론트에서 기본 아이콘 표시)
      }
    }

    const meta = { duration, thumb: thumbFile };
    setCache(key, { mtime: video.mtime, ...meta });
    return meta;
  })();

  pendingMeta.set(key, job);
  try {
    const meta = await job;
    return { ...video, duration: meta.duration, thumb: meta.thumb };
  } finally {
    pendingMeta.delete(key);
  }
}

// ---------- 백그라운드 캐시 워밍업 ----------
// 사용자가 열어보지 않은 영상도 미리 재생시간/썸네일을 계산해 둔다.
// 시간이 지날수록(라이브러리가 클수록 오래 걸릴 수 있음) 홈 화면/폴더 진입이 항상 빨라진다.

let warmupState = { running: false, done: 0, total: 0 };

async function warmupLibrary() {
  if (warmupState.running) return;
  warmupState.running = true;
  try {
    const videos = libraryIndex.videos;
    const uncached = videos.filter((v) => {
      const c = getCache(v.relPath);
      return !(c && c.mtime === v.mtime);
    });
    warmupState.total = videos.length;
    warmupState.done = videos.length - uncached.length;

    await mapLimit(uncached, BACKGROUND_CONCURRENCY, async (v) => {
      try {
        await ensureMeta(v);
      } catch (e) {
        // 개별 실패는 건너뜀
      }
      warmupState.done++;
    });
  } finally {
    warmupState.running = false;
  }
}

// ---------- API: 홈 화면 랜덤 영상 ----------

// pool에서 무작위 순서로 훑으며, minDuration 조건을 만족하는 영상을 count개 모을 때까지
// META_CONCURRENCY만큼 병렬로 메타데이터(재생시간/썸네일)를 계산한다.
// maxScan으로 한 번에 훑는 후보 수를 제한해 응답 지연을 일정 범위로 묶는다.
async function collectRandom(pool, count, minDuration, maxScan) {
  const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, maxScan);
  const results = [];
  let i = 0;
  while (i < shuffled.length && results.length < count) {
    const batch = shuffled.slice(i, i + META_CONCURRENCY);
    i += META_CONCURRENCY;
    const metas = await mapLimit(batch, META_CONCURRENCY, (v) => ensureMeta(v).catch(() => null));
    for (const m of metas) {
      if (!m) continue;
      if (minDuration && m.duration < minDuration) continue;
      results.push(m);
      if (results.length >= count) break;
    }
  }
  return results;
}

app.post('/api/random', async (req, res) => {
  const body = req.body || {};
  const count = Math.min(parseInt(body.count, 10) || 30, 60);
  const minDuration = Math.max(parseInt(body.minDuration, 10) || 0, 0);
  const excludeSet = new Set(Array.isArray(body.exclude) ? body.exclude : []);

  const all = libraryIndex.videos;
  if (!all.length) return res.json({ videos: [], total: 0, scanning, exhausted: true });

  const pool = all.filter((v) => !excludeSet.has(v.relPath));
  if (!pool.length) {
    return res.json({ videos: [], total: all.length, scanning, exhausted: true });
  }

  // 필터가 있으면 더 넓게 훑어야 count개를 채울 확률이 높아진다.
  const maxScan = minDuration ? Math.min(pool.length, Math.max(count * 8, 120)) : Math.min(pool.length, count * 3);

  const results = await collectRandom(pool, count, minDuration, maxScan);
  res.json({
    videos: attachProgress(results),
    total: all.length,
    scanning,
    exhausted: results.length < count,
    cacheProgress: { done: warmupState.done, total: warmupState.total }
  });
});

// ---------- API: 즐겨찾기 폴더 (모든 기기에서 공유) ----------

app.get('/api/favorites', (req, res) => {
  res.json({ favorites: favoritesStore.get() });
});

app.post('/api/favorites/toggle', (req, res) => {
  const { path: folderPath, name } = req.body || {};
  if (typeof folderPath !== 'string') return res.status(400).json({ error: 'path가 필요합니다.' });

  const current = favoritesStore.get();
  const idx = current.findIndex((f) => f.path === folderPath);
  let favorited;
  let updated;
  if (idx >= 0) {
    updated = current.filter((f) => f.path !== folderPath);
    favorited = false;
  } else {
    const displayName = name || folderPath.split('/').filter(Boolean).pop() || folderPath;
    updated = [...current, { path: folderPath, name: displayName }];
    favorited = true;
  }
  favoritesStore.set(updated);
  res.json({ favorited, favorites: updated });
});

// ---------- API: 시청 기록 (모든 기기에서 공유) ----------

app.post('/api/history', (req, res) => {
  const { relPath } = req.body || {};
  if (typeof relPath !== 'string') return res.status(400).json({ error: 'relPath가 필요합니다.' });

  const video = libraryIndex.videos.find((v) => v.relPath === relPath);
  const name = video ? video.name : relPath.split('/').pop();
  const folder = video ? video.folder : '';

  // 재생을 시작할 때 기존에 저장돼 있던 진행률(이어보기 지점)은 유지하고,
  // "최근 시청 순서"만 맨 위로 갱신한다.
  const existing = findHistory(relPath);
  let hist = historyStore.get().filter((h) => h.relPath !== relPath);
  hist.unshift({
    relPath,
    name,
    folder,
    watchedAt: Date.now(),
    progress: existing ? existing.progress || 0 : 0,
    duration: existing ? existing.duration || 0 : 0,
    finished: existing ? !!existing.finished : false
  });
  if (hist.length > HISTORY_LIMIT) hist = hist.slice(0, HISTORY_LIMIT);
  historyStore.set(hist);
  res.json({ ok: true });
});

// 재생 중 진행 상황을 주기적으로(그리고 일시정지/종료/재생창 닫을 때) 저장 - 이어보기용
app.post('/api/progress', (req, res) => {
  const { relPath, progress, duration } = req.body || {};
  if (typeof relPath !== 'string' || typeof progress !== 'number' || !isFinite(progress)) {
    return res.status(400).json({ error: 'relPath, progress가 필요합니다.' });
  }

  const video = libraryIndex.videos.find((v) => v.relPath === relPath);
  const name = video ? video.name : relPath.split('/').pop();
  const folder = video ? video.folder : '';
  const existing = findHistory(relPath);
  const dur = (typeof duration === 'number' && duration > 0) ? duration : (existing && existing.duration) || 0;
  const finished = dur > 0 && progress >= dur * FINISHED_RATIO;

  let hist = historyStore.get().filter((h) => h.relPath !== relPath);
  hist.unshift({
    relPath,
    name,
    folder,
    watchedAt: Date.now(),
    // 다 본 영상은 이어보기 지점을 0으로 되돌려 "처음부터 다시" 상태로 둔다
    progress: finished ? 0 : Math.max(0, progress),
    duration: dur,
    finished
  });
  if (hist.length > HISTORY_LIMIT) hist = hist.slice(0, HISTORY_LIMIT);
  historyStore.set(hist);
  res.json({ ok: true, finished });
});

app.get('/api/history', async (req, res) => {
  const hist = historyStore.get();
  const entries = hist
    .map((h) => ({ h, video: libraryIndex.videos.find((v) => v.relPath === h.relPath) }))
    .filter((e) => e.video); // 삭제되었거나 이동된 파일은 제외

  const metas = await mapLimit(entries, META_CONCURRENCY, async (e) => {
    try {
      const meta = await ensureMeta(e.video);
      return {
        ...meta,
        watchedAt: e.h.watchedAt,
        progress: e.h.progress || 0,
        finished: !!e.h.finished
      };
    } catch (err) {
      return null;
    }
  });

  res.json({ videos: metas.filter(Boolean) });
});

app.delete('/api/history', (req, res) => {
  historyStore.set([]);
  res.json({ ok: true });
});

// ---------- API: 폴더 탐색 (사이드바 + 메인 화면) ----------

app.get('/api/subfolders', (req, res) => {
  try {
    const rel = req.query.path || '';
    const folders = getSubfolders(MEDIA_ROOT, rel);
    res.json({ folders });
  } catch (e) {
    res.status(400).json({ error: '폴더를 읽을 수 없습니다.' });
  }
});

app.get('/api/browse', async (req, res) => {
  try {
    const rel = req.query.path || '';
    const { folders, videos } = getFolderContents(MEDIA_ROOT, rel);
    const metas = await mapLimit(videos, META_CONCURRENCY, (v) => ensureMeta(v).catch(() => null));
    const videosWithMeta = attachProgress(metas.filter(Boolean));
    res.json({ path: rel, folders, videos: videosWithMeta });
  } catch (e) {
    res.status(400).json({ error: '폴더를 열 수 없습니다.' });
  }
});

// ---------- API: 검색 (파일명 + 폴더 경로 기준, 라이브러리 전체 대상) ----------

const SEARCH_LIMIT = 200;

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q) return res.json({ videos: [], total: 0, truncated: false });

  const matches = libraryIndex.videos.filter((v) => {
    const name = v.name.toLowerCase();
    const folder = (v.folder || '').toLowerCase();
    return name.includes(q) || folder.includes(q);
  });

  const limited = matches.slice(0, SEARCH_LIMIT);
  const metas = await mapLimit(limited, META_CONCURRENCY, (v) => ensureMeta(v).catch(() => null));
  const videos = attachProgress(metas.filter(Boolean));

  res.json({ videos, total: matches.length, truncated: matches.length > limited.length });
});

// ---------- API: 최근 추가된 영상 (파일 수정시간 기준) ----------

app.get('/api/recent', async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 40, 100);
  const sorted = [...libraryIndex.videos].sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
  const limited = sorted.slice(0, limit);
  const metas = await mapLimit(limited, META_CONCURRENCY, (v) => ensureMeta(v).catch(() => null));
  const videos = attachProgress(metas.filter(Boolean));
  res.json({ videos, total: libraryIndex.videos.length });
});

// ---------- API: 썸네일 이미지 ----------

app.get('/api/thumb/:file', (req, res) => {
  const file = req.params.file;
  if (!/^[a-f0-9]{32}\.jpg$/.test(file)) return res.status(400).end();
  const p = path.join(THUMB_DIR, file);
  if (!fs.existsSync(p)) return res.status(404).end();
  res.sendFile(p);
});

// ---------- API: 영상 스트리밍 (Range 지원) ----------

function getMime(p) {
  const ext = path.extname(p).toLowerCase();
  const map = {
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.mkv': 'video/x-matroska',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo',
    '.ts': 'video/mp2t',
    '.wmv': 'video/x-ms-wmv',
    '.flv': 'video/x-flv'
  };
  return map[ext] || 'application/octet-stream';
}

app.get('/api/stream', (req, res) => {
  const rel = req.query.path;
  if (!rel) return res.status(400).end();

  let fullPath;
  try {
    fullPath = safeResolve(MEDIA_ROOT, rel);
  } catch (e) {
    return res.status(403).end();
  }

  fs.stat(fullPath, (err, stat) => {
    if (err || !stat.isFile()) return res.status(404).end();

    const fileSize = stat.size;
    const mime = getMime(fullPath);
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      const chunkSize = end - start + 1;

      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': mime
      });
      fs.createReadStream(fullPath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': mime,
        'Accept-Ranges': 'bytes'
      });
      fs.createReadStream(fullPath).pipe(res);
    }
  });
});

// ---------- 프론트엔드 정적 파일 ----------

app.use(express.static(path.join(__dirname, 'public')));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`YAMP 서버 실행 중 - 포트 ${PORT}`);
  console.log(`미디어 경로: ${MEDIA_ROOT}`);
  console.log(AUTH_ENABLED ? '비밀번호 보호: 켜짐' : '비밀번호 보호: 꺼짐 (PASSWORD 미설정)');
});
