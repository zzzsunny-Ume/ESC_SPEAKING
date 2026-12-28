// 언어마다 데이터 파일이 따로 있다. 영어(data.json)는 그대로 두고, 나머지는 data-xx.json.
// 형식은 같고, 문장 칸 이름만 언어 코드다 (영어 "en", 스페인어 "es").
// 일본어·중국어는 띄어쓰기가 없어서 문장을 카드 단위로 띄어 쓰고(joiner ''로 붙여 보여 줌),
// 카드마다 "표기|읽기"로 읽기(히라가나 / 병음)를 붙일 수 있다. 읽기는 카드 아래 작게 나온다.
const LANGS = {
    en: { label: '🇺🇸 English', name: '영어', file: 'data.json', tts: 'en-US', joiner: ' ' },
    ja: { label: '🇯🇵 日本語', name: '일본어', file: 'data-ja.json', tts: 'ja-JP', joiner: '' },
    zh: { label: '🇨🇳 中文', name: '중국어', file: 'data-zh.json', tts: 'zh-CN', joiner: '' },
    es: { label: '🇪🇸 Español', name: '스페인어', file: 'data-es.json', tts: 'es-ES', joiner: ' ' },
    fr: { label: '🇫🇷 Français', name: '프랑스어', file: 'data-fr.json', tts: 'fr-FR', joiner: ' ' },
};
const tileSurface = word => word.split('|')[0];
const tileReading = word => word.split('|')[1] || '';
function tileButton(className, word) {
    const btn = createElement('button', className, tileSurface(word));
    const reading = tileReading(word);
    if (reading) {
        btn.classList.add('has-reading');
        btn.append(createElement('small', 'tile-reading', reading));
    }
    return btn;
}
const LANG_KEY = 'escSpeakingLang';
let lang = (() => {
    const want = new URLSearchParams(location.search).get('lang');
    let saved = null;
    try { saved = localStorage.getItem(LANG_KEY); } catch (e) {}
    return LANGS[want] ? want : LANGS[saved] ? saved : 'en';
})();
const targetText = question => question[lang] ?? question.en;

let homeworkPackages = [];
let currentQuestions = [];
let currentIndex = 0;
let currentHomeworkTitle = ""; 
let currentFilter = "all"; // 현재 선택된 필터 상태 저장
let searchQuery = "";
let searchRenderTimer;
let filteredHomeworkPackages = [];
let visibleHomeworkRange = "";
let scrollAnimationFrame;
let lastHomeScroll = 0;  // 스크롤 방향 판단과 홈 복귀 시 위치 복원에 사용

const HOMEWORK_ROW_HEIGHT = 92; // style.css 의 .homework-item 높이와 같아야 합니다.
const HOMEWORK_OVERSCAN = 6;

let wordTiles = [];      // 섞인 단어 타일 (문제가 바뀔 때까지 자리가 고정됩니다)
let selectedTiles = [];  // 선택한 순서대로 담긴 wordTiles 의 인덱스
let advanceTimer;        // 정답 후 다음 화면으로 넘어가는 타이머
let correctAnswerWords = [];
let blankInput = null;   // 빈칸 채우기 문제의 입력칸 (단어 배열 문제에서는 null)

// DOM 요소
const homeView = document.getElementById('home-view');
const gameView = document.getElementById('game-view');
const completeView = document.getElementById('complete-view'); 
const homeworkList = document.getElementById('homework-list');
const progressText = document.getElementById('progress-text');
const progressTrack = document.getElementById('progress-track');
const koreanText = document.getElementById('korean-text');
const selectedArea = document.getElementById('selected-area');
const availableArea = document.getElementById('available-area');
const checkBtn = document.getElementById('check-btn');
const errorModal = document.getElementById('error-modal');
const correctAnswerDisplay = document.getElementById('correct-answer-text');
const burstContainer = document.getElementById('burst-container');
const typeFilter = document.getElementById('type-filter'); // 필터 요소 추가
const homeTools = document.getElementById('home-tools');
const homeworkSearch = document.getElementById('homework-search');

