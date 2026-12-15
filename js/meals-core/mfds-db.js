/**
 * NutriVision v1.4 - 식약처(MFDS) 공공 영양 데이터베이스 및 표준 식단 프리셋
 * 한국형 표준 1회 제공량(g), 탄·단·지, 식이섬유, 순탄수화물(Net Carbs), 당류(Sugars), 나트륨 포함
 */

window.MFDS_FOOD_DB = [
  {
    id: 'mfds-001',
    name: '밥',
    fullName: '흑미·잡곡 쌀밥',
    category: '곡류·주식이류',
    standardServingG: 210,
    minG: 30,
    maxG: 420,
    stepG: 10,
    unitLabel: '공기',
    portionChips: [
      { label: '1/3공기', grams: 70 },
      { label: '1/2공기', grams: 105 },
      { label: '1공기', grams: 210 },
      { label: '1.5공기', grams: 315 }
    ],
    per100g: {
      kcal: 150.0,
      carbs: 33.0,
      dietaryFiber: 1.8,
      netCarbs: 31.2,
      sugars: 0.38,
      protein: 3.0,
      fat: 0.6,
      sodium: 3
    },
    isSoup: false,
    defaultLeftoverNote: '100% 완식 (빈 공기)'
  },
  {
    id: 'mfds-002',
    name: '고등어구이',
    fullName: '고등어구이 (생선구이)',
    category: '어패류·구이류',
    standardServingG: 90,
    minG: 20,
    maxG: 250,
    stepG: 10,
    unitLabel: '토막',
    portionChips: [
      { label: '반 토막', grams: 45 },
      { label: '1토막(표준)', grams: 90 },
      { label: '1.5토막', grams: 135 },
      { label: '한 마리', grams: 180 }
    ],
    per100g: {
      kcal: 220.0,
      carbs: 0.56,
      dietaryFiber: 0.0,
      netCarbs: 0.56,
      sugars: 0.22,
      protein: 23.0,
      fat: 15.0,
      sodium: 380
    },
    isSoup: false,
    defaultLeftoverNote: '가시·꼬리 등 15% 남김'
  },
  {
    id: 'mfds-003',
    name: '무국',
    fullName: '소고기무국 (맑은국)',
    category: '국·탕·찌개류',
    standardServingG: 300,
    minG: 50,
    maxG: 600,
    stepG: 25,
    unitLabel: '대접',
    portionChips: [
      { label: '건더기만(1/3)', grams: 100 },
      { label: '반 대접', grams: 150 },
      { label: '1대접(표준)', grams: 300 },
      { label: '큰 대접', grams: 450 }
    ],
    per100g: {
      kcal: 27.0,
      carbs: 1.8,
      dietaryFiber: 0.4,
      netCarbs: 1.4,
      sugars: 0.7,
      protein: 1.9,
      fat: 0.9,
      sodium: 245
    },
    isSoup: true,
    defaultLeftoverNote: '국물 70% 남김 (나트륨·열량 절감)'
  },
  {
    id: 'mfds-004',
    name: '김치',
    fullName: '배추김치',
    category: '김치·반찬류',
    standardServingG: 60,
    minG: 15,
    maxG: 180,
    stepG: 15,
    unitLabel: '접시',
    portionChips: [
      { label: '조금(30g)', grams: 30 },
      { label: '1접시(60g)', grams: 60 },
      { label: '듬뿍(90g)', grams: 90 },
      { label: '2접시(120g)', grams: 120 }
    ],
    per100g: {
      kcal: 36.67,
      carbs: 6.33,
      dietaryFiber: 3.0,
      netCarbs: 3.33,
      sugars: 2.5,
      protein: 2.17,
      fat: 0.9,
      sodium: 520
    },
    isSoup: false,
    defaultLeftoverNote: '50% 남김'
  },
  {
    id: 'mfds-005',
    name: '된장찌개',
    fullName: '차돌박이 된장찌개',
    category: '국·탕·찌개류',
    standardServingG: 250,
    minG: 50,
    maxG: 500,
    stepG: 25,
    unitLabel: '뚝배기',
    portionChips: [
      { label: '건더기 위주', grams: 90 },
      { label: '1/2뚝배기', grams: 125 },
      { label: '1뚝배기', grams: 250 },
      { label: '특대', grams: 375 }
    ],
    per100g: {
      kcal: 54.0,
      carbs: 4.8,
      dietaryFiber: 1.5,
      netCarbs: 3.3,
      sugars: 1.2,
      protein: 4.2,
      fat: 2.1,
      sodium: 410
    },
    isSoup: true,
    defaultLeftoverNote: '된장찌개 국물 70% 남김'
  },
  {
    id: 'mfds-006',
    name: '제육볶음',
    fullName: '고추장 돼지고기 제육볶음',
    category: '육류·볶음류',
    standardServingG: 180,
    minG: 50,
    maxG: 400,
    stepG: 15,
    unitLabel: '인분',
    portionChips: [
      { label: '반 인분', grams: 90 },
      { label: '1인분(180g)', grams: 180 },
      { label: '1.5인분', grams: 270 }
    ],
    per100g: {
      kcal: 215.0,
      carbs: 11.4,
      dietaryFiber: 1.2,
      netCarbs: 10.2,
      sugars: 7.8,
      protein: 16.5,
      fat: 11.8,
      sodium: 490
    },
    isSoup: false,
    defaultLeftoverNote: '양념 소스 및 비계 25% 남김'
  },
  {
    id: 'mfds-007',
    name: '계란말이',
    fullName: '채소 계란말이',
    category: '난류·반찬류',
    standardServingG: 80,
    minG: 20,
    maxG: 240,
    stepG: 20,
    unitLabel: '접시',
    portionChips: [
      { label: '2조각(40g)', grams: 40 },
      { label: '4조각(80g)', grams: 80 },
      { label: '1접시(140g)', grams: 140 }
    ],
    per100g: {
      kcal: 172.0,
      carbs: 3.2,
      dietaryFiber: 0.3,
      netCarbs: 2.9,
      sugars: 1.4,
      protein: 12.6,
      fat: 12.1,
      sodium: 290
    },
    isSoup: false,
    defaultLeftoverNote: '100% 완식'
  },
  {
    id: 'mfds-008',
    name: '떡볶이',
    fullName: '국물 쌀떡볶이',
    category: '분식·면류',
    standardServingG: 250,
    minG: 50,
    maxG: 500,
    stepG: 25,
    unitLabel: '인분',
    portionChips: [
      { label: '반 인분', grams: 125 },
      { label: '1인분(250g)', grams: 250 },
      { label: '1.5인분', grams: 375 }
    ],
    per100g: {
      kcal: 185.0,
      carbs: 37.5,
      dietaryFiber: 1.4,
      netCarbs: 36.1,
      sugars: 9.6,
      protein: 4.1,
      fat: 2.1,
      sodium: 540
    },
    isSoup: false,
    defaultLeftoverNote: '떡볶이 양념 국물 40% 남김'
  },
  {
    id: 'mfds-009',
    name: '모둠튀김',
    fullName: '오징어·김말이·고구마 튀김',
    category: '튀김류',
    standardServingG: 120,
    minG: 30,
    maxG: 300,
    stepG: 30,
    unitLabel: '인분',
    portionChips: [
      { label: '2개(60g)', grams: 60 },
      { label: '4개(120g)', grams: 120 },
      { label: '6개(180g)', grams: 180 }
    ],
    per100g: {
      kcal: 295.0,
      carbs: 31.0,
      dietaryFiber: 1.6,
      netCarbs: 29.4,
      sugars: 2.4,
      protein: 7.8,
      fat: 15.6,
      sodium: 360
    },
    isSoup: false,
    defaultLeftoverNote: '튀김옷 일부 20% 남김'
  },
  {
    id: 'mfds-010',
    name: '유산균음료',
    fullName: '복숭아 유산균 과즙음료 (쿨피스)',
    category: '음료·당류',
    standardServingG: 250,
    minG: 50,
    maxG: 500,
    stepG: 50,
    unitLabel: '컵',
    portionChips: [
      { label: '반 컵(125ml)', grams: 125 },
      { label: '1컵(250ml)', grams: 250 },
      { label: '1팩(450ml)', grams: 450 }
    ],
    per100g: {
      kcal: 48.0,
      carbs: 11.8,
      dietaryFiber: 0.0,
      netCarbs: 11.8,
      sugars: 11.2,
      protein: 0.2,
      fat: 0.0,
      sodium: 15
    },
    isSoup: false,
    defaultLeftoverNote: '반 컵(50%) 남김'
  },
  {
    id: 'mfds-011',
    name: '닭가슴살 포케',
    fullName: '그릴드 닭가슴살 현미 아보카도 포케',
    category: '샐러드·다이어트식',
    standardServingG: 280,
    minG: 100,
    maxG: 450,
    stepG: 20,
    unitLabel: '볼',
    portionChips: [
      { label: '라이트볼', grams: 180 },
      { label: '레귤러볼', grams: 280 },
      { label: '점보볼', grams: 380 }
    ],
    per100g: {
      kcal: 132.0,
      carbs: 12.8,
      dietaryFiber: 3.4,
      netCarbs: 9.4,
      sugars: 1.9,
      protein: 12.4,
      fat: 3.6,
      sodium: 195
    },
    isSoup: false,
    defaultLeftoverNote: '100% 완식'
  },
  {
    id: 'mfds-012',
    name: '단호박구이',
    fullName: '오븐 구운 미니 단호박',
    category: '채소·구황작물',
    standardServingG: 100,
    minG: 30,
    maxG: 250,
    stepG: 20,
    unitLabel: '접시',
    portionChips: [
      { label: '2조각(50g)', grams: 50 },
      { label: '1/4통(100g)', grams: 100 },
      { label: '반 통(200g)', grams: 200 }
    ],
    per100g: {
      kcal: 72.0,
      carbs: 16.5,
      dietaryFiber: 2.8,
      netCarbs: 13.7,
      sugars: 6.4,
      protein: 1.5,
      fat: 0.3,
      sodium: 12
    },
    isSoup: false,
    defaultLeftoverNote: '껍질 부분 10% 남김'
  },
  {
    id: 'mfds-013',
    name: '그릭요거트',
    fullName: '무가당 플레인 그릭요거트 & 블루베리',
    category: '유제품·간식',
    standardServingG: 120,
    minG: 40,
    maxG: 250,
    stepG: 20,
    unitLabel: '볼',
    portionChips: [
      { label: '소컵(80g)', grams: 80 },
      { label: '1볼(120g)', grams: 120 },
      { label: '대용량(200g)', grams: 200 }
    ],
    per100g: {
      kcal: 96.0,
      carbs: 6.2,
      dietaryFiber: 0.8,
      netCarbs: 5.4,
      sugars: 4.1,
      protein: 9.8,
      fat: 3.6,
      sodium: 42
    },
    isSoup: false,
    defaultLeftoverNote: '100% 완식'
  },
  {
    id: 'mfds-014',
    name: '돼지김치찌개',
    fullName: '돼지고기 목살 김치찌개',
    category: '국·탕·찌개류',
    standardServingG: 280,
    minG: 80,
    maxG: 500,
    stepG: 20,
    unitLabel: '대접',
    portionChips: [
      { label: '건더기만', grams: 110 },
      { label: '반 대접', grams: 160 },
      { label: '1대접', grams: 280 }
    ],
    per100g: {
      kcal: 68.0,
      carbs: 3.9,
      dietaryFiber: 1.3,
      netCarbs: 2.6,
      sugars: 1.4,
      protein: 5.8,
      fat: 3.3,
      sodium: 465
    },
    isSoup: true,
    defaultLeftoverNote: '국물 65% 남김'
  },
  {
    id: 'mfds-015',
    name: '불고기',
    fullName: '서울식 소불고기',
    category: '육류·구이류',
    standardServingG: 160,
    minG: 50,
    maxG: 350,
    stepG: 20,
    unitLabel: '인분',
    portionChips: [
      { label: '반 인분', grams: 80 },
      { label: '1인분(160g)', grams: 160 },
      { label: '1.5인분', grams: 240 }
    ],
    per100g: {
      kcal: 192.0,
      carbs: 9.8,
      dietaryFiber: 0.7,
      netCarbs: 9.1,
      sugars: 7.2,
      protein: 18.4,
      fat: 8.8,
      sodium: 420
    },
    isSoup: false,
    defaultLeftoverNote: '양념 국물 20% 남김'
  },
  {
    id: 'mfds-016',
    name: '멸치볶음',
    fullName: '견과류 잔멸치볶음',
    category: '반찬류',
    standardServingG: 30,
    minG: 10,
    maxG: 90,
    stepG: 10,
    unitLabel: '접시',
    portionChips: [
      { label: '한 큰술(15g)', grams: 15 },
      { label: '1접시(30g)', grams: 30 },
      { label: '듬뿍(50g)', grams: 50 }
    ],
    per100g: {
      kcal: 310.0,
      carbs: 24.0,
      dietaryFiber: 1.8,
      netCarbs: 22.2,
      sugars: 16.5,
      protein: 28.5,
      fat: 11.2,
      sodium: 680
    },
    isSoup: false,
    defaultLeftoverNote: '30% 남김'
  },
  {
    id: 'mfds-017',
    name: '시금치나물',
    fullName: '참기름 시금치무침',
    category: '나물·채소류',
    standardServingG: 50,
    minG: 15,
    maxG: 150,
    stepG: 15,
    unitLabel: '접시',
    portionChips: [
      { label: '조금(25g)', grams: 25 },
      { label: '1접시(50g)', grams: 50 },
      { label: '듬뿍(80g)', grams: 80 }
    ],
    per100g: {
      kcal: 42.0,
      carbs: 4.1,
      dietaryFiber: 2.6,
      netCarbs: 1.5,
      sugars: 0.6,
      protein: 3.1,
      fat: 1.8,
      sodium: 210
    },
    isSoup: false,
    defaultLeftoverNote: '100% 완식'
  },
  {
    id: 'mfds-018',
    name: '돈까스',
    fullName: '등심 경양식 돈까스',
    category: '튀김·양식류',
    standardServingG: 200,
    minG: 60,
    maxG: 400,
    stepG: 20,
    unitLabel: '인분',
    portionChips: [
      { label: '반 개(100g)', grams: 100 },
      { label: '1인분(200g)', grams: 200 },
      { label: '더블(320g)', grams: 320 }
    ],
    per100g: {
      kcal: 288.0,
      carbs: 19.5,
      dietaryFiber: 1.1,
      netCarbs: 18.4,
      sugars: 6.8,
      protein: 16.2,
      fat: 16.4,
      sodium: 430
    },
    isSoup: false,
    defaultLeftoverNote: '25% 남김'
  },
  {
    id: 'mfds-019',
    name: '삼겹살구이',
    fullName: '돼지고기 삼겹살구이',
    category: '육류·구이류',
    standardServingG: 150,
    minG: 30,
    maxG: 400,
    stepG: 10,
    unitLabel: 'g',
    portionChips: [
      { label: '한 줌 (50g)', grams: 50 },
      { label: '두 줌 (100g)', grams: 100 },
      { label: '작은 그릇 (150g)', grams: 150 },
      { label: '한 그릇 (200g)', grams: 200 }
    ],
    per100g: {
      kcal: 331.0,
      carbs: 0.2,
      dietaryFiber: 0.0,
      netCarbs: 0.2,
      sugars: 0.0,
      protein: 17.4,
      fat: 28.4,
      sodium: 95
    },
    isSoup: false,
    defaultLeftoverNote: '20% 남김'
  }
];

