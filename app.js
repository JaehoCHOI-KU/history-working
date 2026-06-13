// Retrieve heritage data from global window object (supporting direct file:// execution)
const HERITAGE_DATA = window.HERITAGE_DATA;

// --- CONFIGURATION & CONSTANTS ---
const DEFAULT_SIMULATED_LOCATION = { lat: 37.5658, lng: 126.9752 }; // Deoksugung (덕수궁)
const VISITATION_DISTANCE_LIMIT_KM = 0.5; // 500m limit for verification

// Mock competitors for the ranking board
const MOCK_COMPETITORS = [
  { name: '세종대왕', points: 420 },
  { name: '이순신', points: 350 },
  { name: '유관순', points: 280 },
  { name: '신사임당', points: 190 },
  { name: '장영실', points: 120 },
  { name: '김구', points: 80 }
];

// --- APP STATE ---
let state = {
  currentUser: null,
  activeScreen: 'home',
  currentLocation: { ...DEFAULT_SIMULATED_LOCATION },
  isSimulationMode: true,
  searchRadiusMeters: 1500,
  searchQuery: '',
  exploreFilter: 'all',
  selectedHeritage: null,
  activeQuiz: null,
  quizCurrentQuestionIndex: 0,
  quizCorrectAnswersCount: 0,
  map: null,
  mapMarkers: [],
  detailMiniMap: null,
  detailMiniMapMarker: null
};

// --- DOM ELEMENTS ---
const screens = {
  auth: document.getElementById('screen-auth'),
  home: document.getElementById('screen-home'),
  explore: document.getElementById('screen-explore'),
  detail: document.getElementById('screen-detail'),
  quiz: document.getElementById('screen-quiz'),
  mypage: document.getElementById('screen-mypage'),
  mainLayout: document.getElementById('main-layout')
};

// --- ROUTING / SCREEN NAVIGATION ---
function showScreen(screenId, extraOptions = {}) {
  // Hide all screens
  Object.values(screens).forEach(screen => {
    if (screen !== screens.mainLayout) {
      screen.style.display = 'none';
    }
  });

  // Handle Auth vs Main layouts
  if (screenId === 'auth') {
    screens.auth.style.display = 'flex';
    screens.mainLayout.classList.add('layout-hidden');
    screens.mainLayout.classList.remove('layout-visible');
    state.activeScreen = 'auth';
    return;
  } else {
    screens.auth.style.display = 'none';
    screens.mainLayout.classList.remove('layout-hidden');
    screens.mainLayout.classList.add('layout-visible');
  }

  // Activate specific screen
  const targetScreen = screens[screenId];
  if (targetScreen) {
    targetScreen.style.display = 'block';
    state.activeScreen = screenId;
  }

  // Update bottom navigation bar active state
  document.querySelectorAll('.bottom-nav .nav-item').forEach(btn => {
    btn.classList.remove('active');
    const destScreen = btn.getAttribute('data-screen');
    const destTab = btn.getAttribute('data-tab');
    
    if (destTab === 'ranking' && extraOptions.tab === 'ranking') {
      if (destTab === extraOptions.tab) btn.classList.add('active');
    } else if (destScreen === screenId && !extraOptions.tab) {
      btn.classList.add('active');
    }
  });

  // UI trigger side effects
  if (screenId === 'home') {
    setTimeout(() => {
      if (state.map) {
        state.map.invalidateSize();
        // Pan to user location
        state.map.setView([state.currentLocation.lat, state.currentLocation.lng], 14);
      }
    }, 100);
    renderHeritageList();
  } else if (screenId === 'explore') {
    renderExploreGrid();
  } else if (screenId === 'detail' && state.selectedHeritage) {
    initDetailMiniMap();
    updateDetailView();
  } else if (screenId === 'mypage') {
    renderMypage(extraOptions.tab);
  }

  // Scroll to top
  if (targetScreen) {
    targetScreen.scrollTop = 0;
  }
}

// --- UTILITY FUNCTIONS ---

// Haversine formula to calculate distance in km between two GPS coordinates
function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth's radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c; // Distance in km
}

function formatDistance(km) {
  if (km < 1) {
    return `${Math.round(km * 1000)}m`;
  }
  return `${km.toFixed(1)}km`;
}

// Check if a specific heritage visit is already verified
function isVisited(heritageId) {
  if (!state.currentUser) return false;
  const visits = JSON.parse(localStorage.getItem(`hiswalk_visits_${state.currentUser.id}`)) || [];
  return visits.includes(heritageId);
}

// Check if a specific heritage quiz is already completed
function isQuizDone(heritageId) {
  if (!state.currentUser) return false;
  const quizzes = JSON.parse(localStorage.getItem(`hiswalk_quizzes_${state.currentUser.id}`)) || [];
  return quizzes.includes(heritageId);
}

// Update User Points and save to LocalStorage
function addUserPoints(points) {
  if (!state.currentUser) return;
  state.currentUser.points = (state.currentUser.points || 0) + points;
  
  // Save to user database
  const users = JSON.parse(localStorage.getItem('hiswalk_users')) || [];
  const updatedUsers = users.map(u => {
    if (u.id === state.currentUser.id) {
      u.points = state.currentUser.points;
    }
    return u;
  });
  localStorage.setItem('hiswalk_users', JSON.stringify(updatedUsers));
  localStorage.setItem('hiswalk_current_user', JSON.stringify(state.currentUser));
  
  // Update UI header display
  document.getElementById('user-points-display').innerText = `${state.currentUser.points}P`;
}