// 이벤트 리스너
checkBtn.addEventListener('click', checkAnswer);
document.getElementById('retry-btn').addEventListener('click', retryQuestion);
document.getElementById('back-btn').addEventListener('click', showHomeView);
document.getElementById('go-home-btn').addEventListener('click', showHomeView);

// 필터 칩 선택
typeFilter.addEventListener('click', (e) => {
    const chip = e.target.closest('.filter-chip');
    if (!chip) return;

    currentFilter = chip.dataset.type;
    typeFilter.querySelectorAll('.filter-chip').forEach(el => {
        el.setAttribute('aria-pressed', String(el === chip));
    });
    chip.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    renderHomeList();
});

// 입력이 빠르게 이어질 때는 한 번만 목록을 갱신합니다.
homeworkSearch.addEventListener('input', (e) => {
    searchQuery = normalizeSearchText(e.target.value);
    clearTimeout(searchRenderTimer);
    searchRenderTimer = setTimeout(renderHomeList, 80);
});

homeView.addEventListener('scroll', scheduleVirtualListRender, { passive: true });
window.addEventListener('resize', scheduleVirtualListRender);
selectedArea.addEventListener('scroll', updateSelectedFade, { passive: true });

function normalizeSearchText(value) {
    return String(value || "")
        .normalize("NFC")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

function createSearchText(pkg) {
    const questionText = (pkg.questions || [])
        .flatMap(question => [
            question.ko, (targetText(question) || '').replace(/\|[^ ]*/g, ''), ...(question.distractors || []),
            question.meaning, question.sentence, ...(question.answers || [])
        ])
        .join(" ");

    return normalizeSearchText([pkg.title, pkg.type, pkg.date, questionText].join(" "));
}

const langSelect = document.getElementById('lang-select');
langSelect.replaceChildren(...Object.entries(LANGS).map(([code, info]) => {
    const option = createElement('option', '', info.label);
    option.value = code;
    return option;
}));
langSelect.addEventListener('change', (e) => {
    lang = e.target.value;
    homeworkSearch.value = '';
    searchQuery = '';
    currentFilter = 'all';
    initApp();
});

async function initApp() {
    langSelect.value = lang;
    try { localStorage.setItem(LANG_KEY, lang); } catch (err) {}
    document.getElementById('brand-name').innerText = 'ESC_SPEAKING';
    document.documentElement.dataset.learn = lang;
    [selectedArea, availableArea, correctAnswerDisplay].forEach(el => { el.lang = LANGS[lang].tts.split('-')[0]; });
    homeworkPackages = [];
    homeworkList.replaceChildren(createElement('p', 'empty-message', '로딩 중...'));
    try {
        const response = await fetch(LANGS[lang].file, { cache: 'no-cache' });
        if (!response.ok) throw new Error('네트워크 응답 실패');
        
        const rawData = await response.json();
        
        // 🔥 데이터를 정렬하기 전에 순수 인덱스를 기반으로 고유 ID를 자동 할당합니다.
        homeworkPackages = rawData.map((pkg, idx) => {
            const packageWithId = {
                id: `hw-package-${idx}`,
                ...pkg
            };

            // 검색 때마다 전체 문장을 다시 조합하지 않도록 검색용 텍스트를 미리 생성합니다.
            packageWithId.searchText = createSearchText(packageWithId);
            return packageWithId;
        });

        homeworkPackages.sort((a, b) => new Date(b.date) - new Date(a.date));
        renderTypeFilter();
        renderHomeList();
    } catch (error) {
        document.getElementById('brand-name').innerText = "오류 발생";
        homeworkList.innerHTML = "<p class='empty-message'>데이터 로드에 실패했습니다.</p>";
    }
}

// 데이터에 있는 유형만 숙제가 많은 순서로 보여줍니다.
function renderTypeFilter() {
    const counts = new Map();
    homeworkPackages.forEach(({ type }) => {
        if (type) counts.set(type, (counts.get(type) || 0) + 1);
    });
    const types = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));

    typeFilter.replaceChildren(...['all', ...types].map(type => {
        const chip = createElement('button', 'filter-chip', type === 'all' ? '전체' : type);
        chip.dataset.type = type;
        chip.setAttribute('aria-pressed', String(type === currentFilter));
        return chip;
    }));
}