/**
 * 조리법 퀵 보정 필터 계수 (Section 1.1 & Screen 3)
 */
window.COOKING_MODIFIERS = {
  light: {
    id: 'light',
    label: '담백',
    desc: '기름·양념 적게 (-12% kcal)',
    kcalMult: 0.88,
    carbsMult: 0.95,
    sugarsMult: 0.80,
    proteinMult: 1.0,
    fatMult: 0.75
  },
  standard: {
    id: 'standard',
    label: '보통',
    desc: '식약처 표준 조리법 기준',
    kcalMult: 1.0,
    carbsMult: 1.0,
    sugarsMult: 1.0,
    proteinMult: 1.0,
    fatMult: 1.0
  },
  oily: {
    id: 'oily',
    label: '기름짐',
    desc: '볶음·튀김 기름 보정 (+18% kcal)',
    kcalMult: 1.18,
    carbsMult: 1.02,
    sugarsMult: 1.0,
    proteinMult: 1.0,
    fatMult: 1.38
  },
  saucy: {
    id: 'saucy',
    label: '소스 듬뿍',
    desc: '양념·소스 추가 (+45% 당류)',
    kcalMult: 1.16,
    carbsMult: 1.15,
    sugarsMult: 1.45,
    proteinMult: 1.0,
    fatMult: 1.08
  }
};