// Get Badge Name based on Points
function getBadgeName(points) {
  if (points < 100) return '초보 탐방가';
  if (points < 300) return '문화재 수호자';
  return '역사 마스터';
}

function getBadgeClass(points) {
  if (points < 100) return 'badge-novice';
  if (points < 300) return 'badge-explorer';
  return 'badge-master';
}


// --- MAP INITIALIZATION ---
function initMap() {
  if (state.map) return;

  // Center on current location (default simulated Seoul)
  state.map = L.map('map', {
    zoomControl: false
  }).setView([state.currentLocation.lat, state.currentLocation.lng], 14);

  // Add CartoDB Dark Matter tile layer for premium dark aesthetics
  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
    subdomains: 'abcd',
    maxZoom: 20
  }).addTo(state.map);

  // Add zoom control at bottom-right
  L.control.zoom({
    position: 'bottomright'
  }).addTo(state.map);

  updateMapMarkers();
}

function updateMapMarkers() {
  if (!state.map) return;

  // Clear existing markers
  state.mapMarkers.forEach(m => state.map.removeLayer(m));
  state.mapMarkers = [];

  // 1. User Position Marker
  const userIcon = L.divIcon({
    className: 'custom-div-icon user-loc',
    html: `<div class="marker-pin"><i class="fa-solid fa-person-walking"></i></div>`,
    iconSize: [38, 38],
    iconAnchor: [19, 38]
  });

  const userMarker = L.marker([state.currentLocation.lat, state.currentLocation.lng], {
    icon: userIcon,
    zIndexOffset: 1000
  })
  .addTo(state.map)
  .bindPopup(`<strong>나의 현재 위치</strong><br>${state.isSimulationMode ? '가상 서울(덕수궁)' : 'GPS 수신중'}`);
  
  state.mapMarkers.push(userMarker);

  // 2. Cultural Heritage Markers
  HERITAGE_DATA.forEach(item => {
    const isHeritageVisited = isVisited(item.id);
    const pinClass = isHeritageVisited ? 'custom-div-icon visited' : 'custom-div-icon';
    const iconMarkup = `<div class="marker-pin"><i class="fa-solid ${item.type === '궁궐' ? 'fa-gopuran' : item.type === '성문' ? 'fa-archway' : 'fa-chess-rook'}"></i></div>`;
    
    const heritageIcon = L.divIcon({
      className: pinClass,
      html: iconMarkup,
      iconSize: [38, 38],
      iconAnchor: [19, 38]
    });

    const distance = calculateDistance(
      state.currentLocation.lat,
      state.currentLocation.lng,
      item.lat,
      item.lng
    );

    // Only display marker if it falls within search radius (meters) OR matches search query
    const distanceMeters = distance * 1000;
    const matchesSearch = item.name.toLowerCase().includes(state.searchQuery.toLowerCase());
    const matchesRadius = distanceMeters <= state.searchRadiusMeters;

    if (matchesSearch && (matchesRadius || state.searchQuery !== '')) {
      const marker = L.marker([item.lat, item.lng], { icon: heritageIcon }).addTo(state.map);
      
      const popupContent = `
        <div style="color:#1f2937; font-family:'Noto Sans KR',sans-serif; padding:5px;">
          <h4 style="margin:0 0 4px 0; font-size:14px; font-weight:700;">${item.name}</h4>
          <span style="font-size:11px; color:#6b7280; display:block; margin-bottom:6px;">${item.type} | ${item.designated}</span>
          <span style="font-size:12px; font-weight:600; color:#d4af37;">거리: ${formatDistance(distance)}</span>
          <button class="btn btn-primary btn-sm btn-block" style="margin-top:8px; padding:6px 10px; font-size:11px; height:auto;" onclick="window.appNavigateToDetail('${item.id}')">상세 보기</button>
        </div>
      `;
      marker.bindPopup(popupContent);
      state.mapMarkers.push(marker);
    }
  });
}

// Initialize mini map in Detail Screen
function initDetailMiniMap() {
  if (!state.selectedHeritage) return;

  const targetLat = state.selectedHeritage.lat;
  const targetLng = state.selectedHeritage.lng;

  // Clear previous detail maps if existing
  if (state.detailMiniMap) {
    state.detailMiniMap.remove();
    state.detailMiniMap = null;
  }

  // Create new Leaflet instance inside #detail-mini-map container
  state.detailMiniMap = L.map('detail-mini-map', {
    zoomControl: false,
    attributionControl: false,
    scrollWheelZoom: false,
    dragging: false
  }).setView([targetLat, targetLng], 15);

  L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    maxZoom: 20
  }).addTo(state.detailMiniMap);

  const isHeritageVisited = isVisited(state.selectedHeritage.id);
  const pinClass = isHeritageVisited ? 'custom-div-icon visited' : 'custom-div-icon';
  const iconMarkup = `<div class="marker-pin"><i class="fa-solid ${state.selectedHeritage.type === '궁궐' ? 'fa-gopuran' : state.selectedHeritage.type === '성문' ? 'fa-archway' : 'fa-chess-rook'}"></i></div>`;

  const miniMarkerIcon = L.divIcon({
    className: pinClass,
    html: iconMarkup,
    iconSize: [38, 38],
    iconAnchor: [19, 38]
  });

  state.detailMiniMapMarker = L.marker([targetLat, targetLng], { icon: miniMarkerIcon }).addTo(state.detailMiniMap);
}


