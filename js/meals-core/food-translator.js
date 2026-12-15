/**
 * NutriVision v1.4 — 프론트엔드 표시 전용 음식명 한국어 번역 모듈
 *
 * 설계 원칙:
 * 1. LogMeal API의 원본 응답 및 내부 데이터(food.name, per100g, foodId 등)는 절대 변경하지 않는다.
 * 2. 프론트엔드에 표시되는 음식명만 한국어로 변환한다.
 * 3. 1단계: 자체 영어→한국어 음식 사전(정확 일치 + 보수적 정규화)
 *    2단계: 브라우저 메모리 + localStorage 영구 캐시
 *    3단계: 사전에 없는 음식명만 백엔드 AI 번역(/api/translate-foods) 배치 호출 후 캐싱
 * 4. 번역 실패·오류·미지원 시 원본 영어 이름을 그대로 반환(Fail-Safe).
 */

(function () {
  const TRANSLATION_CACHE_KEY = 'nutrivision_food_translation_cache_v1';
  const MAX_CACHE_ENTRIES = 600;

  /**
   * 자체 영어→한국어 음식명 번역 사전
   * - 음식의 종류·재료·조리법을 임의로 추측·변경하지 않고
   *   한국에서 일반적으로 사용하는 자연스러운 메뉴명으로 1:1 매핑
   */
  const FOOD_KO_DICTIONARY = {
    // ── 한식 (Korean) ──
    'bibimbap': '비빔밥',
    'dolsot bibimbap': '돌솥비빔밥',
    'kimchi': '김치',
    'baechu kimchi': '배추김치',
    'kkakdugi': '깍두기',
    'kimchi jjigae': '김치찌개',
    'kimchi stew': '김치찌개',
    'doenjang jjigae': '된장찌개',
    'soybean paste stew': '된장찌개',
    'sundubu jjigae': '순두부찌개',
    'soft tofu stew': '순두부찌개',
    'budae jjigae': '부대찌개',
    'army stew': '부대찌개',
    'bulgogi': '불고기',
    'galbi': '갈비',
    'la galbi': 'LA갈비',
    'samgyeopsal': '삼겹살',
    'grilled pork belly': '삼겹살구이',
    'tteokbokki': '떡볶이',
    'kimbap': '김밥',
    'gimbap': '김밥',
    'japchae': '잡채',
    'samgyetang': '삼계탕',
    'naengmyeon': '냉면',
    'mul naengmyeon': '물냉면',
    'bibim naengmyeon': '비빔냉면',
    'jajangmyeon': '짜장면',
    'jjamppong': '짬뽕',
    'dakgalbi': '닭갈비',
    'bossam': '보쌈',
    'jokbal': '족발',
    'pajeon': '파전',
    'haemul pajeon': '해물파전',
    'kimchi jeon': '김치전',
    'jeon': '전',
    'mandu': '만두',
    'korean dumpling': '만두',
    'ramyeon': '라면',
    'kalguksu': '칼국수',
    'sujebi': '수제비',
    'gomtang': '곰탕',
    'seolleongtang': '설렁탕',
    'yukgaejang': '육개장',
    'miyeokguk': '미역국',
    'seaweed soup': '미역국',
    'kongnamulguk': '콩나물국',
    'bean sprout soup': '콩나물국',
    'galbitang': '갈비탕',
    'gamjatang': '감자탕',
    'jeyuk bokkeum': '제육볶음',
    'spicy stir-fried pork': '제육볶음',
    'gyeranmari': '계란말이',
    'rolled omelette': '계란말이',
    'kimchi fried rice': '김치볶음밥',
    'korean fried chicken': '양념치킨',
    'yangnyeom chicken': '양념치킨',
    'grilled mackerel': '고등어구이',
    'radish soup': '무국',
    'beef radish soup': '소고기무국',
    'banchan': '반찬',
    'namul': '나물',
    'spinach namul': '시금치나물',
    'bean sprouts': '콩나물',
    'seasoned bean sprouts': '콩나물무침',
    'fish cake': '어묵',
    'stir-fried fish cake': '어묵볶음',
    'braised tofu': '두부조림',
    'steamed egg': '계란찜',
    'korean steamed egg': '계란찜',
    'hotteok': '호떡',
    'bingsu': '빙수',
    'patbingsu': '팥빙수',
    'tteok': '떡',
    'rice cake': '떡',
    'tteokguk': '떡국',
    'juk': '죽',
    'abalone porridge': '전복죽',

    // ── 밥·면·곡류·빵 (Rice, Noodles, Grains, Bread) ──
    'rice': '밥',
    'white rice': '흰쌀밥',
    'steamed rice': '쌀밥',
    'boiled rice': '쌀밥',
    'brown rice': '현미밥',
    'black rice': '흑미밥',
    'mixed grain rice': '잡곡밥',
    'sticky rice': '찰밥',
    'glutinous rice': '찰밥',
    'fried rice': '볶음밥',
    'egg fried rice': '계란볶음밥',
    'shrimp fried rice': '새우볶음밥',
    'chicken fried rice': '치킨볶음밥',
    'curry rice': '카레라이스',
    'omurice': '오므라이스',
    'risotto': '리조또',
    'mushroom risotto': '버섯 리조또',
    'paella': '빠에야',
    'pilaf': '필라프',
    'biryani': '비리야니',
    'porridge': '죽',
    'congee': '죽',
    'oatmeal': '오트밀',
    'cereal': '시리얼',
    'granola': '그래놀라',
    'muesli': '뮤즐리',
    'quinoa': '퀴노아',
    'couscous': '쿠스쿠스',
    'noodles': '국수',
    'noodle': '국수',
    'ramen': '라멘',
    'udon': '우동',
    'soba': '소바',
    'buckwheat noodles': '메밀국수',
    'pad thai': '팟타이',
    'pho': '쌀국수',
    'rice noodles': '쌀국수',
    'stir-fried noodles': '볶음면',
    'yakisoba': '야키소바',
    'chow mein': '차우면',
    'pasta': '파스타',
    'spaghetti': '스파게티',
    'spaghetti bolognese': '볼로네제 스파게티',
    'spaghetti carbonara': '까르보나라 스파게티',
    'carbonara': '까르보나라',
    'bolognese': '볼로네제',
    'penne': '펜네',
    'fettuccine alfredo': '페투치니 알프레도',
    'lasagna': '라자냐',
    'macaroni': '마카로니',
    'mac and cheese': '맥앤치즈',
    'macaroni and cheese': '맥앤치즈',
    'ravioli': '라비올리',
    'gnocchi': '뇨끼',
    'pesto pasta': '바질 페스토 파스타',
    'tomato pasta': '토마토 파스타',
    'cream pasta': '크림 파스타',
    'aglio e olio': '알리오 올리오',
    'bread': '빵',
    'white bread': '식빵',
    'whole wheat bread': '통밀빵',
    'wholemeal bread': '통밀빵',
    'sliced bread': '식빵',
    'toast': '토스트',
    'french toast': '프렌치토스트',
    'garlic bread': '마늘빵',
    'baguette': '바게트',
    'croissant': '크루아상',
    'bagel': '베이글',
    'ciabatta': '치아바타',
    'sourdough': '사워도우',
    'focaccia': '포카치아',
    'brioche': '브리오슈',
    'bread roll': '모닝빵',
    'dinner roll': '모닝빵',
    'pita bread': '피타 브레드',
    'naan': '난',
    'tortilla': '또띠아',
    'pancake': '팬케이크',
    'pancakes': '팬케이크',
    'waffle': '와플',
    'crepe': '크레페',
    'sandwich': '샌드위치',
    'club sandwich': '클럽 샌드위치',
    'egg sandwich': '계란 샌드위치',
    'ham sandwich': '햄 샌드위치',
    'tuna sandwich': '참치 샌드위치',
    'chicken sandwich': '치킨 샌드위치',
    'grilled cheese': '그릴드 치즈 샌드위치',
    'grilled cheese sandwich': '그릴드 치즈 샌드위치',
    'panini': '파니니',
    'wrap': '랩 샌드위치',
    'burger': '버거',
    'hamburger': '햄버거',
    'cheeseburger': '치즈버거',
    'chicken burger': '치킨버거',
    'veggie burger': '베지버거',
    'hot dog': '핫도그',
    'pizza': '피자',
    'pepperoni pizza': '페퍼로니 피자',
    'margherita pizza': '마르게리타 피자',
    'cheese pizza': '치즈 피자',
    'hawaiian pizza': '하와이안 피자',
    'taco': '타코',
    'tacos': '타코',
    'burrito': '부리또',
    'quesadilla': '퀘사디아',
    'nachos': '나초',
    'enchilada': '엔칠라다',
    'dumpling': '만두',
    'dumplings': '만두',
    'gyoza': '교자',
    'dim sum': '딤섬',
    'spring roll': '춘권',
    'spring rolls': '춘권',
    'egg roll': '에그롤',
    'samosa': '사모사',
    'empanada': '엠파나다',

    // ── 일식·중식 대표 메뉴 (Japanese & Chinese) ──
    'sushi': '초밥',
    'nigiri': '초밥',
    'maki': '김초밥',
    'sushi roll': '롤초밥',
    'california roll': '캘리포니아 롤',
    'sashimi': '회',
    'salmon sashimi': '연어회',
    'tuna sashimi': '참치회',
    'donburi': '덮밥',
    'gyudon': '규동',
    'katsudon': '가츠동',
    'oyakodon': '오야코동',
    'tendon': '텐동',
    'unadon': '장어덮밥',
    'tonkatsu': '돈까스',
    'pork cutlet': '돈까스',
    'chicken katsu': '치킨까스',
    'tempura': '튀김',
    'shrimp tempura': '새우튀김',
    'takoyaki': '타코야끼',
    'okonomiyaki': '오코노미야끼',
    'onigiri': '주먹밥',
    'rice ball': '주먹밥',
    'teriyaki': '데리야끼',
    'teriyaki chicken': '데리야끼 치킨',
    'chicken teriyaki': '데리야끼 치킨',
    'yakitori': '야키토리',
    'karaage': '가라아게',
    'miso soup': '미소된장국',
    'edamame': '에다마메',
    'mapo tofu': '마파두부',
    'sweet and sour pork': '탕수육',
    'kung pao chicken': '궁보계정',
    'peking duck': '베이징덕',
    'wonton': '완탕',
    'wonton soup': '완탕면',
    'fried wonton': '튀김만두',
    'baozi': '만두빵',
    'steamed bun': '찐빵',

    // ── 육류·가금류·계란·두부 (Meat, Poultry, Egg, Tofu) ──
    'chicken': '닭고기',
    'fried chicken': '프라이드 치킨',
    'roast chicken': '로스트 치킨',
    'roasted chicken': '로스트 치킨',
    'grilled chicken': '그릴드 치킨',
    'baked chicken': '오븐 구이 치킨',
    'boiled chicken': '삶은 닭고기',
    'chicken breast': '닭가슴살',
    'grilled chicken breast': '구운 닭가슴살',
    'chicken leg': '닭다리',
    'chicken drumstick': '닭다리',
    'chicken wing': '치킨 윙',
    'chicken wings': '치킨 윙',
    'chicken nugget': '치킨 너겟',
    'chicken nuggets': '치킨 너겟',
    'chicken tender': '치킨 텐더',
    'chicken tenders': '치킨 텐더',
    'chicken curry': '치킨 카레',
    'butter chicken': '버터 치킨',
    'chicken skewer': '닭꼬치',
    'beef': '소고기',
    'steak': '스테이크',
    'beef steak': '비프 스테이크',
    'sirloin steak': '등심 스테이크',
    'ribeye steak': '립아이 스테이크',
    'roast beef': '로스트 비프',
    'grilled beef': '소고기구이',
    'beef stew': '비프 스튜',
    'beef curry': '비프 카레',
    'meatball': '미트볼',
    'meatballs': '미트볼',
    'meatloaf': '미트로프',
    'pork': '돼지고기',
    'pork belly': '삼겹살',
    'pork chop': '포크찹',
    'pork ribs': '돼지갈비',
    'bbq ribs': '바비큐 폭립',
    'pulled pork': '풀드포크',
    'roast pork': '구운 돼지고기',
    'bacon': '베이컨',
    'ham': '햄',
    'sausage': '소시지',
    'salami': '살라미',
    'pepperoni': '페퍼로니',
    'prosciutto': '프로슈토',
    'lamb': '양고기',
    'lamb chop': '양갈비',
    'duck': '오리고기',
    'roast duck': '오리구이',
    'turkey': '칠면조고기',
    'kebab': '케밥',
    'schnitzel': '슈니첼',
    'egg': '계란',
    'eggs': '계란',
    'boiled egg': '삶은 계란',
    'hard-boiled egg': '완숙 계란',
    'soft-boiled egg': '반숙 계란',
    'fried egg': '계란후라이',
    'sunny side up': '계란후라이',
    'scrambled egg': '스크램블 에그',
    'scrambled eggs': '스크램블 에그',
    'poached egg': '수란',
    'omelette': '오믈렛',
    'omelet': '오믈렛',
    'frittata': '프리타타',
    'quiche': '키쉬',
    'eggs benedict': '에그 베네딕트',
    'tofu': '두부',
    'fried tofu': '두부부침',
    'silken tofu': '연두부',

    // ── 어패류·해산물 (Seafood) ──
    'fish': '생선',
    'grilled fish': '생선구이',
    'fried fish': '생선튀김',
    'baked fish': '생선 오븐구이',
    'fish fillet': '생선 필레',
    'fish and chips': '피시 앤 칩스',
    'salmon': '연어',
    'grilled salmon': '연어구이',
    'baked salmon': '연어구이',
    'smoked salmon': '훈제연어',
    'tuna': '참치',
    'canned tuna': '참치캔',
    'mackerel': '고등어',
    'cod': '대구',
    'halibut': '광어',
    'tilapia': '틸라피아',
    'trout': '송어',
    'sardine': '정어리',
    'sardines': '정어리',
    'anchovy': '멸치',
    'anchovies': '멸치',
    'eel': '장어',
    'grilled eel': '장어구이',
    'shrimp': '새우',
    'prawn': '새우',
    'prawns': '새우',
    'fried shrimp': '새우튀김',
    'grilled shrimp': '새우구이',
    'crab': '게',
    'lobster': '랍스터',
    'squid': '오징어',
    'calamari': '오징어튀김',
    'fried calamari': '오징어튀김',
    'octopus': '문어',
    'mussel': '홍합',
    'mussels': '홍합',
    'clam': '조개',
    'clams': '조개',
    'oyster': '굴',
    'oysters': '굴',
    'scallop': '가리비',
    'scallops': '가리비',
    'seafood': '해산물',
    'poke': '포케',
    'poke bowl': '포케 볼',
    'ceviche': '세비체',

    // ── 수프·스튜·카레 (Soups, Stews, Curries) ──
    'soup': '수프',
    'tomato soup': '토마토 수프',
    'mushroom soup': '버섯 수프',
    'cream of mushroom soup': '크림 버섯 수프',
    'chicken soup': '치킨 수프',
    'chicken noodle soup': '치킨 누들 수프',
    'pumpkin soup': '단호박 수프',
    'butternut squash soup': '단호박 수프',
    'corn soup': '옥수수 수프',
    'potato soup': '감자 수프',
    'onion soup': '양파 수프',
    'french onion soup': '프렌치 어니언 수프',
    'vegetable soup': '채소 수프',
    'minestrone': '미네스트로네',
    'clam chowder': '클램 차우더',
    'lentil soup': '렌틸콩 수프',
    'gazpacho': '가스파초',
    'stew': '스튜',
    'chili': '칠리',
    'chili con carne': '칠리 콘 카르네',
    'curry': '카레',
    'japanese curry': '일본식 카레',
    'green curry': '그린 커리',
    'red curry': '레드 커리',
    'tom yum': '똠얌꿍',
    'tom yum soup': '똠얌꿍',
    'goulash': '굴라쉬',

    // ── 샐러드·채소·감자·콩 (Salads, Vegetables, Potatoes, Legumes) ──
    'salad': '샐러드',
    'green salad': '그린 샐러드',
    'garden salad': '가든 샐러드',
    'mixed salad': '믹스 샐러드',
    'caesar salad': '시저 샐러드',
    'greek salad': '그릭 샐러드',
    'cobb salad': '콥 샐러드',
    'caprese salad': '카프레제 샐러드',
    'chicken salad': '치킨 샐러드',
    'tuna salad': '참치 샐러드',
    'egg salad': '에그 샐러드',
    'potato salad': '감자 샐러드',
    'pasta salad': '파스타 샐러드',
    'fruit salad': '과일 샐러드',
    'coleslaw': '코울슬로',
    'broccoli': '브로콜리',
    'cauliflower': '콜리플라워',
    'carrot': '당근',
    'carrots': '당근',
    'tomato': '토마토',
    'tomatoes': '토마토',
    'cherry tomato': '방울토마토',
    'cherry tomatoes': '방울토마토',
    'cucumber': '오이',
    'lettuce': '양상추',
    'cabbage': '양배추',
    'spinach': '시금치',
    'kale': '케일',
    'arugula': '루꼴라',
    'onion': '양파',
    'red onion': '적양파',
    'green onion': '대파',
    'spring onion': '쪽파',
    'onion rings': '어니언링',
    'garlic': '마늘',
    'mushroom': '버섯',
    'mushrooms': '버섯',
    'corn': '옥수수',
    'sweet corn': '스위트콘',
    'potato': '감자',
    'potatoes': '감자',
    'boiled potato': '삶은 감자',
    'baked potato': '구운 감자',
    'roasted potatoes': '로스트 포테이토',
    'mashed potato': '매시드 포테이토',
    'mashed potatoes': '매시드 포테이토',
    'french fries': '감자튀김',
    'fries': '감자튀김',
    'potato wedges': '웨지감자',
    'hash brown': '해시브라운',
    'hash browns': '해시브라운',
    'sweet potato': '고구마',
    'roasted sweet potato': '군고구마',
    'steamed sweet potato': '찐고구마',
    'pumpkin': '단호박',
    'squash': '호박',
    'zucchini': '애호박',
    'eggplant': '가지',
    'aubergine': '가지',
    'bell pepper': '파프리카',
    'red pepper': '홍피망',
    'green pepper': '청피망',
    'chili pepper': '고추',
    'asparagus': '아스파라거스',
    'celery': '셀러리',
    'radish': '무',
    'beet': '비트',
    'beetroot': '비트',
    'avocado': '아보카도',
    'green beans': '그린빈',
    'peas': '완두콩',
    'green peas': '완두콩',
    'beans': '콩',
    'black beans': '검은콩',
    'kidney beans': '강낭콩',
    'baked beans': '베이크드 빈즈',
    'chickpeas': '병아리콩',
    'lentils': '렌틸콩',
    'hummus': '후무스',
    'falafel': '팔라펠',
    'guacamole': '과카몰리',
    'olives': '올리브',
    'olive': '올리브',
    'pickle': '피클',
    'pickles': '피클',
    'seaweed': '김',
    'dried seaweed': '김',
    'roasted seaweed': '조미김',
    'vegetable': '채소',
    'vegetables': '채소',
    'mixed vegetables': '모둠 채소',
    'grilled vegetables': '구운 채소',
    'steamed vegetables': '찐 채소',
    'stir-fried vegetables': '야채볶음',
    'ratatouille': '라따뚜이',

    // ── 과일·견과류 (Fruits & Nuts) ──
    'apple': '사과',
    'green apple': '청사과',
    'banana': '바나나',
    'orange': '오렌지',
    'tangerine': '귤',
    'mandarin': '귤',
    'clementine': '클레멘타인 귤',
    'grapefruit': '자몽',
    'lemon': '레몬',
    'lime': '라임',
    'grape': '포도',
    'grapes': '포도',
    'green grapes': '청포도',
    'strawberry': '딸기',
    'strawberries': '딸기',
    'blueberry': '블루베리',
    'blueberries': '블루베리',
    'raspberry': '라즈베리',
    'raspberries': '라즈베리',
    'blackberry': '블랙베리',
    'cranberry': '크랜베리',
    'cherry': '체리',
    'cherries': '체리',
    'watermelon': '수박',
    'melon': '멜론',
    'cantaloupe': '캔탈루프 멜론',
    'honeydew': '허니듀 멜론',
    'peach': '복숭아',
    'nectarine': '천도복숭아',
    'pear': '배',
    'plum': '자두',
    'apricot': '살구',
    'kiwi': '키위',
    'mango': '망고',
    'pineapple': '파인애플',
    'papaya': '파파야',
    'pomegranate': '석류',
    'fig': '무화과',
    'figs': '무화과',
    'dried figs': '건무화과',
    'persimmon': '감',
    'coconut': '코코넛',
    'dragon fruit': '용과',
    'passion fruit': '패션후르츠',
    'lychee': '리치',
    'dates': '대추야자',
    'raisins': '건포도',
    'fruit': '과일',
    'mixed fruit': '모둠 과일',
    'almond': '아몬드',
    'almonds': '아몬드',
    'walnut': '호두',
    'walnuts': '호두',
    'peanut': '땅콩',
    'peanuts': '땅콩',
    'cashew': '캐슈넛',
    'cashews': '캐슈넛',
    'pistachio': '피스타치오',
    'pistachios': '피스타치오',
    'hazelnut': '헤이즐넛',
    'pecan': '피칸',
    'macadamia': '마카다미아',
    'chestnut': '밤',
    'nuts': '견과류',
    'mixed nuts': '믹스넛',
    'sunflower seeds': '해바라기씨',
    'pumpkin seeds': '호박씨',
    'chia seeds': '치아씨드',

    // ── 유제품·디저트·간식 (Dairy, Desserts, Snacks) ──
    'milk': '우유',
    'soy milk': '두유',
    'almond milk': '아몬드 우유',
    'oat milk': '귀리 우유',
    'yogurt': '요거트',
    'plain yogurt': '플레인 요거트',
    'greek yogurt': '그릭요거트',
    'cheese': '치즈',
    'cheddar cheese': '체다치즈',
    'mozzarella': '모짜렐라 치즈',
    'parmesan': '파마산 치즈',
    'cream cheese': '크림치즈',
    'cottage cheese': '코티지 치즈',
    'feta cheese': '페타 치즈',
    'brie': '브리 치즈',
    'butter': '버터',
    'whipped cream': '휘핑크림',
    'sour cream': '사워크림',
    'ice cream': '아이스크림',
    'vanilla ice cream': '바닐라 아이스크림',
    'chocolate ice cream': '초콜릿 아이스크림',
    'gelato': '젤라또',
    'sorbet': '소르베',
    'cake': '케이크',
    'cheesecake': '치즈케이크',
    'chocolate cake': '초콜릿 케이크',
    'carrot cake': '당근 케이크',
    'sponge cake': '스펀지 케이크',
    'cupcake': '컵케이크',
    'muffin': '머핀',
    'blueberry muffin': '블루베리 머핀',
    'brownie': '브라우니',
    'tiramisu': '티라미수',
    'cookie': '쿠키',
    'cookies': '쿠키',
    'chocolate chip cookie': '초코칩 쿠키',
    'biscuit': '비스킷',
    'scone': '스콘',
    'donut': '도넛',
    'doughnut': '도넛',
    'churros': '츄러스',
    'macaron': '마카롱',
    'eclair': '에클레어',
    'pie': '파이',
    'apple pie': '애플파이',
    'tart': '타르트',
    'egg tart': '에그타르트',
    'pudding': '푸딩',
    'custard': '커스터드',
    'panna cotta': '판나코타',
    'creme brulee': '크림 브륄레',
    'mousse': '무스',
    'chocolate': '초콜릿',
    'dark chocolate': '다크 초콜릿',
    'milk chocolate': '밀크 초콜릿',
    'candy': '사탕',
    'jelly': '젤리',
    'popcorn': '팝콘',
    'potato chips': '감자칩',
    'chips': '감자칩',
    'tortilla chips': '나초칩',
    'cracker': '크래커',
    'crackers': '크래커',
    'pretzel': '프레첼',
    'energy bar': '에너지바',
    'protein bar': '프로틴바',

    // ── 음료 (Beverages) ──
    'water': '물',
    'sparkling water': '탄산수',
    'coffee': '커피',
    'black coffee': '아메리카노',
    'americano': '아메리카노',
    'iced americano': '아이스 아메리카노',
    'espresso': '에스프레소',
    'latte': '카페라떼',
    'caffe latte': '카페라떼',
    'iced latte': '아이스 라떼',
    'cappuccino': '카푸치노',
    'mocha': '카페모카',
    'macchiato': '마키아토',
    'iced coffee': '아이스 커피',
    'cold brew': '콜드브루',
    'hot chocolate': '핫초코',
    'tea': '차',
    'green tea': '녹차',
    'black tea': '홍차',
    'herbal tea': '허브티',
    'iced tea': '아이스티',
    'milk tea': '밀크티',
    'bubble tea': '버블티',
    'matcha': '말차',
    'matcha latte': '말차 라떼',
    'juice': '주스',
    'orange juice': '오렌지 주스',
    'apple juice': '사과 주스',
    'grape juice': '포도 주스',
    'tomato juice': '토마토 주스',
    'grapefruit juice': '자몽 주스',
    'lemonade': '레모네이드',
    'smoothie': '스무디',
    'milkshake': '밀크셰이크',
    'protein shake': '단백질 셰이크',
    'soda': '탄산음료',
    'soft drink': '탄산음료',
    'cola': '콜라',
    'coca cola': '콜라',
    'sprite': '사이다',
    'beer': '맥주',
    'wine': '와인',
    'red wine': '레드 와인',
    'white wine': '화이트 와인',
    'champagne': '샴페인',
    'cocktail': '칵테일',
    'soju': '소주',
    'makgeolli': '막걸리',
    'sake': '사케',

    // ── 소스·드레싱 (Sauces & Condiments) ──
    'sauce': '소스',
    'tomato sauce': '토마토 소스',
    'soy sauce': '간장',
    'ketchup': '케첩',
    'mayonnaise': '마요네즈',
    'mustard': '머스타드',
    'barbecue sauce': '바비큐 소스',
    'hot sauce': '핫소스',
    'salsa': '살사 소스',
    'pesto': '페스토',
    'gravy': '그레이비 소스',
    'salad dressing': '샐러드 드레싱',
    'olive oil': '올리브유',
    'sesame oil': '참기름',
    'vinegar': '식초',
    'honey': '꿀',
    'maple syrup': '메이플 시럽',
    'jam': '잼',
    'peanut butter': '땅콩버터',
    'nutella': '누텔라'
  };

  class FoodNameTranslator {
    constructor() {
      this.memoryCache = new Map();
      this.inFlight = new Map();
      this.loadPersistentCache();
    }

    /**
     * 이미 한국어가 포함된 음식명(예: 식약처 DB 메뉴)인지 확인
     */
    isAlreadyKorean(text) {
      return typeof text === 'string' && /[가-힣]/.test(text);
    }

    /**
     * 보수적 키 정규화 (소문자화, 공백·하이픈·언더스코어 정리)
     */
    normalizeKey(rawName) {
      if (typeof rawName !== 'string') return '';
      return rawName
        .trim()
        .toLowerCase()
        .replace(/[_]+/g, ' ')
        .replace(/\s+/g, ' ');
    }

    loadPersistentCache() {
      try {
        const raw = localStorage.getItem(TRANSLATION_CACHE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          Object.entries(parsed).forEach(([k, v]) => {
            if (typeof k === 'string' && typeof v === 'string' && v.trim()) {
              this.memoryCache.set(k, v.trim());
            }
          });
        }
      } catch (e) {
        // localStorage 접근 불가 환경에서도 안전하게 동작
      }
    }

    savePersistentCache() {
      try {
        const entries = Array.from(this.memoryCache.entries());
        const trimmed = entries.length > MAX_CACHE_ENTRIES
          ? entries.slice(entries.length - MAX_CACHE_ENTRIES)
          : entries;
        const obj = {};
        trimmed.forEach(([k, v]) => {
          obj[k] = v;
        });
        localStorage.setItem(TRANSLATION_CACHE_KEY, JSON.stringify(obj));
      } catch (e) {
        // Quota 초과 등 무시
      }
    }

    /**
     * 1단계(자체 사전) 조회 — 정확 일치 및 안전한 복수형/하이픈 변형만 허용
     * (임의의 재료·조리법 추측 금지)
     */
    lookupDictionary(rawName) {
      const key = this.normalizeKey(rawName);
      if (!key) return null;

      if (FOOD_KO_DICTIONARY[key]) return FOOD_KO_DICTIONARY[key];

      // 하이픈을 공백으로 바꾼 형태만 추가 확인 (예: stir-fried -> stir fried)
      const noHyphen = key.replace(/-/g, ' ').replace(/\s+/g, ' ');
      if (FOOD_KO_DICTIONARY[noHyphen]) return FOOD_KO_DICTIONARY[noHyphen];

      // 단순 복수형 처리 (사전에 단수형이 정확히 있을 때만 매칭)
      if (key.endsWith('ies') && key.length > 4) {
        const singularY = key.slice(0, -3) + 'y';
        if (FOOD_KO_DICTIONARY[singularY]) return FOOD_KO_DICTIONARY[singularY];
      }
      if (key.endsWith('es') && key.length > 3) {
        const singularEs = key.slice(0, -2);
        if (FOOD_KO_DICTIONARY[singularEs]) return FOOD_KO_DICTIONARY[singularEs];
      }
      if (key.endsWith('s') && key.length > 2) {
        const singularS = key.slice(0, -1);
        if (FOOD_KO_DICTIONARY[singularS]) return FOOD_KO_DICTIONARY[singularS];
      }

      return null;
    }

    /**
     * 동기 번역 조회 (0ms): 한글 원문 → 자체 사전 → 캐시 → 원본 영어 반환
     */
    translateSync(rawName) {
      if (typeof rawName !== 'string' || !rawName.trim()) return '';
      const trimmed = rawName.trim();
      if (this.isAlreadyKorean(trimmed)) return trimmed;

      const dictHit = this.lookupDictionary(trimmed);
      if (dictHit) return dictHit;

      const key = this.normalizeKey(trimmed);
      if (this.memoryCache.has(key)) {
        return this.memoryCache.get(key);
      }

      return trimmed;
    }

    /**
     * 프론트엔드 표시 전용 헬퍼: food 객체 또는 문자열을 받아 한국어 표시명 반환
     * (원본 food.name은 절대 변경하지 않음)
     */
    getDisplayName(foodOrName) {
      if (!foodOrName) return '';
      if (typeof foodOrName === 'string') {
        return this.translateSync(foodOrName);
      }
      const raw = foodOrName.originalName || foodOrName.name || '';
      return this.translateSync(raw);
    }

    /**
     * 사전에 없고 캐시에도 없는 영어 음식명만 모아 백엔드(/api/translate-foods)로 1회 배치 번역 요청
     * - 실패 시 예외를 던지지 않고 원본 영어명을 유지(Fail-Safe)
     */
    async translateBatchAsync(rawNames) {
      const resultMap = {};
      if (!Array.isArray(rawNames) || rawNames.length === 0) {
        return { translations: resultMap, aiTranslatedCount: 0 };
      }

      const missingNames = [];
      const seenMissingKeys = new Set();

      for (const raw of rawNames) {
        if (typeof raw !== 'string' || !raw.trim()) continue;
        const trimmed = raw.trim();
        if (this.isAlreadyKorean(trimmed)) {
          resultMap[trimmed] = trimmed;
          continue;
        }
        const dictHit = this.lookupDictionary(trimmed);
        if (dictHit) {
          resultMap[trimmed] = dictHit;
          continue;
        }
        const key = this.normalizeKey(trimmed);
        if (this.memoryCache.has(key)) {
          resultMap[trimmed] = this.memoryCache.get(key);
          continue;
        }
        if (!seenMissingKeys.has(key)) {
          seenMissingKeys.add(key);
          missingNames.push(trimmed);
        }
      }

      if (missingNames.length === 0) {
        return { translations: resultMap, aiTranslatedCount: 0 };
      }

      // 동일 요청 중복 방지
      const batchKey = missingNames.map(n => this.normalizeKey(n)).sort().join('|');
      if (this.inFlight.has(batchKey)) {
        return this.inFlight.get(batchKey);
      }

      const promise = (async () => {
        let aiTranslatedCount = 0;
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 12000);
          let resp;
          const apiUrl = (window.nutriVisionService && typeof window.nutriVisionService.getApiUrl === 'function')
            ? window.nutriVisionService.getApiUrl('/api/translate-foods')
            : '/api/translate-foods';
          try {
            resp = await fetch(apiUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ names: missingNames }),
              signal: controller.signal
            });
          } finally {
            clearTimeout(timer);
          }

          if (resp && resp.ok) {
            const data = await resp.json().catch(() => null);
            const serverTranslations = data && data.translations && typeof data.translations === 'object'
              ? data.translations
              : {};

            for (const orig of missingNames) {
              const key = this.normalizeKey(orig);
              const translated = serverTranslations[orig] || serverTranslations[key];
              if (typeof translated === 'string' && translated.trim()) {
                const clean = translated.trim();
                this.memoryCache.set(key, clean);
                resultMap[orig] = clean;
                if (clean !== orig) aiTranslatedCount++;
              } else {
                resultMap[orig] = orig;
              }
            }
            if (aiTranslatedCount > 0) {
              this.savePersistentCache();
            }
          } else {
            missingNames.forEach(orig => { resultMap[orig] = orig; });
          }
        } catch (e) {
          // 번역 실패 시 원본 영어명 유지 (영양 계산 및 UI에 영향 없음)
          missingNames.forEach(orig => { resultMap[orig] = orig; });
        } finally {
          this.inFlight.delete(batchKey);
        }
        return { translations: resultMap, aiTranslatedCount };
      })();

      this.inFlight.set(batchKey, promise);
      return promise;
    }
  }

  window.FOOD_KO_DICTIONARY = FOOD_KO_DICTIONARY;
  window.foodTranslator = new FoodNameTranslator();
})();