function createElement(tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

// "🔋 도어락 배터리 방전 (Lock...)" → 이모지 / 제목 / 괄호 속 영어로 나눕니다.
function splitTitle(title) {
    const [, emoji = '', rest] = title.match(/^((?:\p{RI}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*)?)\s*(.*)$/su);
    const [, main, sub = ''] = rest.match(/^(.+?)(?:\s*\(([^()]*[A-Za-z][^()]*)\))?$/s) || [null, rest];
    return { emoji, main, sub };
}

function formatDate(date) {
    return String(date).replaceAll('-', '.');
}

function renderHomeList() {
    // 검색이나 필터가 바뀔 때는 새 결과의 첫 항목부터 보여줍니다.
    const listTop = homeworkList.offsetTop - homeTools.offsetHeight;
    if (homeView.scrollTop > listTop) homeView.scrollTop = lastHomeScroll = listTop;

    homeworkList.innerHTML = "";
    const searchTerms = searchQuery ? searchQuery.split(" ") : [];
    
    // 필터 조건에 맞는 패키지만 선별
    filteredHomeworkPackages = homeworkPackages.filter(pkg => {
        const matchesType = currentFilter === "all" || pkg.type === currentFilter;
        const matchesSearch = searchTerms.every(term => pkg.searchText.includes(term));
        return matchesType && matchesSearch;
    });

    // ⚠️ 예외 처리: 해당 타입의 숙제가 존재하지 않을 때
    if (filteredHomeworkPackages.length === 0) {
        const emptyMsg = document.createElement('div');
        emptyMsg.className = 'empty-message';
        emptyMsg.innerText = searchQuery
            ? `'${homeworkSearch.value}'에 해당하는 숙제가 없습니다.`
            : currentFilter === 'all' ? `아직 ${LANGS[lang].name} 숙제가 없습니다.`
            : `선택하신 '${currentFilter}' 타입의 숙제가 없습니다.`;
        homeworkList.appendChild(emptyMsg);
        return;
    }

    // 전체 목록에서는 가장 최근 날짜의 숙제를 모두 큰 카드에 모아 보여줍니다.
    if (currentFilter === "all" && !searchQuery) {
        const latestDate = filteredHomeworkPackages[0].date;
        const latest = filteredHomeworkPackages.filter(pkg => pkg.date === latestDate);
        filteredHomeworkPackages = filteredHomeworkPackages.slice(latest.length);
        homeworkList.append(createFeaturedCard(latest), createElement('div', 'list-label', `지난 숙제 ${filteredHomeworkPackages.length}개`));
    } else {
        homeworkList.append(createElement('div', 'list-label', `숙제 ${filteredHomeworkPackages.length}개`));
    }

    const spacer = createElement('div', 'virtual-list-spacer');
    spacer.style.height = `${filteredHomeworkPackages.length * HOMEWORK_ROW_HEIGHT}px`;

    spacer.append(createElement('div', 'virtual-list-items'));
    homeworkList.append(spacer);

    visibleHomeworkRange = "";
    renderVisibleHomeworkItems();
}

function scheduleVirtualListRender() {
    if (scrollAnimationFrame) return;

    scrollAnimationFrame = requestAnimationFrame(() => {
        scrollAnimationFrame = undefined;
        updateHomeTools();
        renderVisibleHomeworkItems();
    });
}

// 아래로 내리면 검색창을 접고 유형 버튼만 남기며, 위로 올리면 다시 펼칩니다.
function updateHomeTools() {
    if (homeView.classList.contains('hidden')) return;

    const scrollTop = homeView.scrollTop;
    const moved = scrollTop - lastHomeScroll;
    const isPinned = scrollTop > homeworkList.offsetTop - homeTools.offsetHeight + homeworkSearch.offsetHeight;

    if (!isPinned) homeTools.classList.remove('compact');
    else if (Math.abs(moved) > 4) homeTools.classList.toggle('compact', moved > 0 && document.activeElement !== homeworkSearch);
    lastHomeScroll = scrollTop;
}

function renderVisibleHomeworkItems() {
    const itemsLayer = homeworkList.querySelector('.virtual-list-items');
    if (!itemsLayer || filteredHomeworkPackages.length === 0) return;

    const viewportHeight = homeView.clientHeight;
    const scrollTop = homeView.getBoundingClientRect().top - itemsLayer.parentElement.getBoundingClientRect().top;
    const startIndex = Math.max(0, Math.floor(scrollTop / HOMEWORK_ROW_HEIGHT) - HOMEWORK_OVERSCAN);
    const endIndex = Math.min(
        filteredHomeworkPackages.length,
        Math.ceil((scrollTop + viewportHeight) / HOMEWORK_ROW_HEIGHT) + HOMEWORK_OVERSCAN
    );
    const nextRange = `${startIndex}:${endIndex}`;

    if (nextRange === visibleHomeworkRange) return;
    visibleHomeworkRange = nextRange;

    const fragment = document.createDocumentFragment();
    for (let index = startIndex; index < endIndex; index++) {
        fragment.appendChild(createHomeworkItem(filteredHomeworkPackages[index]));
    }

    itemsLayer.replaceChildren(fragment);
    itemsLayer.style.transform = `translateY(${startIndex * HOMEWORK_ROW_HEIGHT}px)`;
}

function createFeaturedCard(packages) {
    const card = createElement('section', 'featured');
    card.innerHTML = '<svg class="card-clover" aria-hidden="true"><use href="#clover"/></svg>';

    const head = createElement('div', 'featured-head');
    head.append(
        createElement('span', 'featured-label', `최신 숙제 ${packages.length}개`),
        createElement('span', '', formatDate(packages[0].date))
    );
    card.append(head, ...packages.map(createFeaturedItem));
    return card;
}

function createFeaturedItem(pkg) {
    const { main, sub } = splitTitle(pkg.title);
    const item = createElement('button', 'featured-item');
    item.title = pkg.title;

    const body = createElement('span', 'item-body');
    body.append(createElement('div', 'featured-title', main));
    if (sub) body.append(createElement('div', 'featured-sub', sub));
    body.append(createElement('div', 'featured-meta', `${pkg.type || '미분류'} · ${pkg.questions.length}문장`));

    item.append(body);
    item.insertAdjacentHTML('beforeend', '<span class="featured-go" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg></span>');
    item.onclick = () => startHomework(pkg.id);
    return item;
}

function createHomeworkItem(pkg) {
    const { emoji, main, sub } = splitTitle(pkg.title);
    const itemRow = createElement('button', 'homework-item');
    itemRow.title = pkg.title;

    const icon = createElement('span', 'item-icon');
    icon.setAttribute('aria-hidden', 'true');
    icon.append(createElement('span', '', emoji));

    const body = createElement('span', 'item-body');
    body.append(createElement('div', sub ? 'item-title has-sub' : 'item-title', main));
    if (sub) body.append(createElement('div', 'item-sub', sub));

    const meta = createElement('div', 'item-meta');
    meta.append(createElement('b', '', pkg.type || '미분류'), ` · ${formatDate(pkg.date)}`);
    body.append(meta);

    itemRow.append(icon, body);
    itemRow.insertAdjacentHTML('beforeend', '<svg class="item-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>');
    itemRow.onclick = () => startHomework(pkg.id);
    return itemRow;
}

// 🔥 고유 ID를 기반으로 정확한 원본 패키지를 조회합니다.
function startHomework(packageId) {
    const targetPackage = homeworkPackages.find(pkg => pkg.id === packageId);
    if (!targetPackage) return;

    currentQuestions = targetPackage.questions;
    currentHomeworkTitle = targetPackage.title; 
    currentIndex = 0;
    
    lastHomeScroll = homeView.scrollTop;
    homeView.classList.add('hidden');
    completeView.classList.add('hidden');
    gameView.classList.remove('hidden');
    
    loadQuestion(currentIndex);
}

function showHomeView() {
    clearTimeout(advanceTimer);
    setCorrectState(false);
    gameView.classList.add('hidden');
    completeView.classList.add('hidden');
    if (homeView.classList.contains('hidden')) {
        homeView.classList.remove('hidden');
        homeView.scrollTop = lastHomeScroll; // 보던 위치로 돌아갑니다.
        renderVisibleHomeworkItems();
    }
    errorModal.style.display = "none";
}

function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

function loadQuestion(index) {
    if (!currentQuestions || currentQuestions.length === 0) return;

    const data = currentQuestions[index];
    setCorrectState(false);
    progressText.innerText = `${index + 1} / ${currentQuestions.length}`;
    progressTrack.replaceChildren(...currentQuestions.map((_, i) =>
        createElement('i', i < index ? 'done' : i === index ? 'now' : '')
    ));
    blankInput = null;
    gameView.classList.toggle('is-blank', Boolean(data.sentence));

    if (data.sentence) {
        koreanText.innerText = data.meaning;
        renderBlank(data);
        return;
    }

    koreanText.innerText = data.ko;
    correctAnswerWords = targetText(data).split(" ");
    wordTiles = shuffleArray([...correctAnswerWords, ...data.distractors]);
    selectedTiles = [];

    // 새 문제를 시작할 때만 대기 단어 목록을 맨 위에서 보여줍니다.
    renderWords(true);
}

// 빈칸 채우기: 문장 속 ___ 자리에 입력칸을 넣습니다.
function renderBlank(data) {
    const [before, after = ""] = data.sentence.split("___");

    blankInput = createElement('input', 'blank-input');
    blankInput.type = 'text';
    blankInput.autocomplete = 'off';
    blankInput.autocapitalize = 'none';
    blankInput.spellcheck = false;
    blankInput.enterKeyHint = 'done';
    blankInput.setAttribute('autocorrect', 'off');
    blankInput.setAttribute('aria-label', `빈칸에 들어갈 ${LANGS[lang].name}`);
    blankInput.addEventListener('input', () => {
        checkBtn.disabled = !blankInput.value.trim();
    });
    blankInput.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        if (!checkBtn.disabled) checkAnswer();
    });

    const sentence = createElement('p', 'blank-sentence');
    sentence.append(before, blankInput, after);
    selectedArea.replaceChildren(sentence);
    availableArea.replaceChildren(createElement('p', 'blank-hint', `빈칸에 들어갈 ${LANGS[lang].name}를 입력하세요`));
    updateSelectedFade();
    checkBtn.disabled = true;
    blankInput.focus({ preventScroll: true });
}