// --- SIDEBAR HERITAGE LIST RENDERING ---
function renderHeritageList() {
  const container = document.getElementById('heritage-list-container');
  if (!container) return;

  container.innerHTML = '';

  // 1. Calculate distances from current location
  const calculatedData = HERITAGE_DATA.map(item => {
    const dist = calculateDistance(
      state.currentLocation.lat,
      state.currentLocation.lng,
      item.lat,
      item.lng
    );
    return { ...item, distanceKm: dist };
  });

  // 2. Sort by distance ascending
  calculatedData.sort((a, b) => a.distanceKm - b.distanceKm);

  // 3. Filter list based on search and radius slider
  const filteredData = calculatedData.filter(item => {
    const matchesSearch = item.name.toLowerCase().includes(state.searchQuery.toLowerCase()) || 
                          item.address.toLowerCase().includes(state.searchQuery.toLowerCase());
    const matchesRadius = (item.distanceKm * 1000) <= state.searchRadiusMeters;
    
    // If user is searching, ignore the radius check to help them find general items
    return state.searchQuery !== '' ? matchesSearch : (matchesSearch && matchesRadius);
  });

  if (filteredData.length === 0) {
    container.innerHTML = `
      <div class="list-empty">
        <i class="fa-solid fa-map-location-dot"></i>
        <p>조건에 맞는 주변 문화재가 없습니다.<br>검색어를 변경하거나 검색 반경을 더 넓혀보세요.</p>
      </div>
    `;
    return;
  }

  // 4. Render card items
  filteredData.forEach(item => {
    const isItemVisited = isVisited(item.id);
    const isItemQuizDone = isQuizDone(item.id);

    const card = document.createElement('div');
    card.className = 'heritage-card';
    card.innerHTML = `
      <img src="${item.imageUrl}" alt="${item.name}" class="card-img" onerror="this.src='https://images.unsplash.com/photo-1540959733332-eab4deceeaf7?auto=format&fit=crop&w=400&q=80'">
      <div class="card-info">
        <div>
          <div class="card-top">
            <span class="card-badge type-${item.type}">${item.type}</span>
            <span class="card-dist">${formatDistance(item.distanceKm)}</span>
          </div>
          <h3 class="card-title">${item.name}</h3>
          <p class="card-desc">${item.description}</p>
        </div>
        <div class="card-footer">
          <div class="card-status-icons">
            <i class="fa-solid fa-circle-check ${isItemVisited ? 'active-visit' : ''}" title="${isItemVisited ? '방문 인증됨' : '방문 미인증'}"></i>
            <i class="fa-solid fa-lightbulb ${isItemQuizDone ? 'active-quiz' : ''}" title="${isItemQuizDone ? '역사 퀴즈 완료' : '역사 퀴즈 미완료'}"></i>
          </div>
          <span class="card-btn">상세보기 <i class="fa-solid fa-chevron-right"></i></span>
        </div>
      </div>
    `;

    // Click event to navigate to detail screen
    card.addEventListener('click', () => {
      state.selectedHeritage = item;
      showScreen('detail');
    });

    container.appendChild(card);
  });
}


// --- EXPLORE SCREEN (FULL DICTIONARY) RENDERING ---
function renderExploreGrid() {
  const container = document.getElementById('explore-grid-container');
  if (!container) return;

  container.innerHTML = '';

  const filtered = HERITAGE_DATA.filter(item => {
    if (state.exploreFilter === 'all') return true;
    return item.type === state.exploreFilter;
  });

  filtered.forEach(item => {
    const isItemVisited = isVisited(item.id);
    const isItemQuizDone = isQuizDone(item.id);
    const dist = calculateDistance(
      state.currentLocation.lat,
      state.currentLocation.lng,
      item.lat,
      item.lng
    );

    const card = document.createElement('div');
    card.className = 'explore-card';
    card.innerHTML = `
      <div class="exp-card-img-wrapper">
        <img src="${item.imageUrl}" alt="${item.name}" class="exp-card-img" onerror="this.src='https://images.unsplash.com/photo-1540959733332-eab4deceeaf7?auto=format&fit=crop&w=400&q=80'">
        <span class="exp-card-badge card-badge type-${item.type}">${item.type}</span>
      </div>
      <div class="exp-card-info">
        <div>
          <h3 class="exp-card-title">${item.name}</h3>
          <div class="exp-card-addr"><i class="fa-solid fa-location-dot"></i> ${item.address} (${formatDistance(dist)})</div>
          <p class="exp-card-desc">${item.description}</p>
        </div>
        <div class="exp-card-footer">
          <div class="exp-card-status">
            <span>방문: <strong class="${isItemVisited ? 'status-label-yes' : 'status-label-no'}">${isItemVisited ? '인증완료' : '미인증'}</strong></span>
            <span>퀴즈: <strong class="${isItemQuizDone ? 'status-label-yes-quiz' : 'status-label-no'}">${isItemQuizDone ? '완료' : '미완료'}</strong></span>
          </div>
          <button class="btn btn-secondary btn-sm">상세보기</button>
        </div>
      </div>
    `;

    card.addEventListener('click', () => {
      state.selectedHeritage = item;
      showScreen('detail');
    });

    container.appendChild(card);
  });
}


