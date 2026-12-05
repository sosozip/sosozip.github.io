/* ═══════════════════════════════════════════════════════════
   FAN ARCHIVE — 앱 로직
   · 기준일은 기기의 실제 오늘(new Date()) — 달력·가계부·월말정산이 지금 달로 열린다
   · 모든 지표는 records 에서 실시간 계산 → 기록을 추가하면 달력·리포트가 갱신
   · localStorage['fan-archive-v2'] 에 기록·티켓·지출·프로필·소통 구독 저장
   ═══════════════════════════════════════════════════════════ */
(() => {
  'use strict';

  /* ── 기준 ─────────────────────────────────────────────── */
  const APP_TODAY = new Date();
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  /* 기록 항목은 세 가지 — 소통(메시지·텍스트 톡) · 사진 · 라이브 방송(보이스·영상)
     플랫폼(버블·프롬) 구분 없이 한 줄로 센다. */
  const TYPES = [
    { key: 'msg',   label: '소통',      unit: '건', icon: 'i-chat',  hint: '유료 소통 · 커뮤니티 게시글' },
    { key: 'photo', label: '사진',      unit: '장', icon: 'i-image', hint: '셀카 · 일상 · 남찍사' },
    { key: 'live',  label: '라이브 방송', unit: '회', icon: 'i-live',  hint: '보이스 방송 · 영상 라방' }
  ];
  /* 예전 기록(보이스 메시지)은 라이브 방송으로 합쳐서 읽는다 */
  function normRecord(r) {
    if (!r || typeof r !== 'object') return r;
    const out = {
      msg: Math.max(0, Number(r.msg) || 0),
      photo: Math.max(0, Number(r.photo) || 0),
      live: Math.max(0, Number(r.live) || 0) + Math.max(0, Number(r.voice) || 0),
      h: r.h, ch: r.ch || 'bubble', note: r.note || ''
    };
    if (r.h == null) delete out.h;
    return out;
  }
  const PRESETS = [
    { hex: '#5B4BFF', soft: '#F1F0FF', line: '#DED9FF', label: '인디고' },
    { hex: '#15171F', soft: '#F2F3F6', line: '#E1E4EA', label: '잉크' },
    { hex: '#C2456A', soft: '#FDF0F4', line: '#F6D8E1', label: '크림슨' },
    { hex: '#0E7A5F', soft: '#EDF8F4', line: '#CFEDE3', label: '포레스트' }
  ];
  const CATS = [
    { key: 'show',  label: '공연·티켓', cls: '' },
    { key: 'album', label: '앨범·포카', cls: 'is-2' },
    { key: 'goods', label: '굿즈',      cls: 'is-3' },
    { key: 'sub',   label: '소통·구독', cls: 'is-4' }
  ];
  /* 기타 — 공연·티켓 / 앨범·포카 / 굿즈 / 소통·구독 어디에도 속하지 않는 지출.
     저장 키는 예전 직접입력('custom')을 그대로 써서 이미 저장된 지출도 같은 '기타'로 읽고,
     막대 그래프·최근 지출·통합 검색 어디서나 '기타' 한 이름으로 보여 준다 */
  const ETC_KEY = 'custom';
  const ETC_CAT = { key: ETC_KEY, label: '기타', cls: 'is-5' };
  function catOf(s) {
    return CATS.find(c => c.key === (s || {}).cat) || ETC_CAT;
  }
  const STORE_KEY = 'fan-archive-v2';
  const APP_VERSION = '1.0.7';
  /* 문의 메일 릴레이 — Google Apps Script 웹앱(animalzip28@gmail.com · 액세스: 모든 사용자).
     앱은 이 주소로 POST 만 하고, 스크립트가 cs.soso@daum.net 으로 메일을 보낸다. */
  const INQUIRY_ENDPOINT = 'https://script.google.com/macros/s/AKfycbwknYH05MP4yAiC0LU98z6QTCpwTXtij4mgTa1dRPvDbYkq5s7RqqUDqLzssf5nWlNP/exec';

  /* 소통 어플 정기결제 — 앱 선택지 · 알림 시점(1일 전 기본) */
  const SUB_APPS = ['버블', '프롬', '위버스 DM'];
  /* 소통 앱 자체 아이콘 A안 — 지원 앱은 이름으로, 그 외(직접입력)는 ＋ 폴백 */
  const SUB_ICON = { '버블': 'bubble', '프롬': 'fromm', '위버스 DM': 'weverse' };
  const subIconOf = name => SUB_ICON[String(name || '').trim().replace(/\s+/g, ' ')] || 'custom';
  /* 오프 티켓 유형 — 콘서트만이 아니라 팬미팅·기타 오프라인 행사도 담는다 */
  const TK_KINDS = ['콘서트', '팬미팅', '기타'];
  const LEADS = [0, 1, 3, 7];
  const leadLabel = v => (Number(v) === 0 ? '당일' : `${Number(v)}일 전`);
  /* 저장소에 구독 정보가 아예 없던 v3 사본을 열었을 때 채워 넣는 기본 구독
     — 결제일은 매월 1일·18일이라 오늘 기준 D-day 가 알아서 다시 계산된다 */
  const SEED_SUBS = {
    a1: [
      { id: 'sub1', app: '버블', amount: 4500, dayOfMonth: 1 },
      { id: 'sub2', app: '프롬', amount: 6000, dayOfMonth: 18 }
    ],
    a2: [
      { id: 'ksub1', app: '버블', amount: 4500, dayOfMonth: 15 }
    ]
  };

  /* 샘플 기록의 날짜는 실제 오늘 기준 이번 달 1일~오늘로 옮겨 담는다.
     (예전처럼 2026-11 에 고정해 두면 12월에 앱을 열었을 때 달력·가계부가 비어 보인다) */
  const SEED_Y = APP_TODAY.getFullYear();
  const SEED_M = APP_TODAY.getMonth();
  const SEED_SPAN = Math.max(1, APP_TODAY.getDate());
  const seedDate = iso => `${SEED_Y}-${String(SEED_M + 1).padStart(2, '0')}-${String(((Number(String(iso).slice(8, 10)) - 1) % SEED_SPAN) + 1).padStart(2, '0')}`;
  /* 같은 날로 모인 샘플은 숫자를 더하고 메모는 이어 붙인다 */
  function addSeedRecord(records, d, r, note) {
    const prev = records[d];
    records[d] = normRecord(prev
      ? {
          msg: prev.msg + (r.msg || 0), photo: prev.photo + (r.photo || 0),
          live: prev.live + (r.voice || 0) + (r.live || 0),
          h: r.h, ch: r.ch,
          note: [prev.note, note].filter(Boolean).join(' / ')
        }
      : { msg: r.msg, photo: r.photo, voice: r.voice, live: r.live, h: r.h, ch: r.ch, note: note || '' });
  }

  /* 샘플 기록 — 합계 소통 142 · 사진 24 · 라이브 방송 9 (보이스 7 + 라이브 2) */
  const SEED = [
    { d: '2026-11-01', msg: 6,  photo: 1, voice: 0, live: 0, h: 23, ch: 'bubble' },
    { d: '2026-11-02', msg: 4,  photo: 0, voice: 0, live: 0, h: 22, ch: 'from' },
    { d: '2026-11-03', msg: 7,  photo: 1, voice: 0, live: 0, h: 23, ch: 'bubble' },
    { d: '2026-11-05', msg: 5,  photo: 0, voice: 0, live: 0, h: 23, ch: 'bubble' },
    { d: '2026-11-06', msg: 12, photo: 3, voice: 1, live: 0, h: 23, ch: 'bubble' },
    { d: '2026-11-08', msg: 9,  photo: 1, voice: 0, live: 0, h: 22, ch: 'from' },
    { d: '2026-11-10', msg: 6,  photo: 1, voice: 0, live: 0, h: 23, ch: 'bubble' },
    { d: '2026-11-11', msg: 8,  photo: 1, voice: 0, live: 0, h: 23, ch: 'bubble' },
    { d: '2026-11-12', msg: 5,  photo: 0, voice: 0, live: 0, h: 23, ch: 'from' },
    { d: '2026-11-13', msg: 11, photo: 2, voice: 1, live: 0, h: 23, ch: 'bubble' },
    { d: '2026-11-14', msg: 14, photo: 5, voice: 2, live: 1, h: 22, ch: 'bubble' },
    { d: '2026-11-15', msg: 7,  photo: 0, voice: 0, live: 0, h: 23, ch: 'from' },
    { d: '2026-11-18', msg: 4,  photo: 0, voice: 0, live: 0, h: 21, ch: 'bubble' },
    { d: '2026-11-20', msg: 13, photo: 4, voice: 1, live: 0, h: 23, ch: 'bubble' },
    { d: '2026-11-23', msg: 3,  photo: 0, voice: 0, live: 0, h: 20, ch: 'from' },
    { d: '2026-11-24', msg: 5,  photo: 0, voice: 0, live: 0, h: 22, ch: 'bubble' },
    { d: '2026-11-27', msg: 10, photo: 2, voice: 1, live: 0, h: 23, ch: 'bubble' },
    { d: '2026-11-28', msg: 13, photo: 3, voice: 1, live: 1, h: 22, ch: 'bubble' }
  ];
  const NOTES = {
    '2026-11-06': '새 앨범 〈SCOPE〉 공개일. 콘서트에서 처음 들을 곡들 생각하며 잤다.',
    '2026-11-14': '오프라인 콘서트 예매 성공! R구역 3열이라니.',
    '2026-11-20': '프롬에서 처음으로 이름 불러줘서 심장 내려앉음.',
    '2026-11-28': '라이브 앙코르 떼창. 다음 콘서트가 더 기대된다.'
  };

  /* 샘플 기록 — IDOL(가상 4인조) · 합계 소통 62 · 사진 10 · 라이브 방송 5 (보이스 4 + 라이브 1) */
  const IDOL_SEED = [
    { d: '2026-11-03', msg: 5,  photo: 1, voice: 0, live: 0, h: 22, ch: 'bubble' },
    { d: '2026-11-07', msg: 8,  photo: 2, voice: 1, live: 0, h: 23, ch: 'bubble' },
    { d: '2026-11-11', msg: 4,  photo: 0, voice: 0, live: 1, h: 20, ch: 'from' },
    { d: '2026-11-15', msg: 9,  photo: 1, voice: 0, live: 0, h: 23, ch: 'bubble' },
    { d: '2026-11-19', msg: 6,  photo: 1, voice: 1, live: 0, h: 22, ch: 'from' },
    { d: '2026-11-23', msg: 11, photo: 3, voice: 0, live: 0, h: 23, ch: 'bubble' },
    { d: '2026-11-27', msg: 7,  photo: 0, voice: 1, live: 1, h: 21, ch: 'bubble' },
    { d: '2026-11-29', msg: 12, photo: 2, voice: 1, live: 0, h: 23, ch: 'bubble' }
  ];
  const IDOL_NOTES = {
    '2026-11-07': '미니 2집 〈BLOOM〉 하이라이트 메들리 라이브.',
    '2026-11-23': '팬미팅 2차 예매 성공. A구역 5열.',
    '2026-11-29': '멤버별 프롬 편지 — 네 명 다 다른 톤이라 골라 듣는 재미.'
  };

  /* ── 연간 샘플 ────────────────────────────────────────────
     '연말 총결산'은 1년치 기록이 있어야 제 모양이 나온다.
     이번 달은 위 SEED(가장 최근 달)가 맡고, 지난 달들은 아래 표로 옅게 채운다.
     [날짜, 소통, 사진, 라이브] — 실제 공연 날짜(STAR 티켓)에는 그날 기록을 겹쳐 둔다. */
  const YEAR_SEED = [
    ['2025-07-05', 6, 1, 0], ['2025-07-19', 4, 0, 0],
    ['2025-08-09', 9, 2, 0], ['2025-08-23', 5, 1, 1],
    ['2025-09-06', 7, 0, 0], ['2025-09-27', 11, 3, 1],
    ['2025-10-04', 6, 1, 0], ['2025-10-18', 8, 2, 0],
    ['2025-11-08', 5, 0, 0], ['2025-11-22', 9, 2, 1],
    ['2025-12-06', 7, 1, 0], ['2025-12-20', 13, 4, 1], ['2025-12-27', 6, 1, 0],

    ['2026-01-05', 4, 0, 0], ['2026-01-17', 7, 1, 0], ['2026-01-28', 5, 1, 0],
    ['2026-02-07', 6, 1, 0], ['2026-02-13', 8, 2, 0], ['2026-02-14', 12, 4, 1], ['2026-02-21', 5, 0, 0],
    ['2026-03-03', 5, 0, 0], ['2026-03-14', 8, 2, 1], ['2026-03-25', 4, 0, 0],
    ['2026-04-09', 6, 1, 0], ['2026-04-18', 9, 2, 0],
    ['2026-05-02', 5, 0, 0], ['2026-05-15', 7, 1, 1], ['2026-05-30', 12, 4, 1],
    ['2026-06-06', 6, 1, 0], ['2026-06-13', 11, 3, 1], ['2026-06-20', 5, 0, 0], ['2026-06-27', 7, 1, 0],
    ['2026-07-04', 6, 1, 0], ['2026-07-05', 4, 0, 0], ['2026-07-06', 7, 1, 1],
    ['2026-07-07', 5, 0, 0], ['2026-07-08', 9, 2, 0], ['2026-07-09', 6, 1, 0],
    ['2026-08-08', 10, 2, 1], ['2026-08-15', 6, 1, 0], ['2026-08-16', 5, 0, 0],
    ['2026-08-22', 13, 4, 1], ['2026-08-23', 7, 1, 0], ['2026-08-29', 6, 1, 0],
    ['2026-09-05', 5, 0, 0], ['2026-09-12', 8, 2, 0], ['2026-09-19', 6, 1, 0], ['2026-09-26', 5, 0, 0],
    ['2026-10-03', 7, 1, 0], ['2026-10-10', 9, 2, 1], ['2026-10-11', 5, 0, 0],
    ['2026-10-17', 6, 1, 0], ['2026-10-24', 11, 3, 0], ['2026-10-25', 4, 0, 0], ['2026-10-31', 6, 1, 0],
    ['2026-11-01', 4, 0, 0], ['2026-11-08', 9, 2, 0], ['2026-11-14', 12, 3, 1], ['2026-11-28', 8, 2, 0]
  ];

  /* ── 기본 상태 ──────────────────────────────────────────
     최애는 배열(artists)로 다룬다. 첫 번째가 무료 기본, 두 번째부터는 PRO.
     fav·color·records·goods·spends·tickets 는 “지금 보고 있는 최애”의 실시간 사본이다. */
  function starArtist() {
    const records = {};
    YEAR_SEED.forEach(([d, msg, photo, live]) => {
      if (new Date(`${d}T00:00:00`) > APP_TODAY) return;   /* 아직 오지 않은 날은 담지 않는다 */
      addSeedRecord(records, d, { msg, photo, live, h: 23, ch: 'bubble' }, '');
    });
    SEED.forEach(r => addSeedRecord(records, seedDate(r.d), r, NOTES[r.d] || ''));
    return {
      id: 'a1', name: 'STAR', kind: '솔로 아티스트', since: '2025-06-28', birth: '2004-12-14', photo: null,
      hex: '#5B4BFF', budget: 250000, records,
      goods: [
        { name: '앨범 〈SCOPE〉 A ver. 포카', owned: true },
        { name: '콘서트 MD — 후디', owned: false },
        { name: '응원봉 ver.2', owned: true },
        { name: '시즌그리팅 2027', owned: false }
      ],
      subscriptions: SEED_SUBS.a1.map(s => Object.assign({}, s)),
      spends: [
        { id: 's1', cat: 'show',  name: 'STAR SCOPE 예매',      amount: 96000, date: seedDate('2026-11-06') },
        { id: 's2', cat: 'album', name: '앨범 〈SCOPE〉 3종',    amount: 58000, date: seedDate('2026-11-11') },
        { id: 's3', cat: 'goods', name: '응원봉 ver.2 · 슬로건', amount: 30000, date: seedDate('2026-11-14') },
        { id: 's4', cat: 'album', name: '데뷔 앨범 LP (재입고)', amount: 42000, date: '2026-09-12' },
        { id: 's5', cat: 'goods', name: '시즌그리팅 2026',       amount: 18000, date: '2026-10-03' }
      ],
      tickets: [{
        id: 't1', date: '2026-12-09', time: '19:30', kind: '콘서트',
        title: 'STAR 1st CONCERT — STAR SCOPE',
        venue: 'KSPO DOME · 서울 올림픽공원',
        zone: 'R', row: '3', seat: '12',
        memo: '중앙 무대 정면, 스크린 한눈에',
        review: '3년 기다린 첫 단독 콘서트. R구역 3열은 무대가 정면으로 꽉 들어왔고, 앙코르에서 〈SCOPE〉 풀버전을 다 들었다.',
        setlist: '01. SCOPE\n02. Night Drive\n03. (앙코르) SCOPE — Full',
        photos: []
      }, {
        /* 다녀온 공연 — 예정/다녀온 두 그룹을 보여 주기 위한 샘플
           공연장별 후기(#sheet-venues)가 공연장 묶음·방문 횟수·최신순으로 정리할 수 있게
           여러 공연장을 오간 기록을 함께 둔다 (KSPO DOME 3 · 블루스퀘어 2 · 올림픽홀 1 · 공연장 미정 1) */
        id: 't0', date: '2026-08-22', time: '18:00', kind: '콘서트',
        title: 'STAR FAN CONCERT — SCOPE PREVIEW',
        venue: '블루스퀘어 마스터카드홀 · 서울',
        zone: 'A', row: '2', seat: '7',
        memo: '2열 한가운데, 무대와 눈이 마주친 날',
        review: '데뷔 2년 만의 첫 팬콘. 수록곡을 처음으로 라이브로 들었고, 앙코르 〈Night Drive〉는 두 번 했다.',
        setlist: '01. Night Drive\n02. SCOPE (Preview)\n03. (앙코르) Night Drive',
        photos: []
      }, {
        id: 't2', date: '2026-11-08', time: '17:00', kind: '콘서트',
        title: 'STAR 〈SCOPE〉 TOUR — SEOUL ENCORE',
        venue: 'KSPO DOME · 서울 올림픽공원',
        zone: 'S', row: '2', seat: '14',
        memo: '투어 마지막 날, 3층까지 다 들썩인 앙코르',
        review: '투어 피날레. 〈SCOPE〉 풀버전에 떼창이 붙었고, 3층에서도 무대가 한눈에 들어왔다.',
        setlist: '01. SCOPE\n02. Night Drive\n03. (앙코르) SCOPE — Full',
        photos: []
      }, {
        id: 't3', date: '2026-02-14', time: '19:00', kind: '콘서트',
        title: 'STAR VALENTINE FANCON — SCOPE IN LOVE',
        venue: 'KSPO DOME · 서울 올림픽공원',
        zone: 'S', row: '1', seat: '6',
        memo: '발렌타인 팬콘, 발라드 무대가 제일 좋았다',
        review: '조명이 내려오고 발라드 두 곡을 이어 부르던 장면이 아직도 남아 있다.',
        setlist: '01. Petal\n02. SCOPE (Ballad ver.)\n03. (앙코르) Night Drive',
        photos: []
      }, {
        id: 't6', date: '2025-12-20', time: '18:30', kind: '콘서트',
        title: 'STAR YEAR-END LIVE — SCOPE ON ICE',
        venue: 'KSPO DOME · 서울 올림픽공원',
        zone: 'R', row: '1', seat: '4',
        memo: '첫 체조경기장, 오픈 무대가 넓어서 놀랐다',
        review: '입덕하고 처음 간 대형 공연. 무대가 사방으로 열려서 어디서 봐도 정면이었다.',
        setlist: '01. SCOPE\n02. Snow Light\n03. (앙코르) Night Drive',
        photos: []
      }, {
        id: 't4', date: '2026-06-13', time: '20:00', kind: '콘서트',
        title: 'STAR ACOUSTIC NIGHT — SCOPE OFF',
        venue: '블루스퀘어 마스터카드홀 · 서울',
        zone: 'A', row: '1', seat: '3',
        memo: '기타 하나로 다시 들은 〈SCOPE〉',
        review: '어쿠스틱 편곡만 모은 공연. 1열이라 숨소리까지 들려서 계속 웃었다.',
        setlist: '01. SCOPE (Acoustic)\n02. Petal (Acoustic)',
        photos: []
      }, {
        id: 't5', date: '2026-05-30', time: '19:00', kind: '팬미팅',
        title: 'STAR BIRTHDAY FANMEETING — 22',
        venue: '올림픽홀 · 서울',
        zone: 'B', row: '4', seat: '12',
        memo: '생일 맞아 이름 불러 준 날',
        review: '생일 파티 무대에서 팬들이 준비한 영상을 보고 한참 말이 없었다.',
        setlist: '01. Happy Birthday (Live)\n02. SCOPE (Short)',
        photos: []
      }, {
        id: 't7', date: '2025-09-27', time: '14:00', kind: '기타',
        title: 'STAR 데뷔 100일 팬사인회',
        venue: '',
        zone: '', row: '', seat: '',
        memo: '장소를 안 적어 뒀던 첫 오프라인',
        review: '줄 서서 한 시간, 사인 받는 30초가 제일 길고 짧았다.',
        setlist: '',
        photos: []
      }]
    };
  }

  /* 두 번째 최애 — 실존 인물이 아닌 가상의 4인조 그룹. PRO 화면·전환 데모용 */
  function idolArtist() {
    const records = {};
    IDOL_SEED.forEach(r => addSeedRecord(records, seedDate(r.d), r, IDOL_NOTES[r.d] || ''));
    return {
      id: 'a2', name: 'IDOL', kind: '4인조 그룹', since: '2026-03-14', birth: '2003-12-05', photo: null,
      hex: '#0E7A5F', budget: 200000, records,
      goods: [
        { name: '미니 2집 〈BLOOM〉 포토카드 (4종)', owned: true },
        { name: '팬미팅 MD — 티셔츠', owned: false },
        { name: '멤버별 응원 슬로건', owned: true }
      ],
      subscriptions: SEED_SUBS.a2.map(s => Object.assign({}, s)),
      spends: [
        { id: 'k1', cat: 'show',  name: 'IDOL 팬미팅 2차 예매', amount: 52000, date: seedDate('2026-11-05') },
        { id: 'k2', cat: 'goods', name: '응원봉 · 슬로건 세트',  amount: 12000, date: seedDate('2026-11-12') },
        { id: 'k3', cat: 'album', name: '미니 2집 〈BLOOM〉 3종', amount: 34000, date: '2026-10-21' },
        { id: 'k4', cat: 'show',  name: 'IDOL 1ST FANMEETING 예매', amount: 88000, date: '2026-08-09' }
      ],
      tickets: [{
        id: 'k5', date: '2026-12-20', time: '19:00', kind: '팬미팅',
        title: 'IDOL 1ST FANMEETING — BLOOM',
        venue: '올림픽홀 · 서울',
        zone: 'A', row: '5', seat: '8',
        memo: '무대 중앙에서 3열 정도 뒤',
        review: '네 멤버 유닛 무대가 두 번. 앙코르에서 〈BLOOM〉 풀버전.',
        setlist: '01. BLOOM\n02. Petal\n03. (앙코르) BLOOM — Full',
        photos: []
      }]
    };
  }
  function artistFav(a) { return { name: a.name, kind: a.kind, since: a.since, birth: a.birth, photo: a.photo }; }

  function defaults() {
    const artists = [starArtist(), idolArtist()];
    return {
      artists,
      activeId: artists[0].id,
      pro: { enabled: false, plan: 'yearly', promo: '' },
      report: { template: 'simple', watermark: true },
      settings: { reminder: true, monthly: false, billingAlert: true, billingLead: 1 },
      inquiries: [],
      noticesRead: false,
      lastBackup: null,
      fav: artistFav(artists[0]),
      color: { hex: artists[0].hex },
      budget: artists[0].budget,
      records: artists[0].records,
      goods: artists[0].goods,
      spends: artists[0].spends,
      tickets: artists[0].tickets,
      subscriptions: artists[0].subscriptions
    };
  }

  const state = {
    month: { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() },
    /* 가계부가 보고 있는 달 — 달력(state.month)과 따로 움직인다. 화살표·스와이프로만 바뀐다 */
    spendMonth: { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() },
    /* 연간 통합 지출(PRO)이 보는 해 — 화살표·스와이프로 바꾼다 */
    unifiedYear: APP_TODAY.getFullYear(),
    reportMonth: { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() },
    reportScope: 'month',   /* 월말정산('month') ↔ 연말 총결산('year') */
    reportYear: APP_TODAY.getFullYear(),
    selected: null
  };
  /* 화면 접기/펴기 — 저장하지 않는 임시 UI 상태 */
  const ui = { pastAll: false, spendsAll: false, pastYear: 'all' };
  const PAST_PREVIEW = 2;
  const SPEND_PREVIEW = 4;
  function moreBtn(kind, total, open) {
    return `<button class="listmore${open ? ' is-open' : ''}" type="button" data-more="${kind}" aria-expanded="${open ? 'true' : 'false'}">
      <span>${open ? '접기' : `전체 보기 (${total}건)`}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-down"/></svg>
    </button>`;
  }
  Object.assign(state, defaults());

  /* ── 최애 전환 ────────────────────────────────────────── */
  const isPro = () => !!(state.pro && state.pro.enabled);
  const artistIndex = a => state.artists.indexOf(a);
  const isLocked = a => !isPro() && artistIndex(a) > 0;
  function activeArtist() {
    return state.artists.find(a => a.id === state.activeId) || state.artists[0];
  }
  /* 지금 화면의 값들을 활성 최애에 되썼기 */
  function flushActive() {
    const a = activeArtist();
    if (!a) return;
    a.name = state.fav.name; a.kind = state.fav.kind;
    a.since = state.fav.since; a.birth = state.fav.birth; a.photo = state.fav.photo;
    a.hex = state.color.hex; a.budget = state.budget;
    a.records = state.records; a.goods = state.goods; a.spends = state.spends; a.tickets = state.tickets;
    a.subscriptions = state.subscriptions;
  }
  /* 선택한 최애를 화면의 실시간 값들로 불러오기 */
  function loadArtist(a) {
    if (!a) return;
    state.activeId = a.id;
    state.fav = artistFav(a);
    state.color = { hex: a.hex };
    state.budget = a.budget;
    state.records = a.records;
    state.goods = a.goods;
    state.spends = a.spends;
    state.tickets = a.tickets;
    state.subscriptions = a.subscriptions || [];
  }

  /* ── 저장 ─────────────────────────────────────────────── */
  let storageOK = true;
  function normalizeSub(s, i) {
    return {
      id: (s && s.id) || `sub${Date.now()}-${i}`,
      app: String((s && s.app) || '버블').slice(0, 12),
      amount: Math.max(0, Number(s && s.amount) || 0),
      dayOfMonth: Math.max(1, Math.min(31, Number(s && s.dayOfMonth) || 1))
    };
  }
  function normalizeArtist(a, i) {
    const id = a.id || `a${i + 1}`;
    /* 구독 정보가 없는 예전 v3 사본 → 그 최애의 기본 구독으로 안전하게 채운다 (빈 배열은 그대로 존중) */
    const subs = a.subscriptions == null
      ? (SEED_SUBS[id] || []).map(s => Object.assign({}, s))
      : (Array.isArray(a.subscriptions) ? a.subscriptions : []).map(normalizeSub);
    const records = {};
    Object.keys(a.records && typeof a.records === 'object' ? a.records : {}).forEach(k => {
      records[k] = normRecord(a.records[k]);
    });
    return {
      id,
      /* '초기화 후 새로 시작' 직후의 빈 이름·빈 활동 분야는 그대로 둔다 —
         앱을 껐다 켜도 샘플 이름(STAR)으로 되살아나지 않게 */
      name: typeof a.name === 'string' ? a.name : 'STAR',
      kind: typeof a.kind === 'string' ? a.kind : '아티스트',
      since: a.since || '2025-01-01',
      birth: a.birth || '',
      photo: a.photo || null,
      hex: isHex(a.hex) ? a.hex : '#5B4BFF',
      budget: Number(a.budget) || 200000,
      records,
      goods: Array.isArray(a.goods) ? a.goods : [],
      spends: Array.isArray(a.spends) ? a.spends : [],
      tickets: (Array.isArray(a.tickets) ? a.tickets : []).map(normTicket),
      subscriptions: subs
    };
  }
  /* 구버전 저장소에 남은 '01 SCOPE'(번호 뒤 점 없음)를 '01. SCOPE' 로 — 읽을 때 점만 채운다.
     사용자가 직접 매긴 번호는 그대로 두고, 점이 빠진 번호 뒤에만 점을 붙인다. */
  function dotSetlist(raw) {
    return String(raw || '').replace(/\r\n?/g, '\n').split('\n')
      .map(line => line.replace(/^\s*(\d+)\s+(?=[^\s.])/, '$1. '))
      .join('\n');
  }
  /* 예전 티켓(시야 메모 · 사진 1장)을 후기 · 인증샷 구조로 보정 */
  function normTicket(t) {
    const out = Object.assign({}, t);
    out.kind = TK_KINDS.indexOf(t.kind) >= 0 ? t.kind : (t.kind === '기타 오프' ? '기타' : '콘서트');
    out.photos = Array.isArray(t.photos) ? t.photos.filter(Boolean) : (t.photo ? [t.photo] : []);
    out.memo = t.memo || '';
    out.review = t.review || '';
    out.setlist = dotSetlist(t.setlist);
    delete out.sight;
    delete out.photo;
    return out;
  }
  /* 설정 병합 — 새 알림 항목이 없는 예전 저장소도 기본값으로 채운다 */
  function mergeSettings(raw) {
    const s = Object.assign({ reminder: true, monthly: false, billingAlert: true, billingLead: 1 }, raw || {});
    s.billingAlert = s.billingAlert !== false;
    s.billingLead = LEADS.includes(Number(s.billingLead)) ? Number(s.billingLead) : 1;
    return s;
  }
  function load() {
    let saved = null, migrated = false;
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (e) { saved = null; }
    if (!saved) return;
    let seededSubs = false;
    if (Array.isArray(saved.artists) && saved.artists.length) {
      seededSubs = saved.artists.some(a => a && typeof a === 'object' && a.subscriptions == null);
      state.artists = saved.artists.map(normalizeArtist);
      if (saved.pro && typeof saved.pro === 'object') state.pro = Object.assign({ enabled: false, plan: 'yearly' }, saved.pro);
      if (saved.report && typeof saved.report === 'object') {
        state.report = Object.assign({ template: 'simple', watermark: true }, saved.report);
        /* 예전 저장소의 폴라로이드 카드는 파스텔 그라데이션으로 이어 받는다 */
        if (REPORT_TPLS.indexOf(state.report.template) < 0) state.report.template = state.report.template === 'polaroid' ? 'gradient' : 'simple';
      }
      if (saved.settings) state.settings = mergeSettings(saved.settings);
    } else if (saved.fav) {
      /* v2(단일 최애) 저장소 → 첫 번째 아티스트로 이월 (기존 기록 보존) */
      migrated = true;
      const a = state.artists[0];
      a.name = saved.fav.name || a.name;
      a.kind = saved.fav.kind || a.kind;
      a.since = saved.fav.since || a.since;
      a.birth = saved.fav.birth || a.birth;
      a.photo = saved.fav.photo || null;
      a.hex = (saved.color && isHex(saved.color.hex)) ? saved.color.hex : a.hex;
      a.budget = Number(saved.budget) || a.budget;
      a.records = {};
      Object.keys(saved.records || {}).forEach(k => { a.records[k] = normRecord(saved.records[k]); });
      a.goods = saved.goods || a.goods;
      a.spends = saved.spends || a.spends;
      a.tickets = (saved.tickets || a.tickets).map(normTicket);
      if (saved.settings) state.settings = mergeSettings(saved.settings);
    } else return;
    const ids = state.artists.map(a => a.id);
    if (Array.isArray(saved.inquiries)) state.inquiries = saved.inquiries;
    state.noticesRead = !!saved.noticesRead;
    state.lastBackup = isIsoDate(saved.lastBackup) ? saved.lastBackup : null;
    state.activeId = ids.includes(saved.activeId) ? saved.activeId : state.artists[0].id;
    if (!isPro() && state.activeId !== state.artists[0].id) state.activeId = state.artists[0].id;
    loadArtist(activeArtist());
    if (migrated || seededSubs) persist(); /* 저장소도 v3 구조로 올려 둔다 */
  }
  function persist() {
    if (!storageOK) return;
    flushActive();
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        version: 3,
        artists: state.artists, activeId: state.activeId,
        pro: state.pro, report: state.report, settings: state.settings,
        inquiries: state.inquiries, noticesRead: state.noticesRead, lastBackup: state.lastBackup,
        /* v2 호환 사본 — 지금 보고 있는 최애의 값 */
        fav: state.fav, color: state.color, budget: state.budget,
        records: state.records, goods: state.goods, spends: state.spends, tickets: state.tickets,
        subscriptions: state.subscriptions
      }));
    } catch (e) { storageOK = false; }
  }

  /* ── 유틸 ─────────────────────────────────────────────── */
  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));
  const pad = n => String(n).padStart(2, '0');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* 한국어 조사 — 이름 끝 글자의 받침에 따라 '와/과'를 고른다.
     끝의 공백·이모지·문장부호는 건너뛰고 마지막 글자를 본다.
     승민 → 승민과 · 정인이 🦊 → 정인이와 · 피클 → 피클과 · 짱구 → 짱구와 */
  function josaWaGwa(name) {
    const chars = Array.from(String(name == null ? '' : name));
    let last = '';
    for (let i = chars.length - 1; i >= 0; i--) {
      const ch = chars[i];
      if (/\p{Extended_Pictographic}/u.test(ch)) continue;
      if (/[\p{L}\p{N}]/u.test(ch)) { last = ch; break; }
    }
    if (!last) return '와';
    const code = last.codePointAt(0);
    /* 한글 음절 — 종성 인덱스가 0이면 받침 없음 */
    if (code >= 0xAC00 && code <= 0xD7A3) return (code - 0xAC00) % 28 !== 0 ? '과' : '와';
    /* 숫자는 한글 읽기 끝소리로: 영·일·삼·육·칠·팔은 받침이 있다 */
    if (/[0-9]/.test(last)) return '013678'.includes(last) ? '과' : '와';
    /* 로마자는 받침으로 끝나는 소리(l·m·n·r 등)만 '과' */
    if (/[A-Za-z]/.test(last)) return 'bcdgklmnptvxz'.includes(last.toLowerCase()) ? '과' : '와';
    return '와';
  }
  const ymd = dt => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  const keyOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
  const ymLabel = (y, m) => `${y}.${pad(m + 1)}`;
  const parseDay = str => new Date(`${str}T00:00:00`);
  const dayDiff = (a, b) => Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
  const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
  const won = n => `₩${Number(n || 0).toLocaleString('ko-KR')}`;
  const md = str => `${Number(str.slice(5, 7))}.${str.slice(8, 10)}`;
  const initialOf = name => (String(name || 'N').trim().charAt(0) || 'N').toUpperCase();
  /* 시각적 글자(그래핌 클러스터) 단위 — 이모지·결합 문자를 한 글자로 센다.
     '피클 🥒💚'는 피·클·공백·🥒·💚 로 5자, '👨‍👩‍👧'처럼 붙은 이모지도 1자. */
  const graphemes = (() => {
    let seg = null;
    try { if (typeof Intl !== 'undefined' && Intl.Segmenter) seg = new Intl.Segmenter('ko', { granularity: 'grapheme' }); } catch (e) { seg = null; }
    return str => {
      const s = String(str == null ? '' : str);
      return seg ? Array.from(seg.segment(s), part => part.segment) : Array.from(s);
    };
  })();
  const NAME_MAX = 10;   /* 최애 이름 — 눈에 보이는 글자 기준 10자 */

  /* 날짜·시각 텍스트 입력 (YYYY.MM.DD / HH:MM) */
  const isIsoDate = str => /^\d{4}-\d{2}-\d{2}$/.test(String(str || ''));
  const fmtDot = iso => isIsoDate(iso) ? iso.replace(/-/g, '.') : '';
  function parseDot(str) {
    const m = String(str || '').trim().match(/^(\d{4})[.\-/]?(\d{1,2})[.\-/]?(\d{1,2})$/);
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return `${y}-${pad(mo)}-${pad(d)}`;
  }
  /* 입력하는 동안 자동 구분자 — 지우는 중(delete)에는 손대지 않는다 */
  function autoDot(el, e) {
    if (e && e.inputType && e.inputType.startsWith('delete')) return;
    const d = el.value.replace(/[^0-9]/g, '').slice(0, 8);
    let out = d;
    if (d.length > 6) out = `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6)}`;
    else if (d.length > 4) out = `${d.slice(0, 4)}.${d.slice(4)}`;
    if (el.value !== out) el.value = out;
  }
  function autoClock(el, e) {
    if (e && e.inputType && e.inputType.startsWith('delete')) return;
    const d = el.value.replace(/[^0-9]/g, '').slice(0, 4);
    const out = d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
    if (el.value !== out) el.value = out;
  }
  function parseClock(str) {
    const m = String(str || '').trim().match(/^(\d{1,2})[:.\s]?(\d{2})?$/);
    if (!m) return null;
    const h = Number(m[1]), mi = Number(m[2] || 0);
    if (h > 23 || mi > 59) return null;
    return `${pad(h)}:${pad(mi)}`;
  }

  /* ── 테마 ─────────────────────────────────────────────── */
  function hexToRgb(h) {
    let s = String(h).replace('#', '');
    if (s.length === 3) s = s.split('').map(c => c + c).join('');
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  }
  function toHex(rgb) { return '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join(''); }
  function mixWhite(hex, amount) {
    const [r, g, b] = hexToRgb(hex);
    return toHex([r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount]);
  }
  function luminance(hex) {
    const [r, g, b] = hexToRgb(hex).map(v => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const isHex = v => /^#[0-9a-fA-F]{6}$/.test(String(v || ''));

  function applyTheme() {
    const hex = isHex(state.color.hex) ? state.color.hex.toLowerCase() : '#5b4bff';
    const preset = PRESETS.find(p => p.hex.toLowerCase() === hex);
    const soft = preset ? preset.soft : mixWhite(hex, 0.92);
    const line = preset ? preset.line : mixWhite(hex, 0.78);
    const root = document.documentElement.style;
    root.setProperty('--accent', hex);
    root.setProperty('--accent-soft', soft);
    root.setProperty('--accent-line', line);
    root.setProperty('--on-accent', luminance(hex) > 0.62 ? '#0E0F13' : '#FFFFFF');
    $('#swatch-hex').textContent = hex.toUpperCase();
    $('#pf-hex').textContent = hex.toUpperCase();
    const pfSw = $('#pf-swatch');
    if (pfSw) pfSw.style.background = hex;
    $$('#pf-presets .cc').forEach(b => b.classList.toggle('is-on', b.dataset.hex === hex));
  }

  /* ── 토스트 ───────────────────────────────────────────── */
  let toastTimer = null;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-on'), 2100);
  }

  /* ── 계산 ─────────────────────────────────────────────── */
  function monthRecords(y, m) {
    const prefix = `${y}-${pad(m + 1)}-`;
    return Object.entries(state.records)
      .filter(([d]) => d.startsWith(prefix))
      .map(([d, r]) => Object.assign({ d }, r))
      .sort((a, b) => a.d.localeCompare(b.d));
  }
  function streakOf(recs, y, m) {
    const set = new Set(recs.map(r => Number(r.d.slice(8))));
    let best = 0, cur = 0;
    const last = daysInMonth(y, m);
    for (let d = 1; d <= last; d++) { if (set.has(d)) { cur++; best = Math.max(best, cur); } else cur = 0; }
    return best;
  }
  function computeMonth(y, m) {
    const recs = monthRecords(y, m);
    const total = daysInMonth(y, m);
    const wdCount = [0, 0, 0, 0, 0, 0, 0];
    const wdMsg = [0, 0, 0, 0, 0, 0, 0];
    const hourMsg = {};
    recs.forEach(r => {
      const w = parseDay(r.d).getDay();
      wdCount[w]++;
      wdMsg[w] += r.msg || 0;
      hourMsg[r.h] = (hourMsg[r.h] || 0) + (r.msg || 0);
    });
    const peakWd = wdCount.reduce((best, c, i) => (c > wdCount[best] || (c === wdCount[best] && wdMsg[i] > wdMsg[best])) ? i : best, 0);
    let peakHour = 23, bestScore = -1;
    Object.keys(hourMsg).forEach(h => { if (hourMsg[h] > bestScore) { bestScore = hourMsg[h]; peakHour = Number(h); } });
    const sums = { msg: 0, photo: 0, live: 0 };
    recs.forEach(r => TYPES.forEach(t => { sums[t.key] += r[t.key] || 0; }));
    const byMsg = recs.slice().sort((a, b) => (b.msg - a.msg) || (b.photo - a.photo));
    const weekend = recs.filter(r => [0, 6].includes(parseDay(r.d).getDay())).length;
    return {
      recs, total, days: recs.length,
      pct: total ? Math.round((recs.length / total) * 100) : 0,
      streak: streakOf(recs, y, m), sums, wdCount, wdMsg, peakWd, peakHour,
      best: byMsg[0] || null, weekend
    };
  }
  /* ── 연말 총결산 ────────────────────────────────────────
     한 해의 기록을 한 장으로 — 방문 일수 · 최장 연속 · 소통/사진/라이브 합계 ·
     가장 뜨거웠던 달 · 가장 뜨거운 요일 · 다녀온 공연 수. */
  const isYearReport = () => state.reportScope === 'year';
  const isLeapYear = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  function yearRecords(y) {
    const prefix = `${y}-`;
    return Object.entries(state.records)
      .filter(([d]) => d.startsWith(prefix))
      .map(([d, r]) => Object.assign({ d }, r))
      .sort((a, b) => a.d.localeCompare(b.d));
  }
  function computeYear(y) {
    const recs = yearRecords(y);
    const total = isLeapYear(y) ? 366 : 365;
    const wdCount = [0, 0, 0, 0, 0, 0, 0];
    const wdMsg = [0, 0, 0, 0, 0, 0, 0];
    const monthDays = new Array(12).fill(0);
    const monthMsg = new Array(12).fill(0);
    const sums = { msg: 0, photo: 0, live: 0 };
    recs.forEach(r => {
      const dt = parseDay(r.d);
      const w = dt.getDay(), mo = dt.getMonth();
      wdCount[w]++;
      wdMsg[w] += r.msg || 0;
      monthDays[mo]++;
      monthMsg[mo] += r.msg || 0;
      TYPES.forEach(t => { sums[t.key] += r[t.key] || 0; });
    });
    /* 최장 연속 — 달을 넘어 이어지는 날도 한 줄로 센다 */
    const set = new Set(recs.map(r => r.d));
    let streak = 0, cur = 0;
    for (let m = 0; m < 12; m++) {
      const last = daysInMonth(y, m);
      for (let d = 1; d <= last; d++) {
        if (set.has(keyOf(y, m, d))) { cur++; streak = Math.max(streak, cur); } else cur = 0;
      }
    }
    /* '가장 뜨거웠던 달' = 방문 일수가 가장 많은 달 (같으면 소통이 많은 달) */
    const peakMonth = monthDays.reduce((b, c, i) => (c > monthDays[b] || (c === monthDays[b] && monthMsg[i] > monthMsg[b])) ? i : b, 0);
    const peakWd = wdCount.reduce((b, c, i) => (c > wdCount[b] || (c === wdCount[b] && wdMsg[i] > wdMsg[b])) ? i : b, 0);
    const byMsg = recs.slice().sort((a, b) => (b.msg - a.msg) || (b.photo - a.photo));
    /* 다녀온 공연 — 그 해 날짜이고 이미 지난(오늘 포함) 티켓 */
    const concerts = state.tickets.filter(t => {
      if (!isIsoDate(t.date)) return false;
      const dt = parseDay(t.date);
      return dt.getFullYear() === y && dayDiff(APP_TODAY, dt) <= 0;
    }).length;
    return {
      y, recs, total, days: recs.length,
      pct: total ? Math.round((recs.length / total) * 100) : 0,
      streak, sums, wdCount, wdMsg, monthDays, monthMsg, peakMonth, peakWd,
      best: byMsg[0] || null, concerts
    };
  }
  /* 기록이 있는 연도 + 올해 — 연말 총결산 목록 */
  function reportYears() {
    const years = new Set([APP_TODAY.getFullYear()]);
    Object.keys(state.records).forEach(k => { const y = Number(k.slice(0, 4)); if (y >= 2000) years.add(y); });
    return Array.from(years).sort((a, b) => b - a);
  }

  function hourLabel(h) {    if (h === 0) return '자정 무렵';
    if (h < 5) return `새벽 ${h}시경`;
    if (h < 12) return `오전 ${h}시경`;
    if (h < 18) return `오후 ${h - 12}시경`;
    if (h < 21) return `저녁 ${h - 12}시경`;
    return `밤 ${h - 12}시경`;
  }

  /* ── 홈: 프로필 · KPI ─────────────────────────────────── */
  function nextBirthday() {
    if (!isIsoDate(state.fav.birth)) return null;
    const b = parseDay(state.fav.birth);
    let d = new Date(APP_TODAY.getFullYear(), b.getMonth(), b.getDate());
    if (dayDiff(APP_TODAY, d) < 0) d = new Date(APP_TODAY.getFullYear() + 1, b.getMonth(), b.getDate());
    return d;
  }
  function primaryTicket() {
    /* 다음에 갈 예정 공연만 — 지난 공연(D+N)은 D-day 카드·프로필 일정에 올리지 않는다 */
    const list = state.tickets.slice().sort((a, b) => a.date.localeCompare(b.date));
    return list.find(t => dayDiff(APP_TODAY, parseDay(t.date)) >= 0) || null;
  }
  function renderAvatars() {
    [[$('#fav-avatar'), $('#fav-photo')], [$('#pf-avatar'), $('#pf-photo')]].forEach(([box, img]) => {
      if (!box || !img) return;
      if (state.fav.photo) { img.src = state.fav.photo; img.hidden = false; box.classList.add('has-photo'); }
      else { img.removeAttribute('src'); img.hidden = true; box.classList.remove('has-photo'); }
    });
    renderPfPreview();
  }
  /* 프로필 시트 미리보기 — 새 아티스트 작성 중에는 임시값을 쓴다 */
  function updateNameCount() {
    const el = $('#pf-name-count');
    if (!el) return;
    const n = graphemes($('#pf-name').value || '').length;
    el.textContent = `${n}/${NAME_MAX}`;
    el.classList.toggle('is-full', n >= NAME_MAX);
  }
  /* 이름 입력 — Intl.Segmenter 기준 10자에서 자른다 (한글 조합 중에는 건드리지 않는다) */
  function clampName() {
    const el = $('#pf-name');
    if (!el) return;
    const g = graphemes(el.value);
    if (g.length > NAME_MAX) el.value = g.slice(0, NAME_MAX).join('');
    updateNameCount();
  }
  function renderPfPreview() {
    if (!pfDraft) return;
    const box = $('#pf-avatar'), img = $('#pf-photo');
    if (!box || !img) return;
    const typing = ($('#pf-name').value || '').trim();
    const name = pfMode === 'new' ? (typing || 'A') : (state.fav.name || typing || 'A');
    const photo = pfMode === 'new' ? pfDraft.photo : state.fav.photo;
    $('#pf-initial').textContent = initialOf(name);
    $('#pf-hero-name').textContent = pfMode === 'new' ? (typing || '새로운 최애') : (state.fav.name || typing || '새로운 최애');
    /* 새 아티스트 작성 중에는 고른 상징 컬러를 미리보기에 바로 반영 */
    if (pfMode === 'new') box.style.setProperty('--accent', pfDraft.hex || '#5B4BFF');
    else box.style.removeProperty('--accent');
    if (photo) { img.src = photo; img.hidden = false; box.classList.add('has-photo'); }
    else { img.removeAttribute('src'); img.hidden = true; box.classList.remove('has-photo'); }
  }
  function renderProfile() {
    const since = isIsoDate(state.fav.since) ? parseDay(state.fav.since) : APP_TODAY;
    const days = Math.max(0, dayDiff(since, APP_TODAY));
    const name = state.fav.name || '새로운 최애';

    $('#fav-name').textContent = name;
    $('#fav-initial').textContent = initialOf(name);
    $('#pf-initial').textContent = initialOf(name);
    $('#pf-hero-name').textContent = name;
    const kindShort = String(state.fav.kind || '아티스트').replace(/\s*아티스트\s*$/, '').trim() || '아티스트';
    $('#fav-sub').innerHTML = `${esc(kindShort)} <b>+${days}일</b>`;
    $('#kpi-since').innerHTML = `+${days}<span class="kpi__unit">일</span>`;
    $('#kpi-since-foot').textContent = `${since.getFullYear()}.${pad(since.getMonth() + 1)}.${pad(since.getDate())}`;

    const bday = nextBirthday();
    if (bday) {
      $('#kpi-bday').textContent = `D-${Math.max(0, dayDiff(APP_TODAY, bday))}`;
      $('#kpi-bday-foot').textContent = `${pad(bday.getMonth() + 1)}.${pad(bday.getDate())} ${WD[bday.getDay()]}요일`;
    } else {
      $('#kpi-bday').textContent = '—';
      $('#kpi-bday-foot').textContent = '생일 미등록';
    }

    /* 콘서트 카드 — 티켓·굿즈에 예정 공연(D-DAY/D-N)이 있으면 늘 보여 준다 */
    const t = primaryTicket();
    const show = !!t;
    const card = $('#kpi-concert-card');
    card.hidden = !show;
    const kpiRow = card.closest('.kpis');
    if (kpiRow) kpiRow.classList.toggle('kpis--2', !show);
    $('#kpi-concert-label').textContent = t ? (TK_KINDS.indexOf(t.kind) >= 0 ? t.kind : '콘서트') : '다음 일정';
    if (t) {
      const dt = parseDay(t.date);
      const left = dayDiff(APP_TODAY, dt);
      $('#kpi-concert').textContent = left === 0 ? 'D-DAY' : left > 0 ? `D-${left}` : `D+${-left}`;
      $('#kpi-concert-foot').textContent = `${pad(dt.getMonth() + 1)}.${pad(dt.getDate())} ${WD[dt.getDay()]}요일`;
    } else {
      $('#kpi-concert').textContent = '—';
      $('#kpi-concert-foot').textContent = '예정된 공연 없음';
    }
    card.setAttribute('aria-label', t ? `${t.title} 상세 보기` : '예정된 공연 없음 · 오프 티켓 등록');
    renderAvatars();
  }

  /* ── 홈: 달력 ─────────────────────────────────────────── */
  /* 달 이동 — 화살표 버튼과 좌우 스와이프가 같은 범위 규칙을 쓴다 */
  function shiftMonth(delta) {
    const nx = new Date(state.month.y, state.month.m + delta, 1);
    if (nx > new Date(APP_TODAY.getFullYear(), APP_TODAY.getMonth(), 1)) return false;
    if (nx < new Date(2025, 0, 1)) return false;
    state.month = { y: nx.getFullYear(), m: nx.getMonth() };
    renderCalendar();
    return true;
  }
  /* 가계부 달 이동 — 달력과 같은 범위 규칙(2025.01 ~ 이번 달)을 쓴다.
     달을 넘기면 펼쳐 둔 지출 목록은 다시 접어 그 달의 앞부분부터 보여 준다. */
  function shiftSpendMonth(delta) {
    const { y, m } = state.spendMonth;
    const nx = new Date(y, m + delta, 1);
    if (nx > new Date(APP_TODAY.getFullYear(), APP_TODAY.getMonth(), 1)) return false;
    if (nx < new Date(2025, 0, 1)) return false;
    state.spendMonth = { y: nx.getFullYear(), m: nx.getMonth() };
    ui.spendsAll = false;
    renderSpend();
    return true;
  }
  /* 좌우 스와이프로 이전/다음 — 달력과 같은 감도(45px 초과 · 수평이 수직의 1.3배 이상).
     ignoreSel 안에서 시작한 터치는 무시해, 안쪽 카드(연간 통합 지출)의 스와이프와 섞이지 않게 한다. */
  function bindSwipeNav(el, step, ignoreSel) {
    if (!el) return;
    const MIN = 45, RATIO = 1.3;
    let from = null, at = 0;
    el.addEventListener('touchstart', e => {
      if (e.touches.length !== 1 || (ignoreSel && e.target.closest(ignoreSel))) { from = null; return; }
      const t = e.touches[0];
      from = { x: t.clientX, y: t.clientY };
    }, { passive: true });
    el.addEventListener('touchend', e => {
      if (!from) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - from.x;
      const dy = t.clientY - from.y;
      from = null;
      if (Math.abs(dx) <= MIN) return;
      if (Math.abs(dx) < Math.abs(dy) * RATIO) return;
      at = Date.now();
      step(dx < 0 ? 1 : -1);   /* 왼쪽으로 밀면 다음, 오른쪽으로 밀면 이전 */
    }, { passive: true });
    el.addEventListener('touchcancel', () => { from = null; }, { passive: true });
    /* 스와이프 직후 브라우저가 만드는 클릭이 버튼을 또 누르지 않게 막는다 */
    el.addEventListener('click', e => {
      if (Date.now() - at < 400) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  }
  function renderCalendar() {
    const { y, m } = state.month;
    const c = computeMonth(y, m);
    const first = new Date(y, m, 1).getDay();
    const total = daysInMonth(y, m);
    const grid = $('#cal-grid');
    grid.innerHTML = '';

    $('#cal-title').textContent = `${m + 1}월 소통 캘린더`;
    $('#cal-ym').textContent = ymLabel(y, m);
    $('#cal-sub').textContent = c.days
      ? `총 ${c.days}일 기록 · ${(c.sums.msg + c.sums.photo + c.sums.live).toLocaleString('ko-KR')}건`
      : '아직 기록이 없어요';

    const limit = new Date(APP_TODAY.getFullYear(), APP_TODAY.getMonth(), 1);
    $('#cal-next').disabled = new Date(y, m + 1, 1) > limit;
    $('#cal-prev').disabled = new Date(y, m - 1, 1) < new Date(2025, 0, 1);

    let html = '';
    for (let i = 0; i < first; i++) html += '<div class="day day--out"></div>';
    for (let d = 1; d <= total; d++) {
      const k = keyOf(y, m, d);
      const rec = state.records[k];
      const dt = new Date(y, m, d);
      const isToday = ymd(dt) === ymd(APP_TODAY);
      const isFuture = dayDiff(APP_TODAY, dt) > 0;
      const cls = ['day'];
      if (rec) cls.push('day--on');
      if (isToday) cls.push('day--today');
      if (isFuture) cls.push('day--future');
      if (state.selected === k) cls.push('day--sel');
      const dots = TYPES.filter(t => rec && rec[t.key] > 0).map(t => `<i class="dot dot--${t.key}"></i>`).join('');
      html += `<button type="button" class="${cls.join(' ')}" data-date="${k}" aria-label="${m + 1}월 ${d}일${rec ? ' · 소통 기록' : ''}">`
        + `<span class="day__n">${d}</span><span class="day__dots">${dots}</span></button>`;
    }
    const trailing = (7 - ((first + total) % 7)) % 7;
    for (let i = 0; i < trailing; i++) html += '<div class="day day--out"></div>';
    grid.innerHTML = html;

    renderQuickCounts();
    renderRecent();
  }

  /* 가장 최근 기록 한 날 — 달력에서 보는 달과 상관없이 전체 기록에서 고른다.
     '최근 소통' 카드는 달을 넘겨 봐도 늘 같은(마지막) 기록을 보여 준다. */
  function latestRecord() {
    const all = Object.entries(state.records || {})
      .map(([d, r]) => Object.assign({ d }, r))
      .filter(r => (Number(r.msg) || 0) + (Number(r.photo) || 0) + (Number(r.live) || 0) > 0)
      .sort((a, b) => a.d.localeCompare(b.d));
    return all[all.length - 1] || null;
  }

  function renderRecent() {
    const last = latestRecord();
    if (!last) {
      $('#recent-k').textContent = '최근 소통 · 기록 없음';
      $('#recent-v').textContent = '오늘의 소통을 기록해 보세요';
      $('#recent-time').textContent = '';
      return;
    }
    const dt = parseDay(last.d);
    const parts = TYPES.filter(t => last[t.key] > 0).map(t => `${t.label} ${last[t.key]}`);
    $('#recent-k').textContent = `최근 소통 · ${dt.getMonth() + 1}.${dt.getDate()} (${WD[dt.getDay()]})`;
    $('#recent-v').textContent = parts.join(' · ');
    $('#recent-time').textContent = '';
  }

  function renderQuickCounts() {
    const today = state.records[ymd(APP_TODAY)] || { msg: 0, photo: 0, live: 0 };
    $('#quick-counts').innerHTML = TYPES.map(t =>
      `<span class="qstat"><i class="dot dot--${t.key}"></i>${t.label}<b>${today[t.key] || 0}</b></span>`
    ).join('');
    /* 오늘 기록이 있어도 버튼 문구는 하나 — '+ 오늘 소통 기록하기' (수정도 같은 버튼) */
    const lbl = $('#quick-open-label');
    if (lbl) lbl.textContent = '오늘 소통 기록하기';
  }

  /* ── 리포트 ───────────────────────────────────────────── */
  function renderReport() {
    $('#report-ticket').classList.toggle('ticket--year', isYearReport());
    $('#rep-month').classList.toggle('is-year', isYearReport());
    if (isYearReport()) renderYearReport();
    else renderMonthReport();
    renderReportStyle();
    renderUnified();
  }

  /* 피크 막대 — 월말정산은 요일 7칸, 연말 총결산은 달 12칸 */
  function renderPeakBars(values, peakIdx, yearly) {
    const max = Math.max(1, ...values);
    $('#peak-bars').classList.toggle('bars--year', !!yearly);
    $('#peak-bars').innerHTML = values.map((n, i) => {
      const h = n ? Math.max(6, Math.round((n / max) * 30)) : 4;
      const cls = n === 0 ? 'is-empty' : (i === peakIdx ? 'is-peak' : '');
      return `<i class="${cls}" style="height:${h}px"></i>`;
    }).join('');
  }

  function renderMonthReport() {
    const { y, m } = state.reportMonth;
    const c = computeMonth(y, m);
    const name = state.fav.name || '새로운 최애';
    const curY = APP_TODAY.getFullYear(), curM = APP_TODAY.getMonth();
    const isOngoing = y > curY || (y === curY && m >= curM);
    const verb = isOngoing ? '함께하는' : '함께한';

    $('#rep-month-label').textContent = ymLabel(y, m);
    $('#rep-title').textContent = '월말정산';
    $('#rep-sub').textContent = '최애와 보낸 한 달을 숫자로';
    $('#rep-eyebrow').textContent = 'MONTHLY REPORT';
    $('#rep-year').textContent = String(y);
    $('#rep-mm').textContent = `.${pad(m + 1)}`;
    $('#rep-with-name').textContent = name;
    $('#rep-with-josa').textContent = `${josaWaGwa(name)} ${verb} `;
    $('#rep-with-month').textContent = `${m + 1}월`;
    $('#rep-badge').textContent = c.days ? (isOngoing ? '정산 중' : '정산 완료') : '기록 없음';
    $('#rep-bar').style.width = `${c.pct}%`;
    $('#rep-pct-k').textContent = '한 달의';
    $('#rep-pct').textContent = `${c.pct}%`;
    $('#rep-days').textContent = c.days;
    $('#rep-total-days').textContent = c.total;

    $('#s-days-k').textContent = '한 달 총 방문 일수';
    $('#s-days').textContent = c.days;
    $('#s-streak').textContent = c.streak;
    $('#s-msg').textContent = c.sums.msg.toLocaleString('ko-KR');
    $('#s-photo').textContent = c.sums.photo;
    $('#s-live').textContent = c.sums.live;
    $('#y-extra').hidden = true;

    $('#peak-k').textContent = '가장 자주 만난 요일';
    if (c.days) {
      /* 시각 통계는 몰아서 기록하는 사용자에게 부정확해 요일까지만 보여준다 */
      $('#peak-v').textContent = `${WD[c.peakWd]}요일`;
      $('#peak-note').textContent = `${WD[c.peakWd]}요일 ${c.wdCount[c.peakWd]}번 · 소통 총 ${c.wdMsg[c.peakWd]}건`;
    } else {
      $('#peak-v').textContent = '아직 만난 순간이 없어요';
      $('#peak-note').textContent = '기록을 추가하면 정산이 시작돼요';
    }
    renderPeakBars(c.wdCount, c.peakWd, false);

    const rec = c.best;
    $('#pattern-k').textContent = 'WEEKDAY · PATTERN';
    $('#pattern-title').textContent = '요일별 방문 일수';
    $('#insight-k').textContent = '가장 뜨거웠던 날';
    $('#insight-best').textContent = rec ? `${md(rec.d)} ${WD[parseDay(rec.d).getDay()]} · ${rec.msg}건` : '—';
    renderWeekday(c);
  }

  function renderYearReport() {
    const y = state.reportYear;
    const c = computeYear(y);
    const name = state.fav.name || '새로운 최애';
    const isOngoing = y >= APP_TODAY.getFullYear();
    const verb = isOngoing ? '함께하는' : '함께한';

    $('#rep-month-label').textContent = `${y} 총결산`;
    $('#rep-title').textContent = '연말 총결산';
    $('#rep-sub').textContent = '최애와 보낸 한 해를 숫자로';
    $('#rep-eyebrow').textContent = `YEARLY REPORT · ${y}`;
    $('#rep-year').textContent = String(y);
    $('#rep-mm').textContent = 'YEAR';
    $('#rep-with-name').textContent = name;
    $('#rep-with-josa').textContent = `${josaWaGwa(name)} ${verb} `;
    $('#rep-with-month').textContent = `${y}년`;
    $('#rep-badge').textContent = c.days ? (isOngoing ? '진행 중' : '총결산 완료') : '기록 없음';
    $('#rep-bar').style.width = `${c.pct}%`;
    $('#rep-pct-k').textContent = '한 해의';
    $('#rep-pct').textContent = `${c.pct}%`;
    $('#rep-days').textContent = c.days;
    $('#rep-total-days').textContent = c.total;

    $('#s-days-k').textContent = y === APP_TODAY.getFullYear() ? '올해 총 방문 일수' : `${y}년 총 방문 일수`;
    $('#s-days').textContent = c.days;
    $('#s-streak').textContent = c.streak;
    $('#s-msg').textContent = c.sums.msg.toLocaleString('ko-KR');
    $('#s-photo').textContent = c.sums.photo;
    $('#s-live').textContent = c.sums.live;

    $('#y-extra').hidden = false;
    $('#s-concerts').textContent = c.concerts;
    $('#s-hotwd').textContent = c.days ? `${WD[c.peakWd]}요일` : '—';

    $('#peak-k').textContent = '가장 뜨거웠던 달';
    if (c.days) {
      $('#peak-v').textContent = `${c.peakMonth + 1}월`;
      $('#peak-note').textContent = `총 ${c.monthDays[c.peakMonth]}일 방문`;
    } else {
      $('#peak-v').textContent = '아직 만난 달이 없어요';
      $('#peak-note').textContent = '기록을 추가하면 총결산이 시작돼요';
    }
    renderPeakBars(c.monthDays, c.peakMonth, true);

    $('#pattern-k').textContent = 'MONTH · PATTERN';
    $('#pattern-title').textContent = '월별 방문 일수';
    $('#insight-k').textContent = '가장 뜨거웠던 달';
    $('#insight-best').textContent = c.days
      ? `${c.peakMonth + 1}월 · 총 ${c.monthDays[c.peakMonth]}일 방문`
      : '—';
    renderYearPattern(c);
  }

  /* 요일 패턴 — 월~일 방문일수 막대 (가장 뜨거운 날은 상징 컬러) */
  const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
  function renderWeekday(c) {
    const max = Math.max(1, ...c.wdCount);
    const el = $('#rep-weekday');
    el.classList.remove('wd--year');
    el.innerHTML = DAY_ORDER.map(d => {
      const n = c.wdCount[d];
      const h = n ? Math.max(9, Math.round((n / max) * 54)) : 4;
      const cls = ['wd__col'];
      if (n && d === c.peakWd) cls.push('is-peak');
      if (!n) cls.push('is-empty');
      return `<div class="${cls.join(' ')}">
        <span class="wd__n">${n || ''}</span>
        <span class="wd__track"><i style="height:${h}px"></i></span>
        <span class="wd__d">${WD[d]}</span>
      </div>`;
    }).join('');
  }

  /* 월별 패턴 — 연말 총결산. 1~12월 방문 일수, 가장 뜨거웠던 달은 상징 컬러 */
  function renderYearPattern(c) {
    const max = Math.max(1, ...c.monthDays);
    const el = $('#rep-weekday');
    el.classList.add('wd--year');
    el.innerHTML = c.monthDays.map((n, i) => {
      const h = n ? Math.max(8, Math.round((n / max) * 44)) : 4;
      const cls = ['wd__col'];
      if (n && i === c.peakMonth) cls.push('is-peak');
      if (!n) cls.push('is-empty');
      return `<div class="${cls.join(' ')}">
        <span class="wd__n">${n || ''}</span>
        <span class="wd__track"><i style="height:${h}px"></i></span>
        <span class="wd__d">${i + 1}월</span>
      </div>`;
    }).join('');
  }

  /* 시간대 요약 카드는 뺐다 — 몰아서 기록하는 사용자에게는 시각 통계가 부정확하다 */

  /* ── 리포트 카드 스킨 · PRO 통합 지출 ───────────────── */
  const REPORT_TPLS = ['simple', 'dark', 'gradient'];
  /* 심플 · 다크는 무료, 파스텔 + 워터마크 숨기기만 PRO */
  const FREE_TPLS = ['simple', 'dark'];
  const reportTemplate = () => {
    const t = state.report.template;
    return ((isPro() || FREE_TPLS.indexOf(t) >= 0) && REPORT_TPLS.indexOf(t) >= 0) ? t : 'simple';
  };

  function renderReportStyle() {
    const tpl = reportTemplate();
    const pro = isPro();
    $$('#rep-tpl .tpl').forEach(b => {
      b.classList.toggle('is-on', b.dataset.tpl === tpl);
      b.classList.toggle('is-locked', !pro && FREE_TPLS.indexOf(b.dataset.tpl) < 0);
    });
    const card = $('#report-ticket');
    card.classList.toggle('ticket--dark', tpl === 'dark');
    card.classList.toggle('ticket--gradient', tpl === 'gradient');

    const hideWm = !state.report.watermark;
    $('#rep-watermark').hidden = hideWm;
    $('#rep-watermark').querySelector('span').textContent = isYearReport()
      ? String(state.reportYear)
      : ymLabel(state.reportMonth.y, state.reportMonth.m);
    const sw = $('#rep-wm');
    sw.setAttribute('aria-checked', hideWm ? 'true' : 'false');
    sw.querySelector('.switch').classList.toggle('is-on', hideWm);
    $('#rep-wm-pro').hidden = pro;
  }

  /* 통합 지출 연도 이동 — 앱에 담긴 가장 이른 해(2025)부터 올해까지 */
  const UNIFIED_MIN_YEAR = 2025;
  function shiftUnifiedYear(delta) {
    const y = (state.unifiedYear || APP_TODAY.getFullYear()) + delta;
    if (y > APP_TODAY.getFullYear()) return false;
    if (y < UNIFIED_MIN_YEAR) return false;
    state.unifiedYear = y;
    renderUnified();
    return true;
  }
  function yearSpendRows(y) {
    const year = Number(y) || APP_TODAY.getFullYear();
    /* 올해는 1월~이번 달까지만, 지난해는 1~12월 구독이 모두 결제된 것으로 센다 */
    const lastMonth = year === APP_TODAY.getFullYear() ? APP_TODAY.getMonth()
      : (year < APP_TODAY.getFullYear() ? 11 : -1);
    const rows = [];
    state.artists.forEach(a => {
      (a.spends || []).forEach(s => {
        if (String(s.date || '').startsWith(String(year))) rows.push({ artist: a, spend: s });
      });
      for (let m = 0; m <= lastMonth; m++) {
        subSpendRows(a, year, m).forEach(s => rows.push({ artist: a, spend: s }));
      }
    });
    return rows;
  }
  /* 카드 머리 — 연도 제목 + 이전 해·올해 화살표 (PRO 잠금 상태에서도 같이 보인다) */
  function unifiedHeadHtml(year) {
    return `<div class="unified__head">
        <span class="eyebrow" id="unified-eyebrow">${year} 연간 · 통합 지출</span>
        <span class="unified__aside">
          <span class="probadge">PRO</span>
          <span class="unified__nav" role="group" aria-label="통합 지출 연도 이동">
            <button class="navbtn" type="button" data-uy="-1" aria-label="지난해"${year <= UNIFIED_MIN_YEAR ? ' disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-left"/></svg></button>
            <button class="navbtn" type="button" data-uy="1" aria-label="올해"${year >= APP_TODAY.getFullYear() ? ' disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-right"/></svg></button>
          </span>
        </span>
      </div>`;
  }

  function renderUnified() {
    const box = $('#unified');
    /* 연도는 기억해 두고 화살표로만 바꾼다 — 올해보다 앞선 해는 열리지 않는다 */
    const maxYear = APP_TODAY.getFullYear();
    if (!(state.unifiedYear >= UNIFIED_MIN_YEAR && state.unifiedYear <= maxYear)) state.unifiedYear = maxYear;
    const year = state.unifiedYear;
    if (!isPro()) {
      box.className = 'card unified unified--locked';
      box.innerHTML = `
        ${unifiedHeadHtml(year)}
        <div class="unified__lock">
          <span class="unified__lock-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-lock"/></svg></span>
          <p><b>여러 최애 합산 리포트</b><span>${year === maxYear ? '올해' : `${year}년`} 총 덕질 비용 · 최애별 비중</span></p>
          <button class="btn btn--ghost btn--xs" type="button" id="unified-pro">보기</button>
        </div>`;
      return;
    }
    const rows = yearSpendRows(year);
    const total = rows.reduce((n, r) => n + Number(r.spend.amount || 0), 0);
    const byCat = CATS.map(c => ({
      label: c.label, cls: c.cls,
      v: rows.filter(r => r.spend.cat === c.key).reduce((n, r) => n + Number(r.spend.amount || 0), 0)
    })).concat([{
      label: ETC_CAT.label, cls: ETC_CAT.cls,
      v: rows.filter(r => !CATS.some(c => c.key === r.spend.cat)).reduce((n, r) => n + Number(r.spend.amount || 0), 0)
    }].filter(c => c.v > 0));
    const subN = rows.filter(r => r.spend.auto).length;
    const byArtist = state.artists
      .map(a => ({ a, v: rows.filter(r => r.artist === a).reduce((n, r) => n + Number(r.spend.amount || 0), 0) }))
      .filter(r => r.v > 0)
      .sort((x, y2) => y2.v - x.v);
    box.className = 'card unified';
    box.innerHTML = `
      ${unifiedHeadHtml(year)}
      <div class="unified__amount">${won(total)}</div>
      <p class="unified__sub">${byArtist.length ? `지출 있는 최애 ${byArtist.length}명` : `최애 ${state.artists.length}명`} · 총 지출 ${rows.length}건${subN ? ' · 구독료 포함' : ''}</p>
      <div class="unified__bars">
        ${byCat.map(c => `<div class="sbar">
          <span class="sbar__k">${c.label}</span>
          <span class="sbar__track"><i class="${c.cls}" style="width:${total ? ((c.v / total) * 100).toFixed(1) : 0}%"></i></span>
          <span class="sbar__v">${Math.round(total ? (c.v / total) * 100 : 0)}%</span>
        </div>`).join('')}
      </div>
      <div class="unified__rows">
        ${byArtist.map(r => `<div class="unified__row">
          <span class="amono" style="--c:${esc(r.a.hex)}" aria-hidden="true"><span>${esc(initialOf(r.a.name))}</span></span>
          <span class="unified__row-k">${esc(r.a.name)}</span>
          <span class="unified__row-d">${Math.round((r.v / total) * 100)}%</span>
          <span class="unified__row-v">${won(r.v)}</span>
        </div>`).join('')}
      </div>`;
  }

  /* 카드 팔레트 — 심플 / 에디토리얼 다크 / 파스텔 그라데이션 */
  function artPalette(tpl, softRaw) {
    return tpl === 'dark'
      ? { page: '#101218', card: '#16181F', ink: '#FFFFFF', ink2: '#C3C8D2', muted: '#8D939E', faint: '#6C727D',
          wm: '#4B505B', rule: '#2B2F39', track: '#272B34', bar: '#363B46', barEmpty: '#23262F',
          badge: 'rgba(255,255,255,.10)', radius: 30, frame: null }
      : tpl === 'gradient'
      ? { page: '#F6F2FB', card: '#FAF6FF', grad: ['#F3EDFF', '#FFF0F6', '#E8F9F2'],
          ink: '#191727', ink2: '#5A5672', muted: '#7C7793', faint: '#A6A0BA',
          wm: '#BAB3CE', rule: '#E6DFF2', track: '#EDE7F8', bar: '#DCD3F0', barEmpty: '#F2EEF9',
          badge: 'rgba(255,255,255,.72)', radius: 40, frame: null }
      : { page: '#F4F5F8', card: '#FFFFFF', ink: '#0E0F13', ink2: '#5A6070', muted: '#8A8F98', faint: '#AEB3BD',
          wm: '#C4C9D2', rule: '#DDE1E7', track: '#F1F2F5', bar: '#E4E6EC', barEmpty: '#F2F3F6',
          badge: softRaw, radius: 40, frame: null };
  }

  /* 캔버스 도구 — 폰트 · 둥근 사각형 · 글자 · 펀칭선 · 카드 바탕.
     월말정산과 연말 총결산이 같은 도구를 쓴다. */
  function artTools(g, P, accent, W) {
    const F = (size, weight) => `${weight} ${size}px 'Plus Jakarta Sans', 'SUIT', 'Pretendard', sans-serif`;
    const rr = (x, y2, w, h, r) => {
      g.beginPath();
      if (g.roundRect) g.roundRect(x, y2, w, h, r); else g.rect(x, y2, w, h);
      g.closePath();
    };
    const txt = (s, x, y2, size, weight, color, ls = 0, align = 'left') => {
      g.save();
      g.font = F(size, weight);
      g.fillStyle = color;
      g.textAlign = align;
      g.textBaseline = 'alphabetic';
      g.letterSpacing = `${ls}px`;
      g.fillText(s, x, y2);
      g.restore();
    };
    const rule = (y2, x1 = 132, x2 = W - 132) => {
      g.save();
      g.strokeStyle = P.rule; g.lineWidth = 2;
      g.setLineDash([8, 8]);
      g.beginPath(); g.moveTo(x1, y2); g.lineTo(x2, y2); g.stroke();
      g.restore();
      g.fillStyle = P.page;
      g.beginPath(); g.arc(x1, y2, 16, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(x2, y2, 16, 0, Math.PI * 2); g.fill();
    };
    /* 카드 한 장 — 페이지 바탕 위 72~1296 · 72~1168 */
    const frame = tpl => {
      g.fillStyle = P.page; g.fillRect(0, 0, W, 1350);
      g.save();
      g.shadowColor = tpl === 'dark' ? 'rgba(0,0,0,.55)' : 'rgba(16,18,27,.10)';
      g.shadowBlur = 50; g.shadowOffsetY = 18;
      if (P.grad) {
        const gr = g.createLinearGradient(72, 72, W - 72, 1168);
        gr.addColorStop(0, P.grad[0]);
        gr.addColorStop(0.5, P.grad[1]);
        gr.addColorStop(1, P.grad[2]);
        g.fillStyle = gr;
      } else {
        g.fillStyle = P.card;
      }
      rr(72, 72, W - 144, 1096, P.radius); g.fill();
      g.restore();
      if (P.frame) {
        g.strokeStyle = P.frame; g.lineWidth = 2;
        rr(98, 98, W - 196, 1044, 6); g.stroke();
      }
    };
    return { F, rr, txt, rule, frame };
  }

  /* 리포트 카드 도안 → 캔버스(1080×1350). 저장·공유가 같은 그림을 쓴다 */
  function reportArt() {
    if (isYearReport()) return reportYearArt();
    const { y, m } = state.reportMonth;
    const c = computeMonth(y, m);
    const name = state.fav.name || '새로운 최애';
    const tpl = reportTemplate();
    const W = 1080, H = 1350;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const accentRaw = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#5B4BFF';
    const softRaw = getComputedStyle(document.documentElement).getPropertyValue('--accent-soft').trim() || '#F1F0FF';

    /* 카드 팔레트 — 심플 / 에디토리얼 다크 / 파스텔 그라데이션 */
    const P = artPalette(tpl, softRaw);
    const accent = tpl === 'dark' ? mixWhite(accentRaw, luminance(accentRaw) < 0.12 ? 0.62 : 0.34) : accentRaw;
    const { F, rr, txt, rule, frame } = artTools(g, P, accent, W);
    frame(tpl);

    const L = 132, R = W - 132;

    const curY = APP_TODAY.getFullYear(), curM = APP_TODAY.getMonth();
    const isOngoing = y > curY || (y === curY && m >= curM);
    const verb = isOngoing ? '함께하는' : '함께한';

    txt('MONTHLY REPORT', L, 158, 22, 800, P.faint, 7);
    g.fillStyle = P.badge; rr(R - 148, 128, 148, 44, 22); g.fill();
    txt(c.days ? (isOngoing ? '정산 중' : '정산 완료') : '기록 없음', R - 74, 158, 20, 700, accent, 0, 'center');

    txt(String(y), L, 282, 104, 850, P.ink, -5);
    g.font = F(104, 850); g.letterSpacing = '-5px';
    const yw = g.measureText(String(y)).width;
    g.letterSpacing = '0px';
    txt(`.${pad(m + 1)}`, L + yw, 282, 104, 850, accent, -5);

    /* 닉네임 — 월말정산 화면과 같이 진한 잉크색, 뒤 문장은 뮤트 */
    g.font = F(30, 750); g.letterSpacing = '-0.5px';
    const withNameW = g.measureText(name).width;
    g.letterSpacing = '0px';
    txt(name, L, 336, 30, 750, P.ink, -0.5);
    txt(`${josaWaGwa(name)} ${verb} ${m + 1}월`, L + withNameW, 336, 30, 500, P.muted, -0.5);

    const barW = R - L, barY = 388;
    g.fillStyle = P.track; rr(L, barY, barW, 12, 6); g.fill();
    g.fillStyle = accent; rr(L, barY, Math.max(12, barW * (c.pct / 100)), 12, 6); g.fill();
    txt(`한 달의 ${c.pct}%를 함께`, L, barY + 52, 22, 500, P.muted, 0);
    txt(`${c.days} / ${c.total}일`, R, barY + 52, 22, 700, P.ink, 0, 'right');

    rule(500);

    /* 지표 — 한 달 총 방문 일수 · 최장 연속(2) / 소통 · 사진 · 라이브 방송(3) */
    const numLine = (label, v, unit, x, labelY, numY, size) => {
      txt(label, x, labelY, 21, 600, P.muted, 0);
      const num = String(v);
      g.font = F(size, 800); g.letterSpacing = '-2px';
      txt(num, x, numY, size, 800, P.ink, -2);
      const nw = g.measureText(num).width;
      g.letterSpacing = '0px';
      txt(unit, x + nw + 5, numY, 22, 600, P.muted, 0);
    };
    const halfW = (R - L) / 2;
    const padX = 13;
    numLine('한 달 총 방문 일수', c.days, '일', L + padX, 566, 634, 58);
    numLine('최장 연속', c.streak, '일', L + halfW + padX, 566, 634, 58);

    g.save();
    g.strokeStyle = P.rule; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(L + halfW, 548); g.lineTo(L + halfW, 648); g.stroke();
    g.globalAlpha = .7;
    g.beginPath(); g.moveTo(L, 684); g.lineTo(R, 684); g.stroke();
    g.restore();

    const trioW = (R - L) / 3;
    numLine('소통', c.sums.msg.toLocaleString('ko-KR'), '건', L + padX, 736, 798, 44);
    numLine('사진', c.sums.photo, '장', L + trioW + padX, 736, 798, 44);
    numLine('라이브 방송', c.sums.live, '회', L + trioW * 2 + padX, 736, 798, 44);

    g.save();
    g.strokeStyle = P.rule; g.lineWidth = 1.5;
    [1, 2].forEach(i => {
      g.beginPath(); g.moveTo(L + trioW * i, 720); g.lineTo(L + trioW * i, 812); g.stroke();
    });
    g.restore();

    rule(852);
    txt('가장 자주 만난 요일', L, 908, 21, 600, P.muted, 0);
    txt(c.days ? `${WD[c.peakWd]}요일` : '—', L, 968, 48, 800, P.ink, -1.4);
    txt(c.days ? `${WD[c.peakWd]}요일 ${c.wdCount[c.peakWd]}번 · 소통 총 ${c.wdMsg[c.peakWd]}건` : '', L, 1006, 20, 500, P.faint, 0);

    const bw = 14, gap = 9, maxWd = Math.max(1, ...c.wdCount);
    c.wdCount.forEach((n, i) => {
      const h = n ? Math.max(14, Math.round((n / maxWd) * 84)) : 8;
      const x = R - (7 - i) * (bw + gap) + gap;
      g.fillStyle = (i === c.peakWd && n) ? accent : (n ? P.bar : P.barEmpty);
      rr(x, 990 - h, bw, h, 4); g.fill();
    });

    rule(1052);
    if (state.report.watermark) {
      txt('FAN ARCHIVE', L, 1114, 18, 700, P.wm, 3);
      txt(ymLabel(y, m), R, 1114, 18, 700, P.wm, 2, 'right');
    }

    return { cv, fileBase: `fan_archive_report_${ymLabel(y, m).replace('.', '-')}${tpl === 'simple' ? '' : '-' + tpl}` };
  }

  /* 연말 총결산 카드 → 캔버스(1080×1350). 스킨 3종·워터마크 규칙은 월말정산과 같다 */
  function reportYearArt() {
    const y = state.reportYear;
    const c = computeYear(y);
    const name = state.fav.name || '새로운 최애';
    const tpl = reportTemplate();
    const W = 1080;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = 1350;
    const g = cv.getContext('2d');
    const accentRaw = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#5B4BFF';
    const softRaw = getComputedStyle(document.documentElement).getPropertyValue('--accent-soft').trim() || '#F1F0FF';
    const P = artPalette(tpl, softRaw);
    const accent = tpl === 'dark' ? mixWhite(accentRaw, luminance(accentRaw) < 0.12 ? 0.62 : 0.34) : accentRaw;
    const { F, rr, txt, rule, frame } = artTools(g, P, accent, W);
    frame(tpl);

    const L = 132, R = W - 132;
    const halfW = (R - L) / 2, padX = 13, trioW = (R - L) / 3;
    const numLine = (label, v, unit, x, labelY, numY, size) => {
      txt(label, x, labelY, 19, 600, P.muted, 0);
      const num = String(v);
      g.font = F(size, 800); g.letterSpacing = '-2px';
      txt(num, x, numY, size, 800, P.ink, -2);
      const nw = g.measureText(num).width;
      g.letterSpacing = '0px';
      txt(unit, x + nw + 5, numY, 22, 600, P.muted, 0);
    };

    const isOngoingY = y >= APP_TODAY.getFullYear();
    const verbY = isOngoingY ? '함께하는' : '함께한';

    txt(`YEARLY REPORT · ${y}`, L, 156, 21, 800, P.faint, 6);
    g.fillStyle = P.badge; rr(R - 168, 126, 168, 44, 22); g.fill();
    txt(c.days ? (isOngoingY ? '진행 중' : '총결산 완료') : '기록 없음', R - 84, 156, 20, 700, accent, 0, 'center');

    /* 연도 — 인크색 숫자 + 포인트 'YEAR' */
    txt(String(y), L, 272, 96, 850, P.ink, -5);
    g.font = F(96, 850); g.letterSpacing = '-5px';
    const yw = g.measureText(String(y)).width;
    g.letterSpacing = '0px';
    txt('YEAR', L + yw + 28, 272, 21, 800, accent, 7);

    g.font = F(29, 750); g.letterSpacing = '-0.5px';
    const withNameW = g.measureText(name).width;
    g.letterSpacing = '0px';
    txt(name, L, 324, 29, 750, P.ink, -0.5);
    txt(`${josaWaGwa(name)} ${verbY} ${y}년`, L + withNameW, 324, 29, 500, P.muted, -0.5);

    const barW = R - L, barY = 366;
    g.fillStyle = P.track; rr(L, barY, barW, 12, 6); g.fill();
    g.fillStyle = accent; rr(L, barY, Math.max(12, barW * (c.pct / 100)), 12, 6); g.fill();
    txt(`한 해의 ${c.pct}%를 함께`, L, barY + 46, 21, 500, P.muted, 0);
    txt(`${c.days} / ${c.total}일`, R, barY + 46, 21, 700, P.ink, 0, 'right');

    rule(452);

    numLine('올해 총 방문 일수', c.days, '일', L + padX, 508, 572, 56);
    numLine('최장 연속', c.streak, '일', L + halfW + padX, 508, 572, 56);

    g.save();
    g.strokeStyle = P.rule; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(L + halfW, 488); g.lineTo(L + halfW, 586); g.stroke();
    g.globalAlpha = .7;
    g.beginPath(); g.moveTo(L, 604); g.lineTo(R, 604); g.stroke();
    g.restore();

    numLine('소통', c.sums.msg.toLocaleString('ko-KR'), '건', L + padX, 656, 714, 43);
    numLine('사진', c.sums.photo, '장', L + trioW + padX, 656, 714, 43);
    numLine('라이브 방송', c.sums.live, '회', L + trioW * 2 + padX, 656, 714, 43);

    g.save();
    g.strokeStyle = P.rule; g.lineWidth = 1.5;
    [1, 2].forEach(i => {
      g.beginPath(); g.moveTo(L + trioW * i, 640); g.lineTo(L + trioW * i, 728); g.stroke();
    });
    g.globalAlpha = .7;
    g.beginPath(); g.moveTo(L, 746); g.lineTo(R, 746); g.stroke();
    g.restore();

    numLine('다녀온 공연', c.concerts, '회', L + padX, 798, 856, 43);
    txt('가장 뜨거운 요일', L + halfW + padX, 798, 19, 600, P.muted, 0);
    txt(c.days ? `${WD[c.peakWd]}요일` : '—', L + halfW + padX, 856, 37, 800, P.ink, -1.2);

    g.save();
    g.strokeStyle = P.rule; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(L + halfW, 782); g.lineTo(L + halfW, 868); g.stroke();
    g.restore();

    rule(900);

    txt('가장 뜨거웠던 달', L, 952, 20, 600, P.muted, 0);
    txt(c.days ? `${c.peakMonth + 1}월` : '—', L, 1012, 46, 800, P.ink, -1.4);
    txt(c.days ? `총 ${c.monthDays[c.peakMonth]}일 방문` : '', L, 1046, 19, 500, P.faint, 0);

    const bw = 14, gap = 9, maxM = Math.max(1, ...c.monthDays);
    c.monthDays.forEach((n, i) => {
      const h = n ? Math.max(14, Math.round((n / maxM) * 76)) : 8;
      const x = R - (12 - i) * (bw + gap) + gap;
      g.fillStyle = (i === c.peakMonth && n) ? accent : (n ? P.bar : P.barEmpty);
      rr(x, 1014 - h, bw, h, 4); g.fill();
    });

    rule(1074);
    if (state.report.watermark) {
      txt('FAN ARCHIVE', L, 1128, 18, 700, P.wm, 3);
      txt(`${y} YEARLY`, R, 1128, 18, 700, P.wm, 2, 'right');
    }

    return { cv, fileBase: `fan_archive_yearly_${y}${tpl === 'simple' ? '' : '-' + tpl}` };
  }

  /* data URL → Blob (동기) — 공유 시트·다운로드를 사용자 제스처 안에서 바로 열기 위해 */
  function dataUrlBlob(dataUrl) {
    const [head, body] = String(dataUrl).split(',');
    const mime = (head.match(/data:([^;]+)/) || [])[1] || 'image/png';
    const bin = atob(body);
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return new Blob([buf], { type: mime });
  }

  /* 현재 스킨 그대로 PNG (1080×1350) */
  function reportPng() {
    const { cv, fileBase } = reportArt();
    return { blob: dataUrlBlob(cv.toDataURL('image/png')), fileBase };
  }

  function downloadReport(blob, fileBase) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileBase}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function shareText() {
    const name = state.fav.name || '새로운 최애';
    const josa = josaWaGwa(name);
    if (isYearReport()) {
      const y = state.reportYear;
      const c = computeYear(y);
      return `${y} YEARLY REPORT — ${name}${josa} 함께한 ${c.days}일, 소통 ${c.sums.msg.toLocaleString('ko-KR')}건 · 다녀온 공연 ${c.concerts}회\n\n#FAN_ARCHIVE #최애덕질기록장`.trim();
    }
    const { y, m } = state.reportMonth;
    const c = computeMonth(y, m);
    return `${ymLabel(y, m)} MONTHLY REPORT — ${name}${josa} ${c.days}일 함께, 소통 ${c.sums.msg}건\n\n#FAN_ARCHIVE #최애덕질기록장`.trim();
  }

  /* 안드로이드 앱(Capacitor) 판별 */
  function isNativeApp() {
    const C = window.Capacitor;
    return !!(C && C.isNativePlatform && C.isNativePlatform());
  }
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
      fr.onerror = () => reject(fr.error || new Error('read failed'));
      fr.readAsDataURL(blob);
    });
  }
  /* 갤러리 저장 — 네이티브 플러그인(GallerySaver)이 Pictures/FAN ARCHIVE 로 바로 저장한다.
     공유 시트를 띄우지 않는다. (1.0.1 은 Share.share 로 저장을 대신해 실제 사진첩에 남지 않았다) */
  async function saveToGallery(blob, fileName) {
    const P = window.Capacitor && window.Capacitor.Plugins;
    const G = P && P.GallerySaver;
    if (!G || !G.saveImage) return false;
    const data = await blobToBase64(blob);
    const res = await G.saveImage({ data, fileName, mimeType: 'image/png' });
    return !!(res && (res.uri || res.path));
  }

  function saveReport() {
    let made = null;
    try { made = reportPng(); } catch (e) { toast('이미지를 만들지 못했어요'); return; }
    if (isNativeApp()) {
      saveToGallery(made.blob, `${made.fileBase}.png`)
        .then(ok => toast(ok ? '사진 앨범(FAN ARCHIVE)에 저장했어요' : '사진에 저장하지 못했어요 · 잠시 후 다시 시도해 주세요'))
        .catch(() => toast('사진에 저장하지 못했어요 · 잠시 후 다시 시도해 주세요'));
      return;
    }
    downloadReport(made.blob, made.fileBase);
    toast('리포트 이미지를 저장했어요');
  }

  /* X 공유 — OS 공유 시트 대신 X 작성 화면(intent)을 바로 연다 */
  const X_INTENT = text => `https://twitter.com/intent/tweet?text=${encodeURIComponent(String(text).trim())}`;
  function openExternal(url) {
    try {
      if (isNativeApp()) window.open(url, '_system');
      else window.open(url, '_blank', 'noopener');
    } catch (e) {
      location.href = url;
    }
  }
  /* 공유 — 안드로이드 앱에서는 OS 공유 시트로 넘긴다(X 앱이 첫 줄에 빈 줄을 넣던 문제도 없어진다).
     · 리포트 : Cache 에 PNG 를 쓰고 이미지 + 문구를 함께 (Share.share({ text, files }))
     · 셋리스트 : 이미지가 없어 글만 보내므로 공유 시트를 거치지 않고 X 글쓰기 화면(intent)을 바로 연다
     · 웹 브라우저, 또는 공유 플러그인·파일 준비가 안 될 때 : X 작성 화면(intent)
     · 시트를 띄운 뒤 사용자가 뒤로가기(<)로 취소해도 X intent 를 열지 않는다 —
       Capacitor Share 는 취소를 'Share canceled' 로 reject 하므로, 그때는 조용히 끝낸다. */
  function sharePlugins() {
    const P = window.Capacitor && window.Capacitor.Plugins;
    return { F: P && P.Filesystem, S: P && P.Share };
  }
  /* 공유 취소(뒤로가기·바깥 터치·활동 취소) 판별 */
  function isShareCancel(e) {
    const m = String((e && (e.message || e.errorMessage || e)) || '');
    return /cancel|abort|dismiss|취소/i.test(m);
  }
  const SHARE_FAIL_TOAST = '공유하지 못했어요 · 잠시 후 다시 시도해 주세요';
  async function shareReport() {
    const text = shareText().trim();
    const toX = () => { openExternal(X_INTENT(text)); toast('X 작성 화면을 열었어요'); };
    if (!isNativeApp()) { toX(); return; }
    let made = null;
    try { made = reportPng(); } catch (e) { made = null; }
    if (!made) { toX(); return; }
    /* 1) 시트를 띄우기 전 단계(플러그인·파일 준비) — 여기서 실패하면 기존처럼 X intent 로 폴백 */
    const { F, S } = sharePlugins();
    let uri = '';
    try {
      if (!F || !F.writeFile || !F.getUri || !S || !S.share) throw new Error('공유 플러그인 없음');
      const data = await blobToBase64(made.blob);
      const path = `share/${made.fileBase}.png`;
      await F.writeFile({ path, data, directory: 'CACHE', recursive: true });
      const got = await F.getUri({ path, directory: 'CACHE' });
      uri = (got && got.uri) || '';
      if (!uri) throw new Error('공유 파일 경로 없음');
    } catch (e) {
      toX();
      return;
    }
    /* 2) 시트를 띄운 뒤 — 취소(뒤로가기)면 아무것도 열지 않고, 그 밖의 실패만 안내 */
    try {
      await S.share({ text, files: [uri] });
    } catch (e) {
      if (!isShareCancel(e)) toast(SHARE_FAIL_TOAST);
    }
  }
  /* 셋리스트 공유 — 안드로이드 앱에서는 OS 공유 시트(Share.share)로 넘겨
     X intent 가 맨 앞에 빈 줄을 넣는 버그를 막는다. (뒤로가기 취소 시 intent 열지 않음) */
  async function shareTextSheet(text) {
    const body = String(text || '').trim();
    if (!body) return;
    const toX = () => { openExternal(X_INTENT(body)); toast('X 작성 화면을 열었어요'); };
    if (!isNativeApp()) { toX(); return; }
    const { S } = sharePlugins();
    if (!S || !S.share) { toX(); return; }
    try {
      await S.share({ text: body });
    } catch (e) {
      if (!isShareCancel(e)) toast(SHARE_FAIL_TOAST);
    }
  }

  /* ── 최애 아티스트 목록 · 전환 ───────────────────────── */
  let adelId = null; /* 목록에서 삭제 확인 중인 아티스트 id (저장하지 않는 UI 상태) */
  const delMsg = name => `‘${esc(name)}’님과의 모든 기록을 삭제할까요? 삭제 후에는 되돌릴 수 없습니다.`;
  function renderArtists() {
    const total = state.artists.length;
    $('#artists-list').innerHTML = state.artists.map(a => {
      const on = a.id === state.activeId;
      const locked = isLocked(a);
      const since = isIsoDate(a.since) ? parseDay(a.since) : APP_TODAY;
      const days = Math.max(0, dayDiff(since, APP_TODAY));
      const right = locked
        ? '<span class="probadge">PRO</span>'
        : on
          ? '<svg class="arow__ck" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-check"/></svg>'
          : '<span class="arow__go">전환</span>';
      /* PRO + 2명 이상 + 지금 열려 있는(잠기지 않은) 행에만 삭제 아이콘 — 무료 플랜은 삭제 없음 */
      const canDel = isPro() && total > 1 && !locked;
      const asking = canDel && adelId === a.id;
      /* 확인이 열리면 휴지통을 빼고 행을 100% 로 — 확인 카드와 같은 오른쪽 끝에 맞춘다 */
      const showDel = canDel && !asking;
      const row = `<button class="arow${on ? ' is-on' : ''}${locked ? ' is-locked' : ''}" type="button" data-aid="${esc(a.id)}" aria-label="${esc(a.name)}${on ? ' · 현재' : ''}">
        <span class="amono" style="--c:${esc(a.hex)}" aria-hidden="true"><span>${esc(initialOf(a.name))}</span></span>
        <span class="arow__body">
          <span class="arow__k">${esc(a.name || '새로운 최애')}${on ? '<i class="arow__now">현재</i>' : ''}</span>
          <span class="arow__d">${esc(a.kind)} +${days}일</span>
        </span>
        ${right}
      </button>`;
      if (!showDel) {
        if (!asking) return row;
        return row + `<div class="confirm is-on" id="adel-confirm">
          <p>${delMsg(a.name)}</p>
          <div class="confirm__acts">
            <button class="btn btn--ghost btn--xs" type="button" data-adel-cancel>취소</button>
            <button class="btn btn--danger btn--xs" type="button" data-adel-do="${esc(a.id)}">삭제하기</button>
          </div>
        </div>`;
      }
      return `<div class="arow-wrap">
        <div class="arow-row">
          ${row}
          <button class="arow__del" type="button" data-adel="${esc(a.id)}" aria-label="${esc(a.name)} 아티스트 삭제">
            <svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-trash"/></svg>
          </button>
        </div>
      </div>`;
    }).join('');
    const n = state.artists.length;
    $('#artists-sub').textContent = `현재 ${activeArtist().name || '새로운 최애'} · ${n}명 중 ${isPro() ? n : 1}명 사용`;
    $('#pro-monos').innerHTML = state.artists.slice(0, 4)
      .map(a => `<span class="amono amono--sm" style="--c:${esc(a.hex)}" aria-hidden="true"><span>${esc(initialOf(a.name))}</span></span>`)
      .join('');
  }

  function openArtists() {
    adelId = null;
    renderArtists();
    renderPro();
    openSheet('#sheet-artists');
  }

  function revealArtistConfirm() {
    const c = $('#adel-confirm');
    if (c) c.scrollIntoView({ block: 'nearest' });
  }

  /* 최애를 지운다 — 보고 있던 최애면 남은 첫 최애로 넘기고 저장·재렌더 + 토스트 */
  function removeArtist(id) {
    if (state.artists.length <= 1 || !isPro()) return false;
    const idx = state.artists.findIndex(a => a.id === id);
    if (idx < 0) return false;
    state.artists.splice(idx, 1);
    adelId = null;
    /* 지운 최애가 보고 있던 최애라면 남은 첫 최애로 전환. 무료 플랜은 첫 최애만 열린다 */
    if (id === state.activeId || (!isPro() && state.activeId !== state.artists[0].id)) {
      loadArtist(state.artists[0]);
    }
    persist();
    renderAll();
    toast('아티스트를 삭제했어요');
    return true;
  }

  function activateArtist(id) {
    const a = state.artists.find(x => x.id === id);
    if (!a) return;
    if (isLocked(a)) {
      toast('무료 플랜은 최애 1명 · PRO에서 무제한');
      openPro();
      return;
    }
    if (a.id === state.activeId) { closeSheets(); return; }
    flushActive();
    loadArtist(a);
    state.month = { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() };
    state.spendMonth = { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() };
    state.reportMonth = { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() };
    persist();
    renderAll();
    closeSheets();
    toast(`${a.name} 프로필로 전환했어요`);
  }

  /* ── FAN ARCHIVE PRO ──────────────────────────────────── */
  function renderPro() {
    const pro = isPro();
    const planLabel = state.pro.plan === 'yearly' ? '연간' : '월간';
    $('#open-pro').classList.toggle('is-pro', pro);
    $('#open-pro').setAttribute('aria-label', pro ? 'FAN ARCHIVE PRO 사용 중' : 'FAN ARCHIVE PRO 안내');

    $('#set-pro-d').textContent = pro ? `PRO 사용 중 · ${planLabel} 체험` : '무료 플랜 · 최애 1명 · 심플 · 다크 카드';
    $('#set-pro-badge').textContent = pro ? 'ON' : 'PRO';

    $('#pro-state').textContent = pro
      ? (state.pro.promo ? 'PRO · 30일 체험' : `PRO · ${planLabel} 체험`)
      : '무료 플랜';
    $('#pro-state').classList.toggle('is-pro', pro);
    $('#pro-promo').classList.toggle('is-on', !!(pro && state.pro.promo));
    $$('#pro-plans .plan').forEach(b => b.classList.toggle('is-on', b.dataset.plan === state.pro.plan));
    const apply = $('#pro-apply');
    apply.textContent = pro ? 'PRO 체험 끄기' : 'PRO 체험 적용하기';
    apply.classList.toggle('btn--primary', !pro);
    apply.classList.toggle('btn--ghost', pro);

    $('#artist-add-sub').textContent = pro ? '겸덕·멤버별로 나눠 기록' : '무료는 1명까지 · PRO에서 무제한';
    $$('#sheet-artists [data-pro-only]').forEach(el => { el.hidden = pro; });
    $('#artists-banner').hidden = pro;
    syncAdbar();
  }

  /* 하단 띠 배너 — 무료 플랜에서만 노출. PRO면 배너·하단 여백이 함께 사라진다 */
  function syncAdbar() {
    const bar = $('#adbar'), phone = $('#phone');
    if (!bar || !phone) return;
    const show = !isPro();
    bar.hidden = !show;
    phone.classList.toggle('has-ad', show);
  }

  function openPro() {
    renderPro();
    openSheet('#sheet-pro');
  }

  function setPro(on) {
    if (on) {
      state.pro.enabled = true;
    } else {
      flushActive();
      state.pro.enabled = false;
      state.pro.promo = '';
      if (state.activeId !== state.artists[0].id) loadArtist(state.artists[0]);
      state.report.template = 'simple';
      state.report.watermark = true;
    }
    persist();
    renderAll();
    closeSheets();
    toast(on ? 'PRO 체험을 켰어요 · 최애 무제한 · 프리미엄 카드' : 'PRO 체험을 껐어요 · 무료 플랜으로 돌아왔어요');
  }

  /* 프로모션 코드 — 데모: 어떤 코드든 받으면 PRO 30일 무료 체험 */
  function applyPromo() {
    const el = $('#promo-code');
    const code = (el.value || '').trim().toUpperCase();
    if (!code) {
      toast('프로모션 코드를 입력해 주세요');
      el.focus();
      return;
    }
    state.pro.enabled = true;
    state.pro.promo = code;
    el.value = '';
    persist();
    renderAll();
    closeSheets();
    toast('데모 · 프로모션 코드가 적용됐어요 (PRO 30일 무료 체험)');
  }

  function setTemplate(tpl) {
    if (['simple', 'dark', 'gradient'].indexOf(tpl) < 0) return;
    if (FREE_TPLS.indexOf(tpl) < 0 && !isPro()) {
      toast('파스텔 카드는 PRO에서 쓸 수 있어요');
      openPro();
      return;
    }
    state.report.template = tpl;
    persist();
    renderReport();
  }

  function toggleWatermark() {
    if (!isPro()) {
      toast('워터마크 제거는 PRO에서 열려요');
      openPro();
      return;
    }
    state.report.watermark = !state.report.watermark;
    persist();
    renderReport();
  }

  function renderAll() {
    applyTheme();
    renderProfile();
    renderCalendar();
    renderReport();
    renderSpend();
    renderTickets();
    renderChecklist();
    renderBilling();
    renderBillingSettings();
    renderArtists();
    renderPro();
    renderNotices();
    renderDataStat();
    const dot = $('#notice-dot');
    if (dot) dot.hidden = !!state.noticesRead;
  }

  /* ── 가계부 ───────────────────────────────────────────── */
  /* 구독은 매달 결제되는 고정 지출 — 그 달의 결제 1건으로 지출 합계에 자동 합산한다.
     저장소에는 남기지 않고 그릴 때만 만들어, 구독을 고치면 합계도 바로 따라간다. */
  function subSpendRows(a, y, m) {
    return ((a && a.subscriptions) || [])
      .filter(s => Number(s.amount) > 0)
      .map(s => {
        const day = Math.min(clampDay(s.dayOfMonth), daysInMonth(y, m));
        return {
          id: `sub-${a.id}-${s.id}-${y}-${m + 1}`, auto: true,
          cat: 'sub', name: `${s.app} 구독`,
          amount: Number(s.amount) || 0,
          date: `${y}-${pad(m + 1)}-${pad(day)}`
        };
      });
  }
  /* 그 달의 지출 — 직접 기록한 지출 + 그 달 결제된 구독료(자동) */
  function monthSpends(y, m) {
    const prefix = `${y}-${pad(m + 1)}-`;
    return state.spends.filter(s => String(s.date || '').startsWith(prefix))
      .concat(subSpendRows(activeArtist(), y, m));
  }
  function monthSpendTotal(y, m) {
    return monthSpends(y, m).reduce((n, s) => n + Number(s.amount || 0), 0);
  }
  function currentSpends() {
    return monthSpends(state.spendMonth.y, state.spendMonth.m);
  }
  function barValue(list, c) {
    return list.filter(s => c === ETC_KEY ? !CATS.some(x => x.key === s.cat) : s.cat === c)
      .reduce((n, s) => n + Number(s.amount || 0), 0);
  }
  function renderSpend() {
    const { y, m } = state.spendMonth;
    const thisMonth = y === APP_TODAY.getFullYear() && m === APP_TODAY.getMonth();
    const list = currentSpends();
    const total = list.reduce((n, s) => n + Number(s.amount || 0), 0);

    /* 제목·연월·화살표 — 같은 해면 '12월 덕질 지출', 해가 바뀌면 연도를 붙인다 */
    $('#spend-eyebrow').textContent = y === APP_TODAY.getFullYear()
      ? `${m + 1}월 덕질 지출`
      : `${y}년 ${m + 1}월 덕질 지출`;
    $('#spend-ym').textContent = ymLabel(y, m);
    $('#spend-total').textContent = won(total);
    const thisMonthStart = new Date(APP_TODAY.getFullYear(), APP_TODAY.getMonth(), 1);
    $('#spend-next').disabled = new Date(y, m + 1, 1) > thisMonthStart;
    $('#spend-prev').disabled = new Date(y, m - 1, 1) < new Date(2025, 0, 1);

    /* 전월 대비 — 고른 달의 직전 달 지출(구독 자동 포함)과 같은 기준으로 비교한다 */
    const pmDate = new Date(y, m - 1, 1);
    const prevTotal = monthSpendTotal(pmDate.getFullYear(), pmDate.getMonth());
    const chip = $('#spend-chip');
    if (chip) {
      chip.hidden = !prevTotal;
      if (prevTotal) {
        const diff = total - prevTotal;
        chip.textContent = diff === 0 ? '전월과 같음' : `전월 대비 ${diff > 0 ? '+' : '−'}${won(Math.abs(diff))}`;
        chip.classList.toggle('chip--up', diff > 0);
        chip.classList.toggle('chip--down', diff < 0);
      }
    }

    /* 막대는 기본 카테고리 4줄 + 기타 지출이 있을 때만 '기타' 한 줄 */
    const bars = CATS.map(c => ({ c, v: barValue(list, c.key) }));
    const etc = { c: ETC_CAT, v: barValue(list, ETC_KEY) };
    if (etc.v > 0) bars.push(etc);
    $('#spend-bars').innerHTML = bars.map(({ c, v }) => {
      const pct = total ? (v / total) * 100 : 0;
      return `<div class="sbar">
        <span class="sbar__k">${c.label}</span>
        <span class="sbar__track"><i class="${c.cls}" style="width:${pct.toFixed(1)}%"></i></span>
        <span class="sbar__v">${v.toLocaleString('ko-KR')}</span>
      </div>`;
    }).join('');

    const budgetPct = state.budget > 0 ? Math.round((total / state.budget) * 100) : 0;
    $('#budget-label').textContent = state.budget > 0 ? `월 예산 ${won(state.budget)}` : '월 예산 미설정';
    $('#budget-pct').textContent = state.budget > 0 ? `${budgetPct}% 사용` : '';
    $('#budget-hint').textContent = state.budget > 0 ? '(눌러서 예산 변경)' : '(눌러서 예산 설정)';
    $('#budget-fill').style.width = `${state.budget > 0 ? Math.min(100, budgetPct) : 0}%`;

    const sorted = list.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));    /* 최근 지출은 기본 4건만 — 더 있으면 전체 보기 토글 */
    const folded = sorted.length > SPEND_PREVIEW && !ui.spendsAll;
    const recent = folded ? sorted.slice(0, SPEND_PREVIEW) : sorted;
    const head = `<div class="minilist__head">
        <span class="minilist__k">${thisMonth ? '최근 지출' : `${m + 1}월 지출`}</span>
        <span class="minilist__n">${m + 1}월 · ${list.length}건</span>
      </div>`;
    const rows = recent.map(s => {
      const cat = catOf(s);
      return `<div class="mrow">
        <i class="mrow__dot ${cat.cls}"></i>
        <span class="mrow__body">
          <span class="mrow__k">${esc(s.name)}</span>
          <span class="mrow__d">${md(s.date)} · ${esc(cat.label)}${s.auto ? ' · 자동' : ''}</span>
        </span>
        <span class="mrow__v">${won(s.amount)}</span>
      </div>`;
    }).join('');
    const more = sorted.length > SPEND_PREVIEW ? moreBtn('spends', sorted.length, ui.spendsAll) : '';
    const empty = thisMonth ? '이번 달 지출이 없어요' : '이 달의 지출 내역이 없어요';
    $('#spend-list').innerHTML = head + (rows || `<div class="mrow"><span class="mrow__body"><span class="mrow__k">${empty}</span><span class="mrow__d">지출을 추가하면 이 목록에 쌓여요</span></span></div>`) + more;
  }

  /* ── 티켓 ─────────────────────────────────────────────── */
  function ticketBadge(t) {
    const left = dayDiff(APP_TODAY, parseDay(t.date));
    return left === 0 ? 'D-DAY' : left > 0 ? `D-${left}` : `D+${-left}`;
  }
  function ticketCard(t) {
    const dt = parseDay(t.date);
    const past = dayDiff(APP_TODAY, dt) < 0;
    const shots = (t.photos || []).length;
    const tail = (past || t.review || shots)
      ? `<p class="oticket__past"><em>후기</em> ${esc(t.review || (past ? (t.memo || '아직 후기가 없어요') : ''))}${shots ? `${t.review || past ? ' · ' : ''}인증샷 ${shots}장` : ''}</p>`
      : '';
    return `<article class="oticket" role="button" tabindex="0" data-id="${esc(t.id)}" aria-label="${esc(t.title)} 상세 보기">
      <div class="oticket__top">
        <div class="oticket__row">
          <span class="eyebrow eyebrow--light">OFFLINE TICKET</span>
          <span class="tkpills"><span class="pill pill--kind">${esc(t.kind || '콘서트')}</span><span class="pill pill--accent">${ticketBadge(t)}</span></span>
        </div>
        <div class="oticket__date"><b>${dt.getFullYear()}.${pad(dt.getMonth() + 1)}.${pad(dt.getDate())}</b><span>${WD[dt.getDay()]} · ${esc(t.time)}</span></div>
        <div class="oticket__title">${esc(t.title)}</div>
        <div class="oticket__venue">${esc(t.venue || '공연장 미정')}</div>
      </div>
      <div class="perf perf--dark"><i class="notch notch--l"></i><i class="notch notch--r"></i></div>
      <div class="oticket__bottom">
        <div class="seats">
          <div class="seat"><span>구역</span><b>${esc(t.zone || '—')}</b></div>
          <div class="seat"><span>열</span><b>${esc(t.row || '—')}</b></div>
          <div class="seat"><span>좌석</span><b>${esc(t.seat || '—')}</b></div>
        </div>
        <p class="oticket__memo"><i></i>한 줄 메모 · ${esc(t.memo || '아직 메모가 없어요')}</p>
        ${tail}
      </div>
    </article>`;
  }
  function renderTickets() {
    const list = state.tickets.slice().sort((a, b) => a.date.localeCompare(b.date));
    const upcoming = list.filter(t => dayDiff(APP_TODAY, parseDay(t.date)) >= 0);
    const past = list.filter(t => dayDiff(APP_TODAY, parseDay(t.date)) < 0).reverse();
    /* 연도별 칩 — 다녀온 공연이 실제로 있는 해만 만든다 */
    const pastYears = Array.from(new Set(past.map(t => parseDay(t.date).getFullYear()))).sort((a, b) => b - a);
    if (ui.pastYear !== 'all' && pastYears.indexOf(ui.pastYear) < 0) ui.pastYear = 'all';
    const pastInYear = t => ui.pastYear === 'all' || parseDay(t.date).getFullYear() === ui.pastYear;
    const pastShownList = past.filter(pastInYear);
    const pastFolded = pastShownList.length > PAST_PREVIEW && !ui.pastAll;
    const pastShown = pastFolded ? pastShownList.slice(0, PAST_PREVIEW) : pastShownList;
    const yearChips = past.length > 1
      ? `<div class="ychips" id="ticket-years" role="group" aria-label="다녀온 공연 연도별 보기">
          <button class="vnchip${ui.pastYear === 'all' ? ' is-on' : ''}" type="button" data-year="all">전체<b>${past.length}</b></button>
          ${pastYears.map(y => `<button class="vnchip${ui.pastYear === y ? ' is-on' : ''}" type="button" data-year="${y}">${y}년<b>${past.filter(t => parseDay(t.date).getFullYear() === y).length}</b></button>`).join('')}
        </div>`
      : '';
    $('#tickets').innerHTML = `
      <div class="tgroup">
        <div class="tgroup__head"><span class="tgroup__k">예정 공연</span><span class="tgroup__n">${upcoming.length}</span></div>
        ${upcoming.length
          ? upcoming.map(ticketCard).join('')
          : `<p class="tgroup__empty"><b>예정된 공연이 없어요</b>· 오른쪽 위 + 로 티켓을 담아두세요</p>`}
      </div>
      <div class="tgroup">
        <div class="tgroup__head">
          <span class="tgroup__k">다녀온 공연</span><span class="tgroup__n">${pastShownList.length}</span>
          <button class="vgbtn" type="button" data-venues aria-label="공연장별 후기 보기">
            <svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-note"/></svg>공연장별 후기
          </button>
        </div>
        ${yearChips}
        ${past.length
          ? pastShown.map(ticketCard).join('') + (pastShownList.length > PAST_PREVIEW ? moreBtn('past', pastShownList.length, ui.pastAll) : '')
          : `<p class="tgroup__empty"><b>아직 다녀온 공연이 없어요</b>· 후기·인증샷·셋리스트는 공연 상세에 남겨요</p>`}
      </div>`;
  }

  /* ── 공연장별 후기 ───────────────────────────────────────
     다녀온 공연(dayDiff < 0)만 공연장별로 묶어 방문 횟수 내림차순(동률은 최신순)으로 보여 준다.
     장소를 안 적은 티켓(빈 값 · '공연장 미정')은 맨 아래 한 묶음으로.
     'KSPO DOME · 서울 올림픽공원' 처럼 '·' 뒤에 오는 장소는 이름과 따로 읽는다. */
  const VENUE_NONE = '공연장 미정';
  let venueFilter = 'all';

  function venueParts(v) {
    const raw = String(v || '').trim();
    if (!raw || raw === VENUE_NONE) return { key: VENUE_NONE, name: VENUE_NONE, place: '' };
    const cut = raw.indexOf('·');
    const name = (cut >= 0 ? raw.slice(0, cut) : raw).trim() || VENUE_NONE;
    const place = (cut >= 0 ? raw.slice(cut + 1) : '').trim();
    return { key: name === VENUE_NONE ? VENUE_NONE : name.toLowerCase(), name, place };
  }

  function pastTickets() {
    return state.tickets
      .filter(t => dayDiff(APP_TODAY, parseDay(t.date)) < 0)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  function venueGroups() {
    const map = new Map();
    pastTickets().forEach(t => {
      const p = venueParts(t.venue);
      let g = map.get(p.key);
      if (!g) { g = { key: p.key, name: p.name, place: '', visits: [] }; map.set(p.key, g); }
      g.visits.push(t);
      if (!g.place && p.place) g.place = p.place;
    });
    const list = Array.from(map.values());
    list.forEach(g => g.visits.sort((a, b) => String(b.date).localeCompare(String(a.date))));
    list.sort((a, b) => {
      const aNone = a.key === VENUE_NONE, bNone = b.key === VENUE_NONE;
      if (aNone !== bNone) return aNone ? 1 : -1;
      return (b.visits.length - a.visits.length)
        || String(b.visits[0].date).localeCompare(String(a.visits[0].date))
        || a.name.localeCompare(b.name);
    });
    return list;
  }

  function seatLabel(t) {
    const parts = [t.zone ? `${t.zone}구역` : '', t.row ? `${t.row}열` : '', t.seat ? `${t.seat}번` : ''].filter(Boolean);
    return parts.length ? parts.join(' ') : '좌석 미정';
  }

  function venueRow(t) {
    const dt = parseDay(t.date);
    const shot = (t.photos || [])[0] || '';
    const line = (t.review || t.memo || '').trim();
    const lineKind = t.review ? '후기' : (t.memo ? '메모' : '');
    return `<button class="vrow" type="button" data-id="${esc(t.id)}" aria-label="${esc(t.title)} 상세 보기">
      <span class="vrow__main">
        <span class="vrow__top">
          <span class="vrow__date">${esc(t.kind || '콘서트')} · ${dt.getFullYear()}.${pad(dt.getMonth() + 1)}.${pad(dt.getDate())} (${WD[dt.getDay()]})</span>
          <span class="vrow__seat">${esc(seatLabel(t))}</span>
        </span>
        <span class="vrow__title" data-ellipsis="1">${esc(t.title)}</span>
        <span class="vrow__line${line ? '' : ' is-empty'}" data-ellipsis="1">${line ? `<i>${lineKind}</i> ${esc(line)}` : '아직 후기가 없어요'}</span>
      </span>
      ${shot ? `<img class="vrow__thumb" src="${shot}" alt="${esc(t.title)} 인증샷">` : ''}
    </button>`;
  }

  function venueCard(g, top) {
    return `<section class="vgroup${top ? ' is-top' : ''}">
      <div class="vgroup__head">
        <span class="vgroup__text">
          <span class="vgroup__name" data-ellipsis="1">${esc(g.name)}</span>
          <span class="vgroup__place" data-ellipsis="1">${esc(g.place || (g.key === VENUE_NONE ? '장소를 적지 않은 공연' : '공연장'))}</span>
        </span>
        <span class="vgroup__n${top ? ' is-top' : ''}">${g.visits.length}회 방문</span>
      </div>
      ${g.visits.map(venueRow).join('')}
    </section>`;
  }

  function renderVenues() {
    const groups = venueGroups();
    const total = groups.reduce((n, g) => n + g.visits.length, 0);
    const named = groups.filter(g => g.key !== VENUE_NONE);
    const top = named[0] || null;

    $('#vn-sub').textContent = total
      ? `다녀온 공연 ${total}건 · 공연장 ${named.length}곳`
      : '다녀온 공연이 아직 없어요';

    $('#vn-sum').innerHTML = `
      <div class="vnstat">
        <span class="vnstat__k">총 다녀온 공연</span>
        <span class="vnstat__v">${total}<em>회</em></span>
      </div>
      <div class="vnstat">
        <span class="vnstat__k">방문한 공연장</span>
        <span class="vnstat__v">${named.length}<em>곳</em></span>
      </div>
      <div class="vnstat">
        <span class="vnstat__k">최다 방문</span>
        <span class="vnstat__v">${top ? top.visits.length : 0}<em>회</em></span>
        <span class="vnstat__s" data-ellipsis="1">${top ? esc(top.name) : '—'}</span>
      </div>`;

    $('#vn-chips').innerHTML = groups.length
      ? `<button class="vnchip${venueFilter === 'all' ? ' is-on' : ''}" type="button" data-vf="all">전체<b>${total}</b></button>`
        + groups.map(g => `<button class="vnchip${venueFilter === g.key ? ' is-on' : ''}" type="button" data-vf="${esc(g.key)}">${esc(g.name)}<b>${g.visits.length}</b></button>`).join('')
      : '';

    if (venueFilter !== 'all' && !groups.some(g => g.key === venueFilter)) venueFilter = 'all';
    const shown = venueFilter === 'all' ? groups : groups.filter(g => g.key === venueFilter);
    $('#vn-groups').innerHTML = shown.length
      ? shown.map(g => venueCard(g, top && g.key === top.key)).join('')
      : `<p class="tgroup__empty"><b>아직 다녀온 공연이 없어요</b>· 공연 상세에 후기를 남기면 공연장별로 모여요</p>`;
  }

  function openVenues() {
    venueFilter = 'all';
    renderVenues();
    openSheet('#sheet-venues');
  }

  /* ── 굿즈 체크리스트 — 구매예정 / 구매완료 (무제한 추가·삭제) ───────── */
  function renderChecklist() {
    const goods = state.goods || [];
    $('#checklist').innerHTML = goods.length ? goods.map((g, i) => `
      <div class="check${g.owned ? ' is-owned' : ''}" data-i="${i}">
        <button class="check__main" type="button" data-i="${i}" aria-pressed="${g.owned ? 'true' : 'false'}" aria-label="${esc(g.name)} · ${g.owned ? '구매완료' : '구매예정'} 전환">
          <span class="check__box"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-check"/></svg></span>
          <span class="check__name">${esc(g.name)}</span>
          <span class="check__chip">${g.owned ? '구매완료' : '구매예정'}</span>
        </button>
        <button class="check__del" type="button" data-del="${i}" aria-label="${esc(g.name)} 삭제"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-close"/></svg></button>
      </div>`).join('')
      : `<p class="checklist__empty"><b>아직 적어 둔 굿즈가 없어요</b><br>아래 <b>+ 항목 추가</b>로 구매예정 굿즈부터 담아 보세요</p>`;
    const owned = goods.filter(g => g.owned).length;
    $('#check-count').textContent = `${owned} / ${goods.length} 구매완료`;
    $('#check-count').hidden = !goods.length;
    $('#check-sub').textContent = goods.length ? `구매완료 ${owned} · 구매예정 ${goods.length - owned}` : '구매예정 미리 적고 구매하면 체크';
    /* 비울 항목이 없으면 전체 비우기 버튼도 감춘다 */
    $('#check-clear').hidden = !goods.length;
    if (!goods.length) $('#check-clear-confirm').classList.remove('is-on');
  }

  function clearGoods() {
    if (!state.goods.length) { $('#check-clear-confirm').classList.remove('is-on'); return; }
    const n = state.goods.length;
    state.goods = [];
    persist();
    renderChecklist();
    $('#check-clear-confirm').classList.remove('is-on');
    toast(`체크리스트 ${n}개를 비웠어요`);
  }

  function toggleGoods(i) {
    const g = state.goods[i];
    if (!g) return;
    g.owned = !g.owned;
    persist();
    renderChecklist();
  }
  function deleteGoods(i) {
    const g = state.goods[i];
    if (!g) return;
    state.goods.splice(i, 1);
    persist();
    renderChecklist();
    toast(`‘${g.name.slice(0, 14)}’ 항목을 지웠어요`);
  }
  function openCheckAdd() {
    $('#check-add-row').hidden = false;
    $('#check-add').hidden = true;
    $('#check-new-name').value = '';
    $('#check-new-name').focus();
  }
  function closeCheckAdd() {
    $('#check-add-row').hidden = true;
    $('#check-add').hidden = false;
  }
  function saveCheckItem() {
    const name = ($('#check-new-name').value || '').trim();
    if (!name) { toast('메모할 굿즈 이름을 적어 주세요'); $('#check-new-name').focus(); return; }
    state.goods.push({ name, owned: false });
    persist();
    renderChecklist();
    $('#check-new-name').value = '';
    $('#check-new-name').focus();
    toast(`‘${name.slice(0, 14)}’ 항목을 추가했어요`);
  }

  /* ── 소통 구독 · 결제 예정 ─────────────────────────────── */
  const clampDay = n => Math.max(1, Math.min(31, Math.round(Number(n) || 1)));
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

  /* 매월 dayOfMonth 일 → 오늘 이후 가장 가까운 결제일 (그 달에 그 날짜가 없으면 말일) */
  function payOnOrAfter(dayOfMonth, from) {
    const day = clampDay(dayOfMonth);
    const y = from.getFullYear(), m = from.getMonth();
    const mk = (yy, mm) => new Date(yy, mm, Math.min(day, daysInMonth(yy, mm)));
    let d = mk(y, m);
    if (dayDiff(from, d) < 0) d = mk(y, m + 1);
    return d;
  }
  function subInfo(s) {
    const pay = payOnOrAfter(s.dayOfMonth, APP_TODAY);
    const days = dayDiff(APP_TODAY, pay);
    return {
      pay, days,
      label: days === 0 ? 'D-DAY' : `D-${days}`,
      dateLabel: `${pad(pay.getMonth() + 1)}.${pad(pay.getDate())} (${WD[pay.getDay()]})`,
      tone: days <= 1 ? 'imminent' : days <= 3 ? 'soon' : 'later'
    };
  }
  /* 가까운 결제일 순 */
  function subRows() {
    return (state.subscriptions || [])
      .map(s => Object.assign({ s }, subInfo(s)))
      .sort((a, b) => (a.days - b.days) || String(a.s.app).localeCompare(String(b.s.app)));
  }
  /* settings.billingLead 일 전에 도착할 '다음 알림' — 그 알림이 말할 결제 건 */
  function nextAlert(lead) {
    const L = Math.max(0, Number(lead) || 0);
    let best = null;
    (state.subscriptions || []).forEach(s => {
      let pay = payOnOrAfter(s.dayOfMonth, APP_TODAY);
      let guard = 0;
      /* 알림일이 이미 지났으면 다음 달 결제로 넘긴다 (7일 전 알림 등) */
      while (dayDiff(APP_TODAY, addDays(pay, -L)) < 0 && guard++ < 24) pay = payOnOrAfter(s.dayOfMonth, addDays(pay, 1));
      const cand = { s, pay, alert: addDays(pay, -L), days: dayDiff(APP_TODAY, pay) };
      if (!best || cand.days < best.days) best = cand;
    });
    return best;
  }

  function renderBilling() {
    const box = $('#subs-card');
    if (!box) return;
    const rows = subRows();
    const total = (state.subscriptions || []).reduce((n, s) => n + Number(s.amount || 0), 0);
    const next = rows[0] || null;

    const list = rows.length
      ? rows.map(r => `<button class="subrow" type="button" data-sid="${esc(r.s.id)}" aria-label="${esc(r.s.app)} 매월 ${r.s.dayOfMonth}일 ${won(r.s.amount)} 결제 · 수정">
          <span class="subrow__app is-${subIconOf(r.s.app)}" aria-hidden="true"><svg viewBox="0 0 30 30"><use href="#icoA-${subIconOf(r.s.app)}"/></svg></span>
          <span class="subrow__body">
            <span class="subrow__k">${esc(r.s.app)}</span>
            <span class="subrow__d">매월 ${r.s.dayOfMonth}일 · ${won(r.s.amount)}</span>
          </span>
          <span class="subrow__dd is-${r.tone}">${r.label}</span>
        </button>`).join('')
      : `<p class="subs__empty"><b>등록된 소통 구독이 없어요</b><span>버블 · 프롬 정기결제를 등록하면 결제 전에 알려드려요</span></p>`;

    box.innerHTML = `
      <div class="subs__head">
        <div class="subs__headtext">
          <p class="subs__k">SUBSCRIPTION · BILLING</p>
          <p class="subs__title">소통 구독 · 결제 예정</p>
        </div>
        ${next
          ? `<span class="subs__badge is-${next.tone}"><em>다음 결제</em><b>${next.label}</b></span>`
          : '<span class="subs__badge is-empty"><b>미등록</b></span>'}
      </div>
      <div class="subs__sum">
        <b>${won(total)}</b>
        <span>월 고정 · ${rows.length}건${rows.length ? ' · 월 지출 자동 반영' : ''}</span>
      </div>
      <div class="subs__list">${list}</div>
      <button class="subs__add" type="button" id="subs-add">
        <svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-plus"/></svg>구독 추가
      </button>`;
  }

  function renderBillingSettings() {
    const sw = $('#set-billing');
    if (!sw) return;
    const on = !!state.settings.billingAlert;
    const lead = LEADS.includes(Number(state.settings.billingLead)) ? Number(state.settings.billingLead) : 1;
    const n = (state.subscriptions || []).length;
    sw.classList.toggle('is-on', on);
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
    $('#set-billing-d').textContent = `${on ? leadLabel(lead) : '꺼짐'} · 구독 ${n}건`;
    $$('#billing-leads .lead').forEach(b => b.classList.toggle('is-on', Number(b.dataset.lead) === lead));
    $('#billing-opt').classList.toggle('is-off', !on);

    const box = $('#billing-preview');
    const head = `<div class="pushprev__top">
        <span class="pushprev__app"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-bell"/></svg></span>
        <span class="pushprev__meta"><b>FAN ARCHIVE</b><span>${on ? leadLabel(lead) : '꺼짐'}</span></span>
      </div>`;
    if (!on) {
      box.innerHTML = `${head}<p class="pushprev__t">구독 결제 알림이 꺼져 있어요</p><p class="pushprev__d">켜두면 결제 전에 이렇게 알려드려요</p>`;
      return;
    }
    const next = nextAlert(lead);
    if (!next) {
      box.innerHTML = `${head}<p class="pushprev__t">등록된 구독이 없어요</p><p class="pushprev__d">구독을 등록하면 결제일 ${leadLabel(lead)}에 알려드려요</p>`;
      return;
    }
    const who = `${state.fav.name || '새로운 최애'} ${next.s.app}`;
    const title = lead === 0
      ? `오늘 ${who} 결제일입니다.`
      : `${who} 결제일이 ${lead}일 남았습니다.`;
    box.innerHTML = `${head}<p class="pushprev__t">${esc(title)}</p><p class="pushprev__d">${subInfo(next.s).dateLabel} 결제 · ${leadLabel(lead)} 낮 12시 알림</p>`;
  }

  /* ── 구독 결제 등록 · 편집 시트 ───────────────────────── */
  let blId = null, blDraft = { app: '버블', amount: 0, dayOfMonth: 15, custom: false };

  function renderBlApps() {
    const cur = blDraft.custom ? '__custom' : blDraft.app;
    $$('#bl-apps .cat').forEach(b => b.classList.toggle('is-on', b.dataset.app === cur));
    $('#bl-custom-field').hidden = !blDraft.custom;
  }
  function renderBlDays() {
    let html = '';
    for (let d = 1; d <= 31; d++) {
      html += `<button class="dchip${d === blDraft.dayOfMonth ? ' is-on' : ''}" type="button" data-d="${d}" aria-label="매월 ${d}일">${d}</button>`;
    }
    $('#bl-days').innerHTML = html;
    $('#bl-day-label').textContent = `${blDraft.dayOfMonth}일`;
  }
  function renderBlPreview() {
    const app = (blDraft.custom ? ($('#bl-app-custom').value || '') : blDraft.app).trim() || '새 구독';
    const pay = payOnOrAfter(blDraft.dayOfMonth, APP_TODAY);
    const days = dayDiff(APP_TODAY, pay);
    const label = days === 0 ? 'D-DAY' : `D-${days}`;
    $('#bl-preview').innerHTML = `
      <span class="blprev__ico"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-bell"/></svg></span>
      <span class="blprev__b">
        <b>다음 결제 ${pad(pay.getMonth() + 1)}.${pad(pay.getDate())} (${WD[pay.getDay()]}) · ${label}</b>
        <span>${esc(app)} · 매월 ${blDraft.dayOfMonth}일 · ${won(blDraft.amount)}</span>
      </span>`;
  }

  function openBilling(id) {
    const sub = id ? (state.subscriptions || []).find(s => s.id === id) : null;
    blId = sub ? sub.id : null;
    blDraft = sub
      ? { app: sub.app, amount: Number(sub.amount) || 0, dayOfMonth: clampDay(sub.dayOfMonth), custom: SUB_APPS.indexOf(sub.app) < 0 }
      : { app: '버블', amount: 0, dayOfMonth: 15, custom: false };
    $('#bl-k').textContent = sub ? 'SUBSCRIPTION · EDIT' : 'SUBSCRIPTION · REGISTER';
    $('#bl-title').textContent = sub ? '구독 결제 편집' : '구독 결제 등록';
    $('#bl-sub').textContent = sub ? '결제일과 금액을 바꾸면 알림도 함께 바뀌어요' : '버블 · 프롬 정기결제를 등록하면 결제 전에 알려드려요';
    $('#bl-save').textContent = sub ? '변경 저장' : '구독 저장';
    $('#bl-delete').hidden = !sub;
    $('#bl-app-custom').value = blDraft.custom ? blDraft.app : '';
    $('#bl-amount').value = blDraft.amount ? Number(blDraft.amount).toLocaleString('ko-KR') : '';
    renderBlApps();
    renderBlDays();
    renderBlPreview();
    openSheet('#sheet-billing');
  }

  function saveBilling() {
    const editing = !!blId;
    const app = (blDraft.custom ? ($('#bl-app-custom').value || '') : blDraft.app).trim();
    if (!app) { toast('어플 이름을 적어 주세요'); return; }
    const amount = Number(blDraft.amount) || 0;
    if (!(amount > 0)) { toast('월 구독료를 입력해 주세요'); return; }
    const day = clampDay(blDraft.dayOfMonth);
    if (editing) {
      const s = state.subscriptions.find(x => x.id === blId);
      if (!s) return;
      s.app = app; s.amount = amount; s.dayOfMonth = day;
    } else {
      state.subscriptions.push({ id: `sub${Date.now()}`, app, amount, dayOfMonth: day });
    }
    persist();
    renderBilling();
    renderBillingSettings();
    /* 구독료는 이번 달 지출·연간 통합 지출에 바로 합산된다 */
    renderSpend();
    renderUnified();
    closeSheets();
    toast(editing ? `${app} 구독을 수정했어요` : `${app} 구독을 등록했어요`);
  }

  function deleteBilling() {
    if (!blId) return;
    const s = state.subscriptions.find(x => x.id === blId);
    const name = s ? s.app : '구독';
    state.subscriptions = state.subscriptions.filter(x => x.id !== blId);
    persist();
    renderBilling();
    renderBillingSettings();
    renderSpend();
    renderUnified();
    closeSheets();
    toast(`${name} 구독을 삭제했어요`);
  }

  /* ── 시트 공통 ─────────────────────────────────────────── */
  function openSheet(sel) {
    closeSheets();
    $('#scrim').classList.add('is-open');
    const el = $(sel);
    el.classList.add('is-open');
    const body = el.querySelector('.sheet__body');
    if (body) {
      body.scrollTop = 0;
      setTimeout(() => el.classList.toggle('is-scroll', body.scrollHeight > body.clientHeight + 1), 80);
    }
  }
  let returnToSearch = false;
  function closeSheets() {
    /* 사용자가 스스로 닫았다(X · 바깥 터치 · 뒤로가기) — 남겨 둘 임시 저장은 없다 */
    if (typeof clearDraft === 'function') clearDraft();
    if (returnToSearch) {
      returnToSearch = false;
      $$('.sheet').forEach(s => s.classList.remove('is-open'));
      const cpScrim = $('#scrim-cp');
      if (cpScrim) cpScrim.classList.remove('is-open');
      adelId = null;
      state.selected = null;
      renderSearch($('#search-input').value || '');
      openSheet('#sheet-search');
      return;
    }
    $('#scrim').classList.remove('is-open');
    $$('.sheet').forEach(s => s.classList.remove('is-open'));
    const cpScrim = $('#scrim-cp');
    if (cpScrim) cpScrim.classList.remove('is-open');
    adelId = null;
    state.selected = null;
  }

  /* ── 1초 체크 시트 ───────────────────────────────────── */
  let draft = { date: null, ch: 'bubble', msg: 0, photo: 0, live: 0, note: '' };

  function openQuick(dateKey) {
    const rec = state.records[dateKey];
    /* 그날 기록이 이미 있으면 저장된 숫자를 그대로 채워 '수정'으로 연다.
       (예전엔 0, 0, 0 으로 열려서 저장할 때마다 누적 덧셈만 됐다) */
    draft = {
      date: dateKey, ch: (rec && rec.ch) || 'bubble',
      msg: (rec && rec.msg) || 0, photo: (rec && rec.photo) || 0, live: (rec && rec.live) || 0,
      note: (rec && rec.note) || ''
    };
    const dt = parseDay(dateKey);
    const existing = rec ? TYPES.reduce((n, t) => n + (rec[t.key] || 0), 0) : 0;
    $('#quick-date').textContent = `${dt.getMonth() + 1}월 ${dt.getDate()}일 ${WD[dt.getDay()]}요일`
      + (existing ? ` · 기존 ${existing}건` : '');
    $('#quick-title').textContent = rec ? '소통 기록 수정' : '소통 기록하기';
    $('#quick-save').textContent = rec ? '수정 저장' : '기록 저장';
    $('#quick-note').value = draft.note;
    renderQuickRows();
    openSheet('#sheet-quick');
  }

  /* 숫자 입력 — 탭해서 바로 수량을 친다 (출석형 +1 버튼과 함께 쓴다) */
  function applyStepperInput(inp, target) {
    const key = inp.dataset.count;
    const digits = String(inp.value).replace(/[^0-9]/g, '').slice(0, 3);
    const v = Math.min(999, Number(digits || 0));
    target[key] = v;
    const box = inp.closest('.stepper');
    if (box) {
      const minus = box.querySelector('[data-step="-1"]');
      if (minus) minus.disabled = v === 0;
    }
    const row = inp.closest('.qrow');
    if (row) row.classList.toggle('is-on', v > 0);
  }

  function renderQuickRows() {
    $('#quick-rows').innerHTML = TYPES.map(t => `
      <div class="qrow${draft[t.key] > 0 ? ' is-on' : ''}">
        <span class="qrow__ico"><svg viewBox="0 0 24 24"><use href="#${t.icon}"/></svg></span>
        <span class="qrow__name">${t.label}<small>${t.hint}</small></span>
        <span class="qrow__on" aria-hidden="true"><svg viewBox="0 0 24 24"><use href="#i-check"/></svg></span>
        <span class="stepper" data-key="${t.key}">
          <button type="button" data-step="-1" aria-label="${t.label} 줄이기"${draft[t.key] ? '' : ' disabled'}><svg viewBox="0 0 24 24"><use href="#i-minus"/></svg></button>
          <input class="stepper__n" type="number" inputmode="numeric" min="0" max="999" step="1" value="${draft[t.key]}" data-count="${t.key}" aria-label="${t.label} 수량 (${t.unit}) 직접 입력">
          <button type="button" data-step="1" aria-label="${t.label} 늘리기"><svg viewBox="0 0 24 24"><use href="#i-plus"/></svg></button>
        </span>
      </div>`).join('');
  }

  function saveQuick() {
    const total = TYPES.reduce((n, t) => n + draft[t.key], 0);
    const prev = state.records[draft.date];
    /* 모든 항목을 0으로 내리고 메모도 비웠다면 → 그날 기록 삭제 */
    if (!total && !draft.note) {
      if (prev) {
        delete state.records[draft.date];
        persist();
        closeSheets();
        renderCalendar();
        renderReport();
        toast('기록을 지웠어요');
      } else {
        toast('기록할 항목을 하나 이상 올려 주세요');
      }
      return;
    }
    /* 저장은 덮어쓰기 — 이미 있던 숫자에 더하지 않는다 */
    state.records[draft.date] = {
      msg: draft.msg, photo: draft.photo, live: draft.live,
      h: (prev && prev.h != null) ? prev.h : (APP_TODAY.getHours() || 23),
      ch: draft.ch,
      note: draft.note || ''
    };
    persist();
    closeSheets();
    renderCalendar();
    renderReport();
    toast(total ? `소통 ${total}건으로 저장했어요` : '메모를 저장했어요');
  }

  /* ── 날짜별 상세 시트 ─────────────────────────────────── */
  let dayKey = null, dayMode = 'view', dayDraft = null;

  function openDay(key, mode) {
    dayKey = key;
    const rec = state.records[key];
    dayMode = mode || (rec ? 'view' : 'add');
    dayDraft = rec
      ? { msg: rec.msg || 0, photo: rec.photo || 0, live: rec.live || 0, ch: rec.ch || 'bubble', h: rec.h, note: rec.note || '' }
      : { msg: 0, photo: 0, live: 0, ch: 'bubble', h: null, note: '' };
    state.selected = key;
    openSheet('#sheet-day');
    renderCalendar();
    renderDay();
  }

  function renderDay() {
    const dt = parseDay(dayKey);
    const rec = state.records[dayKey];
    $('#day-title').textContent = `${dt.getMonth() + 1}월 ${dt.getDate()}일 ${WD[dt.getDay()]}요일`;
    $('#day-k').textContent = dayMode === 'view' ? 'RECORD · DETAIL' : 'RECORD · EDIT';
    const total = dayDraft ? (dayDraft.msg + dayDraft.photo + dayDraft.live) : 0;

    const head = dayMode === 'view'
      ? (rec ? `총 ${TYPES.reduce((n, t) => n + (rec[t.key] || 0), 0)}건` : '기록 없음')
      : (rec ? `${total}건 수정 중` : '새 기록');
    $('#day-sub').textContent = head;

    if (dayMode === 'view') {
      const rows = TYPES.filter(t => rec && rec[t.key] > 0).map(t => `
        <div class="drec">
          <span class="drec__ico"><svg viewBox="0 0 24 24"><use href="#${t.icon}"/></svg></span>
          <span class="drec__name">${t.label}</span>
          <span class="drec__val">${rec[t.key]}${t.unit}</span>
        </div>`).join('');
      /* 기록이 한 건이라도 있으면 빈 상태 문구를 띄우지 않는다. 메모만 없으면 메모 블록만 생략 */
      const hasAny = !!(rec && TYPES.some(t => (rec[t.key] || 0) > 0));
      const note = rec && rec.note
        ? `<div class="dnote"><span class="dnote__k">한 줄 메모</span><p>${esc(rec.note)}</p></div>`
        : (hasAny ? '' : `<p class="dempty">이 날은 아직 소통 기록이 없어요.<br>한 번에 채워 넣어 볼까요?</p>`);
      $('#day-body').innerHTML = (rows || '') + note;
      $('#day-foot').innerHTML = rec
        ? `<button class="btn btn--primary footbtn" type="button" data-act="edit">메모 · 수정</button>`
        : `<button class="btn btn--primary btn--wide" type="button" data-act="edit">이 날 소통 기록하기</button>`;
    } else {
      $('#day-body').innerHTML = `
        <div class="qrows">${TYPES.map(t => `
          <div class="qrow${dayDraft[t.key] > 0 ? ' is-on' : ''}">
            <span class="qrow__ico"><svg viewBox="0 0 24 24"><use href="#${t.icon}"/></svg></span>
            <span class="qrow__name">${t.label}<small>${t.hint}</small></span>
            <span class="qrow__on" aria-hidden="true"><svg viewBox="0 0 24 24"><use href="#i-check"/></svg></span>
            <span class="stepper" data-key="${t.key}">
              <button type="button" data-step="-1" aria-label="${t.label} 줄이기"${dayDraft[t.key] ? '' : ' disabled'}><svg viewBox="0 0 24 24"><use href="#i-minus"/></svg></button>
              <input class="stepper__n" type="number" inputmode="numeric" min="0" max="999" step="1" value="${dayDraft[t.key]}" data-count="${t.key}" aria-label="${t.label} 수량 (${t.unit}) 직접 입력">
              <button type="button" data-step="1" aria-label="${t.label} 늘리기"><svg viewBox="0 0 24 24"><use href="#i-plus"/></svg></button>
            </span>
          </div>`).join('')}</div>
        <label class="field">
          <span class="field__label">한 줄 메모 <em>선택</em></span>
          <input class="input" id="day-note" type="text" maxlength="100" placeholder="그날의 소통을 한 줄로" value="${esc(dayDraft.note || '')}">
        </label>`;
      $('#day-foot').innerHTML = rec
        ? `<button class="btn btn--ghost btn--xs footbtn" type="button" data-act="cancel">취소</button>
           <button class="btn btn--primary footbtn" type="button" data-act="save">저장</button>`
        : `<button class="btn btn--primary btn--wide" type="button" data-act="save">기록 저장</button>`;
    }
  }

  function dayStep(key, delta) {
    dayDraft[key] = Math.max(0, Math.min(999, dayDraft[key] + delta));
    const noteEl = $('#day-note');
    if (noteEl) dayDraft.note = noteEl.value;
    renderDay();
  }

  function saveDay() {
    const total = ['msg', 'photo', 'live'].reduce((n, k) => n + dayDraft[k], 0);
    const prev = state.records[dayKey];
    if (!total && !dayDraft.note) {
      if (prev) {                     // 전부 0 + 메모 없음 → 그날 기록 삭제
        delete state.records[dayKey];
        persist();
        dayMode = 'view';
        renderCalendar();
        renderReport();
        renderDay();
        toast('기록을 지웠어요');
        return;
      }
      toast('기록할 항목을 올려 주세요'); return;
    }
    state.records[dayKey] = {
      msg: dayDraft.msg, photo: dayDraft.photo, live: dayDraft.live,
      h: (prev && prev.h != null) ? prev.h : 22,
      ch: dayDraft.ch, note: dayDraft.note || ''
    };
    persist();
    dayMode = 'view';
    renderCalendar();
    renderReport();
    renderDay();
    toast(`${md(dayKey)} 기록을 저장했어요`);
  }

  /* ── 최애 프로필 편집 · 새 아티스트 등록 ─────────────── */
  let pfDraft = null, pfMode = 'edit';
  function openProfile(opts) {
    pfMode = (opts && opts.mode) || 'edit';
    const isNew = pfMode === 'new';
    pfDraft = isNew
      ? { name: '', kind: '솔로 아티스트', since: '', birth: '', photo: null, hex: '#5B4BFF' }
      : JSON.parse(JSON.stringify(state.fav));
    $('#pf-k').textContent = isNew ? 'FAVORITE · NEW' : 'FAVORITE · PROFILE';
    $('#pf-title').textContent = isNew ? '새로운 최애 등록' : '최애 프로필';
    $('#pf-sub').textContent = isNew ? '이름 · 활동 형태 · 상징 컬러' : '이름 · 데뷔/입덕일 · 생일 · 상징 컬러';
    $('#pf-save').textContent = isNew ? '아티스트 추가' : '프로필 저장';
    /* 삭제는 PRO에서 2명 이상일 때만 — 무료 플랜은 최애 1명이라 초기화만 (아래 canDeleteArtist) */
    $('#pf-del-name').textContent = isNew ? '' : activeArtist().name;
    setPfConfirm(false);
    setPfResetConfirm(false);
    $('#pf-name').value = pfDraft.name;
    updateNameCount();
    $('#pf-kind').value = pfDraft.kind;
    $('#pf-since').value = fmtDot(pfDraft.since);
    $('#pf-birth').value = fmtDot(pfDraft.birth);
    const hex = isNew ? pfDraft.hex : state.color.hex;
    $('#pf-hex').textContent = hex.toUpperCase();
    const swatch = $('#pf-swatch');
    if (swatch) swatch.style.background = hex;
    renderPresets(hex);
    renderAvatars();
    openSheet('#sheet-profile');
  }
  /* 삭제는 PRO에서 최애가 2명 이상일 때만 — 무료 플랜은 1명만 쓰므로 삭제 대신 초기화만 */
  function canDeleteArtist() {
    return isPro() && state.artists.length > 1;
  }
  /* 2단계 확인 — 삭제 버튼을 물리고 확인 카드를 보여준다 */
  function setPfConfirm(on) {
    $('#pf-del-confirm').classList.toggle('is-on', !!on);
    $('#pf-del').hidden = !!on || pfMode === 'new' || !canDeleteArtist();
    if (on) setPfResetConfirm(false);   /* 확인 카드는 한 번에 하나만 */
  }
  /* 초기화 후 새로 시작 — 지울 다른 최애가 없을 때(마지막 1명) 또는 무료 플랜에서
     이 최애의 기록을 모두 비우고 같은 자리에서 새로운 최애를 받는다 */
  function canResetArtist() {
    return pfMode !== 'new' && (state.artists.length <= 1 || !isPro());
  }
  function setPfResetConfirm(on) {
    const box = $('#pf-reset-confirm');
    if (box) box.classList.toggle('is-on', !!on);
    const btn = $('#pf-reset');
    if (btn) btn.hidden = !!on || !canResetArtist();
    /* 확인 카드는 한 번에 하나만 — 초기화 확인을 열면 삭제 확인은 물린다 */
    if (on) {
      const c = $('#pf-del-confirm');
      if (c) c.classList.remove('is-on');
      const b = $('#pf-del');
      if (b) b.hidden = pfMode === 'new' || !canDeleteArtist();
    }
  }
  /* 초기화 실행 — 이 최애의 기록·사진·프로필 값을 모두 비우고, 바로 새로운 최애 입력을 받는다 */
  function resetArtist() {
    const a = activeArtist();
    if (!a) return;
    a.name = '';
    a.kind = '';
    a.since = ymd(APP_TODAY);   /* 새 아티스트와 같은 기본값 — 입덕일은 오늘 */
    a.birth = '';
    a.photo = null;
    a.hex = '#5B4BFF';
    a.budget = 0;               /* 새 아티스트는 예산 미설정 */
    a.records = {};
    a.goods = [];
    a.spends = [];
    a.tickets = [];
    a.subscriptions = [];
    loadArtist(a);
    state.month = { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() };
    state.spendMonth = { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() };
    state.reportMonth = { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() };
    state.reportScope = 'month';
    state.reportYear = APP_TODAY.getFullYear();
    state.selected = null;
    persist();
    renderAll();
    openProfile({ mode: 'edit' });       /* 곧바로 새로운 최애 정보 입력 */
    toast('기록을 모두 지웠어요 · 새로운 최애를 입력해 주세요');
  }
  function renderPresets(hex) {
    const cur = String(hex || state.color.hex).toLowerCase();
    $('#pf-presets').innerHTML = PRESETS.map(p =>
      `<button class="cc${p.hex.toLowerCase() === cur ? ' is-on' : ''}" type="button" data-hex="${p.hex}" aria-label="${p.label} ${p.hex}" title="${p.label}"><i style="background:${p.hex}"></i></button>`
    ).join('');
  }
  function setCustomColor(hex) {
    if (!isHex(hex)) return;
    const h = hex.toLowerCase();
    if (pfMode === 'new' && pfDraft) {
      pfDraft.hex = h;
      $('#pf-hex').textContent = h.toUpperCase();
      const sw = $('#pf-swatch');
      if (sw) sw.style.background = h;
      renderPresets(h);
      return;
    }
    state.color = { hex: h };
    applyTheme();
    renderPresets();
    persist();
  }

  /* ── 커스텀 컬러 피커 (인앱) ────────────────────────────
     네이티브 <input type=color> 대신 앱 톤에 맞춘 시트:
     채도·명도 2D 팔레트 · 색조 슬라이더 · HEX 직접 입력 · 추천 팔레트 */
  const CP_SUGGESTS = [
    { hex: '#5B4BFF', label: '일렉트릭 인디고' },
    { hex: '#FF3E8A', label: '팬덤 핑크' },
    { hex: '#FF6A3D', label: '선셋 코랄' },
    { hex: '#FFB000', label: '스테이지 앰버' },
    { hex: '#1FB57A', label: '포레스트 그린' },
    { hex: '#00BFB2', label: '아쿠아 민트' },
    { hex: '#3B82F6', label: '스카이 블루' },
    { hex: '#8B5CF6', label: '바이올렛' },
    { hex: '#C2456A', label: '크림슨 로즈' },
    { hex: '#15171F', label: '잉크 블랙' }
  ];
  let cp = { h: 246, s: 0.65, v: 1 };

  function hexToHsv(hex) {
    let [r, g, b] = hexToRgb(hex);
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return { h, s: max ? d / max : 0, v: max };
  }
  function hsvToHex(h, s, v) {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let rgb;
    if (h < 60) rgb = [c, x, 0];
    else if (h < 120) rgb = [x, c, 0];
    else if (h < 180) rgb = [0, c, x];
    else if (h < 240) rgb = [0, x, c];
    else if (h < 300) rgb = [x, 0, c];
    else rgb = [c, 0, x];
    return toHex(rgb.map(n => (n + m) * 255));
  }
  const cpHex = () => hsvToHex(cp.h, cp.s, cp.v);

  function openColorPicker() {
    const cur = (pfMode === 'new' && pfDraft) ? (pfDraft.hex || '#5B4BFF') : (state.color.hex || '#5B4BFF');
    cp = hexToHsv(isHex(cur) ? cur : '#5B4BFF');
    renderColorChips();
    renderColorPicker();
    $('#sheet-color').classList.add('is-open');
    $('#scrim-cp').classList.add('is-open');
  }
  function closeColorPicker() {
    $('#sheet-color').classList.remove('is-open');
    $('#scrim-cp').classList.remove('is-open');
  }
  function renderColorChips() {
    $('#cp-chips').innerHTML = CP_SUGGESTS.map(c =>
      `<button class="cp-chip" type="button" data-hex="${c.hex}" aria-label="${c.label} ${c.hex}" title="${c.label}"><i style="background:${c.hex}"></i></button>`
    ).join('');
  }
  function renderColorPicker() {
    const hex = cpHex();
    $('#cp-sv').style.background = `hsl(${cp.h.toFixed(1)} 100% 50%)`;
    const dot = $('#cp-dot');
    dot.style.left = (cp.s * 100).toFixed(1) + '%';
    dot.style.top = ((1 - cp.v) * 100).toFixed(1) + '%';
    dot.style.background = hex;
    const hd = $('#cp-hue-dot');
    hd.style.left = (cp.h / 360 * 100).toFixed(1) + '%';
    hd.style.background = `hsl(${cp.h.toFixed(1)} 100% 50%)`;
    const chip = $('#cp-preview');
    chip.style.background = hex;
    chip.style.color = luminance(hex) > 0.62 ? '#0E0F13' : '#FFFFFF';
    $('#cp-hex').textContent = hex.toUpperCase();
    const inp = $('#cp-hex-input');
    if (document.activeElement !== inp) inp.value = hex.toUpperCase();
    $$('#cp-chips .cp-chip').forEach(b =>
      b.classList.toggle('is-on', b.dataset.hex.toLowerCase() === hex.toLowerCase()));
  }
  function bindDrag(el, onMove) {
    if (!el) return;
    let on = false;
    const apply = e => {
      const r = el.getBoundingClientRect();
      const x = Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1);
      const y = Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1);
      onMove(x, y);
    };
    el.addEventListener('pointerdown', e => {
      on = true;
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      apply(e);
      e.preventDefault();
    });
    el.addEventListener('pointermove', e => { if (on) apply(e); });
    el.addEventListener('pointerup', () => { on = false; });
    el.addEventListener('pointercancel', () => { on = false; });
  }
  function saveProfile() {
    const name = graphemes(($('#pf-name').value || '').trim()).slice(0, NAME_MAX).join('');
    if (!name) { toast('최애 이름을 적어 주세요'); return; }
    const kind = ($('#pf-kind').value || '').trim() || '아티스트';
    const sinceText = $('#pf-since').value.trim();
    const since = parseDot(sinceText);
    if (sinceText && !since) { toast('데뷔일 또는 입덕일을 YYYY.MM.DD로 적어 주세요'); return; }
    const birthText = $('#pf-birth').value.trim();
    const birth = parseDot(birthText);
    if (birthText && !birth) { toast('생일을 YYYY.MM.DD로 적어 주세요'); return; }

    if (pfMode === 'new') {
      flushActive();
      const a = {
        id: `a${Date.now()}`, name, kind,
        since: since || ymd(APP_TODAY), birth: birth || '',
        photo: (pfDraft && pfDraft.photo) || null,
        hex: (pfDraft && pfDraft.hex) || '#5B4BFF',
        budget: 0, records: {}, goods: [], spends: [], tickets: [], subscriptions: []
      };
      state.artists.push(a);
      loadArtist(a);
      persist();
      renderAll();
      closeSheets();
      toast(`${name} 아티스트를 추가했어요`);
      return;
    }

    state.fav.name = name;
    state.fav.kind = kind;
    if (since) state.fav.since = since;
    if (birth) state.fav.birth = birth;

    persist();
    renderAll();
    closeSheets();
    toast('최애 프로필을 저장했어요');
  }

  /* ── 이미지 읽기 ──────────────────────────────────────── */
  function readImage(file, tw, th, cb) {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = tw; c.height = th;
        const g = c.getContext('2d');
        const scale = Math.max(tw / im.width, th / im.height);
        const w = im.width * scale, h = im.height * scale;
        g.drawImage(im, (tw - w) / 2, (th - h) / 2, w, h);
        cb(c.toDataURL('image/jpeg', 0.88));
      };
      im.onerror = () => toast('이미지를 읽지 못했어요');
      im.src = fr.result;
    };
    fr.onerror = () => toast('이미지를 읽지 못했어요');
    fr.readAsDataURL(file);
  }

  /* ── 프로필 사진 위치 맞추기 (정사각형 크롭) ──────────────
     예전에는 파일을 고르는 순간 320×320 가운데 잘라 저장해서, 세로로 긴 인물 사진은
     얼굴 위가 잘려 나갔다. 이제는 크롭 화면을 띄워 사용자가 직접 맞춘다.
     · 흰 바 — 왼쪽 ← (취소) · 오른쪽 적용하기, 그 아래 화면 폭을 꽉 채운 정사각형
     · 사진은 프레임 밖까지 그대로 보이고, 잘려 나갈 바깥만 반투명 어둡게 덮는다
     · 끌어서 상하좌우 이동 · 두 손가락 핀치로 1.0x~3.0x (프레임에 빈틈이 생기지 않게 막음)
     · 적용하기 → 프레임 안 영역만 512×512 로 잘라 기존 저장 흐름에 넘긴다 */
  const CROP_OUT = 512;          /* 저장 해상도 — 프로필 썸네일·백업에 충분하고 가볍다 */
  const CROP_ZMAX = 3;           /* 최대 확대 3.0x */
  const crop = {
    on: false, cb: null, img: null,
    natW: 0, natH: 0,             /* 원본 픽셀 크기 */
    frameW: 0, frameH: 0,         /* 프레임(크롭 창) 크기 — 캔버스 기준(스케일 전) */
    k: 1,                         /* 화면에 그려진 배율 — 네이티브 셸은 .stage 를 1이 아닌 배율로 줄인다 */
    base: 1, zoom: 1, x: 0, y: 0, /* base=cover 배율, zoom=사용자 확대, x·y=프레임 기준 이동 */
    pointers: new Map(), drag: null, pinch: null
  };
  const $crop = id => document.getElementById(id);

  /* 화면에 그려지는 이미지 크기 (원본 × cover × zoom) */
  function cropDims() {
    return { w: crop.natW * crop.base * crop.zoom, h: crop.natH * crop.base * crop.zoom };
  }
  /* 프레임 밖으로 빈틈이 생기지 않게 이동 범위를 막는다 */
  function cropClamp() {
    const d = cropDims();
    crop.x = Math.min(0, Math.max(crop.frameW - d.w, crop.x));
    crop.y = Math.min(0, Math.max(crop.frameH - d.h, crop.y));
  }
  function cropPaint() {
    const im = $crop('crop-img');
    if (!im) return;
    im.style.width = (crop.natW * crop.base) + 'px';
    im.style.height = (crop.natH * crop.base) + 'px';
    im.style.transform = `translate3d(${crop.x.toFixed(2)}px,${crop.y.toFixed(2)}px,0) scale(${crop.zoom.toFixed(4)})`;
  }
  /* 확대/축소 — 기준점(ax, ay) 아래의 사진 지점이 제자리에 있도록 이동도 같이 보정 */
  function cropSetZoom(z, ax, ay) {
    const next = Math.min(CROP_ZMAX, Math.max(1, z));
    const atX = (typeof ax === 'number') ? ax : crop.frameW / 2;
    const atY = (typeof ay === 'number') ? ay : crop.frameH / 2;
    const before = cropDims();
    const px = (atX - crop.x) / before.w;   /* 기준점이 가리키는 사진 좌표 (0~1) */
    const py = (atY - crop.y) / before.h;
    crop.zoom = next;
    const after = cropDims();
    crop.x = atX - px * after.w;
    crop.y = atY - py * after.h;
    cropClamp();
    cropPaint();
  }
  /* 처음 배치 — 정사각형을 꽉 채우고(cover), 세로로 긴 사진은 위쪽이 잘리지 않도록
     남는 높이의 20%만 아래로 내린 지점에서 시작한다. 사용자가 바로 끌어 조정할 수 있다. */
  function cropLayout() {
    const frame = $crop('crop-frame');
    const im = $crop('crop-img');
    if (!frame || !im || !crop.img) return;
    /* offsetWidth 는 transform 이 걸리기 전의 캔버스 크기 — 이미지 크기도 이 기준으로 잡아야
       네이티브 셸(.stage 를 줄여 그리는)에서도 프레임과 사진이 딱 맞는다 */
    crop.frameW = frame.offsetWidth || 300;
    crop.frameH = frame.offsetHeight || crop.frameW;
    const r = frame.getBoundingClientRect();
    crop.k = (crop.frameW > 0 && r.width > 0) ? (r.width / crop.frameW) : 1;
    crop.base = Math.max(crop.frameW / crop.natW, crop.frameH / crop.natH);
    crop.zoom = 1;
    const w = crop.natW * crop.base, h = crop.natH * crop.base;
    crop.x = (crop.frameW - w) / 2;
    crop.y = -(Math.max(0, h - crop.frameH) * 0.2);
    cropClamp();
    cropPaint();
  }
  function cropIsOpen() { return crop.on; }
  function openPhotoCrop(file, cb) {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      const im = new Image();
      im.onload = () => {
        crop.img = im;
        crop.natW = im.naturalWidth || im.width;
        crop.natH = im.naturalHeight || im.height;
        crop.cb = cb || null;
        crop.zoom = 1; crop.x = 0; crop.y = 0;
        crop.pointers.clear(); crop.drag = null; crop.pinch = null;
        crop.on = true;
        const box = $crop('photo-cropper');
        const pic = $crop('crop-img');
        if (!box || !pic) return;
        pic.src = fr.result;
        box.classList.add('is-open');
        box.setAttribute('aria-hidden', 'false');
        requestAnimationFrame(cropLayout);   /* 프레임 크기는 열린 뒤에 잰다 */
      };
      im.onerror = () => toast('이미지를 읽지 못했어요');
      im.src = fr.result;
    };
    fr.onerror = () => toast('이미지를 읽지 못했어요');
    fr.readAsDataURL(file);
  }
  /* 취소 — 고른 사진은 버리고 기존 프로필 사진을 그대로 둔다 */
  function closeCrop() {
    crop.on = false; crop.cb = null; crop.img = null;
    crop.pointers.clear(); crop.drag = null; crop.pinch = null;
    const box = $crop('photo-cropper');
    if (box) {
      box.classList.remove('is-open');
      box.setAttribute('aria-hidden', 'true');
    }
    const pic = $crop('crop-img');
    if (pic) pic.removeAttribute('src');
  }
  /* 적용 — 프레임 안 사각형을 원본 좌표로 환산해 512×512 캔버스에 담는다 */
  function applyCrop() {
    if (!crop.on || !crop.img) return;
    const d = cropDims();
    const sx = (-crop.x / d.w) * crop.natW;
    const sy = (-crop.y / d.h) * crop.natH;
    const sw = (crop.frameW / d.w) * crop.natW;
    const sh = (crop.frameH / d.h) * crop.natH;
    const c = document.createElement('canvas');
    c.width = CROP_OUT; c.height = CROP_OUT;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.fillStyle = '#FFFFFF';
    g.fillRect(0, 0, CROP_OUT, CROP_OUT);
    g.drawImage(crop.img, sx, sy, sw, sh, 0, 0, CROP_OUT, CROP_OUT);
    const dataUrl = c.toDataURL('image/jpeg', 0.9);
    const cb = crop.cb;
    closeCrop();
    if (cb) cb(dataUrl);
  }
  /* 프레임 좌표 — 손가락이 프레임 안 어디를 가리키는지 (화면 배율을 되돌려 캔버스 좌표로) */
  function cropLocal(e) {
    const r = $crop('crop-frame').getBoundingClientRect();
    const k = crop.k || 1;
    return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
  }
  /* 화면에서 움직인 거리를 캔버스 좌표로 */
  function cropDelta(dx, dy) {
    const k = crop.k || 1;
    return { x: dx / k, y: dy / k };
  }
  function cropMid() {
    const pts = [...crop.pointers.values()];
    if (pts.length < 2) return null;
    return cropLocal({ clientX: (pts[0].cx + pts[1].cx) / 2, clientY: (pts[0].cy + pts[1].cy) / 2 });
  }
  function cropDown(e) {
    if (!crop.on) return;
    crop.pointers.set(e.pointerId, { cx: e.clientX, cy: e.clientY });
    if (crop.pointers.size === 1) {
      crop.drag = { x: crop.x, y: crop.y, cx: e.clientX, cy: e.clientY };
      crop.pinch = null;
    } else if (crop.pointers.size === 2) {
      const pts = [...crop.pointers.values()];
      crop.pinch = {
        dist: Math.max(1, Math.hypot(pts[0].cx - pts[1].cx, pts[0].cy - pts[1].cy)),
        zoom: crop.zoom,
        mid: cropMid()
      };
      crop.drag = null;
    }
    const stage = $crop('crop-stage');
    if (stage) { try { stage.setPointerCapture(e.pointerId); } catch (_) {} }
    e.preventDefault();
  }
  function cropMove(e) {
    if (!crop.on || !crop.pointers.has(e.pointerId)) return;
    crop.pointers.set(e.pointerId, { cx: e.clientX, cy: e.clientY });
    if (crop.pointers.size >= 2 && crop.pinch) {
      /* 두 손가락 — 벌린 거리만큼 확대하고, 손가락 중심이 움직인 만큼 사진도 따라 옮긴다 */
      const pts = [...crop.pointers.values()].slice(0, 2);
      const dist = Math.max(1, Math.hypot(pts[0].cx - pts[1].cx, pts[0].cy - pts[1].cy));
      const mid = cropMid();
      cropSetZoom(crop.pinch.zoom * (dist / crop.pinch.dist), crop.pinch.mid.x, crop.pinch.mid.y);
      const dm = cropDelta(mid.x - crop.pinch.mid.x, mid.y - crop.pinch.mid.y);
      crop.x += dm.x;
      crop.y += dm.y;
      cropClamp();
      cropPaint();
    } else if (crop.drag) {
      const d = cropDelta(e.clientX - crop.drag.cx, e.clientY - crop.drag.cy);
      crop.x = crop.drag.x + d.x;
      crop.y = crop.drag.y + d.y;
      cropClamp();
      cropPaint();
    }
    e.preventDefault();
  }
  function cropUp(e) {
    if (!crop.pointers.has(e.pointerId)) return;
    crop.pointers.delete(e.pointerId);
    if (crop.pointers.size === 1) {
      /* 한 손가락이 남으면 그 손가락 기준으로 다시 끌 수 있게 */
      const p = [...crop.pointers.values()][0];
      crop.drag = { x: crop.x, y: crop.y, cx: p.cx, cy: p.cy };
      crop.pinch = null;
    } else if (crop.pointers.size === 0) {
      crop.drag = null;
      crop.pinch = null;
    }
  }

  /* ── 통합 검색 ────────────────────────────────────────── */
  const SUGS = ['인증샷', '셋리스트', 'SCOPE', '포카', '라이브'];
  function openSearch() {
    $('#search-input').value = '';
    $('#search-input').closest('.searchfield').classList.remove('has-value');
    $('#search-sug').innerHTML = SUGS.map(s => `<button class="sug" type="button" data-q="${esc(s)}">${esc(s)}</button>`).join('');
    renderSearch('');
    syncToggles();
    openSheet('#sheet-search');
  }
  function searchAll(q) {
    const key = q.trim().toLowerCase();
    const groups = [];
    const recs = Object.entries(state.records)
      .map(([d, r]) => Object.assign({ d }, r))
      .sort((a, b) => b.d.localeCompare(a.d))
      .filter(r => {
        if (!key) return true;
        const hay = [r.note, r.d, ...TYPES.filter(t => r[t.key] > 0).map(t => t.label)].join(' ').toLowerCase();
        return hay.includes(key);
      }).slice(0, key ? 6 : 3);
    if (recs.length) {
      groups.push({ k: '소통 기록', items: recs.map(r => ({
        type: 'record', id: r.d, icon: 'i-chat',
        title: `${md(r.d)} ${WD[parseDay(r.d).getDay()]} · ${TYPES.reduce((n, t) => n + (r[t.key] || 0), 0)}건`,
        memo: r.note || TYPES.filter(t => r[t.key] > 0).map(t => `${t.label} ${r[t.key]}`).join(' · '),
        tag: TYPES.filter(t => r[t.key] > 0).map(t => `${t.label} ${r[t.key]}${t.unit}`).join('  ')
      })) });
    }
    const tickets = state.tickets.filter(t => {
      if (!key) return true;
      return [t.title, t.venue, t.memo, t.review, t.setlist, t.zone, t.kind, (t.photos || []).length ? '인증샷' : ''].join(' ').toLowerCase().includes(key);
    });
    if (tickets.length) {
      groups.push({ k: '공연 · 후기', items: tickets.map(t => ({
        type: 'ticket', id: t.id, icon: 'i-ticket',
        title: t.title,
        memo: (t.review || t.memo || '아직 후기가 없어요').slice(0, 76),
        tag: `${md(t.date)} · ${t.venue}`
      })) });
    }
    const goods = state.goods.filter(g => !key || g.name.toLowerCase().includes(key));
    if (goods.length) {
      groups.push({ k: '굿즈 체크리스트', items: goods.map((g, i) => ({
        type: 'goods', id: String(i), icon: 'i-tag',
        title: g.name, memo: g.owned ? '구매완료 · 체크리스트에서 관리' : '구매예정 · 아직 구매 전', tag: g.owned ? '구매완료' : '구매예정'
      })) });
    }
    const spends = (state.spends || []).filter(s => {
      if (!key) return true;
      return [s.name, catOf(s).label, s.date].join(' ').toLowerCase().includes(key);
    }).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, key ? 6 : 3);
    if (spends.length) {
      groups.push({ k: '가계부 지출', items: spends.map(s => ({
        type: 'spend', id: s.id, icon: 'i-wallet',
        title: s.name,
        memo: `${md(s.date)} · ${won(s.amount)}`,
        tag: catOf(s).label
      })) });
    }
    if (key && ('알림 설정 리마인더 소통'.includes(key) || key === '알림')) {
      groups.push({ k: '설정', items: [{ type: 'setting', id: 'settings', icon: 'i-bell', title: '소통 리마인더', memo: '알림 · 리마인더 설정 열기', tag: state.settings.reminder ? '켜짐' : '꺼짐' }] });
    }
    return groups;
  }
  function renderSearch(q) {
    const groups = searchAll(q);
    if (!groups.length) {
      $('#search-results').innerHTML = `<p class="sempty">‘${esc(q)}’에 대한 기록이 없어요.<br>다른 키워드로 찾아보세요.</p>`;
      return;
    }
    $('#search-results').innerHTML = groups.map(g => `
      <div class="sgrp">
        <span class="sgrp__k">${g.k}</span>
        ${g.items.map(it => `
          <button class="sres" type="button" data-type="${it.type}" data-id="${esc(it.id)}">
            <span class="sres__ico"><svg viewBox="0 0 24 24"><use href="#${it.icon}"/></svg></span>
            <span class="sres__body">
              <span class="sres__k">${esc(it.title)}</span>
              <span class="sres__m">${esc(it.memo)}</span>
              <span class="sres__t">${esc(it.tag)}</span>
            </span>
          </button>`).join('')}
      </div>`).join('');
  }

  /* ── 설정 ─────────────────────────────────────────────── */
  function syncToggles() {
    [['#set-remind', state.settings.reminder], ['#set-monthly', state.settings.monthly],
      ['#set-billing', state.settings.billingAlert]].forEach(([sel, on]) => {
      const el = $(sel);
      if (!el) return;
      el.classList.toggle('is-on', !!on);
      el.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    $('#bell-dot').style.display = state.settings.reminder ? '' : 'none';
  }
  function openSettings() {
    $('#reset-confirm').classList.remove('is-on');
    renderDataStat();
    syncToggles();
    renderBillingSettings();
    openSheet('#sheet-settings');
  }
  /* 데이터 섹션 부제 — 마지막 백업 날짜 */
  function renderDataStat() {
    const el = $('#set-data-stat-k');
    if (!el) return;
    el.textContent = state.lastBackup
      ? `이 기기에 안전하게 보관 중 · 마지막 백업 ${fmtDot(state.lastBackup)}`
      : '이 기기에 안전하게 보관 중 · 아직 백업 안 함';
  }
  function backup() {
    flushActive();
    const data = {
      app: 'FAN ARCHIVE', version: 3, exportedAt: new Date().toISOString(),
      artists: state.artists, activeId: state.activeId, pro: state.pro, report: state.report,
      settings: state.settings, inquiries: state.inquiries, noticesRead: state.noticesRead,
      lastBackup: state.lastBackup,
      fav: state.fav, color: state.color, budget: state.budget,
      records: state.records, goods: state.goods, spends: state.spends, tickets: state.tickets,
      subscriptions: state.subscriptions
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const done = () => {
      state.lastBackup = ymd(APP_TODAY);
      persist();
      renderDataStat();
    };
    if (isNativeApp()) {
      exportNative(blob, 'fan-archive-backup.json', '백업 파일 저장 · 공유')
        .then(ok => {
          if (ok) { done(); toast('백업 파일을 내보냈어요'); }
          else toast('백업 파일을 내보내지 못했어요');
        })
        .catch(() => toast('백업 파일을 내보내지 못했어요'));
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fan-archive-backup.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    done();
    toast('백업 파일을 저장했어요');
  }
  function resetData() {
    const fresh = defaults();
    Object.keys(fresh).forEach(k => { state[k] = fresh[k]; });
    state.month = { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() };
    state.spendMonth = { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() };
    state.reportMonth = { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() };
    try { localStorage.removeItem(STORE_KEY); } catch (e) { /* 무시 */ }
    renderAll();
    closeSheets();
    toast('샘플 데이터로 되돌렸어요');
  }

  /* ── 백업 불러오기(복원) ────────────────────────────────
     설정의 '백업 파일 저장'이 만든 JSON을 그대로 다시 삼킨다.
     모양이 다른 파일(다른 앱 · 깨진 JSON)은 상태를 건드리지 않고 토스트로만 알린다. */
  function looksLikeBackup(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
    if (Array.isArray(raw.artists) && raw.artists.some(a => a && typeof a === 'object')) return true;
    /* v2(단일 최애) 백업도 받아 준다 */
    return !!(raw.fav && typeof raw.fav === 'object');
  }

  function restoreBackup(raw) {
    if (!looksLikeBackup(raw)) return { ok: false, why: 'FAN ARCHIVE 백업 파일이 아니에요' };
    let artists = (Array.isArray(raw.artists) ? raw.artists : [])
      .filter(a => a && typeof a === 'object');
    if (!artists.length) {
      const legacy = raw.fav;
      artists = [{
        id: 'a1', name: legacy.name, kind: legacy.kind, since: legacy.since, birth: legacy.birth,
        photo: legacy.photo, hex: raw.color && raw.color.hex, budget: raw.budget,
        records: raw.records, goods: raw.goods, spends: raw.spends, tickets: raw.tickets,
        subscriptions: raw.subscriptions
      }];
    }
    const loaded = artists.map(normalizeArtist);
    /* id 가 겹치면 뒤엣것을 밀어 준다 — 전환 · 저장이 한 최애로 몰리지 않게 */
    const seen = new Set();
    loaded.forEach((a, i) => {
      if (!a.id || seen.has(a.id)) a.id = `a${i + 1}`;
      while (seen.has(a.id)) a.id = `${a.id}b`;
      seen.add(a.id);
    });

    const pro = Object.assign({ enabled: false, plan: 'yearly' }, (raw.pro && typeof raw.pro === 'object') ? raw.pro : {});
    pro.enabled = !!pro.enabled;
    pro.plan = pro.plan === 'monthly' ? 'monthly' : 'yearly';
    pro.promo = typeof pro.promo === 'string' ? pro.promo : '';
    const report = Object.assign({ template: 'simple', watermark: true }, (raw.report && typeof raw.report === 'object') ? raw.report : {});
    if (REPORT_TPLS.indexOf(report.template) < 0) report.template = report.template === 'polaroid' ? 'gradient' : 'simple';
    report.watermark = report.watermark !== false;

    const ids = loaded.map(a => a.id);
    let activeId = ids.includes(raw.activeId) ? raw.activeId : ids[0];
    if (!pro.enabled && activeId !== ids[0]) activeId = ids[0];

    state.artists = loaded;
    state.activeId = activeId;
    state.pro = pro;
    state.report = report;
    state.settings = mergeSettings(raw.settings);
    state.inquiries = Array.isArray(raw.inquiries) ? raw.inquiries.filter(x => x && typeof x === 'object') : [];
    state.noticesRead = !!raw.noticesRead;
    state.lastBackup = isIsoDate(raw.lastBackup) ? raw.lastBackup : null;
    state.month = { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() };
    state.spendMonth = { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() };
    state.reportMonth = { y: APP_TODAY.getFullYear(), m: APP_TODAY.getMonth() };
    ui.pastAll = false;
    ui.spendsAll = false;
    venueFilter = 'all';
    loadArtist(activeArtist());

    persist();
    applyTheme();
    renderAll();
    syncToggles();

    return {
      ok: true,
      artists: state.artists.length,
      tickets: state.tickets.length,
      days: Object.keys(state.records || {}).length,
      spends: state.spends.length,
      goods: state.goods.length
    };
  }

  function pickBackup() {
    const input = $('#restore-input');
    if (!input) return;
    input.value = '';
    input.click();
  }

  function readBackupFile(file) {
    if (!file) return;
    const name = String(file.name || '').toLowerCase();
    if (!/\.json$/.test(name) && String(file.type || '').indexOf('json') < 0) {
      toast('백업 파일을 골라 주세요');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      let raw = null;
      try { raw = JSON.parse(String(reader.result || '')); } catch (e) { raw = null; }
      if (!raw) { toast('백업 파일을 읽을 수 없어요 · 파일을 확인해 주세요'); return; }
      const res = restoreBackup(raw);
      if (!res.ok) { toast(res.why || 'FAN ARCHIVE 백업 파일이 아니에요'); return; }
      closeSheets();
      toast(`백업 데이터를 복원했어요 · 공연 ${res.tickets}건 · 기록 ${res.days}일`);
    };
    reader.onerror = () => toast('백업 파일을 읽을 수 없어요 · 다시 시도해 주세요');
    reader.readAsText(file);
  }

  /* ── 공지사항 ─────────────────────────────────────────── */
  const NOTICES = [
    { id: 'n0', tag: '업데이트', isNew: true, title: '공연 · 팬미팅 티켓, 유형을 골라 담아요', date: '2026.11.30',
      body: '티켓을 담을 때 콘서트 · 팬미팅 · 기타 중에 고르면 카드와 상세에 유형이 함께 보여요. 홈의 D-day 카드도 예정된 일정의 유형으로 바뀝니다.' },
    { id: 'n1', tag: '업데이트', isNew: true, title: 'v1.0 오픈 안내', date: '2026.11.30',
      body: '최애를 등록하면 소통 기록 · 월말정산 · 오프 티켓 · 덕질 가계부를 한 곳에서 굴릴 수 있어요. 기록과 사진은 서버로 보내지 않고 이 기기에만 저장됩니다.' },
    { id: 'n2', tag: '업데이트', isNew: true, title: '월말정산에 파스텔 그라데이션 스킨을 더했어요', date: '2026.11.30',
      body: '폴라로이드 카드를 내리고 파스텔 그라데이션 카드를 넣었어요. 심플 · 다크는 무료, 파스텔은 PRO에서 고를 수 있고 저장하는 리포트 이미지도 같은 스킨으로 나옵니다.' },
    { id: 'n3', tag: '안내', isNew: false, title: '하단 탭이 4개로 나뉘었어요', date: '2026.11.26',
      body: '소통 / 월말정산 / 티켓 · 굿즈 / 가계부. 월말정산은 소통 이야기만 담고, 지출과 정기결제는 가계부로 옮겼어요.' },
    { id: 'n4', tag: '안내', isNew: false, title: '굿즈 체크리스트, 이제 무제한', date: '2026.11.26',
      body: '티켓 · 굿즈 탭의 굿즈 체크리스트에 콘서트 MD·사고 싶은 굿즈를 원하는 만큼 적고, × 로 지울 수 있어요. 구매예정 / 구매완료는 탭해서 바로 바뀝니다.' }
  ];
  let notiOpen = NOTICES[0].id;

  function renderNotices() {
    $('#noti-list').innerHTML = NOTICES.map(n => {
      const open = notiOpen === n.id;
      return `<article class="noti${open ? ' is-open' : ''}">
        <button class="noti__head" type="button" data-nid="${n.id}" aria-expanded="${open ? 'true' : 'false'}">
          <span class="noti__tag${n.isNew ? ' is-new' : ''}">${n.tag}</span>
          <span class="noti__body">
            <span class="noti__title">${esc(n.title)}</span>
            <span class="noti__date">${n.date}</span>
          </span>
          <svg class="noti__arrow" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-down"/></svg>
        </button>
        <div class="noti__panel"><p>${esc(n.body)}</p></div>
      </article>`;
    }).join('');
    $('#noti-sub').textContent = `업데이트 소식과 안내 ${NOTICES.length}건`;
    $('#set-notices-d').textContent = '업데이트 · 앱 소식';
  }
  function openNotices() {
    renderNotices();
    openSheet('#sheet-notices');
    state.noticesRead = true;
    $('#notice-dot').hidden = true;
    persist();
  }

  /* ── 문의하기 ─────────────────────────────────────────── */
  const INQ_TYPES = ['기능 제안', '오류 신고', '결제·PRO', '기타'];
  let inqType = INQ_TYPES[0];
  let inqSentView = false;
  let inqSending = false;   /* 전송 중 — 버튼을 잠그고 중복 클릭을 막는다 */

  function inqTicketId() {
    const d = APP_TODAY;
    const seq = (state.inquiries || []).length + 1;
    return `FA-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${String(seq).padStart(3, '0')}`;
  }
  function renderInqTypes() {
    $$('#inq-types .cat').forEach(b => b.classList.toggle('is-on', b.dataset.inq === inqType));
  }
  function renderInqSent() {
    const box = $('#inq-sent');
    const list = (state.inquiries || []).slice().reverse().slice(0, 2);
    box.hidden = !list.length;
    if (!list.length) return;
    box.innerHTML = `<div class="inqsent__head">
        <span class="inqsent__k">보낸 문의</span>
        <span class="inqsent__n">${state.inquiries.length}건</span>
      </div>` + list.map(q => `<div class="inqrow">
        <span class="inqrow__tag">${esc(q.type)}</span>
        <span class="inqrow__id">${esc(q.id)}</span>
        <span class="inqrow__d">${md(q.date)}</span>
      </div>`).join('');
  }
  function openInquiry() {
    inqSentView = false;
    inqSending = false;
    $('#inq-form').hidden = false;
    $('#inq-done').hidden = true;
    $('#inq-email').value = '';
    $('#inq-text').value = '';
    inqSetSending(false);
    inqType = INQ_TYPES[0];
    renderInqTypes();
    renderInqSent();
    openSheet('#sheet-inquiry');
  }

  /* 전송 버튼 상태 — 보내는 동안 흐림 + '보내는 중…' */
  function inqSetSending(on) {
    inqSending = on;
    const btn = $('#inq-send');
    if (!btn) return;
    btn.disabled = on;
    btn.textContent = on ? '보내는 중…' : '문의 보내기';
  }

  /* 문의 메일 — Apps Script 웹앱으로 POST. 성공({ok:true})했을 때만 접수 카드를 띄운다. */
  async function postInquiry(q) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 15000) : 0;
    try {
      const res = await fetch(INQUIRY_ENDPOINT, {
        method: 'POST',
        /* text/plain 이라 CORS 사전 요청(preflight) 없이 바로 전달된다 */
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          id: q.id, type: q.type, email: q.email, text: q.text,
          date: q.date, version: APP_VERSION,
          ua: navigator.userAgent || ''
        }),
        signal: ctrl ? ctrl.signal : undefined
      });
      if (!res || !res.ok) return false;
      let data = null;
      try { data = await res.json(); } catch (e) { data = null; }
      return !!(data && data.ok);
    } catch (e) {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function sendInquiry() {
    if (inqSentView) { closeSheets(); return; }
    if (inqSending) return;
    const email = ($('#inq-email').value || '').trim();
    const text = ($('#inq-text').value || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { toast('답변 받을 이메일을 확인해 주세요'); $('#inq-email').focus(); return; }
    if (text.length < 5) { toast('문의 내용을 조금 더 적어 주세요'); $('#inq-text').focus(); return; }
    const q = { id: inqTicketId(), type: inqType, email, text, date: ymd(APP_TODAY) };
    inqSetSending(true);
    const ok = await postInquiry(q);
    inqSetSending(false);
    if (!ok) {
      /* 보내지 못했으면 기록도 남기지 않는다 — 적은 내용은 화면에 그대로 두고 다시 보낼 수 있게 */
      toast('문의를 보내지 못했어요 · 연결을 확인하고 다시 시도해 주세요');
      return;
    }
    state.inquiries = (state.inquiries || []).concat(q);
    persist();
    inqSentView = true;
    $('#inq-form').hidden = true;
    $('#inq-done').hidden = false;
    $('#inq-done').innerHTML = `
      <span class="inqdone__ico"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-check"/></svg></span>
      <b>문의를 보냈어요</b>
      <p>${esc(email)} 로 1~2일 안에 답변드려요.<br>아래 접수번호로도 확인할 수 있어요.</p>
      <div class="inqdone__card">
        <div class="inqdone__row"><span>접수번호</span><b>${esc(q.id)}</b></div>
        <div class="inqdone__row"><span>문의 유형</span><b>${esc(q.type)}</b></div>
        <div class="inqdone__row"><span>접수일</span><b>${fmtDot(q.date)}</b></div>
      </div>`;
    $('#inq-send').textContent = '확인';
    toast('문의를 보냈어요 · 1~2일 안에 답변드려요');
  }

  /* ── 콘서트 상세 · 현장 인증샷 · 후기 ─────────────────── */
  let ctId = null, ctDraft = null;
  let setlistComposing = false;   /* 한글 IME 조합 중 — 이때는 값을 절대 건드리지 않는다 */
  let setlistLast = '';           /* 직전에 확정된 셋리스트 값 — 줄바꿈 감지용 */
  let setlistFixTimer = 0;

  /* 셋리스트 번호 정리 — 비어 있지 않은 줄마다 01. 02. 03. 를 순서대로 붙인다.
     번호만 있는 줄('04. ')과 빈 줄은 버리고, 이미 붙은 번호는 다시 매긴다. */
  function normalizeSetlist(raw) {
    const out = [];
    String(raw || '').replace(/\r\n?/g, '\n').split('\n').forEach(line => {
      const body = line.replace(/^\s*\d+\.\s*/, '').trim();
      if (!body) return;
      out.push(`${String(out.length + 1).padStart(2, '0')}. ${body}`);
    });
    return out.join('\n');
  }

  /* 조합 중에 들어온 입력 — 조합이 끝난 뒤(또는 화면이 안정된 뒤) 한 번만 번호를 맞춘다 */
  function scheduleSetlistFix(el) {
    clearTimeout(setlistFixTimer);
    setlistFixTimer = setTimeout(() => {
      if (setlistComposing || !el || !el.isConnected) return;
      applySetlistTyping(el);
    }, 40);
  }

  /* 타이핑 중 번호 — 줄바꿈이 들어오면 다음 줄에 번호를 붙이고, 빈 첫 칸이면 01. 을 붙인다 */
  function applySetlistTyping(el) {
    if (!el) return;
    const prev = setlistLast;
    const val = el.value;
    const pos = el.selectionStart == null ? val.length : el.selectionStart;
    const newLine = val.split('\n').length > prev.split('\n').length;

    if (!val.trim()) {                       /* 전부 지웠다 — 그대로 */
      setlistLast = val;
      ctDraft.setlist = val;
      return;
    }
    if (newLine) {
      /* 방금 넣은 줄바꿈 뒤(새 줄)에 다음 번호를 붙인다 — 윗줄에 번호가 빠졌어도 함께 정리 */
      const before = val.slice(0, pos);
      const lines = before.split('\n');
      const tail = lines.pop();                             /* 새 줄에 지금까지 친 글자 (보통 '') */
      const prevLine = lines.length ? lines[lines.length - 1] : '';
      if (/^\s*\d+\.\s*$/.test(prevLine)) lines.pop();     /* 번호만 있던 빈 줄은 지운다 */
      const normAbove = normalizeSetlist(lines.join('\n'));
      const count = normAbove ? normAbove.split('\n').length : 0;
      const prefix = `${String(count + 1).padStart(2, '0')}. `;
      const head = (normAbove ? normAbove + '\n' : '') + prefix;
      const caret = head.length + tail.length;
      el.value = head + tail + val.slice(pos);
      el.setSelectionRange(caret, caret);
    } else if (!val.includes('\n') && !/^\s*\d+\.?(\s|$)/.test(val) && (!prev.trim() || !/^\s*\d+\.\s/.test(prev))) {
      /* 빈 칸에 처음 친 글자(또는 전부 지우고 다시 친 첫 줄) — 01. 부터 */
      const prefix = '01. ';
      el.value = prefix + val;
      el.setSelectionRange(pos + prefix.length, pos + prefix.length);
    }
    setlistLast = el.value;
    ctDraft.setlist = el.value;
  }

  /* 칸을 벗어날 때 — 번호가 빠졌거나 붙여넣기한 줄을 01. 02. 03. 으로 정리 */
  function flushSetlistNumbers(el) {
    if (!el) return;
    const fixed = normalizeSetlist(el.value);
    if (fixed !== el.value) el.value = fixed;
    setlistLast = el.value;
    ctDraft.setlist = el.value;
  }
  const SHOT_LIMIT = 5;   /* 무료 5장 · PRO 무제한 */

  function openConcert(id) {
    const t = state.tickets.find(x => x.id === id);
    if (!t) return;
    ctId = id;
    ctDraft = normTicket(JSON.parse(JSON.stringify(t)));
    const ask = $('#ct-del-confirm');
    if (ask) ask.classList.remove('is-on');
    renderConcert();
    openSheet('#sheet-concert');
  }

  /* 공연 삭제 — 잘못 넣었거나 못 가게 된 예정 공연도 여기서 지운다 (2단계 확인) */
  function deleteConcert() {
    const idx = state.tickets.findIndex(t => t.id === ctId);
    if (idx < 0) { closeSheets(); return; }
    state.tickets.splice(idx, 1);
    persist();
    renderTickets();
    renderProfile();
    closeSheets();
    toast('공연을 삭제했어요');
  }

  function renderConcert() {
    const t = ctDraft;
    const dt = parseDay(t.date);
    $('#ct-title').textContent = '공연 상세';

    $('#ct-body').innerHTML = `
      <div class="cthero">
        <div class="cthero__row">
          <span class="eyebrow eyebrow--light" id="ct-hero-kind">${esc(t.kind || '콘서트')} · OFFLINE</span>
          <span class="pill pill--accent" id="ct-hero-badge">${ticketBadge(t)}</span>
        </div>
        <div class="cthero__date"><b id="ct-hero-date">${dt.getFullYear()}.${pad(dt.getMonth() + 1)}.${pad(dt.getDate())}</b><span id="ct-hero-when">${WD[dt.getDay()]} · ${esc(t.time)}</span></div>
        <div class="cthero__title">${esc(t.title)}</div>
        <div class="cthero__venue">${esc(t.venue || '공연장 미정')}</div>
        <div class="seats">
          <div class="seat"><span>구역</span><b id="ct-hero-zone">${esc(t.zone || '—')}</b></div>
          <div class="seat"><span>열</span><b id="ct-hero-row">${esc(t.row || '—')}</b></div>
          <div class="seat"><span>좌석</span><b id="ct-hero-seat">${esc(t.seat || '—')}</b></div>
        </div>
      </div>

      <section class="sect">
        <p class="sect__title">공연 정보 <span>날짜 · 유형 · 좌석</span></p>
        <div class="cats" id="ct-kinds" style="margin-top:8px">
          ${TK_KINDS.map(k => `<button class="cat${(t.kind || '콘서트') === k ? ' is-on' : ''}" type="button" data-kind="${k}">${k}</button>`).join('')}
        </div>
        <div class="row2">
          <label class="field">
            <span class="field__label">날짜</span>
            <input class="input" data-f="date" type="text" inputmode="numeric" maxlength="10" placeholder="YYYY.MM.DD" autocomplete="off" value="${esc(fmtDot(t.date))}">
          </label>
          <label class="field">
            <span class="field__label">시각</span>
            <input class="input" data-f="time" type="text" inputmode="numeric" maxlength="5" placeholder="19:30" autocomplete="off" value="${esc(t.time || '')}">
          </label>
        </div>
        <div class="row3">
          <label class="field">
            <span class="field__label">구역</span>
            <input class="input" data-f="zone" type="text" maxlength="4" placeholder="R" autocomplete="off" value="${esc(t.zone || '')}">
          </label>
          <label class="field">
            <span class="field__label">열</span>
            <input class="input" data-f="row" type="text" maxlength="4" placeholder="3" autocomplete="off" value="${esc(t.row || '')}">
          </label>
          <label class="field">
            <span class="field__label">좌석</span>
            <input class="input" data-f="seat" type="text" maxlength="4" placeholder="12" autocomplete="off" value="${esc(t.seat || '')}">
          </label>
        </div>
      </section>

      <section class="sect">
        <p class="sect__title">현장 · 티켓 인증샷 <span id="ct-shot-count">0장</span></p>
        <div class="ctshots" id="ct-shots"></div>
        <input type="file" id="ct-photo-input" accept="image/*" multiple hidden>
        <div class="ctshots__foot">
          <span class="ctshots__hint">티켓 · 좌석 · 현장 분위기 중 1장 이상</span>
          <button class="ctshots__clear" type="button" id="ct-photo-reset"${t.photos.length ? '' : ' hidden'}>사진 지우기</button>
        </div>
      </section>

      <section class="sect">
        <p class="sect__title">공연명 <span>필수</span></p>
        <input class="input" data-f="title" type="text" maxlength="34" placeholder="공연 이름" value="${esc(t.title || '')}">
      </section>

      <section class="sect">
        <p class="sect__title">공연 장소 <span>선택</span></p>
        <input class="input" data-f="venue" type="text" maxlength="30" placeholder="공연 장소" value="${esc(t.venue === '공연장 미정' ? '' : (t.venue || ''))}">
      </section>

      <section class="sect">
        <p class="sect__title">공연 한 줄 메모 <span>선택</span></p>
        <input class="input" data-f="memo" type="text" maxlength="60" placeholder="한 줄로 남기고 싶은 장면" value="${esc(t.memo)}">
      </section>

      <section class="sect">
        <p class="sect__title">콘서트 후기 <span>${t.review ? '작성됨' : '자유롭게'}</span></p>
        <textarea class="textarea" data-f="review" rows="5" maxlength="3000" placeholder="가장 기억에 남은 순간, 무대 연출, 멤버 멘트 등 자유롭게 기록해 보세요">${esc(t.review)}</textarea>
      </section>

      <section class="sect">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <p class="sect__title" style="margin-bottom:0">셋리스트 <span>한 줄에 한 곡</span></p>
          <div style="display:flex;gap:5px">
            <button class="chip chip--action" type="button" id="ct-copy-setlist" title="셋리스트 텍스트 복사">
              <svg viewBox="0 0 24 24"><use href="#i-copy"/></svg>
              <span>복사</span>
            </button>
            <button class="chip chip--action" type="button" id="ct-share-setlist" title="셋리스트 X(트위터)·공유">
              <svg viewBox="0 0 24 24"><use href="#i-share"/></svg>
              <span>X 공유</span>
            </button>
          </div>
        </div>
        <textarea class="textarea textarea--song" data-f="setlist" rows="4" maxlength="2000" placeholder="곡 제목만 입력하면 01. 02. 번호가 자동으로 붙어요">${esc(t.setlist)}</textarea>
      </section>`;

    syncConcertHero();
    renderShots();
    setlistLast = String(ctDraft.setlist || '');
  }

  /* 상단 요약 카드 · 시트 부제 — 날짜·시각·유형·좌석을 고치면 그 자리에서 따라 바뀐다 */
  function syncConcertHero() {
    if (!ctDraft) return;
    const t = ctDraft;
    /* 입력 중인 날짜는 '2026.12.2'처럼 완성 전일 수 있다 — ISO 로 읽히면 날짜로, 아니면 친 그대로 보여 준다 */
    const raw = String(t.date || '').trim();
    const iso = parseDot(raw) || (isIsoDate(raw) ? raw : null);
    const dt = iso ? parseDay(iso) : null;
    const dateText = iso ? fmtDot(iso) : raw;
    const set = (sel, v) => { const el = $(sel); if (el) el.textContent = v; };
    const left = dt ? dayDiff(APP_TODAY, dt) : null;
    $('#ct-sub').textContent = [
      dt ? `${dt.getFullYear()}.${pad(dt.getMonth() + 1)}.${pad(dt.getDate())} ${WD[dt.getDay()]}` : (dateText || '날짜 미정'),
      t.time || '',
      (t.venue || '').split('·')[0].trim() || '공연장 미정'
    ].filter(Boolean).join(' · ');
    set('#ct-hero-kind', `${t.kind || '콘서트'} · OFFLINE`);
    set('#ct-hero-badge', left == null ? '—' : (left === 0 ? 'D-DAY' : left > 0 ? `D-${left}` : `D+${-left}`));
    set('#ct-hero-date', dateText || '날짜 미정');
    set('#ct-hero-when', [dt ? WD[dt.getDay()] : '', t.time || ''].filter(Boolean).join(' · '));
    set('#ct-hero-zone', String(t.zone || '').trim() || '—');
    set('#ct-hero-row', String(t.row || '').trim() || '—');
    set('#ct-hero-seat', String(t.seat || '').trim() || '—');
    renderConcertKinds();
  }
  function renderConcertKinds() {
    $$('#ct-kinds .cat').forEach(b => b.classList.toggle('is-on', b.dataset.kind === (ctDraft.kind || '콘서트')));
  }

  /* 인증샷 그리드 — 썸네일 + 지우기 + 한 칸 비어 있는 추가 칸 */
  function renderShots() {
    const box = $('#ct-shots');
    if (!box) return;
    const photos = ctDraft.photos || [];
    const pro = isPro();
    box.innerHTML = photos.map((src, i) => `
      <div class="ctshot">
        <img class="ctshot__img" src="${src}" alt="인증샷 ${i + 1}">
        <button class="ctshot__del" type="button" data-del="${i}" aria-label="인증샷 ${i + 1} 지우기"><svg viewBox="0 0 24 24"><use href="#i-close"/></svg></button>
      </div>`).join('') + `
      <button class="ctshot ctshot--add" type="button" id="ct-photo-btn" aria-label="인증샷 추가">
        <svg viewBox="0 0 24 24"><use href="#i-camera"/></svg>
        <span>사진 추가</span>
        <small>${pro ? '무제한' : `${photos.length} / ${SHOT_LIMIT}`}</small>
      </button>`;
    const cnt = $('#ct-shot-count');
    if (cnt) cnt.textContent = `${photos.length}장${pro ? '' : ` · 최대 ${SHOT_LIMIT}장`}`;
    const clr = $('#ct-photo-reset');
    if (clr) clr.hidden = photos.length === 0;
  }

  function addShots(files) {
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) return;
    const photos = ctDraft.photos || [];
    const room = isPro() ? list.length : Math.max(0, SHOT_LIMIT - photos.length);
    if (room <= 0) {
      toast(`인증샷은 무료 ${SHOT_LIMIT}장까지 · PRO에서 무제한`);
      return;
    }
    const take = list.slice(0, room);
    let done = 0;
    take.forEach(file => {
      readImage(file, 720, 540, dataUrl => {
        if ((ctDraft.photos || []).length < (isPro() ? 99 : SHOT_LIMIT)) ctDraft.photos.push(dataUrl);
        done++;
        if (done === take.length) {
          renderShots();
          toast(take.length > 1 ? `인증샷 ${take.length}장을 넣었어요` : '인증샷을 넣었어요');
          if (!isPro() && list.length > take.length) toast(`무료는 ${SHOT_LIMIT}장까지 · PRO에서 무제한`);
        }
      });
    });
  }

  function formatSetlistText(t) {
    const list = (t.setlist || '').trim();
    if (!list) return '';
    const dt = parseDay(t.date);
    const dateStr = dt ? `${dt.getFullYear()}.${pad(dt.getMonth() + 1)}.${pad(dt.getDate())}` : t.date;
    const venueStr = (t.venue || '').split('·')[0].trim();
    return [
      `🎵 [${t.title}] 셋리스트`,
      `📅 ${dateStr}${venueStr ? ` · ${venueStr}` : ''}`,
      '',
      list
    ].join('\n').trim();
  }

  function copySetlistText(str, msg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(str).then(() => toast(msg)).catch(() => fallbackCopySetlist(str, msg));
    } else {
      fallbackCopySetlist(str, msg);
    }
  }

  function fallbackCopySetlist(str, msg) {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast(msg);
    } catch (e) {
      toast('클립보드에 복사하지 못했어요');
    }
    document.body.removeChild(ta);
  }

  function saveConcert() {
    if (!ctDraft.title.trim()) { toast('공연명을 적어 주세요'); return; }
    /* 날짜 · 시각 · 유형 · 좌석 — 예정/지난 공연 모두 여기서 고친다 */
    const dateText = String(ctDraft.date || '').trim();
    const date = parseDot(dateText);
    if (!date) { toast('날짜를 YYYY.MM.DD로 적어 주세요'); return; }
    const timeText = String(ctDraft.time || '').trim();
    const time = parseClock(timeText);
    if (timeText && !time) { toast('시각을 HH:MM으로 적어 주세요'); return; }
    /* 셋리스트 — 한 줄에 한 곡, 01. 02. 03. 번호를 저장 시점에 한 번 더 맞춘다 */
    ctDraft.setlist = normalizeSetlist(ctDraft.setlist);
    ctDraft.date = date;
    ctDraft.time = time || '19:30';
    ctDraft.kind = TK_KINDS.indexOf(ctDraft.kind) >= 0 ? ctDraft.kind : '콘서트';
    ['zone', 'row', 'seat'].forEach(k => { ctDraft[k] = String(ctDraft[k] || '').trim(); });
    ctDraft.venue = (ctDraft.venue || '').trim() || '공연장 미정';
    const idx = state.tickets.findIndex(t => t.id === ctId);
    if (idx < 0) return;
    state.tickets[idx] = normTicket(ctDraft);
    persist();
    renderTickets();
    renderProfile();
    closeSheets();
    toast('공연을 저장했어요');
  }

  /* ── 추가 시트 ────────────────────────────────────────── */
  let addTab = 'spend', addCat = 'show', addKind = '콘서트';
  /* addCat 은 CATS 의 key 또는 'custom'(기타) */
  function openAdd(tab) {
    addTab = tab || 'spend';
    addCat = 'show';
    addKind = '콘서트';
    renderAddKinds();
    renderAddCats();
    $('#add-name').value = '';
    $('#add-amount').value = '';
    /* 지출 날짜 기본값 — 가계부가 이번 달을 보고 있으면 오늘, 과거 달을 보고 있으면 그 달 1일 */
    const sm = state.spendMonth;
    const viewingThisMonth = sm.y === APP_TODAY.getFullYear() && sm.m === APP_TODAY.getMonth();
    $('#add-date').value = fmtDot(ymd(viewingThisMonth ? APP_TODAY : new Date(sm.y, sm.m, 1)));
    $('#tk-title').value = '';
    $('#tk-date').value = '';
    $('#tk-time').value = '19:30';
    $('#tk-venue').value = '';
    /* 좌석은 예매 전일 수 있으니 비워 둔다 (placeholder 만 안내) */
    $('#tk-zone').value = '';
    $('#tk-row').value = '';
    $('#tk-seat').value = '';
    setAddTab(addTab);
    openSheet('#sheet-add');
  }
  function renderAddKinds() {
    $$('#tk-kinds .cat').forEach(b => b.classList.toggle('is-on', b.dataset.kind === addKind));
  }
  function renderAddCats() {
    $$('#add-cats .cat').forEach(b => b.classList.toggle('is-on', b.dataset.cat === addCat));
  }
  function setAddTab(tab) {
    addTab = tab;
    /* 한 시트에 두 탭을 두지 않는다 — 여는 곳에 따라 지출 / 티켓 중 하나만 보인다 */
    $('#add-spend').hidden = tab !== 'spend';
    $('#add-ticket').hidden = tab !== 'ticket';
    $('#add-title').textContent = tab === 'spend' ? '지출 추가' : '새로 추가';
    $('#add-sub').textContent = tab === 'spend' ? '카테고리 · 항목 · 금액 · 날짜' : '유형 · 공연 정보 · 좌석';
    $('#add-save').textContent = tab === 'spend' ? '지출 저장' : '오프 티켓 저장';
    if (tab === 'ticket') renderAddKinds();
  }
  function setCat(cat) {
    /* 기타도 카테고리 이름을 따로 묻지 않는다 — 항목 · 금액 · 날짜만 적고 바로 저장 */
    addCat = cat;
    renderAddCats();
  }
  function saveAdd() {
    if (addTab === 'spend') {
      const name = ($('#add-name').value || '').trim();
      const amount = Number(String($('#add-amount').value || '').replace(/[^0-9]/g, '') || 0);
      const date = parseDot($('#add-date').value) || ymd(APP_TODAY);
      if (!name) { toast('항목 이름을 적어 주세요'); return; }
      if (!(amount > 0)) { toast('금액을 입력해 주세요'); return; }
      const spend = { id: `s${Date.now()}`, cat: addCat, name, amount, date };
      state.spends.push(spend);
      /* 적은 날짜의 달로 화면도 따라간다 — 과거 달에 넣어도 그 달 목록에서 바로 보인다 */
      const spentAt = parseDay(date);
      if (spentAt) {
        state.spendMonth = { y: spentAt.getFullYear(), m: spentAt.getMonth() };
        ui.spendsAll = false;
      }
      persist();
      renderSpend();
      renderUnified();
      closeSheets();
      toast(`${name} ${won(amount)} 기록했어요`);
    } else {
      const title = ($('#tk-title').value || '').trim();
      const date = parseDot($('#tk-date').value);
      if (!title) { toast('공연명을 적어 주세요'); return; }
      if (!date) { toast('공연 날짜를 골라 주세요'); return; }
      const t = {
        id: `t${Date.now()}`, date, time: parseClock($('#tk-time').value) || '19:30', kind: addKind, title,
        venue: ($('#tk-venue').value || '').trim() || '공연장 미정',
        zone: ($('#tk-zone').value || '').trim(),
        row: ($('#tk-row').value || '').trim(),
        seat: ($('#tk-seat').value || '').trim(),
        memo: '', review: '', setlist: '', photos: []
      };
      state.tickets.push(t);
      if (dayDiff(APP_TODAY, parseDay(date)) < 0) ui.pastAll = true;
      /* 금액은 가계부(+ 지출 추가)에서만 기록한다 */
      persist();
      renderTickets();
      renderProfile();
      closeSheets();
      toast(`${addKind} 티켓을 추가했어요`);
    }
  }

  /* ── 정산 기간 선택 — 연말 총결산 + 월별 ───────────── */
  function openMonth() {
    const rows = [];
    const years = reportYears();
    if (years.length) {
      rows.push('<span class="mrowsect">REPORT · YEAR</span>');
      years.forEach(y => {
        const c = computeYear(y);
        const on = isYearReport() && state.reportYear === y;
        rows.push(`<button class="mrow2 mrow2--year${on ? ' is-on' : ''}" type="button" data-scope="year" data-y="${y}">
          <span class="mrow2__ym">${y}년 총결산</span>
          <span class="mrow2__d">${c.days ? `${c.days}일 · 소통 ${c.sums.msg.toLocaleString('ko-KR')}건` : '기록 없음'}</span>
        </button>`);
      });
      rows.push('<span class="mrowsect">REPORT · MONTH</span>');
    }
    for (let i = 0; i < 4; i++) {
      const d = new Date(APP_TODAY.getFullYear(), APP_TODAY.getMonth() - i, 1);
      const c = computeMonth(d.getFullYear(), d.getMonth());
      const on = !isYearReport() && d.getFullYear() === state.reportMonth.y && d.getMonth() === state.reportMonth.m;
      rows.push(`<button class="mrow2${on ? ' is-on' : ''}" type="button" data-y="${d.getFullYear()}" data-m="${d.getMonth()}">
        <span class="mrow2__ym">${ymLabel(d.getFullYear(), d.getMonth())}</span>
        <span class="mrow2__d">${c.days}일 방문 · 소통 ${c.sums.msg}건</span>
      </button>`);
    }
    $('#month-list').innerHTML = rows.join('');
    openSheet('#sheet-month');
  }

  /* ── 스플래시 ─────────────────────────────────────────── */
  function showSplash() {
    const sp = $('#view-splash');
    sp.removeAttribute('aria-hidden');
    sp.classList.remove('is-out');
  }
  function hideSplash() {
    const sp = $('#view-splash');
    sp.classList.add('is-out');
    sp.setAttribute('aria-hidden', 'true');
    $('#scroll-home').scrollTop = 0;
    /* 앱이 죽기 전에 쓰던 내용을 되살렸다면, 화면이 보이는 이때 알려 준다 */
    if (draftRestored) { draftRestored = false; toast('작성 중이던 내용을 이어서 열었어요'); }
  }

  /* ── 탭 ───────────────────────────────────────────────── */
  function goScreen(name) {
    $$('.tab').forEach(t => t.classList.toggle('is-active', t.dataset.screen === name));
    $$('.screen').forEach(s => s.classList.toggle('is-active', s.id === `screen-${name}`));
    if (name === 'report') renderReport();
    if (name === 'tickets') { renderTickets(); renderChecklist(); }
    if (name === 'spend') { renderSpend(); renderBilling(); renderUnified(); }
  }

  /* ── 안드로이드 뒤로가기 ─────────────────────────────────
     하드웨어/제스처 < 버튼은 MainActivity 가 window.__handleBackButton() 을 먼저 부른다.
     겹친 모달을 위에서부터 하나씩 닫고 → 홈이 아니면 홈 탭으로 → 홈에서만 false(앱 종료). */
  function closeTopSheet() {
    const open = $$('.sheet.is-open');
    if (!open.length) return false;
    if (typeof clearDraft === 'function') clearDraft();
    open[open.length - 1].classList.remove('is-open');
    if (!document.querySelector('.sheet.is-open')) {
      const scrim = $('#scrim');
      if (scrim) scrim.classList.remove('is-open');
    }
    adelId = null;
    state.selected = null;
    return true;
  }
  function handleBackButton() {
    /* 0) 프로필 사진 크롭 화면이 떠 있으면 그것부터 닫는다 */
    if (cropIsOpen()) { closeCrop(); return true; }
    /* 0-1) 시트 안의 2단계 확인 카드가 열려 있으면 그것부터 닫는다 */
    if ($('#pf-del-confirm') && $('#pf-del-confirm').classList.contains('is-on')) { setPfConfirm(false); return true; }
    if (adelId) { adelId = null; renderArtists(); return true; }
    /* 1) 최상위 겹침 모달 — 커스텀 컴러 피커 */
    if ($('#sheet-color') && $('#sheet-color').classList.contains('is-open')) { closeColorPicker(); return true; }
    /* 2) 열린 시트 중 가장 위 하나만 닫는다 */
    if (closeTopSheet()) return true;
    /* 3) 시트가 없으면 홈 탭 복귀 */
    const cur = $$('.tab').find(t => t.classList.contains('is-active'));
    if (cur && cur.dataset.screen !== 'home') { goScreen('home'); return true; }
    /* 4) 홈 탭 · 모달 없음 → 네이티브 기본 동작(앱 종료) */
    return false;
  }
  window.__handleBackButton = handleBackButton;

  /* ── 이벤트 ───────────────────────────────────────────── */
  function bind() {
    /* 스플래시 */
    $('#splash-start').addEventListener('click', () => { hideSplash(); });

    /* 탭 */
    $$('.tab').forEach(tab => tab.addEventListener('click', () => goScreen(tab.dataset.screen)));

    /* 하단 띠 배너 — 실제 앱에서는 AdMob 320×50 배너가 채워지는 자리 */
    $('#ad-banner').addEventListener('click', () => toast('데모 광고 영역이에요 · 실제 앱에서는 AdMob 배너가 표시돼요'));

    /* 상단 */
    $('#open-search').addEventListener('click', openSearch);
    $('#open-settings').addEventListener('click', openSettings);
    $('#open-profile').addEventListener('click', openProfile);
    $('#swatch').addEventListener('click', openProfile);
    /* 콘서트 KPI 카드 — 다가오는 공연이 없으면 바로 티켓 등록으로 */
    $('#kpi-concert-card').addEventListener('click', () => {
      const t = primaryTicket();
      if (t) openConcert(t.id);
      else openAdd('ticket');
    });

    /* 최애 전환 · PRO */
    $('#open-artists').addEventListener('click', openArtists);
    $('#artists-list').addEventListener('click', e => {
      const del = e.target.closest('[data-adel]');
      if (del) { adelId = del.dataset.adel; renderArtists(); revealArtistConfirm(); return; }
      const cancel = e.target.closest('[data-adel-cancel]');
      if (cancel) { adelId = null; renderArtists(); return; }
      const go = e.target.closest('[data-adel-do]');
      if (go) { removeArtist(go.dataset.adelDo); return; }
      const row = e.target.closest('.arow');
      if (row) activateArtist(row.dataset.aid);
    });
    $('#artist-add').addEventListener('click', () => {
      if (!isPro()) { toast('2번째 최애는 PRO에서 등록할 수 있어요'); openPro(); return; }
      openProfile({ mode: 'new' });
    });
    $('#artists-pro').addEventListener('click', openPro);
    $('#open-pro').addEventListener('click', openPro);
    $('#set-pro').addEventListener('click', openPro);
    $('#pro-apply').addEventListener('click', () => setPro(!isPro()));
    $('#promo-apply').addEventListener('click', applyPromo);
    $('#promo-code').addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); applyPromo(); }
    });
    $('#pro-plans').addEventListener('click', e => {
      const b = e.target.closest('.plan');
      if (!b) return;
      state.pro.plan = b.dataset.plan;
      persist();
      renderPro();
    });
    $('#rep-tpl').addEventListener('click', e => {
      const b = e.target.closest('.tpl');
      if (b) setTemplate(b.dataset.tpl);
    });
    $('#rep-wm').addEventListener('click', toggleWatermark);
    $('#unified').addEventListener('click', e => {
      if (e.target.closest('#unified-pro')) { openPro(); return; }
      const b = e.target.closest('[data-uy]');
      if (b && !b.disabled) shiftUnifiedYear(Number(b.dataset.uy));
    });

    /* 프로필 사진 */
    $('#pf-photo-pick').addEventListener('click', () => $('#pf-photo-input').click());
    $('#pf-name').addEventListener('input', e => {
      if (!e.isComposing) clampName();
      renderPfPreview();
    });
    $('#pf-name').addEventListener('compositionend', () => { clampName(); renderPfPreview(); });
    $('#pf-name').addEventListener('blur', clampName);
    $('#pf-photo-input').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      /* 바로 자르지 않고 크롭 화면을 띄운다 — 적용하기를 누르면 아래 콜백이 저장을 맡는다 */
      openPhotoCrop(file, dataUrl => {
        if (pfMode === 'new' && pfDraft) {
          pfDraft.photo = dataUrl;
          renderPfPreview();
          toast('프로필 사진을 넣었어요');
          return;
        }
        state.fav.photo = dataUrl;
        renderAvatars();
        persist();
        toast('프로필 사진을 넣었어요');
      });
    });
    /* 크롭 화면 — 끌기·핀치·슬라이더·버튼 */
    const cropStage = $('#crop-stage');
    if (cropStage) {
      cropStage.addEventListener('pointerdown', cropDown);
      cropStage.addEventListener('pointermove', cropMove);
      cropStage.addEventListener('pointerup', cropUp);
      cropStage.addEventListener('pointercancel', cropUp);
      cropStage.addEventListener('lostpointercapture', cropUp);
    }
    $('#crop-apply').addEventListener('click', applyCrop);
    $('#crop-cancel').addEventListener('click', closeCrop);
    $('#pf-photo-reset').addEventListener('click', () => {
      if (pfMode === 'new' && pfDraft) {
        pfDraft.photo = null;
        renderPfPreview();
        toast('기본 사진으로 되돌렸어요');
        return;
      }
      state.fav.photo = null;
      renderAvatars();
      persist();
      toast('기본 사진으로 되돌렸어요');
    });

    /* 달력 */
    $('#cal-prev').addEventListener('click', () => shiftMonth(-1));
    $('#cal-next').addEventListener('click', () => shiftMonth(1));
    $('#cal-grid').addEventListener('click', e => {
      const day = e.target.closest('.day');
      if (!day || !day.dataset.date) return;
      if (dayDiff(APP_TODAY, parseDay(day.dataset.date)) > 0) { toast('아직 오지 않은 날이에요'); return; }
      /* 빈 날 → 요약 카드 없이 바로 기록 입력 시트 / 기록이 있는 날 → 선택 + 요약 카드(메모·수정) */
      const key = day.dataset.date;
      if (state.records[key]) openDay(key);
      else openQuick(key);
    });
    /* 달력 좌우 스와이프 — 수평 이동이 뚜렷할 때만 달을 넘겨 세로 스크롤을 방해하지 않는다 */
    const calCard = $('#cal-grid').closest('.cal');
    let calSwipe = null;
    let calSwipeAt = 0;
    const SWIPE_MIN = 45;      /* px — 이보다 짧게 밀면 탭으로 본다 */
    const SWIPE_RATIO = 1.3;   /* 수평 이동이 수직의 1.3배 이상이어야 스와이프 */
    if (calCard) {
      calCard.addEventListener('touchstart', e => {
        if (e.touches.length !== 1) { calSwipe = null; return; }
        const t = e.touches[0];
        calSwipe = { x: t.clientX, y: t.clientY };
      }, { passive: true });
      calCard.addEventListener('touchend', e => {
        if (!calSwipe) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - calSwipe.x;
        const dy = t.clientY - calSwipe.y;
        calSwipe = null;
        if (Math.abs(dx) <= SWIPE_MIN) return;
        if (Math.abs(dx) < Math.abs(dy) * SWIPE_RATIO) return;
        calSwipeAt = Date.now();
        shiftMonth(dx < 0 ? 1 : -1);   /* 왼쪽으로 밀면 다음 달, 오른쪽으로 밀면 이전 달 */
      }, { passive: true });
      calCard.addEventListener('touchcancel', () => { calSwipe = null; }, { passive: true });
      /* 스와이프 직후 브라우저가 만드는 클릭이 날짜 칸·화살표를 또 누르지 않게 막는다 */
      calCard.addEventListener('click', e => {
        if (Date.now() - calSwipeAt < 400) { e.stopPropagation(); e.preventDefault(); }
      }, true);
    }
    $('#recent-card').addEventListener('click', () => {
      const last = latestRecord();
      if (!last) { openQuick(ymd(APP_TODAY)); return; }
      /* 카드에 적힌 그날로 — 지금 보는 달이 아니면 달력도 그 달로 옮겨 둔다 */
      const d = parseDay(last.d);
      if (d && (d.getFullYear() !== state.month.y || d.getMonth() !== state.month.m)) {
        state.month = { y: d.getFullYear(), m: d.getMonth() };
        renderCalendar();
      }
      openDay(last.d);
    });

    /* 1초 체크 */
    $('#quick-open').addEventListener('click', () => openQuick(ymd(APP_TODAY)));
    $('#quick-rows').addEventListener('click', e => {
      const b = e.target.closest('button[data-step]');
      if (!b) return;
      const key = b.closest('.stepper').dataset.key;
      draft[key] = Math.max(0, Math.min(999, draft[key] + Number(b.dataset.step)));
      const box = b.closest('.stepper');
      box.querySelector('.stepper__n').value = draft[key];
      box.querySelector('[data-step="-1"]').disabled = draft[key] === 0;
      /* 1 이상이면 행 전체를 상징 컬러로 채워 선택 상태를 바로 보여 준다 */
      const row = b.closest('.qrow');
      if (row) row.classList.toggle('is-on', draft[key] > 0);
    });
    $('#quick-rows').addEventListener('input', e => {
      const inp = e.target.closest('.stepper__n');
      if (inp) applyStepperInput(inp, draft);
    });
    $('#quick-rows').addEventListener('focusout', e => {
      const inp = e.target.closest('.stepper__n');
      if (inp) inp.value = draft[inp.dataset.count];
    });
    $('#quick-note').addEventListener('input', e => { draft.note = e.target.value; });
    $('#quick-save').addEventListener('click', saveQuick);

    /* 날짜 상세 */
    $('#day-body').addEventListener('click', e => {
      const step = e.target.closest('button[data-step]');
      if (step) { dayStep(step.closest('.stepper').dataset.key, Number(step.dataset.step)); return; }
      const seg = e.target.closest('.seg__btn');
      if (seg) { dayDraft.ch = seg.dataset.ch; renderDay(); return; }
    });
    $('#day-body').addEventListener('input', e => {
      if (e.target.id === 'day-note') { dayDraft.note = e.target.value; return; }
      const inp = e.target.closest('.stepper__n');
      if (inp) applyStepperInput(inp, dayDraft);
    });
    $('#day-body').addEventListener('focusout', e => {
      const inp = e.target.closest('.stepper__n');
      if (inp) inp.value = dayDraft[inp.dataset.count];
    });
    $('#day-foot').addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'edit') { dayMode = 'edit'; renderDay(); }
      else if (act === 'cancel') { dayMode = 'view'; renderDay(); }
      else if (act === 'add') { openQuick(dayKey); }
      else if (act === 'save') saveDay();
    });

    /* 프로필 편집 */
    $('#pf-presets').addEventListener('click', e => {
      const b = e.target.closest('.cc');
      if (b) setCustomColor(b.dataset.hex);
    });
    $('#pf-color').addEventListener('click', openColorPicker);
    $('#pf-reset-color').addEventListener('click', () => setCustomColor('#5B4BFF'));
    $('#pf-save').addEventListener('click', saveProfile);
    /* 프로필 시트 — 초기화 후 새로 시작 (2단계 확인) */
    $('#pf-reset').addEventListener('click', () => {
      if (!canResetArtist()) return;
      $('#pf-reset-name').textContent = ($('#pf-name').value || '').trim() || activeArtist().name || '이 최애';
      setPfResetConfirm(true);
    });
    $('#pf-reset-cancel').addEventListener('click', () => setPfResetConfirm(false));
    $('#pf-reset-do').addEventListener('click', resetArtist);
    /* 프로필 시트 — 아티스트 삭제 (2단계 확인) */
    $('#pf-del').addEventListener('click', () => {
      if (pfMode === 'new' || !canDeleteArtist()) return;
      $('#pf-del-name').textContent = ($('#pf-name').value || '').trim() || activeArtist().name;
      setPfConfirm(true);
    });
    $('#pf-del-cancel').addEventListener('click', () => setPfConfirm(false));
    $('#pf-del-do').addEventListener('click', () => {
      const id = state.activeId;
      closeSheets();
      removeArtist(id);
    });

    /* 커스텀 컬러 피커 */
    bindDrag($('#cp-sv'), (x, y) => { cp.s = x; cp.v = 1 - y; renderColorPicker(); });
    bindDrag($('#cp-hue'), x => { cp.h = Math.min(359.9, x * 360); renderColorPicker(); });
    $('#cp-chips').addEventListener('click', e => {
      const b = e.target.closest('.cp-chip');
      if (!b) return;
      cp = hexToHsv(b.dataset.hex);
      renderColorPicker();
    });
    $('#cp-hex-input').addEventListener('input', e => {
      const v = e.target.value.trim().replace(/^#/, '');
      if (/^[0-9a-fA-F]{6}$/.test(v)) { cp = hexToHsv('#' + v); renderColorPicker(); }
    });
    $('#cp-hex-input').addEventListener('blur', () => { $('#cp-hex-input').value = cpHex().toUpperCase(); });
    $('#cp-cancel').addEventListener('click', closeColorPicker);
    $('#cp-apply').addEventListener('click', () => { setCustomColor(cpHex()); closeColorPicker(); });
    $('#scrim-cp').addEventListener('click', closeColorPicker);
    $$('#sheet-color [data-cp-close]').forEach(b => b.addEventListener('click', closeColorPicker));

    /* 검색 */
    $('#search-input').addEventListener('input', e => {
      const v = e.target.value;
      e.target.closest('.searchfield').classList.toggle('has-value', !!v);
      renderSearch(v);
    });
    $('#search-clear').addEventListener('click', () => {
      const input = $('#search-input');
      input.value = '';
      input.closest('.searchfield').classList.remove('has-value');
      renderSearch('');
      input.focus();
    });
    $('#search-sug').addEventListener('click', e => {
      const b = e.target.closest('.sug');
      if (!b) return;
      const input = $('#search-input');
      input.value = b.dataset.q;
      input.closest('.searchfield').classList.add('has-value');
      renderSearch(b.dataset.q);
    });
    $('#search-results').addEventListener('click', e => {
      const b = e.target.closest('.sres');
      if (!b) return;
      const type = b.dataset.type, id = b.dataset.id;
      if (type === 'record') {
        const d = new Date(id + 'T00:00:00');
        state.month = { y: d.getFullYear(), m: d.getMonth() };
        renderCalendar();
        returnToSearch = false;
        closeSheets();
        openDay(id);
        returnToSearch = true;   /* 상세를 닫으면 검색 화면으로 돌아온다 */
      } else if (type === 'ticket') {
        returnToSearch = false;
        closeSheets();
        openConcert(id);
        returnToSearch = true;
      } else if (type === 'goods') {
        returnToSearch = false;
        closeSheets();
        goScreen('tickets');
        toast('체크리스트에서 상태를 바꿀 수 있어요');
      } else if (type === 'spend') {
        returnToSearch = false;
        closeSheets();
        /* 그 지출이 적힌 달로 가계부를 맞춰 연다 — 다른 달 지출을 찾아도 바로 보이게 */
        const spent = (state.spends || []).find(s => s.id === id);
        const spentAt = spent && parseDay(spent.date);
        if (spentAt) {
          state.spendMonth = { y: spentAt.getFullYear(), m: spentAt.getMonth() };
          ui.spendsAll = false;
        }
        goScreen('spend');
      } else if (type === 'setting') {
        returnToSearch = false;
        openSettings();
      }
    });
    /* 설정 */
    $('#set-remind').addEventListener('click', () => {
      state.settings.reminder = !state.settings.reminder;
      syncToggles(); persist();
      toast(state.settings.reminder ? '소통 리마인더를 켰어요' : '소통 리마인더를 껐어요');
    });
    $('#set-monthly').addEventListener('click', () => {
      state.settings.monthly = !state.settings.monthly;
      syncToggles(); persist();
      toast(state.settings.monthly ? '월말정산 알림을 켰어요' : '월말정산 알림을 껐어요');
    });
    $('#set-splash').addEventListener('click', () => { closeSheets(); showSplash(); });
    $('#set-profile').addEventListener('click', openProfile);
    $('#set-backup').addEventListener('click', backup);
    $('#set-restore').addEventListener('click', pickBackup);
    $('#restore-input').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      readBackupFile(file);
      e.target.value = '';
    });
    /* 고객지원 · 안내 */
    $('#set-notices').addEventListener('click', openNotices);
    $('#set-inquiry').addEventListener('click', openInquiry);
    $('#noti-list').addEventListener('click', e => {
      const b = e.target.closest('[data-nid]');
      if (!b) return;
      notiOpen = notiOpen === b.dataset.nid ? null : b.dataset.nid;
      renderNotices();
    });
    $('#inq-types').addEventListener('click', e => {
      const b = e.target.closest('.cat');
      if (!b) return;
      inqType = b.dataset.inq;
      renderInqTypes();
    });
    $('#inq-send').addEventListener('click', sendInquiry);
    $('#set-reset').addEventListener('click', () => { $('#reset-confirm').classList.toggle('is-on'); });
    $('#reset-cancel').addEventListener('click', () => $('#reset-confirm').classList.remove('is-on'));
    $('#reset-do').addEventListener('click', resetData);

    /* 리포트 */
    $('#rep-month').addEventListener('click', openMonth);
    $('#month-list').addEventListener('click', e => {
      const b = e.target.closest('.mrow2');
      if (!b) return;
      const y = Number(b.dataset.y);
      if (b.dataset.scope === 'year') {
        state.reportScope = 'year';
        state.reportYear = y;
      } else {
        state.reportScope = 'month';
        state.reportMonth = { y, m: Number(b.dataset.m) };
      }
      renderReport();
      closeSheets();
    });
    $('#save-report').addEventListener('click', saveReport);
    $('#share-x').addEventListener('click', shareReport);

    /* 티켓 · 굿즈 */
    $('#open-add').addEventListener('click', () => openAdd('ticket'));
    /* 가계부 */
    $('#budget-edit').addEventListener('click', () => {
      const form = $('#budget-form');
      form.hidden = !form.hidden;
      if (!form.hidden) {
        const inp = $('#budget-input');
        inp.value = state.budget > 0 ? Number(state.budget).toLocaleString('ko-KR') : '';
        inp.focus();
      }
    });
    $('#budget-input').addEventListener('input', e => {
      const digits = e.target.value.replace(/[^0-9]/g, '');
      e.target.value = digits ? Number(digits).toLocaleString('ko-KR') : '';
    });
    $('#budget-cancel').addEventListener('click', () => { $('#budget-form').hidden = true; });
    $('#budget-form').addEventListener('submit', e => {
      e.preventDefault();
      const val = Number(String($('#budget-input').value || '').replace(/[^0-9]/g, '') || 0);
      state.budget = val;
      flushActive();   /* 예산을 활성 최애에 되쓴 뒤 저장 (persist 도 flushActive 를 부른다) */
      persist();
      renderSpend();
      $('#budget-form').hidden = true;
      toast(val > 0 ? `월 예산을 ${won(val)}으로 맞췄어요` : '월 예산 설정을 비웠어요');
    });
    $('#spend-add').addEventListener('click', () => openAdd('spend'));
    /* 가계부 달 이동 — 화살표와 좌우 스와이프가 같은 범위 규칙을 쓴다 */
    $('#spend-prev').addEventListener('click', () => shiftSpendMonth(-1));
    $('#spend-next').addEventListener('click', () => shiftSpendMonth(1));
    bindSwipeNav($('#scroll-spend'), d => shiftSpendMonth(d), '.unified');
    /* 연간 통합 지출 카드 — 안에서 밀면 해가 넘어간다.
       가계부 달 스와이프는 위 ignoreSel 로 이 카드 안의 터치를 건너뛴다 */
    bindSwipeNav($('#unified'), d => shiftUnifiedYear(d));
    $('#add-cats').addEventListener('click', e => {
      const b = e.target.closest('.cat');
      if (b) setCat(b.dataset.cat);
    });
    $('#tk-kinds').addEventListener('click', e => {
      const b = e.target.closest('.cat');
      if (!b) return;
      addKind = b.dataset.kind;
      renderAddKinds();
    });
    $('#add-amount').addEventListener('input', e => {
      const digits = e.target.value.replace(/[^0-9]/g, '').slice(0, 9);
      e.target.value = digits ? Number(digits).toLocaleString('ko-KR') : '';
    });
    $('#add-save').addEventListener('click', saveAdd);
    $('#tickets').addEventListener('click', e => {
      if (e.target.closest('[data-venues]')) { openVenues(); return; }
      const yb = e.target.closest('[data-year]');
      if (yb) {
        ui.pastYear = yb.dataset.year === 'all' ? 'all' : Number(yb.dataset.year);
        ui.pastAll = false;
        renderTickets();
        return;
      }
      const more = e.target.closest('[data-more]');
      if (more) { ui.pastAll = !ui.pastAll; renderTickets(); return; }
      const card = e.target.closest('.oticket');
      if (card) openConcert(card.dataset.id);
    });
    /* 공연장별 후기 — 필터 재선택 ·카드 탭으로 공연 상세 */
    $('#vn-chips').addEventListener('click', e => {
      const chip = e.target.closest('.vnchip');
      if (!chip) return;
      venueFilter = chip.dataset.vf || 'all';
      renderVenues();
      const body = $('#sheet-venues .sheet__body');
      if (body) body.scrollTop = 0;
    });
    $('#vn-groups').addEventListener('click', e => {
      const row = e.target.closest('.vrow');
      if (row) openConcert(row.dataset.id);
    });
    $('#spend-list').addEventListener('click', e => {
      if (!e.target.closest('[data-more]')) return;
      ui.spendsAll = !ui.spendsAll;
      renderSpend();
    });
    $('#tickets').addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target.closest('.oticket');
      if (card) { e.preventDefault(); openConcert(card.dataset.id); }
    });
    $('#checklist').addEventListener('click', e => {
      const del = e.target.closest('.check__del');
      if (del) { deleteGoods(Number(del.dataset.del)); return; }
      const main = e.target.closest('.check__main');
      if (main) toggleGoods(Number(main.dataset.i));
    });
    $('#check-add').addEventListener('click', openCheckAdd);
    $('#check-clear').addEventListener('click', () => $('#check-clear-confirm').classList.toggle('is-on'));
    $('#check-clear-cancel').addEventListener('click', () => $('#check-clear-confirm').classList.remove('is-on'));
    $('#check-clear-do').addEventListener('click', clearGoods);
    $('#check-add-cancel').addEventListener('click', closeCheckAdd);
    $('#check-add-row').addEventListener('submit', e => {
      e.preventDefault();
      e.stopPropagation();
      saveCheckItem();
    });
    $('#check-new-name').addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.keyCode === 13) {
        e.preventDefault();
        e.stopPropagation();
        saveCheckItem();
      }
    });

    /* 콘서트 상세 — 인증샷 · 후기 */
    $('#ct-body').addEventListener('compositionstart', e => {
      if (e.target.dataset.f === 'setlist') setlistComposing = true;
    });
    $('#ct-body').addEventListener('compositionend', e => {
      if (e.target.dataset.f !== 'setlist') return;
      setlistComposing = false;
      ctDraft.setlist = e.target.value;
      /* 조합을 끝내며 엔터가 함께 들어온 경우 — 조합이 풀린 지금 번호를 붙인다 */
      scheduleSetlistFix(e.target);
    });
    $('#ct-body').addEventListener('focusout', e => {
      if (e.target.dataset.f !== 'setlist') return;
      flushSetlistNumbers(e.target);
    });
    $('#ct-body').addEventListener('focusin', e => {
      if (e.target.dataset.f !== 'setlist') return;
      const el = e.target;
      if (!el.value.trim()) {
        el.value = '01. ';
        ctDraft.setlist = '01. ';
        setlistLast = '01. ';
        requestAnimationFrame(() => el.setSelectionRange(el.value.length, el.value.length));
      }
      setlistLast = el.value;
    });
    $('#ct-body').addEventListener('input', e => {
      const f = e.target.dataset.f;
      if (!f) return;
      if (f === 'setlist') {
        const el = e.target;
        ctDraft.setlist = el.value;
        /* 조합 중(한글 IME)에 value/setSelectionRange 를 건드리면 자모가 풀린다
           ('안녕' → 'ㅇㅏㄴ녕') → 지금은 값만 따라 적고, 번호는 조합이 끝난 뒤에 붙인다.
           (스마트보드처럼 조합 중에 엔터를 함께 보내는 경우가 실기에서 있었다) */
        if (e.isComposing || setlistComposing) { scheduleSetlistFix(el); return; }
        applySetlistTyping(el);
        return;
      }
      if (f === 'date') { autoDot(e.target, e); ctDraft.date = e.target.value; syncConcertHero(); return; }
      if (f === 'time') { autoClock(e.target, e); ctDraft.time = e.target.value; syncConcertHero(); return; }
      ctDraft[f] = e.target.value;
      if (f === 'zone' || f === 'row' || f === 'seat' || f === 'venue') syncConcertHero();
    });
    $('#ct-body').addEventListener('click', e => {
      const kb = e.target.closest('#ct-kinds .cat');
      if (kb) {
        ctDraft.kind = kb.dataset.kind;
        renderConcertKinds();
        syncConcertHero();
        return;
      }
      const del = e.target.closest('.ctshot__del');
      if (del) {
        ctDraft.photos.splice(Number(del.dataset.del), 1);
        renderShots();
        toast('인증샷을 지웠어요');
        return;
      }
      if (e.target.closest('#ct-photo-btn')) {
        if (!isPro() && (ctDraft.photos || []).length >= SHOT_LIMIT) {
          toast(`인증샷은 무료 ${SHOT_LIMIT}장까지 · PRO에서 무제한`);
          return;
        }
        $('#ct-photo-input').click();
        return;
      }
      if (e.target.closest('#ct-photo-reset')) {
        ctDraft.photos = [];
        renderShots();
        toast('인증샷을 모두 지웠어요');
        return;
      }
      if (e.target.closest('#ct-copy-setlist')) {
        const text = formatSetlistText(ctDraft).trim();
        if (!text) { toast('적어 둔 셋리스트가 없어요'); return; }
        copySetlistText(text, '셋리스트를 복사했어요 · SNS나 카톡에 공유해 보세요!');
        return;
      }
      if (e.target.closest('#ct-share-setlist')) {
        const text = formatSetlistText(ctDraft).trim();
        if (!text) { toast('적어 둔 셋리스트가 없어요'); return; }
        shareTextSheet(text);
        return;
      }
    });
    $('#ct-body').addEventListener('change', e => {
      if (e.target.id !== 'ct-photo-input') return;
      addShots(e.target.files);
      e.target.value = '';
    });
    $('#ct-save').addEventListener('click', saveConcert);
    $('#ct-del').addEventListener('click', () => $('#ct-del-confirm').classList.toggle('is-on'));
    $('#ct-del-cancel').addEventListener('click', () => $('#ct-del-confirm').classList.remove('is-on'));
    $('#ct-del-do').addEventListener('click', deleteConcert);

    /* 소통 구독 */
    $('#subs-card').addEventListener('click', e => {
      const row = e.target.closest('.subrow');
      if (row) { openBilling(row.dataset.sid); return; }
      if (e.target.closest('#subs-add')) { openBilling(null); return; }
    });
    $('#set-billing').addEventListener('click', () => {
      state.settings.billingAlert = !state.settings.billingAlert;
      persist();
      syncToggles();
      renderBillingSettings();
      renderBilling();
      toast(state.settings.billingAlert ? '구독 결제 알림을 켰어요' : '구독 결제 알림을 껐어요');
    });
    $('#billing-leads').addEventListener('click', e => {
      const b = e.target.closest('.lead');
      if (!b) return;
      const v = Number(b.dataset.lead);
      state.settings.billingLead = LEADS.includes(v) ? v : 1;
      state.settings.billingAlert = true;
      persist();
      syncToggles();
      renderBillingSettings();
      renderBilling();
      toast(`결제 ${leadLabel(state.settings.billingLead)}에 알려드릴게요`);
    });
    $('#bl-apps').addEventListener('click', e => {
      const b = e.target.closest('.cat');
      if (!b) return;
      const v = b.dataset.app;
      blDraft.custom = v === '__custom';
      if (!blDraft.custom) blDraft.app = v;
      renderBlApps();
      renderBlPreview();
      if (blDraft.custom) $('#bl-app-custom').focus();
    });
    $('#bl-app-custom').addEventListener('input', e => { blDraft.app = e.target.value; renderBlPreview(); });
    $('#bl-amount').addEventListener('input', e => {
      const digits = e.target.value.replace(/[^0-9]/g, '').slice(0, 8);
      blDraft.amount = Number(digits || 0);
      e.target.value = digits ? Number(digits).toLocaleString('ko-KR') : '';
      renderBlPreview();
    });
    $('#bl-days').addEventListener('click', e => {
      const b = e.target.closest('.dchip');
      if (!b) return;
      blDraft.dayOfMonth = clampDay(b.dataset.d);
      renderBlDays();
      renderBlPreview();
    });
    $('#bl-save').addEventListener('click', saveBilling);
    $('#bl-delete').addEventListener('click', deleteBilling);

    /* 날짜(YYYY.MM.DD)·시각(HH:MM) 자동 구분자 입력 */
    const fmtDateInput = el => el.addEventListener('input', e => autoDot(el, e));
    ['#pf-since', '#pf-birth', '#add-date', '#tk-date'].forEach(sel => {
      const el = $(sel);
      if (el) fmtDateInput(el);
    });
    const fmtTimeInput = el => el.addEventListener('input', e => autoClock(el, e));
    ['#tk-time'].forEach(sel => {
      const el = $(sel);
      if (el) fmtTimeInput(el);
    });

    /* 시트 닫기 */
    $('#scrim').addEventListener('click', closeSheets);
    $$('[data-close]').forEach(b => b.addEventListener('click', closeSheets));
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      /* 크롭 화면이 떠 있으면 배경 시트 대신 크롭만 닫는다 */
      if (cropIsOpen()) { closeCrop(); return; }
      closeSheets();
    });
  }

  /* ── 소프트 키보드 ──────────────────────────────────────
     안드로이드(adjustResize)에서 키보드가 올라오면 WebView 높이가 줄어들고,
     position·flex 로 바닥에 붙은 하단 띠(AD 배너)·탭바가 화면 가운데로
     밀려 올라와 입력칸을 가린다. 입력칸이 포커스됐거나 보이는 높이가
     크게 줄면 body.is-kb 를 켜서 CSS 가 하단 띠·탭바를 숨기게 한다.
     (css/app.css 의 body.is-kb 규칙 — display:none 이라 하단 여백까지 사라진다) */
  function initKeyboardWatcher() {
    const FIELD = 'input, textarea, [contenteditable]';
    const SKIP = ['file', 'checkbox', 'radio', 'hidden', 'button', 'submit', 'reset', 'range', 'color'];
    const SHRINK = 120;     // 키보드가 올라왔다고 보는 높이 차 (px)
    let restH = 0;          // 키보드가 없을 때의 보이는 높이
    let outTimer = 0;       // focusout 디바운스 — 입력칸끼리 옮겨갈 때 깜빡임 방지
    let graceTimer = 0;     // 포커스 직후 높이 변화가 늦게 오는 것을 기다리는 시간
    let selfFit = false;    // 우리가 쏘는 resize (native.js 재배치용) 는 판정에서 건너뛴다

    const visH = () => Math.round((window.visualViewport && window.visualViewport.height)
      || window.innerHeight || 0);
    const isField = el => {
      if (!el || !el.matches || !el.matches(FIELD)) return false;
      if (el.tagName === 'INPUT' && SKIP.includes(String(el.type || 'text').toLowerCase())) return false;
      return !el.disabled && !el.readOnly;
    };
    const kbOn = () => document.body.classList.contains('is-kb');
    const shrunk = () => !!restH && restH - visH() > SHRINK;
    // 네이티브 앱(Capacitor)에서는 입력칸 포커스 = 키보드가 곧 올라옴 → 바로 숨긴다.
    // 웹 미리보기(데스크톱 브라우저)에서는 보이는 높이가 실제로 줄었을 때만 켠다.
    const isNative = () => {
      try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); }
      catch (e) { return false; }
    };
    const setKb = on => {
      if (kbOn() === !!on) return;
      document.body.classList.toggle('is-kb', !!on);
      // 네이티브 셸(native.js)이 바뀐 캔버스 높이로 다시 맞추게 한다.
      // (이 resize 가 우리 자신의 판정(sync)까지 되돌리지 않도록 selfFit 로 표시)
      try { selfFit = true; window.dispatchEvent(new Event('resize')); } catch (e) {} finally { selfFit = false; }
    };
    // 지금 상태를 다시 판정 — 키보드가 내려갔으면 반드시 풀린다.
    // (안드로이드는 키보드를 내려도 입력칸 포커스가 남으므로 포커스만 보지 않는다)
    const sync = () => {
      if (shrunk()) { setKb(true); return; }
      setKb(false);
      rememberRest();
    };
    const rememberRest = () => {
      if (shrunk()) return;
      const h = Math.max(visH(), Math.round(window.innerHeight || 0));
      if (h) restH = h;
    };

    document.addEventListener('focusin', e => {
      if (!isField(e.target)) return;
      clearTimeout(outTimer);
      clearTimeout(graceTimer);
      if (isNative()) setKb(true);           // 키보드 애니메이션 전에 미리 숨긴다
      // 높이 변화가 늦게 보고되는 경우를 위해 두 번 확인한다
      graceTimer = setTimeout(sync, 320);
      setTimeout(sync, 700);
    });
    document.addEventListener('focusout', e => {
      if (!isField(e.target)) return;
      clearTimeout(outTimer);
      outTimer = setTimeout(() => {
        if (isField(document.activeElement)) return;   // 다른 입력칸으로 이동 — 그대로 둔다
        sync();
      }, 80);
    });

    rememberRest();
    window.addEventListener('resize', () => { if (selfFit) return; sync(); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', sync);
    window.addEventListener('orientationchange', () => setTimeout(sync, 300));
    window.addEventListener('pageshow', rememberRest);
  }

  /* ── 작성 중 자동 임시 저장 · 복구 ────────────────────────
     안드로이드가 앱을 백그라운드로 보낸 사이 WebView 를 정리해도
     작성 중이던 공연 후기·셋리스트·기록·새 공연·프로필이 날아가지 않도록
     시트에 입력이 들어올 때마다 localStorage 에 남긴다.
     · 사용자가 '저장'을 눌렀거나 X·바깥 터치·뒤로가기로 스스로 닫으면 즉시 지운다
     · 앱이 죽어서(닫지 못하고 백그라운드에서 종료) 남은 것만 다음 실행에서 되살린다 */
  const DRAFT_KEY = 'fan_archive_draft_v1';
  const DRAFT_MAX_AGE = 7 * 24 * 60 * 60 * 1000;   // 일주일이 지난 임시 저장은 버린다
  let draftTimer = 0;
  let draftTouched = false;       // 이번 시트에서 실제로 뭔가 적었는지 (열어만 본 시트는 남기지 않는다)
  let draftRestored = false;      // 시작할 때 되살렸는지 — 스플래시를 닫을 때 안내 토스트

  function currentTabName() {
    const t = $$('.tab').find(x => x.classList.contains('is-active'));
    return (t && t.dataset.screen) || 'home';
  }
  function openSheetId() {
    const open = $$('.sheet.is-open');
    return open.length ? open[open.length - 1].id : '';
  }
  const tkVal = sel => { const el = $(sel); return el ? el.value : ''; };

  /* 지금 화면에서 되살릴 수 있는 것만 골라 담는다 (열린 시트가 없으면 null) */
  function draftPayload() {
    const sid = openSheetId();
    if (!sid) return null;
    const base = { v: 1, tab: currentTabName(), at: Date.now() };
    if (sid === 'sheet-concert' && ctDraft && ctId && state.tickets.some(t => t.id === ctId)) {
      return Object.assign(base, { kind: 'concert', ctId, ctDraft });
    }
    if (sid === 'sheet-day' && dayDraft && dayKey) {
      return Object.assign(base, { kind: 'day', dayDate: dayKey, dayDraft });
    }
    if (sid === 'sheet-add' && addTab === 'ticket') {
      return Object.assign(base, {
        kind: 'ticket_new', addKind,
        values: {
          title: tkVal('#tk-title'), date: tkVal('#tk-date'), time: tkVal('#tk-time'),
          venue: tkVal('#tk-venue'), zone: tkVal('#tk-zone'), row: tkVal('#tk-row'), seat: tkVal('#tk-seat')
        }
      });
    }
    if (sid === 'sheet-profile' && pfDraft) {
      return Object.assign(base, {
        kind: 'profile',
        pfMode: pfMode === 'new' ? 'new' : 'edit',
        values: {
          name: tkVal('#pf-name'), kind: tkVal('#pf-kind'),
          since: tkVal('#pf-since'), birth: tkVal('#pf-birth'),
          hex: (pfMode === 'new' && pfDraft.hex) || (state.color && state.color.hex) || '#5B4BFF',
          photo: (pfDraft && pfDraft.photo) || null
        }
      });
    }
    return null;
  }
  /* 저장 — 사진(dataURL)이 커서 용량을 넘으면 사진만 빼고 한 번 더 시도한다 */
  function saveDraft(force) {
    if (!draftTouched && !force) return false;
    const p = draftPayload();
    if (!p) return false;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(p));
      return true;
    } catch (e) {
      try {
        if (p.kind === 'concert' && p.ctDraft) p.ctDraft = Object.assign({}, p.ctDraft, { photos: [] });
        else if (p.kind === 'profile' && p.values) p.values = Object.assign({}, p.values, { photo: null });
        else return false;
        localStorage.setItem(DRAFT_KEY, JSON.stringify(p));
        return true;
      } catch (e2) { return false; }
    }
  }
  function queueDraft() {          // 타이핑 중에는 조금 모아서 저장 (입력마다 쓰지 않는다)
    draftTouched = true;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraft, 180);
  }
  function flushDraft() { clearTimeout(draftTimer); if (draftTouched) saveDraft(); }
  function clearDraft() {
    clearTimeout(draftTimer);
    draftTouched = false;
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}
  }
  function readDraft() {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
      if (!d || d.v !== 1 || !d.kind) return null;
      if (d.at && Date.now() - d.at > DRAFT_MAX_AGE) { clearDraft(); return null; }
      return d;
    } catch (e) { return null; }
  }

  /* 앱을 다시 켰을 때 — 보던 탭으로 돌아가 열려 있던 시트를 그대로 다시 연다 */
  function restoreDraft() {
    const d = readDraft();
    if (!d) return false;
    const tab = d.tab === 'tickets' || d.tab === 'ticket' ? 'tickets'
      : (['home', 'report', 'spend'].indexOf(d.tab) >= 0 ? d.tab : 'home');
    const ok = d.kind === 'concert' || d.kind === 'day' || d.kind === 'ticket_new' || d.kind === 'profile';
    if (!ok) { clearDraft(); return false; }

    /* 해당 기록이 사라졌으면 되살리지 않는다 (다른 기기에서 지웠거나 초기화한 경우) */
    if (d.kind === 'concert' && (!d.ctId || !d.ctDraft || !state.tickets.some(t => t.id === d.ctId))) {
      clearDraft(); return false;
    }
    if (d.kind === 'day' && (!d.dayDate || !d.dayDraft)) { clearDraft(); return false; }

    goScreen(tab);

    if (d.kind === 'concert') {
      ctId = d.ctId;
      ctDraft = normTicket(Object.assign({}, d.ctDraft));
      ctDraft.photos = (ctDraft.photos || []).slice(0, isPro() ? 99 : SHOT_LIMIT);
      const ask = $('#ct-del-confirm');
      if (ask) ask.classList.remove('is-on');
      renderConcert();
      openSheet('#sheet-concert');
    } else if (d.kind === 'day') {
      dayKey = d.dayDate;
      dayMode = 'edit';
      dayDraft = Object.assign({ msg: 0, photo: 0, live: 0, ch: 'bubble', h: null, note: '' }, d.dayDraft);
      dayDraft.msg = Number(dayDraft.msg) || 0;
      dayDraft.photo = Number(dayDraft.photo) || 0;
      dayDraft.live = Number(dayDraft.live) || 0;
      state.selected = dayKey;
      openSheet('#sheet-day');
      renderCalendar();
      renderDay();
    } else if (d.kind === 'ticket_new') {
      openAdd('ticket');
      const v = d.values || {};
      if (d.addKind && TK_KINDS.indexOf(d.addKind) >= 0) { addKind = d.addKind; renderAddKinds(); }
      ['title', 'date', 'time', 'venue', 'zone', 'row', 'seat'].forEach(k => {
        const el = $('#tk-' + k);
        if (el && v[k] != null) el.value = v[k];
      });
    } else if (d.kind === 'profile') {
      const v = d.values || {};
      openProfile({ mode: d.pfMode === 'new' ? 'new' : 'edit' });
      if (v.name != null) { $('#pf-name').value = v.name; updateNameCount(); }
      if (v.kind) $('#pf-kind').value = v.kind;
      if (v.since != null) $('#pf-since').value = v.since;
      if (v.birth != null) $('#pf-birth').value = v.birth;
      if (v.hex && isHex(v.hex) && pfMode === 'new' && pfDraft) {
        pfDraft.hex = String(v.hex).toLowerCase();
        const hex = $('#pf-hex');
        if (hex) hex.textContent = pfDraft.hex.toUpperCase();
        const sw = $('#pf-swatch');
        if (sw) sw.style.background = pfDraft.hex;
        renderPresets(pfDraft.hex);
      }
      renderAvatars();
    }
    /* 복구하며 openSheet() 가 closeSheets() 를 거쳐 임시 저장을 지웠다 —
       같은 내용으로 다시 남겨 둔다. (또 백그라운드에서 죽어도 또 되살아나게) */
    saveDraft(true);
    draftRestored = true;
    return true;
  }

  /* 입력·화면 전환이 있을 때마다 — 열려 있는 시트가 있으면 조용히 임시 저장 */
  function initDraftSaver() {
    document.addEventListener('input', () => { if (openSheetId()) queueDraft(); }, true);
    document.addEventListener('change', () => { if (openSheetId()) queueDraft(); }, true);
    /* 숫자 스테퍼·유형 칩처럼 input 이벤트 없이 값이 바뀌는 곳 */
    document.addEventListener('click', e => {
      if (!openSheetId()) return;
      if (e.target.closest('#day-body button[data-step], #day-body .seg__btn, #ct-kinds .cat')) queueDraft();
    }, true);
    /* 백그라운드로 내려가는 순간 — OS 가 곧 WebView 를 정리할 수 있다 */
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushDraft();
    });
    window.addEventListener('pagehide', flushDraft);
  }

  /* ── 시작 ───────────────────────────────────────────────
     스플래시 화면은 HTML·CSS 만으로 그려지므로, 무거운 첫 렌더(화면 전체 그리기)는
     한 프레임 뒤로 미룬다. 그래야 첫 페인트가 스플래시를 먼저 보여 주고,
     그리는 동안 네이티브 스플래시가 그대로 앞을 가리고 있을 수 있다.
     (예전엔 이 스크립트가 끝날 때까지 첫 페인트도 밀렸다) */
  let started = false;
  function start() {
    if (started) return;
    started = true;
    load();
    renderPresets();
    renderAll();
    syncToggles();
    bind();
    initKeyboardWatcher();
    initDraftSaver();
    restoreDraft();
    /* 네이티브 셸 — 이제 첫 화면이 준비됐으니 스플래시를 걷어도 된다고 알린다 */
    window.dispatchEvent(new Event('app-ready'));
  }
  requestAnimationFrame(() => setTimeout(start, 0));
  setTimeout(start, 250);   /* rAF 가 막힌 네이티브 스플래시에서도 반드시 시작 */
})();