// 대소문자, 띄어쓰기, 하이픈, 따옴표 모양 차이는 오답으로 보지 않습니다.
function normalizeAnswer(value) {
    return normalizeSearchText(value.replace(/[’‘]/g, "'").replace(/[-‐–]/g, " "));
}

function renderWords(resetAvailableScroll = false, addedTile = -1) {
    // 버튼을 다시 그려도 사용자가 보고 있던 대기 단어 목록의 위치를 유지합니다.
    const availableScrollTop = resetAvailableScroll ? 0 : availableArea.scrollTop;

    const selectedScrollTop = resetAvailableScroll ? 0 : selectedArea.scrollTop;

    selectedArea.replaceChildren(...selectedTiles.map(tile => {
        const btn = tileButton(tile === addedTile ? 'word-btn enter' : 'word-btn', wordTiles[tile]);
        btn.onclick = () => moveToAvailable(tile);
        return btn;
    }));

    // 사용한 단어는 빈자리로 남겨 나머지 단어가 움직이지 않게 합니다.
    availableArea.replaceChildren(...wordTiles.map((word, tile) => {
        const used = selectedTiles.includes(tile);
        const btn = tileButton(used ? 'word-btn used' : 'word-btn', word);
        btn.disabled = used;
        if (used) btn.setAttribute('aria-hidden', 'true');
        btn.onclick = () => moveToSelected(tile);
        return btn;
    }));

    checkBtn.disabled = selectedTiles.length === 0;

    // 단어를 넣으면 맨 아래를, 뺄 때는 보고 있던 위치를 보여줍니다.
    selectedArea.scrollTop = addedTile >= 0 ? selectedArea.scrollHeight : selectedScrollTop;
    updateSelectedFade();
    availableArea.scrollTop = availableScrollTop;
}