// --- DETAIL VIEW UPDATE ---
function updateDetailView() {
  const item = state.selectedHeritage;
  if (!item) return;

  document.getElementById('detail-image').src = item.imageUrl;
  document.getElementById('detail-type').innerText = item.type;
  document.getElementById('detail-type').className = `detail-type-badge card-badge type-${item.type}`;
  document.getElementById('detail-name').innerText = item.name;
  document.getElementById('detail-designated').innerHTML = `<i class="fa-solid fa-bookmark"></i> ${item.designated}`;
  document.getElementById('detail-address').innerText = item.address;
  document.getElementById('detail-desc').innerText = item.description;

  const distance = calculateDistance(
    state.currentLocation.lat,
    state.currentLocation.lng,
    item.lat,
    item.lng
  );
  document.getElementById('detail-distance').innerHTML = `<i class="fa-solid fa-location-dot"></i> 현재 내 위치에서 ${formatDistance(distance)}`;

  // Verification status indicators
  const isItemVisited = isVisited(item.id);
  const isItemQuizDone = isQuizDone(item.id);

  const statusVisited = document.getElementById('status-visited');
  const statusQuizzed = document.getElementById('status-quizzed');

  if (isItemVisited) {
    statusVisited.className = 'status-item authenticated';
    statusVisited.innerHTML = `<i class="fa-solid fa-circle-check"></i> <span>방문 인증 완료</span>`;
    document.getElementById('btn-detail-auth').innerHTML = `<i class="fa-solid fa-circle-check"></i> 방문 인증 완료`;
    document.getElementById('btn-detail-auth').disabled = true;
  } else {
    statusVisited.className = 'status-item';
    statusVisited.innerHTML = `<i class="fa-solid fa-circle-notch"></i> <span>방문 미인증</span>`;
    document.getElementById('btn-detail-auth').innerHTML = `<i class="fa-solid fa-qrcode"></i> 방문 인증하기 (+50P)`;
    document.getElementById('btn-detail-auth').disabled = false;
  }

  if (isItemQuizDone) {
    statusQuizzed.className = 'status-item quiz-done';
    statusQuizzed.innerHTML = `<i class="fa-solid fa-award"></i> <span>역사 퀴즈 완료</span>`;
    document.getElementById('btn-detail-quiz').innerHTML = `<i class="fa-solid fa-award"></i> 퀴즈 풀기 완료`;
    document.getElementById('btn-detail-quiz').disabled = true;
  } else {
    statusQuizzed.className = 'status-item';
    statusQuizzed.innerHTML = `<i class="fa-solid fa-lightbulb"></i> <span>역사 퀴즈 미완료</span>`;
    document.getElementById('btn-detail-quiz').innerHTML = `<i class="fa-solid fa-lightbulb"></i> 역사 퀴즈 풀기 (+10P)`;
    document.getElementById('btn-detail-quiz').disabled = false;
  }
}

// --- VISIT AUTHENTICATION SYSTEM (SCANNER) ---
function startVisitAuth() {
  const item = state.selectedHeritage;
  if (!item) return;

  const distance = calculateDistance(
    state.currentLocation.lat,
    state.currentLocation.lng,
    item.lat,
    item.lng
  );

  // Check proximity limit (500 meters)
  if (distance > VISITATION_DISTANCE_LIMIT_KM) {
    alert(`[인증 에러] 문화재가 너무 멀리 있습니다! (현재 거리: ${formatDistance(distance)})
방문 인증을 위해서는 해당 유적지 반경 500m 이내로 접근해야 합니다.

* 팁: 테스트 환경에서는 지도의 좌측 상단 'GPS 위치 설정' 스위치를 '가상 서울'로 변경하시면 덕수궁 반경으로 위치가 가상 시뮬레이션되어 모든 기능 테스트가 가능해집니다.`);
    return;
  }

  // Open overlay scanner
  const scannerOverlay = document.getElementById('auth-scanner-overlay');
  document.getElementById('scanner-heritage-name').innerText = item.name;
  document.getElementById('scanner-status-text').innerText = '현장의 QR코드나 안내판을 중앙 프레임에 맞춰 조준하세요.';
  scannerOverlay.style.display = 'flex';

  // Clear any existing scanner animation classes and laser
  document.querySelector('.scan-laser').style.display = 'none';
}