/**
 * 복합 한상 프리셋 데이터 (모든 기본 예시 사진은 base.png 사용)
 */
window.MEAL_PRESETS = [
  {
    id: 'preset-mackerel-home',
    title: '삼겹살구이 · 김치찌개 한상',
    subtitle: '삼겹살구이 150g · 김치찌개 250g · 밥 200g · 김치 50g',
    badge: '기본 예시 식단',
    beforeImage: 'base.png',
    afterImage: 'base.png',
    selectedPinId: 'pin-samgyeopsal',
    pins: [
      {
        id: 'pin-samgyeopsal',
        foodId: 'mfds-019',
        grams: 150,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 37.0,
        nodeY: 30.0,
        labelX: 28.0,
        labelY: 14.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      },
      {
        id: 'pin-kimchi',
        foodId: 'mfds-004',
        grams: 50,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 80.0,
        nodeY: 22.0,
        labelX: 78.0,
        labelY: 10.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      },
      {
        id: 'pin-rice',
        foodId: 'mfds-001',
        grams: 200,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 26.0,
        nodeY: 68.0,
        labelX: 20.0,
        labelY: 88.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      },
      {
        id: 'pin-soup',
        foodId: 'mfds-014',
        grams: 250,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 61.0,
        nodeY: 60.0,
        labelX: 74.0,
        labelY: 85.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      }
    ]
  },
  {
    id: 'preset-tteokbokki-bunsik',
    title: '떡볶이 · 모둠튀김 · 쿨피스 분식 세트',
    subtitle: '고당류·고탄수 주의 식단 (당류 48g)',
    badge: '고당류 주의 식단',
    beforeImage: 'base.png',
    afterImage: 'base.png',
    selectedPinId: 'pin-tteok',
    pins: [
      {
        id: 'pin-tteok',
        foodId: 'mfds-008',
        grams: 250,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 35.0,
        nodeY: 54.0,
        labelX: 22.0,
        labelY: 25.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      },
      {
        id: 'pin-fried',
        foodId: 'mfds-009',
        grams: 120,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 66.0,
        nodeY: 48.0,
        labelX: 68.0,
        labelY: 22.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      },
      {
        id: 'pin-drink',
        foodId: 'mfds-010',
        grams: 250,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 24.0,
        nodeY: 26.0,
        labelX: 22.0,
        labelY: 78.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      }
    ]
  },
  {
    id: 'preset-diet-poke',
    title: '닭가슴살 포케 · 단호박 · 그릭요거트',
    subtitle: '고단백 · 저당류 클린 다이어트 식단',
    badge: '다이어트 · 혈당관리',
    beforeImage: 'base.png',
    afterImage: 'base.png',
    selectedPinId: 'pin-poke',
    pins: [
      {
        id: 'pin-poke',
        foodId: 'mfds-011',
        grams: 280,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 44.0,
        nodeY: 55.0,
        labelX: 28.0,
        labelY: 24.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      },
      {
        id: 'pin-pumpkin',
        foodId: 'mfds-012',
        grams: 100,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 70.0,
        nodeY: 36.0,
        labelX: 72.0,
        labelY: 74.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      },
      {
        id: 'pin-yogurt',
        foodId: 'mfds-013',
        grams: 120,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 23.0,
        nodeY: 38.0,
        labelX: 22.0,
        labelY: 78.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      }
    ]
  },
  {
    id: 'preset-jeyuk-baekban',
    title: '제육볶음 · 된장찌개 · 계란말이 정식',
    subtitle: '직장인 점심 단골 한식 복합 메뉴',
    badge: '직장인 점심 베스트',
    beforeImage: 'base.png',
    afterImage: 'base.png',
    selectedPinId: 'pin-jeyuk',
    pins: [
      {
        id: 'pin-jeyuk',
        foodId: 'mfds-006',
        grams: 180,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 32.0,
        nodeY: 42.0,
        labelX: 22.0,
        labelY: 20.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      },
      {
        id: 'pin-doenjang',
        foodId: 'mfds-005',
        grams: 250,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 65.0,
        nodeY: 44.0,
        labelX: 68.0,
        labelY: 20.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      },
      {
        id: 'pin-rice-2',
        foodId: 'mfds-001',
        grams: 210,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 34.0,
        nodeY: 74.0,
        labelX: 24.0,
        labelY: 85.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      },
      {
        id: 'pin-eggroll',
        foodId: 'mfds-007',
        grams: 80,
        cookingMode: 'standard',
        isFriedOrStirFried: false,
        nodeX: 66.0,
        nodeY: 74.0,
        labelX: 68.0,
        labelY: 85.0,
        leftoverRatio: 0,
        leftoverReason: '100% 섭취 기준'
      }
    ]
  }
];