function updateSelectedFade() {
    const { scrollTop, scrollHeight, clientHeight } = selectedArea;
    selectedArea.classList.toggle('more-above', !blankInput && scrollTop > 4);
    selectedArea.classList.toggle('more-below', !blankInput && scrollTop + clientHeight < scrollHeight - 4);
}

function moveToSelected(tile) {
    selectedTiles.push(tile);
    renderWords(false, tile);
}

function moveToAvailable(tile) {
    selectedTiles = selectedTiles.filter(selected => selected !== tile);
    renderWords();
}

function setCorrectState(isCorrect) {
    gameView.classList.toggle('is-correct', isCorrect);
    checkBtn.innerText = isCorrect ? '정답이에요!' : '확인';
}

// 같은 색조의 클로버 조각이 퍼지는 정답 효과
function showBurst() {
    const tones = ['--tone-4', '--tone-6', '--tone-7', '--glow'];

    for (let i = 0; i < 14; i++) {
        const particle = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        particle.setAttribute('class', 'burst-particle');
        particle.innerHTML = '<use href="#clover"/>';

        particle.style.setProperty('--tone', `var(${tones[i % tones.length]})`);
        particle.style.setProperty('--size', `${16 + Math.random() * 26}px`);
        particle.style.setProperty('--tx', `${(Math.random() - 0.5) * 340}px`);
        particle.style.setProperty('--ty', `${(Math.random() - 0.5) * 340}px`);
        particle.style.setProperty('--turn', `${(Math.random() - 0.5) * 240}deg`);

        burstContainer.appendChild(particle);
        setTimeout(() => particle.remove(), 1000);
    }
}