function triggerScanSimulation() {
  const item = state.selectedHeritage;
  if (!item) return;

  const statusText = document.getElementById('scanner-status-text');
  const laser = document.querySelector('.scan-laser');
  
  statusText.innerText = '카메라 렌즈 초점을 조정하는 중...';
  laser.style.display = 'block';

  // 1.5s Mock scan process
  setTimeout(() => {
    statusText.innerText = 'QR 코드 해독 및 분석 중...';
    setTimeout(() => {
      // Close Scanner
      document.getElementById('auth-scanner-overlay').style.display = 'none';
      laser.style.display = 'none';

      // Save visit in LocalStorage
      const visits = JSON.parse(localStorage.getItem(`hiswalk_visits_${state.currentUser.id}`)) || [];
      if (!visits.includes(item.id)) {
        visits.push(item.id);
        localStorage.setItem(`hiswalk_visits_${state.currentUser.id}`, JSON.stringify(visits));
      }

      // Add points
      addUserPoints(50);

      // Save timestamped visit log
      const visitHistory = JSON.parse(localStorage.getItem(`hiswalk_history_${state.currentUser.id}`)) || [];
      visitHistory.unshift({
        id: `log_${Date.now()}`,
        heritageId: item.id,
        heritageName: item.name,
        type: 'visit',
        points: 50,
        timestamp: new Date().toISOString()
      });
      localStorage.setItem(`hiswalk_history_${state.currentUser.id}`, JSON.stringify(visitHistory));

      // Show Celebration Overlay
      const celebrationOverlay = document.getElementById('celebration-overlay');
      document.getElementById('celebration-message').innerText = `${item.name} 탐방 완료! 역사 걷기 기록이 안전하게 저장되었습니다.`;
      celebrationOverlay.style.display = 'flex';

    }, 1200);
  }, 1000);
}


// --- HISTORY QUIZ CONTROLLER ---
function startQuiz() {
  const item = state.selectedHeritage;
  if (!item || !item.quizzes || item.quizzes.length === 0) return;

  state.activeQuiz = item;
  state.quizCurrentQuestionIndex = 0;
  state.quizCorrectAnswersCount = 0;

  showScreen('quiz');
  renderQuizQuestion();
}

function renderQuizQuestion() {
  const heritage = state.activeQuiz;
  const questionObj = heritage.quizzes[state.quizCurrentQuestionIndex];

  document.getElementById('quiz-heritage-subject').innerText = `${heritage.name} 역사 퀴즈`;
  document.getElementById('quiz-step-text').innerText = `문제 ${state.quizCurrentQuestionIndex + 1} / ${heritage.quizzes.length}`;
  
  // Set progress bar
  const progressPercent = ((state.quizCurrentQuestionIndex) / heritage.quizzes.length) * 100;
  document.getElementById('quiz-progress-fill').style.width = `${progressPercent}%`;

  document.getElementById('quiz-question-text').innerText = questionObj.question;

  // Render options buttons
  const optionsContainer = document.getElementById('quiz-options-container');
  optionsContainer.innerHTML = '';

  questionObj.options.forEach((optText, index) => {
    const btn = document.createElement('button');
    btn.className = 'option-btn';
    btn.innerHTML = `
      <span class="option-num">${index + 1}</span>
      <span class="option-text">${optText}</span>
    `;

    btn.addEventListener('click', () => handleOptionSelection(index, btn));
    optionsContainer.appendChild(btn);
  });

  // Hide feedback card
  document.getElementById('quiz-feedback-panel').style.display = 'none';
  document.getElementById('quiz-card-panel').style.display = 'flex';
  document.getElementById('quiz-result-panel').style.display = 'none';
}

function handleOptionSelection(selectedIndex, selectedBtn) {
  const questionObj = state.activeQuiz.quizzes[state.quizCurrentQuestionIndex];
  const buttons = document.querySelectorAll('#quiz-options-container .option-btn');

  // Disable further clicks
  buttons.forEach(btn => btn.disabled = true);

  const isCorrect = selectedIndex === questionObj.answerIndex;
  
  if (isCorrect) {
    state.quizCorrectAnswersCount++;
    selectedBtn.classList.add('correct-ans');
  } else {
    selectedBtn.classList.add('wrong-ans');
    // Highlight correct answer in green
    buttons[questionObj.answerIndex].classList.add('correct-ans');
  }

  // Render Feedback details
  const feedbackPanel = document.getElementById('quiz-feedback-panel');
  const feedbackIcon = document.getElementById('feedback-icon-indicator');
  const feedbackTitle = document.getElementById('feedback-title');
  const feedbackExpl = document.getElementById('feedback-explanation');
  const nextBtn = document.getElementById('btn-quiz-next');

  feedbackPanel.style.display = 'flex';
  
  if (isCorrect) {
    feedbackPanel.className = 'quiz-feedback-box correct-feedback';
    feedbackIcon.innerHTML = `<i class="fa-solid fa-circle-check"></i>`;
    feedbackTitle.innerText = '정답입니다!';
  } else {
    feedbackPanel.className = 'quiz-feedback-box wrong-feedback';
    feedbackIcon.innerHTML = `<i class="fa-solid fa-circle-xmark"></i>`;
    feedbackTitle.innerText = '아쉽게도 오답입니다.';
  }

  feedbackExpl.innerText = questionObj.explanation;

  const isLastQuestion = state.quizCurrentQuestionIndex === (state.activeQuiz.quizzes.length - 1);
  nextBtn.innerHTML = isLastQuestion ? `퀴즈 결과 보기 <i class="fa-solid fa-chevron-right"></i>` : `다음 문제 <i class="fa-solid fa-chevron-right"></i>`;
}

function handleQuizNext() {
  state.quizCurrentQuestionIndex++;
  const totalQuizzes = state.activeQuiz.quizzes.length;

  if (state.quizCurrentQuestionIndex < totalQuizzes) {
    renderQuizQuestion();
  } else {
    // Show Final Results
    showQuizResults();
  }
}

