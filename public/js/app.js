(function () {
  'use strict';

  const el = (sel) => document.querySelector(sel);

  const loginScreen = el('#login-screen');
  const loginForm = el('#login-form');
  const passwordInput = el('#password-input');
  const loginError = el('#login-error');
  const appRoot = el('#app');

  const menuBtn = el('#menu-btn');
  const sidebar = el('#sidebar');
  const sidebarBackdrop = el('#sidebar-backdrop');
  const folderTreeEl = el('#folder-tree');
  const brandHome = el('#brand-home');
  const breadcrumbEl = el('#breadcrumb');
  const rescanBtn = el('#rescan-btn');
  const logoutBtn = el('#logout-btn');

  const statusBar = el('#status-bar');
  const sectionTitle = el('#section-title');
  const grid = el('#grid');
  const emptyState = el('#empty-state');
  const homeControls = el('#home-controls');
  const filterLongBtn = el('#filter-long');
  const folderControls = el('#folder-controls');
  const sortChips = document.querySelectorAll('.sort-chip');
  const moreControls = el('#more-controls');
  const moreBtn = el('#more-btn');
  const favoritesSection = el('#favorites-section');
  const favoritesList = el('#favorites-list');
  const historyBtn = el('#history-btn');
  const recentNav = el('#recent-nav');

  const searchBtn = el('#search-btn');
  const searchBarEl = el('#search-bar');
  const searchInput = el('#search-input');
  const searchClearBtn = el('#search-clear');

  let shownPaths = new Set(); // 이번 세션에 홈 화면에 표시된 영상 (중복 방지)
  let longOnly = false; // '10분 이상' 필터 상태
  let favoritesCache = []; // 서버에서 받아온 즐겨찾기 (모든 기기 공유)

  let currentSort = 'name'; // 폴더/검색/최근 목록 정렬 기준: name | date | duration
  let currentFolders = []; // 현재 화면의 하위 폴더 (정렬 대상 아님, 항상 이름순)
  let currentVideos = []; // 현재 화면의 영상 (정렬 컨트롤로 재정렬해서 다시 그림)

  let searchQuery = ''; // 현재 검색어 (비어있으면 검색 대기 상태)
  let preSearchPath; // 검색을 열기 전 보고 있던 화면 (닫을 때 복원용)
  let searchDebounceTimer = null;

  // 이어보기: 현재 재생 중인 영상의 진행 상황을 주기적으로 서버에 저장하기 위한 상태
  let currentPlayingRelPath = null;
  let currentPlayingDuration = 0;
  let lastReportedProgress = -1;
  const PROGRESS_REPORT_INTERVAL = 5; // 초 단위 - 이 이상 재생 위치가 바뀌면 서버에 저장

  const playerModal = el('#player-modal');
  const playerVideo = el('#player-video');
  const playerTitle = el('#player-title');
  const playerMeta = el('#player-meta');
  const playerClose = el('#player-close');

  let currentPath = null; // null = 홈(랜덤), '' = 루트 폴더, 'a/b' = 하위 폴더

  // ---------- 유틸 ----------

  function formatDuration(sec) {
    sec = Math.round(sec || 0);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function formatSize(bytes) {
    if (!bytes) return '';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    let v = bytes;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i++;
    }
    return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)}${units[i]}`;
  }

  function svgFolder() {
    return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  }

  function svgChevron() {
    return `<svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  function svgFilm() {
    return `<svg width="26" height="26" viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" stroke-width="1.6"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" stroke="currentColor" stroke-width="1.4"/></svg>`;
  }

  function svgStar(filled) {
    const fill = filled ? 'currentColor' : 'none';
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="${fill}"><path d="M12 2.5l2.9 6.3 6.9.6-5.2 4.6 1.6 6.8L12 17.6l-6.2 3.6 1.6-6.8L2.2 9.4l6.9-.6L12 2.5z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
  }

  function svgPlay() {
    return `<svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`;
  }

  // ---------- 즐겨찾기 (서버에 저장 - 모든 기기에서 공유) ----------

  async function loadFavorites() {
    try {
      const res = await fetch('/api/favorites');
      const data = await res.json();
      favoritesCache = data.favorites || [];
    } catch (e) {
      favoritesCache = [];
    }
    renderFavorites();
  }

  function isFavorite(path) {
    return favoritesCache.some((f) => f.path === path);
  }

  async function toggleFavorite(path, name) {
    try {
      const res = await fetch('/api/favorites/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path, name })
      });
      const data = await res.json();
      favoritesCache = data.favorites || [];
      renderFavorites();
      syncStarButtons(path);
    } catch (e) {
      // 무시 - 사용자는 다시 시도할 수 있음
    }
  }

  function syncStarButtons(path) {
    const fav = isFavorite(path);
    document.querySelectorAll(`.star-btn[data-path="${cssEscape(path)}"]`).forEach((btn) => {
      btn.classList.toggle('favorited', fav);
      btn.innerHTML = svgStar(fav);
    });
  }

  function cssEscape(s) {
    return s.replace(/["\\]/g, '\\$&');
  }

  function renderFavorites() {
    favoritesSection.classList.toggle('hidden', favoritesCache.length === 0);
    favoritesList.innerHTML = '';
    for (const f of favoritesCache) {
      const row = document.createElement('div');
      row.className = 'favorites-list-row';
      row.dataset.path = f.path;
      row.innerHTML = `
        <span class="folder-icon">${svgFolder()}</span>
        <span class="folder-name">${escapeHtml(f.name)}</span>
        <span class="star-btn favorited" data-path="${escapeHtml(f.path)}">${svgStar(true)}</span>
      `;
      row.addEventListener('click', () => {
        browse(f.path);
        if (window.innerWidth <= 720) closeSidebar();
      });
      row.querySelector('.star-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFavorite(f.path, f.name);
      });
      favoritesList.appendChild(row);
    }
  }

  // ---------- 인증 ----------

  async function checkSession() {
    const res = await fetch('/api/session');
    const data = await res.json();
    if (!data.authRequired) {
      logoutBtn.classList.add('hidden'); // 비밀번호 보호가 꺼져있으면 로그아웃 버튼도 의미가 없음
    }
    if (data.authed) {
      showApp();
    } else {
      loginScreen.classList.remove('hidden');
      appRoot.classList.add('hidden');
    }
  }

  async function showApp() {
    loginScreen.classList.add('hidden');
    appRoot.classList.remove('hidden');
    await loadFavorites();
    loadFolderTree('', folderTreeEl, 0);
    goHome();
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.textContent = '';
    const password = passwordInput.value;
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      const data = await res.json();
      if (data.ok) {
        passwordInput.value = '';
        showApp();
      } else {
        loginError.textContent = data.error || '비밀번호가 올바르지 않습니다.';
      }
    } catch (err) {
      loginError.textContent = '서버에 연결할 수 없습니다.';
    }
  });

  logoutBtn.addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' });
    location.reload();
  });

  rescanBtn.addEventListener('click', async () => {
    rescanBtn.classList.add('spinning');
    await fetch('/api/rescan', { method: 'POST' });
    setTimeout(() => {
      if (currentPath === null) goHome();
      else if (currentPath === '__history__') loadHistory();
      else if (currentPath === '__recent__') loadRecent();
      else if (currentPath === '__search__') {
        if (searchQuery) runSearch(searchQuery);
        else showSearchPrompt();
      } else browse(currentPath);
    }, 1200);
    setTimeout(() => rescanBtn.classList.remove('spinning'), 1200);
  });

  // ---------- 사이드바 ----------

  function openSidebar() {
    sidebar.classList.add('open');
    sidebarBackdrop.classList.add('show');
  }
  function closeSidebar() {
    sidebar.classList.remove('open');
    sidebarBackdrop.classList.remove('show');
  }
  menuBtn.addEventListener('click', () => {
    sidebar.classList.contains('open') ? closeSidebar() : openSidebar();
  });
  sidebarBackdrop.addEventListener('click', closeSidebar);

  async function loadFolderTree(path, container, depth) {
    try {
      const res = await fetch('/api/subfolders?path=' + encodeURIComponent(path));
      const data = await res.json();
      container.innerHTML = '';
      for (const folder of data.folders) {
        container.appendChild(buildFolderNode(folder, depth));
      }
    } catch (e) {
      // 무시
    }
  }

  function buildFolderNode(folder, depth) {
    const node = document.createElement('div');
    node.className = 'folder-node';

    const fav = isFavorite(folder.path);
    const row = document.createElement('div');
    row.className = 'folder-row';
    row.dataset.path = folder.path;
    row.innerHTML = `
      <span class="folder-toggle">${svgChevron()}</span>
      <span class="folder-icon">${svgFolder()}</span>
      <span class="folder-name">${escapeHtml(folder.name)}</span>
      <span class="star-btn${fav ? ' favorited' : ''}" data-path="${escapeHtml(folder.path)}">${svgStar(fav)}</span>
    `;
    row.querySelector('.star-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFavorite(folder.path, folder.name);
    });

    const childrenEl = document.createElement('div');
    childrenEl.className = 'folder-children hidden';

    let expanded = false;
    let loaded = false;
    const toggle = row.querySelector('.folder-toggle');

    async function expand() {
      if (!loaded) {
        await loadFolderTree(folder.path, childrenEl, depth + 1);
        loaded = true;
      }
      childrenEl.classList.remove('hidden');
      toggle.classList.add('expanded');
      expanded = true;
    }
    function collapse() {
      childrenEl.classList.add('hidden');
      toggle.classList.remove('expanded');
      expanded = false;
    }

    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      expanded ? collapse() : expand();
    });

    row.addEventListener('click', () => {
      browse(folder.path);
      if (window.innerWidth <= 720) closeSidebar();
      clearActiveNav();
      row.classList.add('active');
      if (!expanded) expand();
    });

    node.appendChild(row);
    node.appendChild(childrenEl);
    return node;
  }

  function clearActiveNav() {
    document.querySelectorAll('.folder-row.active').forEach((r) => r.classList.remove('active'));
    historyBtn.classList.remove('active');
    recentNav.classList.remove('active');
  }

  // ---------- 검색 ----------

  function hideSearchUI() {
    if (searchBarEl.classList.contains('hidden')) return;
    searchBarEl.classList.add('hidden');
    breadcrumbEl.classList.remove('hidden');
    searchBtn.classList.remove('active');
    searchInput.value = '';
    searchQuery = '';
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
  }

  function showSearchPrompt() {
    currentPath = '__search__';
    searchQuery = '';
    clearActiveNav();
    homeControls.classList.add('hidden');
    moreControls.classList.add('hidden');
    statusBar.classList.add('hidden');
    folderControls.classList.add('hidden');
    breadcrumbEl.innerHTML = '';
    sectionTitle.textContent = '검색';
    currentFolders = [];
    currentVideos = [];
    grid.innerHTML = '';
    emptyState.classList.remove('hidden');
    emptyState.querySelector('p').textContent = '검색어를 입력하세요.';
  }

  async function runSearch(q) {
    currentPath = '__search__';
    searchQuery = q;
    clearActiveNav();
    homeControls.classList.add('hidden');
    moreControls.classList.add('hidden');
    statusBar.classList.remove('hidden');
    statusBar.textContent = `"${q}" 검색 중...`;
    emptyState.classList.add('hidden');
    breadcrumbEl.innerHTML = '';
    sectionTitle.textContent = `검색: "${q}"`;

    try {
      const res = await fetch('/api/search?q=' + encodeURIComponent(q));
      const data = await res.json();
      currentFolders = [];
      currentVideos = data.videos;
      folderControls.classList.toggle('hidden', currentVideos.length < 2);
      statusBar.textContent = data.total
        ? `"${q}" 검색 결과 ${data.total}개${data.truncated ? ` (상위 ${data.videos.length}개 표시)` : ''}`
        : `"${q}"에 대한 검색 결과가 없습니다.`;
      renderBrowseGrid();
    } catch (e) {
      statusBar.textContent = '검색에 실패했습니다.';
    }
  }

  function openSearchBar() {
    preSearchPath = currentPath;
    breadcrumbEl.classList.add('hidden');
    searchBarEl.classList.remove('hidden');
    searchBtn.classList.add('active');
    showSearchPrompt();
    searchInput.focus();
  }

  function closeSearchBar() {
    const restore = preSearchPath;
    hideSearchUI();
    if (restore === undefined || restore === null) goHome();
    else if (restore === '__history__') loadHistory();
    else if (restore === '__recent__') loadRecent();
    else browse(restore);
  }

  searchBtn.addEventListener('click', () => {
    if (searchBarEl.classList.contains('hidden')) openSearchBar();
    else closeSearchBar();
  });
  searchClearBtn.addEventListener('click', closeSearchBar);

  searchInput.addEventListener('input', () => {
    const q = searchInput.value.trim();
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      if (!q) showSearchPrompt();
      else runSearch(q);
    }, 300);
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
      const q = searchInput.value.trim();
      if (q) runSearch(q);
      else showSearchPrompt();
    }
  });

  brandHome.addEventListener('click', goHome);

  // ---------- 홈 (랜덤 영상) ----------

  function goHome() {
    hideSearchUI();
    currentPath = null;
    shownPaths.clear();
    sectionTitle.textContent = '둘러보기';
    breadcrumbEl.innerHTML = '';
    clearActiveNav();
    homeControls.classList.remove('hidden');
    folderControls.classList.add('hidden');
    filterLongBtn.dataset.active = String(longOnly);
    fetchHomeVideos({ replace: true });
  }

  async function fetchHomeVideos({ replace }) {
    statusBar.classList.remove('hidden');
    statusBar.textContent = '불러오는 중...';
    if (replace) grid.innerHTML = '';

    try {
      const res = await fetch('/api/random', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          count: 30,
          minDuration: longOnly ? 600 : 0,
          exclude: Array.from(shownPaths)
        })
      });
      const data = await res.json();

      // 필터/제외 조건 때문에 결과가 없으면, 시청 기록을 초기화하고 한 번 더 시도한다
      if (!data.videos.length && shownPaths.size > 0) {
        shownPaths.clear();
        return fetchHomeVideos({ replace: true });
      }

      statusBar.textContent = data.scanning
        ? `라이브러리 스캔 중... (현재 ${data.total}개 인식됨)`
        : longOnly
        ? `10분 이상 영상 중 무작위로 표시 (전체 ${data.total}개)`
        : `전체 ${data.total}개 중 무작위로 표시`;

      if (data.cacheProgress && data.cacheProgress.total && data.cacheProgress.done < data.cacheProgress.total) {
        statusBar.textContent += ` · 백그라운드 캐싱 중 ${data.cacheProgress.done}/${data.cacheProgress.total} (완료될수록 더 빨라져요)`;
      }

      if (!data.videos.length) {
        emptyState.classList.remove('hidden');
        emptyState.querySelector('p').textContent = data.total
          ? (longOnly ? '10분 이상인 영상을 찾지 못했습니다.' : '영상을 불러오지 못했습니다. 다시 시도해 주세요.')
          : '아직 인식된 영상이 없습니다. NAS 폴더 연결과 스캔 상태를 확인해 주세요.';
        return;
      }

      emptyState.classList.add('hidden');
      if (replace) grid.innerHTML = '';
      for (const v of data.videos) {
        grid.appendChild(buildVideoCard(v));
        shownPaths.add(v.relPath);
      }
      moreControls.classList.remove('hidden');
    } catch (e) {
      statusBar.textContent = '불러오기에 실패했습니다.';
    }
  }

  filterLongBtn.addEventListener('click', () => {
    longOnly = !longOnly;
    filterLongBtn.dataset.active = String(longOnly);
    shownPaths.clear();
    fetchHomeVideos({ replace: true });
  });

  moreBtn.addEventListener('click', () => {
    moreBtn.classList.add('loading');
    fetchHomeVideos({ replace: true }).finally(() => moreBtn.classList.remove('loading'));
  });

  // ---------- 폴더 탐색 ----------

  async function browse(path) {
    hideSearchUI();
    currentPath = path;
    grid.innerHTML = '';
    statusBar.classList.add('hidden');
    emptyState.classList.add('hidden');
    homeControls.classList.add('hidden');
    folderControls.classList.add('hidden');
    moreControls.classList.add('hidden');
    historyBtn.classList.remove('active');
    recentNav.classList.remove('active');

    try {
      const res = await fetch('/api/browse?path=' + encodeURIComponent(path));
      const data = await res.json();

      renderBreadcrumb(path);
      sectionTitle.textContent = path ? path.split('/').pop() : '전체 폴더';

      currentFolders = data.folders;
      currentVideos = data.videos;
      folderControls.classList.toggle('hidden', currentVideos.length < 2);
      renderBrowseGrid();
    } catch (e) {
      emptyState.classList.remove('hidden');
      emptyState.querySelector('p').textContent = '폴더를 불러오지 못했습니다.';
    }
  }

  // 정렬 기준에 따라 currentVideos를 다시 그린다 (재요청 없이 클라이언트에서만 처리)
  // 폴더 보기 / 검색 결과 / 최근 추가된 항목이 모두 이 함수를 공유한다
  function renderBrowseGrid() {
    grid.innerHTML = '';
    for (const f of currentFolders) grid.appendChild(buildFolderCard(f));
    for (const v of sortVideos(currentVideos, currentSort)) grid.appendChild(buildVideoCard(v));

    if (!currentFolders.length && !currentVideos.length) {
      emptyState.classList.remove('hidden');
      emptyState.querySelector('p').textContent = emptyMessageFor(currentPath);
    } else {
      emptyState.classList.add('hidden');
    }
  }

  function emptyMessageFor(path) {
    if (path === '__search__') {
      return searchQuery ? `"${searchQuery}"에 대한 검색 결과가 없습니다.` : '검색어를 입력하세요.';
    }
    if (path === '__recent__') return '최근 추가된 영상이 없습니다.';
    return '이 폴더는 비어 있습니다.';
  }

  function sortVideos(videos, sortKey) {
    const arr = videos.slice();
    if (sortKey === 'date') {
      arr.sort((a, b) => (b.mtime || 0) - (a.mtime || 0)); // 최신 수정 파일이 먼저
    } else if (sortKey === 'duration') {
      arr.sort((a, b) => (b.duration || 0) - (a.duration || 0)); // 긴 영상이 먼저
    } else {
      arr.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    }
    return arr;
  }

  sortChips.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.sort === currentSort) return;
      currentSort = btn.dataset.sort;
      sortChips.forEach((b) => (b.dataset.active = String(b.dataset.sort === currentSort)));
      renderBrowseGrid();
    });
  });

  function renderBreadcrumb(path) {
    breadcrumbEl.innerHTML = '';
    const rootCrumb = document.createElement('span');
    rootCrumb.className = 'crumb' + (path === '' ? ' current' : '');
    rootCrumb.textContent = '전체';
    rootCrumb.addEventListener('click', () => browse(''));
    breadcrumbEl.appendChild(rootCrumb);

    if (!path) return;
    const parts = path.split('/');
    let acc = '';
    parts.forEach((part, i) => {
      acc = acc ? acc + '/' + part : part;
      const sep = document.createElement('span');
      sep.className = 'sep';
      sep.textContent = '/';
      breadcrumbEl.appendChild(sep);

      const c = document.createElement('span');
      c.className = 'crumb' + (i === parts.length - 1 ? ' current' : '');
      c.textContent = part;
      const target = acc;
      c.addEventListener('click', () => browse(target));
      breadcrumbEl.appendChild(c);
    });
  }

  function buildFolderCard(folder) {
    const card = document.createElement('div');
    card.className = 'folder-card';
    card.innerHTML = `${svgFolder()}<span>${escapeHtml(folder.name)}</span>`;
    card.addEventListener('click', () => browse(folder.path));
    return card;
  }

  function buildVideoCard(video) {
    const card = document.createElement('div');
    card.className = 'video-card';

    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'thumb-wrap';
    if (video.thumb) {
      thumbWrap.innerHTML = `<img loading="lazy" src="/api/thumb/${video.thumb}" alt="">`;
    } else {
      thumbWrap.classList.add('no-thumb');
      thumbWrap.innerHTML = svgFilm();
    }
    const badge = document.createElement('span');
    badge.className = 'duration-badge';
    badge.textContent = formatDuration(video.duration);
    thumbWrap.appendChild(badge);

    // 이어보기: 일정 시간 이상 보다 만 영상이면 뱃지 + 진행률 바를 표시
    const progress = video.progress || 0;
    const duration = video.duration || 0;
    const hasResume = progress > 5 && !video.finished && duration > 0;

    if (hasResume) {
      const resumeBadge = document.createElement('span');
      resumeBadge.className = 'resume-badge';
      resumeBadge.innerHTML = `${svgPlay()}이어보기`;
      thumbWrap.appendChild(resumeBadge);
    }

    if (progress > 0 && duration > 0) {
      const track = document.createElement('div');
      track.className = 'progress-track';
      const fill = document.createElement('div');
      fill.className = 'progress-fill';
      const pct = video.finished ? 100 : Math.min(100, (progress / duration) * 100);
      fill.style.width = pct + '%';
      track.appendChild(fill);
      thumbWrap.appendChild(track);
    }

    const title = document.createElement('div');
    title.className = 'video-title';
    title.textContent = video.name;

    const sub = document.createElement('div');
    sub.className = 'video-sub';
    sub.textContent = [video.folder || '전체', formatSize(video.size)].filter(Boolean).join(' · ');

    card.appendChild(thumbWrap);
    card.appendChild(title);
    card.appendChild(sub);

    if (video.watchedAt) {
      const watched = document.createElement('div');
      watched.className = 'video-sub';
      watched.textContent = formatRelativeTime(video.watchedAt);
      card.appendChild(watched);
    }

    card.addEventListener('click', () => openPlayer(video));
    return card;
  }

  // ---------- 시청 기록 ----------

  function formatRelativeTime(ts) {
    const diffMin = Math.floor((Date.now() - ts) / 60000);
    if (diffMin < 1) return '방금 시청';
    if (diffMin < 60) return `${diffMin}분 전 시청`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}시간 전 시청`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 30) return `${diffDay}일 전 시청`;
    return `${Math.floor(diffDay / 30)}개월 전 시청`;
  }

  async function loadHistory() {
    hideSearchUI();
    currentPath = '__history__';
    clearActiveNav();
    historyBtn.classList.add('active');
    homeControls.classList.add('hidden');
    folderControls.classList.add('hidden');
    moreControls.classList.add('hidden');
    statusBar.classList.add('hidden');
    emptyState.classList.add('hidden');
    grid.innerHTML = '';

    breadcrumbEl.innerHTML = '';
    const crumb = document.createElement('span');
    crumb.className = 'crumb current';
    crumb.textContent = '시청 기록';
    breadcrumbEl.appendChild(crumb);
    sectionTitle.textContent = '시청 기록';

    try {
      const res = await fetch('/api/history');
      const data = await res.json();
      if (!data.videos.length) {
        emptyState.classList.remove('hidden');
        emptyState.querySelector('p').textContent = '아직 시청한 영상이 없습니다.';
        return;
      }
      for (const v of data.videos) grid.appendChild(buildVideoCard(v));
    } catch (e) {
      emptyState.classList.remove('hidden');
      emptyState.querySelector('p').textContent = '시청 기록을 불러오지 못했습니다.';
    }
  }

  historyBtn.addEventListener('click', () => {
    loadHistory();
    if (window.innerWidth <= 720) closeSidebar();
  });

  // ---------- 최근 추가된 항목 (파일 수정시간 기준) ----------

  async function loadRecent() {
    hideSearchUI();
    currentPath = '__recent__';
    clearActiveNav();
    recentNav.classList.add('active');
    homeControls.classList.add('hidden');
    folderControls.classList.add('hidden');
    moreControls.classList.add('hidden');
    statusBar.classList.add('hidden');
    emptyState.classList.add('hidden');
    grid.innerHTML = '';
    currentFolders = [];
    currentVideos = [];

    breadcrumbEl.innerHTML = '';
    const crumb = document.createElement('span');
    crumb.className = 'crumb current';
    crumb.textContent = '최근 추가된 항목';
    breadcrumbEl.appendChild(crumb);
    sectionTitle.textContent = '최근 추가된 항목';

    try {
      const res = await fetch('/api/recent?limit=60');
      const data = await res.json();
      currentVideos = data.videos;
      folderControls.classList.toggle('hidden', currentVideos.length < 2);
      renderBrowseGrid();
    } catch (e) {
      emptyState.classList.remove('hidden');
      emptyState.querySelector('p').textContent = '최근 추가된 영상을 불러오지 못했습니다.';
    }
  }

  recentNav.addEventListener('click', () => {
    loadRecent();
    if (window.innerWidth <= 720) closeSidebar();
  });

  function recordHistory(relPath) {
    fetch('/api/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relPath })
    }).catch(() => {});
  }

  // ---------- 재생 모달 ----------

  function sendProgress(relPath, progress, duration) {
    if (!relPath || !isFinite(progress)) return;
    fetch('/api/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relPath, progress, duration: duration || 0 })
    }).catch(() => {});
  }

  // 재생창을 닫거나 탭을 벗어날 때도 마지막 진행 위치를 확실히 저장 (가능하면 sendBeacon 사용)
  function sendProgressReliable(relPath, progress, duration) {
    if (!relPath || !isFinite(progress)) return;
    const payload = JSON.stringify({ relPath, progress, duration: duration || 0 });
    if (navigator.sendBeacon) {
      try {
        navigator.sendBeacon('/api/progress', new Blob([payload], { type: 'application/json' }));
        return;
      } catch (e) {
        // sendBeacon 실패 시 아래 fetch로 폴백
      }
    }
    fetch('/api/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true
    }).catch(() => {});
  }

  function openPlayer(video) {
    currentPlayingRelPath = video.relPath;
    currentPlayingDuration = video.duration || 0;
    lastReportedProgress = -1;

    playerVideo.src = '/api/stream?path=' + encodeURIComponent(video.relPath);
    playerTitle.textContent = video.name;
    playerMeta.textContent = [video.folder || '전체', formatDuration(video.duration), formatSize(video.size)]
      .filter(Boolean)
      .join('  ·  ');
    playerModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    recordHistory(video.relPath);

    // 이어보기: 저장된 진행 지점이 있으면 영상이 로드된 뒤 그 위치로 이동
    const resumeAt = (!video.finished && video.progress && video.progress > 5) ? video.progress : 0;
    if (resumeAt > 0) {
      const onLoaded = () => {
        try {
          playerVideo.currentTime = resumeAt;
        } catch (e) {
          // 무시 - 탐색이 불가능한 스트림일 수 있음
        }
        playerVideo.removeEventListener('loadedmetadata', onLoaded);
      };
      playerVideo.addEventListener('loadedmetadata', onLoaded);
    }
  }

  // 재생 위치가 일정 간격 이상 바뀔 때마다(너무 자주 서버에 요청하지 않도록 스로틀) 진행률 저장
  playerVideo.addEventListener('timeupdate', () => {
    if (!currentPlayingRelPath) return;
    const t = playerVideo.currentTime;
    if (lastReportedProgress < 0 || Math.abs(t - lastReportedProgress) >= PROGRESS_REPORT_INTERVAL) {
      lastReportedProgress = t;
      sendProgress(currentPlayingRelPath, t, playerVideo.duration || currentPlayingDuration);
    }
  });

  playerVideo.addEventListener('pause', () => {
    if (!currentPlayingRelPath) return;
    sendProgress(currentPlayingRelPath, playerVideo.currentTime, playerVideo.duration || currentPlayingDuration);
  });

  playerVideo.addEventListener('ended', () => {
    if (!currentPlayingRelPath) return;
    const dur = playerVideo.duration || currentPlayingDuration;
    sendProgress(currentPlayingRelPath, dur, dur);
  });

  window.addEventListener('beforeunload', () => {
    if (currentPlayingRelPath) {
      sendProgressReliable(currentPlayingRelPath, playerVideo.currentTime, playerVideo.duration || currentPlayingDuration);
    }
  });

  function closePlayer() {
    if (currentPlayingRelPath && playerVideo.currentTime > 0) {
      sendProgressReliable(currentPlayingRelPath, playerVideo.currentTime, playerVideo.duration || currentPlayingDuration);
    }
    currentPlayingRelPath = null;
    playerVideo.pause();
    playerVideo.removeAttribute('src');
    playerVideo.load();
    playerModal.classList.add('hidden');
    document.body.style.overflow = '';
  }

  playerClose.addEventListener('click', closePlayer);
  el('.player-backdrop').addEventListener('click', closePlayer);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!playerModal.classList.contains('hidden')) {
      closePlayer();
      return;
    }
    if (!searchBarEl.classList.contains('hidden')) closeSearchBar();
  });

  function escapeHtml(s) {
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

  checkSession();
})();