function showCompleteScreen() {
    gameView.classList.add('hidden');
    completeView.classList.remove('hidden');

    document.getElementById('complete-hw-title').innerText = splitTitle(currentHomeworkTitle).main;
    document.getElementById('complete-count').innerText = `${currentQuestions.length}문장 완료`;
    
    const now = new Date();
    const formattedTime = `${now.getFullYear()}. ${String(now.getMonth() + 1).padStart(2, '0')}. ${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    document.getElementById('complete-time').innerText = formattedTime;
}

function checkAnswer() {
    // 다음 문제로 넘어가는 동안 다시 눌러도 문제를 건너뛰지 않게 합니다.
    if (gameView.classList.contains('is-correct')) return;

    let actualAnswer;
    let isCorrect;
    if (blankInput) {
        const { answers, sentence } = currentQuestions[currentIndex];
        isCorrect = answers.some(answer => normalizeAnswer(answer) === normalizeAnswer(blankInput.value));
        // answers 는 기본형 → 문장에 맞는 형태 순서라 마지막 답을 문장에 넣어 보여줍니다.
        actualAnswer = sentence.replace("___", answers[answers.length - 1]);
        answerSpeech = actualAnswer;
    } else {
        isCorrect = selectedTiles.map(tile => wordTiles[tile]).join(" ") === correctAnswerWords.join(" ");
        actualAnswer = correctAnswerWords.map(tileSurface).join(LANGS[lang].joiner);
        answerSpeech = actualAnswer;
        const readings = correctAnswerWords.map(tileReading);
        if (readings.some(Boolean)) actualAnswer += "\n" + correctAnswerWords.map((w, i) => readings[i] || tileSurface(w)).join(" ");
    }

    if (isCorrect) {
        if (blankInput) blankInput.readOnly = true;
        setCorrectState(true);
        progressTrack.children[currentIndex].className = 'done';
        showBurst();
        currentIndex++;
        
        if (currentIndex < currentQuestions.length) {
            advanceTimer = setTimeout(() => {
                loadQuestion(currentIndex);
            }, 700);
        } else {
            advanceTimer = setTimeout(() => {
                showCompleteScreen();
            }, 800);
        }
    } else {
        correctAnswerDisplay.innerText = actualAnswer;
        speakNote.hidden = true;
        errorModal.style.display = "flex";
        document.getElementById('retry-btn').focus({ focusVisible: false });
    }
}

// --- 올바른 문장 듣기 (기기의 읽기 음성 사용) ---
const speakBtn = document.getElementById('speak-answer-btn');
const speakNote = document.getElementById('speak-note');
let answerSpeech = '';
let cachedVoices = [];
function loadVoices() {
    const v = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
    if (v.length) cachedVoices = v;
}
if (window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = loadVoices;
    loadVoices();
}

function showSpeakNote(text) {
    speakNote.textContent = text;
    speakNote.hidden = false;
}

function stopSpeaking() {
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    speakBtn.classList.remove('speaking');
}

function speakAnswer() {
    speakNote.hidden = true;
    if (!window.speechSynthesis) {
        showSpeakNote('카카오톡 안 브라우저에서는 듣기가 안 돼요. 오른쪽 아래 점 세 개를 눌러 다른 브라우저로 열어 주세요.');
        return;
    }
    window.speechSynthesis.cancel();
    const tts = LANGS[lang].tts;
    const utt = new SpeechSynthesisUtterance(answerSpeech);
    utt.lang = tts;
    utt.rate = 0.9;

    // 안드로이드는 언어 코드에 _를 쓰기도 한다. 기기 안 음성을 먼저 고른다.
    const voices = cachedVoices.length ? cachedVoices : window.speechSynthesis.getVoices();
    const code = v => v.lang.replace('_', '-');
    const base = tts.split('-')[0];
    const voice = voices.find(v => code(v) === tts && v.localService)
               || voices.find(v => code(v).startsWith(base + '-') && v.localService)
               || voices.find(v => code(v) === tts)
               || voices.find(v => code(v).startsWith(base));
    if (voice) utt.voice = voice;
    else if (voices.length && lang !== 'en') {
        // 그 언어 음성이 없으면 다른 언어 음성으로 엉뚱하게 읽으니 안내만 한다.
        showSpeakNote(`이 기기에 ${LANGS[lang].name} 읽기 음성이 없어요. 휴대폰 설정의 '텍스트 음성 변환(TTS)'에서 ${LANGS[lang].name} 음성을 추가하면 들을 수 있어요.`);
        return;
    }

    utt.onstart = () => speakBtn.classList.add('speaking');
    utt.onend = () => speakBtn.classList.remove('speaking');
    utt.onerror = e => {
        speakBtn.classList.remove('speaking');
        // interrupted, canceled 는 cancel()로 멈춘 것이라 괜찮다.
        if (e.error && e.error !== 'interrupted' && e.error !== 'canceled') {
            showSpeakNote('듣기에 실패했어요. 카카오톡 안 브라우저보다 Safari나 Chrome에서 더 잘 돼요.');
        }
    };
    window.speechSynthesis.speak(utt);
}
speakBtn.addEventListener('click', speakAnswer);

function retryQuestion() {
    stopSpeaking();
    errorModal.style.display = "none";
    loadQuestion(currentIndex);
}

initApp();