function showQuizResults() {
  document.getElementById('quiz-progress-fill').style.width = '100%';
  document.getElementById('quiz-card-panel').style.display = 'none';
  document.getElementById('quiz-result-panel').style.display = 'flex';

  const heritage = state.activeQuiz;
  const questionsCount = heritage.quizzes.length;
  const correctCount = state.quizCorrectAnswersCount;
  const pointsEarned = correctCount * 10; // 10P per correct answer

  document.getElementById('quiz-result-subtitle').innerText = `${heritage.name} 퀴즈 탐색이 완료되었습니다.`;
  document.getElementById('result-score').innerText = `${correctCount} / ${questionsCount}`;
  document.getElementById('result-points').innerText = `+${pointsEarned} P`;

  // Save quiz completed status to local storage
  const quizzesCompleted = JSON.parse(localStorage.getItem(`hiswalk_quizzes_${state.currentUser.id}`)) || [];
  if (!quizzesCompleted.includes(heritage.id)) {
    quizzesCompleted.push(heritage.id);
    localStorage.setItem(`hiswalk_quizzes_${state.currentUser.id}`, JSON.stringify(quizzesCompleted));
  }

  // Credit user points
  if (pointsEarned > 0) {
    addUserPoints(pointsEarned);

    // Save timestamped quiz log
    const visitHistory = JSON.parse(localStorage.getItem(`hiswalk_history_${state.currentUser.id}`)) || [];
    visitHistory.unshift({
      id: `log_${Date.now()}`,
      heritageId: heritage.id,
      heritageName: heritage.name,
      type: 'quiz',
      points: pointsEarned,
      timestamp: new Date().toISOString()
    });
    localStorage.setItem(`hiswalk_history_${state.currentUser.id}`, JSON.stringify(visitHistory));
  }
}


// --- MYPAGE & LEADERBOARD RENDERING ---
function renderMypage(subtab = 'history') {
  if (!state.currentUser) return;

  // Update profile card details
  document.getElementById('mypage-user-name').innerText = state.currentUser.name;
  document.getElementById('mypage-points').innerText = `${state.currentUser.points} P`;

  const badgeContainer = document.getElementById('mypage-user-badges');
  const badgeName = getBadgeName(state.currentUser.points);
  const badgeClass = getBadgeClass(state.currentUser.points);
  badgeContainer.innerHTML = `<span class="badge ${badgeClass}">${badgeName}</span>`;

  // Render History Timeline
  const timeline = document.getElementById('visit-timeline');
  const emptyMsg = document.getElementById('timeline-empty-msg');
  const historyLogs = JSON.parse(localStorage.getItem(`hiswalk_history_${state.currentUser.id}`)) || [];

  // Remove existing timeline items, leaving only empty message if needed
  const existingItems = timeline.querySelectorAll('.timeline-item');
  existingItems.forEach(item => item.remove());

  if (historyLogs.length === 0) {
    emptyMsg.style.display = 'block';
  } else {
    emptyMsg.style.display = 'none';
    
    historyLogs.forEach(log => {
      const date = new Date(log.timestamp);
      const timeStr = `${date.getFullYear()}.${String(date.getMonth()+1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
      
      const item = document.createElement('div');
      item.className = 'timeline-item';
      item.innerHTML = `
        <div class="timeline-header">
          <span class="timeline-title">${log.heritageName}</span>
          <span class="timeline-time">${timeStr}</span>
        </div>
        <div class="timeline-body">
          <span>${log.type === 'visit' ? '<i class="fa-solid fa-qrcode text-secondary"></i> 현장 방문 인증 완료' : '<i class="fa-solid fa-lightbulb text-primary"></i> 역사 퀴즈 풀이 학습'}</span>
          <span class="timeline-points">+${log.points} P</span>
        </div>
      `;
      timeline.appendChild(item);
    });
  }

  // Render Leaderboard rankings
  renderLeaderboard();
}

function renderLeaderboard() {
  const container = document.getElementById('leaderboard-container');
  if (!container) return;

  container.innerHTML = '';

  // Get all registered users to form dynamic rankings
  const users = JSON.parse(localStorage.getItem('hiswalk_users')) || [];
  
  // Format users for leaderboards
  const rankingList = users.map(u => ({
    name: u.name,
    points: u.points || 0,
    isMe: u.id === state.currentUser.id
  }));

  // Add mock competitor historical users if they aren't already included
  MOCK_COMPETITORS.forEach(mock => {
    // Avoid listing duplicate mock names if they exist (unlikely but safe)
    if (!rankingList.some(r => r.name === mock.name)) {
      rankingList.push({
        name: mock.name,
        points: mock.points,
        isMe: false
      });
    }
  });

  // Sort rankings by points descending
  rankingList.sort((a, b) => b.points - a.points);

  // Render list
  rankingList.forEach((user, index) => {
    const item = document.createElement('div');
    item.className = user.isMe ? 'leader-item me' : 'leader-item';
    item.innerHTML = `
      <div class="rank-badge">${index + 1}</div>
      <div class="leader-name">${user.name} ${user.isMe ? '<span style="font-size:10px; color:#d4af37; background:rgba(212,175,55,0.1); padding:2px 6px; border-radius:4px; margin-left:5px;">나</span>' : ''}</div>
      <div class="leader-points">${user.points} P</div>
    `;
    container.appendChild(item);
  });
}


// --- GEOLOCATION CONTROLLER ---
function initLocation() {
  const gpsToggle = document.getElementById('gps-simulation-toggle');
  
  gpsToggle.addEventListener('change', (e) => {
    state.isSimulationMode = e.target.checked;
    
    if (state.isSimulationMode) {
      // Restore simulated Seoul (Deoksugung) location
      state.currentLocation = { ...DEFAULT_SIMULATED_LOCATION };
      updateMapCenterAndData();
    } else {
      // Trigger actual navigator.geolocation
      if ('geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            state.currentLocation = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude
            };
            updateMapCenterAndData();
          },
          (err) => {
            alert(`[GPS 오류] 실제 기기 위치를 수신할 수 없습니다: ${err.message}. 
시뮬레이션 모드로 다시 전환됩니다.`);
            gpsToggle.checked = true;
            state.isSimulationMode = true;
            state.currentLocation = { ...DEFAULT_SIMULATED_LOCATION };
            updateMapCenterAndData();
          },
          { enableHighAccuracy: true, timeout: 5000 }
        );
      } else {
        alert('이 브라우저는 기기 GPS 연동을 지원하지 않습니다. 시뮬레이션 모드를 이용해 주세요.');
        gpsToggle.checked = true;
        state.isSimulationMode = true;
      }
    }
  });
}

function updateMapCenterAndData() {
  updateMapMarkers();
  renderHeritageList();
  
  if (state.map) {
    state.map.setView([state.currentLocation.lat, state.currentLocation.lng], 14);
  }
}


// --- USER AUTH MANAGEMENT ---
function initAuth() {
  const loginForm = document.getElementById('form-login');
  const signupForm = document.getElementById('form-signup');
  const loginErr = document.getElementById('login-error');
  const signupErr = document.getElementById('signup-error');

  // Page switching buttons
  document.getElementById('go-to-signup').addEventListener('click', (e) => {
    e.preventDefault();
    loginForm.classList.remove('active');
    signupForm.classList.add('active');
    loginErr.innerText = '';
  });

  document.getElementById('go-to-login').addEventListener('click', (e) => {
    e.preventDefault();
    signupForm.classList.remove('active');
    loginForm.classList.add('active');
    signupErr.innerText = '';
  });

  // Login Handler
  loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('login-id').value.trim();
    const pw = document.getElementById('login-pw').value.trim();

    const users = JSON.parse(localStorage.getItem('hiswalk_users')) || [];
    const matchedUser = users.find(u => u.id === id && u.password === pw);

    if (matchedUser) {
      state.currentUser = matchedUser;
      localStorage.setItem('hiswalk_current_user', JSON.stringify(matchedUser));
      
      // Update header
      document.getElementById('user-name-display').innerText = matchedUser.name;
      document.getElementById('user-points-display').innerText = `${matchedUser.points || 0}P`;
      
      // Go to main app screen
      showScreen('home');
      initMap();
      
      // Reset form
      loginForm.reset();
      loginErr.innerText = '';
    } else {
      loginErr.innerText = '아이디 또는 비밀번호가 올바르지 않습니다.';
    }
  });

  // Signup Handler
  signupForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('signup-name').value.trim();
    const id = document.getElementById('signup-id').value.trim();
    const pw = document.getElementById('signup-pw').value.trim();
    const pwConfirm = document.getElementById('signup-pw-confirm').value.trim();

    if (pw.length < 6) {
      signupErr.innerText = '비밀번호는 최소 6자 이상이어야 합니다.';
      return;
    }

    if (pw !== pwConfirm) {
      signupErr.innerText = '비밀번호가 서로 일치하지 않습니다.';
      return;
    }

    const users = JSON.parse(localStorage.getItem('hiswalk_users')) || [];
    const isIdDuplicate = users.some(u => u.id === id);

    if (isIdDuplicate) {
      signupErr.innerText = '이미 존재하는 아이디입니다.';
      return;
    }

    // Register new user (Password in plain text for demonstration)
    const newUser = {
      id: id,
      name: name,
      password: pw,
      points: 0
    };

    users.push(newUser);
    localStorage.setItem('hiswalk_users', JSON.stringify(users));

    // Auto-login after signup
    state.currentUser = newUser;
    localStorage.setItem('hiswalk_current_user', JSON.stringify(newUser));

    // Update UI
    document.getElementById('user-name-display').innerText = newUser.name;
    document.getElementById('user-points-display').innerText = '0P';

    showScreen('home');
    initMap();

    signupForm.reset();
    signupErr.innerText = '';
    // Quick notification
    alert(`${name}님, HisWalk 가입을 환영합니다!`);
  });

  // Logout Handler
  document.getElementById('btn-logout').addEventListener('click', (e) => {
    e.preventDefault();
    state.currentUser = null;
    localStorage.removeItem('hiswalk_current_user');
    
    // Reset map variable
    if (state.map) {
      state.map.remove();
      state.map = null;
    }

    // Toggle back to login screen
    showScreen('auth');
    document.getElementById('profile-dropdown-menu').classList.remove('active');
  });

  // Try Auto-Login from LocalStorage
  const cachedUser = localStorage.getItem('hiswalk_current_user');
  if (cachedUser) {
    state.currentUser = JSON.parse(cachedUser);
    document.getElementById('user-name-display').innerText = state.currentUser.name;
    document.getElementById('user-points-display').innerText = `${state.currentUser.points || 0}P`;
    
    showScreen('home');
    initMap();
  } else {
    showScreen('auth');
  }
}


// --- GLOBAL EVENT LISTENERS BINDING ---
function bindEvents() {
  
  // Header profile dropdown toggle
  const profileToggleBtn = document.getElementById('btn-profile-toggle');
  const dropdownMenu = document.getElementById('profile-dropdown-menu');
  
  profileToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dropdownMenu.classList.toggle('active');
  });

  document.addEventListener('click', () => {
    dropdownMenu.classList.remove('active');
  });

  // Bottom navbar screen switching
  const navItems = document.querySelectorAll('.bottom-nav .nav-item');
  navItems.forEach(item => {
    item.addEventListener('click', () => {
      const destScreen = item.getAttribute('data-screen');
      const destTab = item.getAttribute('data-tab');

      if (destScreen) {
        showScreen(destScreen, { tab: destTab });
      }
    });
  });

  // Map Filter: Radius range slider
  const radiusSlider = document.getElementById('search-radius');
  const radiusValText = document.getElementById('radius-val');
  
  radiusSlider.addEventListener('input', (e) => {
    const meters = parseInt(e.target.value);
    state.searchRadiusMeters = meters;
    radiusValText.innerText = `${(meters/1000).toFixed(1)} km`;
    
    // Recalculate lists and map circles
    updateMapMarkers();
    renderHeritageList();
  });

  // Map Filter: Search box
  const searchInput = document.getElementById('search-heritage');
  const clearSearchBtn = document.getElementById('btn-search-clear');

  searchInput.addEventListener('input', (e) => {
    const val = e.target.value.trim();
    state.searchQuery = val;
    clearSearchBtn.style.display = val !== '' ? 'block' : 'none';
    
    updateMapMarkers();
    renderHeritageList();
  });

  clearSearchBtn.addEventListener('click', () => {
    searchInput.value = '';
    state.searchQuery = '';
    clearSearchBtn.style.display = 'none';
    
    updateMapMarkers();
    renderHeritageList();
  });

  // Explore grid category tabs
  const filterTabs = document.querySelectorAll('.explore-filters .filter-tab');
  filterTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      filterTabs.forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      
      state.exploreFilter = tab.getAttribute('data-type');
      renderExploreGrid();
    });
  });

  // Back button on detail screen
  document.getElementById('btn-detail-back').addEventListener('click', () => {
    showScreen('home');
  });

  // Detail screen verification buttons
  document.getElementById('btn-detail-auth').addEventListener('click', startVisitAuth);
  document.getElementById('btn-detail-quiz').addEventListener('click', startQuiz);

  // Scanner Simulator overlay elements
  document.getElementById('btn-close-scanner').addEventListener('click', () => {
    document.getElementById('auth-scanner-overlay').style.display = 'none';
  });

  document.getElementById('btn-trigger-scan').addEventListener('click', triggerScanSimulation);

  // Photo upload simulator in scanner viewport
  document.getElementById('mock-photo-upload').addEventListener('change', (e) => {
    if (e.target.files && e.target.files.length > 0) {
      const statusText = document.getElementById('scanner-status-text');
      statusText.innerText = `사진이 업로드되었습니다 (${e.target.files[0].name}). 이미지 정밀 검증을 실행합니다...`;
      
      // Automatically trigger auth scan simulation
      triggerScanSimulation();
    }
  });

  // Celebration success overlay OK close button
  document.getElementById('btn-celebration-close').addEventListener('click', () => {
    document.getElementById('celebration-overlay').style.display = 'none';
    // Refresh detail screen to update point states
    updateDetailView();
  });

  // Quiz exits
  document.getElementById('btn-quiz-exit').addEventListener('click', () => {
    if (confirm('진행중인 퀴즈를 종료하시겠습니까? (저장되지 않은 포인트는 유실됩니다)')) {
      showScreen('detail');
    }
  });

  document.getElementById('btn-quiz-next').addEventListener('click', handleQuizNext);

  document.getElementById('btn-quiz-finish').addEventListener('click', () => {
    showScreen('detail');
  });
}

// Global expose function for leaflet popups
window.appNavigateToDetail = function(id) {
  const matched = HERITAGE_DATA.find(h => h.id === id);
  if (matched) {
    state.selectedHeritage = matched;
    showScreen('detail');
  }
};

// --- INITIALIZE APPLICATION ---
document.addEventListener('DOMContentLoaded', () => {
  // Setup mock competitor users initially in user database
  let users = JSON.parse(localStorage.getItem('hiswalk_users')) || [];
  if (users.length === 0) {
    // Pre-populate with a default admin/test account for quick review
    users = [
      { id: 'student', name: '김철수 (테스트용)', password: '123', points: 150 },
      { id: 'admin', name: '이민수', password: 'admin', points: 50 }
    ];
    localStorage.setItem('hiswalk_users', JSON.stringify(users));
  }

  // Bind all event listeners
  bindEvents();
  // Setup GPS Geolocation
  initLocation();
  // Setup forms, session check, auto-login
  initAuth();
});
