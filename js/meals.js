import { renderShell } from './shell.js';
import { initStore, getBackendMode, getServerStatus, getProfile, computeNutritionTargets, getMealRecords, saveMealRecord, toLocalDateKey, formatRelativeDateLabel } from './store.js';

const allowedPhotos = new Set(['assets/meals/base.png', 'assets/meals/meal-korean.jpg', 'assets/meals/meal-salad.jpg']);
window.MEAL_IMAGE_ASSETS = { baseMeal: 'assets/meals/base.png' };
/**
 * NutriVision v1.4 - 프리셋 캔버스 식단 일러스트 렌더러 &
 * 식단+운동 인증 카드 / Before & After 2분할 인증 카드 PNG 생성기
 */

window.NutriCardGenerator = {
  cache: {},

  /**
   * 식사 이미지 URL 해석
   * - 사용자가 직접 업로드한 사진(data:image/)만 그대로 사용하고,
   *   모든 기본/예시 식사 이미지는 프로젝트 최상위 base.png로 통일
   */
  resolveMealImageSource(keyOrUrl, isAfter = false) {
    if (allowedPhotos.has(keyOrUrl)) return keyOrUrl;
    if (typeof keyOrUrl === 'string' && keyOrUrl.startsWith('data:image/')) {
      return keyOrUrl;
    }
    return (window.MEAL_IMAGE_ASSETS && window.MEAL_IMAGE_ASSETS.baseMeal) || 'assets/meals/base.png';
  },

  /**
   * 분식 / 포케 / 제육 백반 프리셋용 고해상도 한상 차림 캔버스 생성 (Before & After 지원)
   */
  renderProceduralMealScene(sceneKey) {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 800;
    const ctx = canvas.getContext('2d');
    const isAfter = sceneKey.endsWith('-after');

    if (sceneKey.includes('bunsik')) {
      // 모던 다크 슬레이트 테이블 배경
      const grad = ctx.createLinearGradient(0, 0, 800, 800);
      grad.addColorStop(0, '#2A303C');
      grad.addColorStop(1, '#1E232D');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 800, 800);

      // 나무 트레이 매트
      this.drawRoundedRect(ctx, 45, 70, 710, 660, 28, '#3B4252', '#4C566A', 3);

      // 1. 쿨피스 컵 (x: 24%, y: 26% -> 192, 208)
      this.drawPlate(ctx, 192, 208, 95, '#F8FAFC', '#E2E8F0');
      ctx.fillStyle = isAfter ? 'rgba(253, 186, 140, 0.35)' : '#FCA5A5';
      ctx.beginPath();
      ctx.arc(192, 208, isAfter ? 48 : 74, 0, Math.PI * 2);
      ctx.fill();

      // 2. 국물 떡볶이 볼 (x: 35%, y: 54% -> 280, 432)
      this.drawPlate(ctx, 280, 432, 165, '#1F2937', '#374151');
      ctx.fillStyle = isAfter ? 'rgba(185, 28, 28, 0.55)' : '#DC2626';
      ctx.beginPath();
      ctx.arc(280, 432, isAfter ? 115 : 142, 0, Math.PI * 2);
      ctx.fill();

      // 떡볶이 떡 & 어묵 조각
      const tteokCount = isAfter ? 3 : 11;
      for (let i = 0; i < tteokCount; i++) {
        const angle = (i / tteokCount) * Math.PI * 2;
        const rad = (i % 2 === 0 ? 45 : 85);
        const tx = 280 + Math.cos(angle) * rad;
        const ty = 432 + Math.sin(angle) * rad;
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(angle + 0.5);
        this.drawRoundedRect(ctx, -28, -12, 56, 24, 12, '#FEF2F2', '#EF4444', 2);
        ctx.restore();
      }

      // 3. 모둠 튀김 플레이트 (x: 66%, y: 48% -> 528, 384)
      this.drawPlate(ctx, 528, 384, 145, '#FFFBEB', '#FDE68A');
      const friedCount = isAfter ? 1 : 5;
      for (let i = 0; i < friedCount; i++) {
        const fx = 480 + (i % 2) * 75;
        const fy = 320 + Math.floor(i / 2) * 65;
        this.drawRoundedRect(ctx, fx - 40, fy - 20, 82, 42, 16, '#F59E0B', '#B45309', 2);
      }
    } else if (sceneKey.includes('poke')) {
      // 밝은 오크 우드 테이블 배경
      const grad = ctx.createLinearGradient(0, 0, 800, 800);
      grad.addColorStop(0, '#DFC8A9');
      grad.addColorStop(1, '#C8AD88');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 800, 800);

      // 그릭요거트 볼 (x: 23%, y: 38% -> 184, 304)
      this.drawPlate(ctx, 184, 304, 105, '#FFFFFF', '#E2E8F0');
      if (!isAfter) {
        ctx.fillStyle = '#F8FAFC';
        ctx.beginPath();
        ctx.arc(184, 304, 82, 0, Math.PI * 2);
        ctx.fill();
        // 블루베리 토핑
        [[165, 285], [200, 290], [180, 320], [210, 315], [160, 315]].forEach(([bx, by]) => {
          ctx.fillStyle = '#312E81';
          ctx.beginPath();
          ctx.arc(bx, by, 11, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      // 포케 메인 볼 (x: 44%, y: 55% -> 352, 440)
      this.drawPlate(ctx, 352, 440, 175, '#FAF5FF', '#E9D5FF');
      if (!isAfter) {
        // 채소 베이스
        ctx.fillStyle = '#22C55E';
        ctx.beginPath();
        ctx.arc(352, 440, 145, 0, Math.PI * 2);
        ctx.fill();
        // 닭가슴살 슬라이스
        ctx.fillStyle = '#FEF3C7';
        ctx.beginPath();
        ctx.arc(320, 410, 65, 0, Math.PI * 2);
        ctx.fill();
        // 아보카도 & 토마토
        ctx.fillStyle = '#84CC16';
        ctx.beginPath();
        ctx.arc(405, 465, 52, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(34, 197, 94, 0.22)';
        ctx.beginPath();
        ctx.arc(352, 440, 45, 0, Math.PI * 2);
        ctx.fill();
      }

      // 단호박 구이 플레이트 (x: 70%, y: 36% -> 560, 288)
      this.drawPlate(ctx, 560, 288, 110, '#FFFBEB', '#FDE68A');
      const sliceCount = isAfter ? 1 : 4;
      for (let i = 0; i < sliceCount; i++) {
        this.drawRoundedRect(ctx, 515 + (i % 2) * 45, 250 + Math.floor(i / 2) * 45, 42, 32, 10, '#F97316', '#15803D', 4);
      }
    } else {
      // 제육볶음 · 된장찌개 · 계란말이 정식
      const grad = ctx.createLinearGradient(0, 0, 800, 800);
      grad.addColorStop(0, '#8D5524');
      grad.addColorStop(1, '#6E3F19');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 800, 800);

      // 제육볶음 접시 (256, 336)
      this.drawPlate(ctx, 256, 336, 145, '#F8FAFC', '#CBD5E1');
      ctx.fillStyle = isAfter ? 'rgba(185, 28, 28, 0.35)' : '#B91C1C';
      ctx.beginPath();
      ctx.arc(256, 336, isAfter ? 65 : 118, 0, Math.PI * 2);
      ctx.fill();

      // 된장찌개 뚝배기 (520, 352)
      this.drawPlate(ctx, 520, 352, 140, '#1E293B', '#0F172A');
      ctx.fillStyle = isAfter ? 'rgba(180, 83, 9, 0.65)' : '#B45309';
      ctx.beginPath();
      ctx.arc(520, 352, isAfter ? 105 : 118, 0, Math.PI * 2);
      ctx.fill();

      // 흑미밥 공기 (272, 592)
      this.drawPlate(ctx, 272, 592, 115, '#F1F5F9', '#94A3B8');
      if (!isAfter) {
        ctx.fillStyle = '#A78BFA';
        ctx.beginPath();
        ctx.arc(272, 592, 92, 0, Math.PI * 2);
        ctx.fill();
      }

      // 계란말이 접시 (528, 592)
      this.drawPlate(ctx, 528, 592, 115, '#FFFFFF', '#E2E8F0');
      if (!isAfter) {
        for (let i = 0; i < 4; i++) {
          this.drawRoundedRect(ctx, 465 + i * 32, 562, 28, 58, 8, '#FACC15', '#EAB308', 2);
        }
      }
    }

    return canvas.toDataURL('image/jpeg', 0.86);
  },

  drawPlate(ctx, cx, cy, r, fill, stroke) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
    ctx.stroke();
  },

  drawRoundedRect(ctx, x, y, w, h, r, fill, stroke, lineWidth = 1) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  },

  /**
   * 인증 카드 PNG 다운로드 생성기
   * mode: 'pre' (식전 식단+운동 인증 카드) | 'before-after' (식전 vs 식후 2분할 순 섭취 인증 카드)
   */
  async downloadShareCard({ mode = 'before-after', mealTitle, beforeImgSrc, afterImgSrc, totals }) {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 820;
    const ctx = canvas.getContext('2d');

    // 1. 레퍼런스 퍼리윙클 블루 배경 (#D5E1F5 -> #C6D5EE)
    const bgGrad = ctx.createLinearGradient(0, 0, 0, 820);
    bgGrad.addColorStop(0, '#D5E1F5');
    bgGrad.addColorStop(1, '#C6D5EE');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 1200, 820);

    // 2. 상단 화이트 헤더 바
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 1200, 82);

    // 로고 아이콘 & 바로 . NutriVision
    this.drawRoundedRect(ctx, 44, 23, 36, 36, 8, '#191F28', null);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(53, 31, 6, 20);
    ctx.fillRect(53, 45, 18, 6);
    ctx.fillRect(63, 31, 6, 10);

    ctx.fillStyle = '#191F28';
    ctx.font = '800 28px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText('바로', 92, 51);
    ctx.fillStyle = '#2E6BF0';
    ctx.beginPath();
    ctx.arc(154, 47, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#58667E';
    ctx.font = '600 17px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText('NutriVision v1.4 · AI 식단 & 잔반 순섭취 리포트', 176, 49);

    const dateStr = new Date().toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
    ctx.textAlign = 'right';
    ctx.fillStyle = '#4B5970';
    ctx.font = '600 16px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText(dateStr, 1152, 49);
    ctx.textAlign = 'left';

    // 이미지 비동기 로드 헬퍼
    const loadImgSafe = (src) => new Promise((resolve) => {
      if (!src) return resolve(null);
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = src;
    });

    const [beforeIm, afterIm] = await Promise.all([
      loadImgSafe(beforeImgSrc),
      loadImgSafe(afterImgSrc)
    ]);

    // 3. 좌측 사진 영역 (단일 또는 2분할 Before & After)
    this.drawRoundedRect(ctx, 44, 114, 560, 658, 24, '#FFFFFF', null);

    if (mode === 'before-after' && beforeIm && afterIm) {
      // 상단: Before 사진, 하단: After 잔반 사진 2분할
      ctx.save();
      this.drawRoundedRect(ctx, 64, 134, 520, 285, 16, '#1E293B', null);
      ctx.clip();
      ctx.drawImage(beforeIm, 64, 134, 520, 285);
      ctx.restore();

      this.drawRoundedRect(ctx, 80, 150, 196, 36, 18, 'rgba(25,31,40,0.88)', null);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 15px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(`식전 초기 · ${totals.initial.kcal} kcal`, 96, 173);

      ctx.save();
      this.drawRoundedRect(ctx, 64, 439, 520, 285, 16, '#1E293B', null);
      ctx.clip();
      ctx.drawImage(afterIm, 64, 439, 520, 285);
      ctx.restore();

      this.drawRoundedRect(ctx, 80, 455, 236, 36, 18, 'rgba(46,107,240,0.94)', null);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 15px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(`식후 순섭취 · ${totals.net.kcal} kcal`, 96, 478);

      if (totals.savedKcal > 0) {
        this.drawRoundedRect(ctx, 396, 455, 172, 36, 18, 'rgba(16,185,129,0.95)', null);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(`-${totals.savedKcal} kcal 절감`, 418, 478);
      }
    } else if (beforeIm) {
      ctx.save();
      this.drawRoundedRect(ctx, 64, 134, 520, 618, 18, '#1E293B', null);
      ctx.clip();
      ctx.drawImage(beforeIm, 64, 134, 520, 618);
      ctx.restore();

      this.drawRoundedRect(ctx, 84, 154, 240, 40, 20, 'rgba(25,31,40,0.88)', null);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 16px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(`${mealTitle || '한상 식단'} · ${totals.initial.kcal} kcal`, 104, 180);
    }

    // 4. 우측 영양 & 운동 리포트 패널
    const rx = 644;
    ctx.fillStyle = '#4B5970';
    ctx.font = '700 17px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText(mealTitle || '삼겹살구이 · 김치찌개 한상', rx, 150);

    const displayKcal = mode === 'before-after' ? totals.net.kcal : totals.initial.kcal;
    const displayMacros = mode === 'before-after' ? totals.net : totals.initial;
    const displayEx = mode === 'before-after' ? totals.exerciseNet : totals.exerciseInitial;

    ctx.fillStyle = '#191F28';
    ctx.font = '800 44px "Pretendard", "Malgun Gothic", sans-serif';
    const prefixText = mode === 'before-after' ? '순 섭취 약 ' : '한 끼 약 ';
    ctx.fillText(prefixText, rx, 210);
    const pw = ctx.measureText(prefixText).width;
    ctx.fillStyle = '#2E6BF0';
    ctx.fillText(`${displayKcal}`, rx + pw, 210);
    const kw = ctx.measureText(`${displayKcal}`).width;
    ctx.fillStyle = '#191F28';
    ctx.fillText(' kcal', rx + pw + kw, 210);

    if (mode === 'before-after' && totals.savedKcal > 0) {
      this.drawRoundedRect(ctx, rx, 232, 510, 46, 12, '#FFFFFF', null);
      ctx.fillStyle = '#2E6BF0';
      ctx.font = '700 16px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(
        `전체 ${totals.initial.kcal} kcal 중 ${totals.net.kcal} kcal만 섭취 (${totals.savedKcal} kcal 절감)`,
        rx + 18,
        261
      );
    }

    // 매크로 바 (탄수화물/순탄수/당류, 단백질, 지방)
    const bars = [
      {
        label: `탄수화물 (순탄수 ${displayMacros.netCarbs}g · 당류 ${displayMacros.sugars}g)`,
        val: `${displayMacros.carbs} g`,
        ratio: Math.min(1, displayMacros.carbs / 130),
        color: '#2E6BF0'
      },
      {
        label: '단백질 (Protein)',
        val: `${displayMacros.protein} g`,
        ratio: Math.min(1, displayMacros.protein / 75),
        color: '#172A3A'
      },
      {
        label: '지방 (Fat)',
        val: `${displayMacros.fat} g`,
        ratio: Math.min(1, displayMacros.fat / 55),
        color: '#8A6D3B'
      }
    ];

    let by = 325;
    bars.forEach((b) => {
      ctx.fillStyle = '#191F28';
      ctx.font = '600 17px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(b.label, rx, by);
      ctx.textAlign = 'right';
      ctx.font = '800 20px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(b.val, rx + 510, by);
      ctx.textAlign = 'left';

      this.drawRoundedRect(ctx, rx, by + 14, 510, 14, 7, '#BBC7DC', null);
      this.drawRoundedRect(ctx, rx, by + 14, Math.max(24, 510 * b.ratio), 14, 7, b.color, null);
      by += 78;
    });

    // 소모 운동 환산 카드
    this.drawRoundedRect(ctx, rx, 565, 510, 136, 20, '#FFFFFF', null);
    ctx.fillStyle = '#191F28';
    ctx.font = '800 18px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText('섭취 열량 소모 운동 환산 (Actionable Insight)', rx + 24, 602);

    const exItems = [
      { title: '러닝 (8.5km/h)', time: `${displayEx.runningMin}분` },
      { title: '계단 오르기', time: `${displayEx.stairsMin}분` },
      { title: '실내 사이클', time: `${displayEx.cyclingMin}분` }
    ];
    exItems.forEach((ex, idx) => {
      const exX = rx + 24 + idx * 162;
      this.drawRoundedRect(ctx, exX, 620, 148, 62, 12, '#F1F5FB', null);
      ctx.fillStyle = '#58667E';
      ctx.font = '600 13px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(ex.title, exX + 14, 643);
      ctx.fillStyle = '#2E6BF0';
      ctx.font = '800 20px "Pretendard", "Malgun Gothic", sans-serif';
      ctx.fillText(ex.time, exX + 14, 670);
    });

    ctx.fillStyle = '#58667E';
    ctx.font = '500 13px "Pretendard", "Malgun Gothic", sans-serif';
    ctx.fillText('식약처 공공 영양 DB 기반 추정치이며 의학적 진단을 대신하지 않습니다.', rx, 748);

    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `nutrivision-${mode}-card-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return dataUrl;
  }
};

async function fileToDataUrl(file, maxSide = 1600) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * s);
  canvas.height = Math.round(bmp.height * s);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return canvas.toDataURL('image/jpeg', 0.88);
}
window.STANDARD_PORTION_CHIPS = [
  { label: '한 줌 (50g)', grams: 50 },
  { label: '두 줌 (100g)', grams: 100 },
  { label: '작은 그릇 (150g)', grams: 150 },
  { label: '한 그릇 (200g)', grams: 200 }
];

/**
 * 주요 운동 10종 카탈로그 (성인 표준 체중 65kg · Compendium of Physical Activities METs 및 횟수당 소모열량 기준)
 * - 기본값: 'running' (러닝)
 * - 차후 '가장 최근에 진행한 운동' 기록 기능 연동 시 recent_exercise_id만 갱신하면 자동 반영
 */
window.EXERCISE_CATALOG = [
  {
    id: 'running',
    name: '러닝',
    unit: '분',
    kcalPerUnit: 11.1,
    basisNote: '1분당 약 11.1 kcal (MET 9.8)',
    iconSvg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor"><circle cx="14.5" cy="4.2" r="2.1"/><path d="M12.3 8.1l-2.8 1.5-1.4 3.2c-.3.6 0 1.3.6 1.5.6.2 1.3 0 1.5-.6l1-2.3 1.4-.7-.9 4.1-3.1 2.5c-.5.4-.6 1.2-.2 1.7.4.5 1.2.6 1.7.2l3.6-2.9c.2-.2.4-.5.4-.8l.7-3.1 1.7 1.6-.6 3.5c-.1.7.3 1.3 1 1.4.7.1 1.3-.3 1.4-1l.8-4.4c.1-.5-.1-1-.5-1.3l-2.4-2.2.6-2.3 1.7 1.2c.4.3 1 .3 1.4-.1l1.5-1.4c.5-.4.5-1.2 0-1.6-.4-.5-1.2-.5-1.6 0l-.8.8-2.6-1.8c-.7-.5-1.6-.5-2.3-.1z"/></svg>'
  },
  {
    id: 'squat',
    name: '스쿼트',
    unit: '개',
    kcalPerUnit: 0.25,
    basisNote: '1개당 약 0.25 kcal (65kg 기준)',
    iconSvg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="4.5" r="2"/><path d="M9 9.5h6"/><path d="M12 7v5.5"/><path d="M12 12.5l-4 2.5v4.5"/><path d="M12 12.5l4 2.5v4.5"/><path d="M6.5 10l2.5-.5"/><path d="M17.5 10l-2.5-.5"/></svg>'
  },
  {
    id: 'plank',
    name: '플랭크',
    unit: '분',
    kcalPerUnit: 4.4,
    basisNote: '1분당 약 4.4 kcal (MET 3.9)',
    iconSvg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="19" cy="11" r="1.8"/><path d="M4 16l3-3.5 9.5-1 1.5 1.5"/><path d="M15.5 12v4.5h2.5"/><path d="M3 16.5h18"/></svg>'
  },
  {
    id: 'pushup',
    name: '푸쉬업',
    unit: '개',
    kcalPerUnit: 0.30,
    basisNote: '1개당 약 0.30 kcal (65kg 기준)',
    iconSvg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="18.5" cy="9.5" r="1.8"/><path d="M4 16.5l12-5"/><path d="M15.5 11.8v5.2"/><path d="M3 17.5h18"/></svg>'
  },
  {
    id: 'burpee',
    name: '버피테스트',
    unit: '개',
    kcalPerUnit: 0.65,
    basisNote: '1개당 약 0.65 kcal (전신 복합)',
    iconSvg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="4.5" r="1.8"/><path d="M7.5 6.5L12 9l4.5-2.5"/><path d="M12 9v5.5"/><path d="M12 14.5l-3.5 4.5"/><path d="M12 14.5l3.5 4.5"/><path d="M12 2v0.5"/></svg>'
  },
  {
    id: 'lunge',
    name: '런지',
    unit: '개',
    kcalPerUnit: 0.25,
    basisNote: '1개당 약 0.25 kcal (교대 1회)',
    iconSvg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="4.5" r="2"/><path d="M12 7v5.5"/><path d="M12 12.5l4.5 2v5"/><path d="M12 12.5l-4 3.5-2 3.5"/><path d="M9.5 9.5l5 0"/></svg>'
  },
  {
    id: 'situp',
    name: '윗몸일으키기',
    unit: '개',
    kcalPerUnit: 0.18,
    basisNote: '1개당 약 0.18 kcal (코어)',
    iconSvg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="9.5" r="1.8"/><path d="M8.5 11.5l3.5 4.5 4-4 3 4"/><path d="M4 17.5h16"/></svg>'
  },
  {
    id: 'jump_rope',
    name: '줄넘기',
    unit: '개',
    kcalPerUnit: 0.12,
    basisNote: '1개당 약 0.12 kcal (분당 100회)',
    iconSvg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5.5" r="1.8"/><path d="M12 7.5v5.5"/><path d="M12 13l-2.5 4"/><path d="M12 13l2.5 4"/><path d="M6.5 10.5c-2 4.5 1.5 9.5 5.5 9.5s7.5-5 5.5-9.5"/><path d="M7.5 10l4.5-1 4.5 1"/></svg>'
  },
  {
    id: 'stairs',
    name: '계단 오르기',
    unit: '분',
    kcalPerUnit: 10.2,
    basisNote: '1분당 약 10.2 kcal (MET 9.0)',
    iconSvg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19h5v-4h5v-4h5V7"/><circle cx="10" cy="6" r="1.8"/><path d="M8.5 10l2.5 1.5 1.5 2"/></svg>'
  },
  {
    id: 'cycling',
    name: '실내 사이클',
    unit: '분',
    kcalPerUnit: 9.1,
    basisNote: '1분당 약 9.1 kcal (MET 8.0)',
    iconSvg: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.5" cy="16.5" r="3.2"/><circle cx="17.5" cy="16.5" r="3.2"/><path d="M6.5 16.5l4-7h4l3 7"/><path d="M10.5 9.5l2 7"/><path d="M13.5 6.5h3"/></svg>'
  }
];

class MealService {
  getFoodDisplayName(foodOrName) {
    if (!foodOrName) return '';
    if (window.foodTranslator && typeof window.foodTranslator.getDisplayName === 'function') {
      return window.foodTranslator.getDisplayName(foodOrName);
    }
    return typeof foodOrName === 'string' ? foodOrName : (foodOrName.name || '');
  }

  /**
   * 핀에 매핑된 식품 객체 해석 (LogMeal / 식약처 Open API / 사용자 직접등록 커스텀 식품 우선, 없으면 로컬 식약처 DB 조회)
   */
  resolveFoodForPin(pin) {
    if (pin && pin.customFood && (pin.customFood.nutrientsAtBasis || pin.customFood.per100g)) {
      return pin.customFood;
    }
    return window.MFDS_FOOD_DB.find(f => f.id === pin.foodId) || window.MFDS_FOOD_DB[0];
  }

  /**
   * 식약처 Open API 검색 결과 1건을 NutriVision 통합 식품 스키마로 변환
   * - 기준량(100g / 100mL / 1회 제공량)과 단위 유효성, 누락 필드를 그대로 보존
   * - 단위가 불명확하거나 누락된 데이터는 임의로 채우지 않음
   */
  buildCustomFoodFromMfdsApi(mfdsItem) {
    const basis = mfdsItem.basis || { raw: '', basisType: 'unknown', basisAmount: null, basisUnit: null, unitSupported: false };
    const nuts = mfdsItem.nutrientsAtBasis || {};
    const basisAmount = (basis.unitSupported && typeof basis.basisAmount === 'number' && basis.basisAmount > 0)
      ? basis.basisAmount
      : null;

    const stdServingG = (typeof mfdsItem.referenceServingG === 'number' && mfdsItem.referenceServingG > 0)
      ? Math.round(mfdsItem.referenceServingG)
      : (basisAmount ? Math.round(basisAmount) : 100);

    const nameStr = String(mfdsItem.name || '식약처 식품');
    const isSoup = /(국|찌개|탕|전골|스프|수프|라면|우동|짬뽕)/.test(nameStr);

    const scaleTo100 = (val) => {
      if (val === null || val === undefined || !basisAmount) return null;
      return Number(((Number(val) * 100) / basisAmount).toFixed(2));
    };

    return {
      id: mfdsItem.id || `mfds-api-${mfdsItem.foodCode || Date.now()}`,
      foodCode: mfdsItem.foodCode || '',
      name: nameStr,
      originalName: nameStr,
      fullName: mfdsItem.makerName ? `${nameStr} (${mfdsItem.makerName})` : nameStr,
      category: mfdsItem.category || mfdsItem.dbGroup || '식약처 DB',
      dbGroup: mfdsItem.dbGroup || '',
      makerName: mfdsItem.makerName || null,
      source: 'MFDS_API',
      basis,
      referenceServingG: mfdsItem.referenceServingG || null,
      referenceServingRaw: mfdsItem.referenceServingRaw || null,
      nutritionCalculable: Boolean(mfdsItem.nutritionCalculable),
      missingFields: Array.isArray(mfdsItem.missingFields) ? mfdsItem.missingFields : [],
      nutrientsAtBasis: {
        kcal: nuts.kcal !== undefined ? nuts.kcal : null,
        carbs: nuts.carbs !== undefined ? nuts.carbs : null,
        protein: nuts.protein !== undefined ? nuts.protein : null,
        fat: nuts.fat !== undefined ? nuts.fat : null,
        sugars: nuts.sugars !== undefined ? nuts.sugars : null,
        dietaryFiber: nuts.dietaryFiber !== undefined ? nuts.dietaryFiber : null,
        netCarbs: nuts.netCarbs !== undefined ? nuts.netCarbs : null,
        sodium: nuts.sodium !== undefined ? nuts.sodium : null
      },
      standardServingG: stdServingG,
      minG: 10,
      maxG: Math.max(600, Math.round(stdServingG * 3)),
      stepG: 10,
      unitLabel: 'g',
      portionChips: window.STANDARD_PORTION_CHIPS.map(c => ({ ...c })),
      per100g: {
        kcal: scaleTo100(nuts.kcal),
        carbs: scaleTo100(nuts.carbs),
        dietaryFiber: scaleTo100(nuts.dietaryFiber),
        netCarbs: scaleTo100(nuts.netCarbs),
        sugars: scaleTo100(nuts.sugars),
        protein: scaleTo100(nuts.protein),
        fat: scaleTo100(nuts.fat),
        sodium: scaleTo100(nuts.sodium)
      },
      isSoup,
      defaultLeftoverNote: isSoup ? '국물 70% 남김' : '잔반 20% 남김'
    };
  }
  calculateDishNutrition(pin) {
    const food = this.resolveFoodForPin(pin);
    const grams = Math.max(5, Number(pin.grams) || food.standardServingG || 100);

    // 순수 중량 기반 계산 (기름짐/소스 듬뿍 임의 보정 제외)
    const modifierKey = 'standard';
    const mod = { label: '표준', kcalMult: 1.0, carbsMult: 1.0, proteinMult: 1.0, fatMult: 1.0, sugarsMult: 1.0 };

    const leftoverRatio = Math.max(0, Math.min(1, Number(pin.leftoverRatio) || 0));
    const intakeMultiplier = 1.0 - leftoverRatio;
    const netGrams = Math.round(grams * intakeMultiplier);

    // 기준량 및 단위 유효성 판별
    const hasCustomBasis = Boolean(food.nutrientsAtBasis && food.basis);
    const isCalculable = hasCustomBasis ? Boolean(food.nutritionCalculable && food.basis.unitSupported && food.basis.basisAmount > 0) : true;
    const missingFields = Array.isArray(food.missingFields) ? food.missingFields : [];
    const basisLabel = hasCustomBasis
      ? (food.basis.basisType === 'per_100g'
          ? '100g 기준'
          : food.basis.basisType === 'per_100ml'
            ? '100mL 기준'
            : food.basis.unitSupported
              ? `1회 기준 (${food.basis.raw})`
              : `기준량 불명확 (${food.basis.raw || '미기재'})`)
      : '100g 기준';

    if (!isCalculable) {
      const zeroBlock = { kcal: 0, carbs: 0, dietaryFiber: 0, netCarbs: 0, sugars: 0, protein: 0, fat: 0, sodium: 0 };
      return {
        pinId: pin.id,
        food,
        grams,
        netGrams,
        calculable: false,
        basisLabel,
        missingFields,
        leftoverRatio,
        intakePercent: Math.round(intakeMultiplier * 100),
        leftoverPercent: Math.round(leftoverRatio * 100),
        cookingMode: modifierKey,
        modifierLabel: mod.label,
        initial: { ...zeroBlock },
        net: { ...zeroBlock },
        savedKcal: 0
      };
    }

    let scale = grams / 100.0;
    let baseVals = food.per100g || {};
    if (hasCustomBasis) {
      scale = grams / Number(food.basis.basisAmount);
      baseVals = food.nutrientsAtBasis;
    }

    const safeVal = (v) => (v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : 0);
    const hasCarbs = baseVals.carbs !== null && baseVals.carbs !== undefined && Number.isFinite(Number(baseVals.carbs));
    const hasFiber = baseVals.dietaryFiber !== null && baseVals.dietaryFiber !== undefined && Number.isFinite(Number(baseVals.dietaryFiber));

    const initialKcal = safeVal(baseVals.kcal) * scale * mod.kcalMult;
    const initialCarbs = safeVal(baseVals.carbs) * scale * mod.carbsMult;
    const initialFiber = safeVal(baseVals.dietaryFiber) * scale;
    const initialSugars = safeVal(baseVals.sugars) * scale * mod.sugarsMult;
    const initialNetCarbs = hasCarbs ? Math.max(0, initialCarbs - (hasFiber ? initialFiber : 0)) : 0;
    const initialProtein = safeVal(baseVals.protein) * scale * mod.proteinMult;
    const initialFat = safeVal(baseVals.fat) * scale * mod.fatMult;
    const initialSodium = safeVal(baseVals.sodium) * scale;

    const netKcal = initialKcal * intakeMultiplier;
    const netCarbsVal = initialCarbs * intakeMultiplier;
    const netFiberVal = initialFiber * intakeMultiplier;
    const netPureCarbsVal = initialNetCarbs * intakeMultiplier;
    const netSugarsVal = initialSugars * intakeMultiplier;
    const netProteinVal = initialProtein * intakeMultiplier;
    const netFatVal = initialFat * intakeMultiplier;
    const netSodiumVal = initialSodium * intakeMultiplier;

    return {
      pinId: pin.id,
      food,
      grams,
      netGrams,
      calculable: true,
      basisLabel,
      missingFields,
      leftoverRatio,
      intakePercent: Math.round(intakeMultiplier * 100),
      leftoverPercent: Math.round(leftoverRatio * 100),
      cookingMode: modifierKey,
      modifierLabel: mod.label,
      initial: {
        kcal: initialKcal,
        carbs: initialCarbs,
        dietaryFiber: initialFiber,
        netCarbs: initialNetCarbs,
        sugars: initialSugars,
        protein: initialProtein,
        fat: initialFat,
        sodium: initialSodium
      },
      net: {
        kcal: netKcal,
        carbs: netCarbsVal,
        dietaryFiber: netFiberVal,
        netCarbs: netPureCarbsVal,
        sugars: netSugarsVal,
        protein: netProteinVal,
        fat: netFatVal,
        sodium: netSodiumVal
      },
      savedKcal: Math.max(0, initialKcal - netKcal)
    };
  }

  /**
   * 한 상 전체 합산 및 운동 환산치 산출
   */
  calculateMealTotals(pins) {
    const dishResults = (pins || []).map(p => this.calculateDishNutrition(p));
    const calculableDishes = dishResults.filter(d => d.calculable !== false);
    const unestimatedDishes = dishResults.filter(d => d.calculable === false);

    const sum = (list, group, key) => list.reduce((acc, item) => acc + item[group][key], 0);

    const initialTotal = {
      kcal: Math.round(sum(calculableDishes, 'initial', 'kcal')),
      carbs: Math.round(sum(calculableDishes, 'initial', 'carbs')),
      dietaryFiber: Math.round(sum(calculableDishes, 'initial', 'dietaryFiber')),
      netCarbs: Math.round(sum(calculableDishes, 'initial', 'netCarbs')),
      sugars: Math.round(sum(calculableDishes, 'initial', 'sugars')),
      protein: Math.round(sum(calculableDishes, 'initial', 'protein')),
      fat: Math.round(sum(calculableDishes, 'initial', 'fat')),
      sodium: Math.round(sum(calculableDishes, 'initial', 'sodium'))
    };

    const netTotal = {
      kcal: Math.round(sum(calculableDishes, 'net', 'kcal')),
      carbs: Math.round(sum(calculableDishes, 'net', 'carbs')),
      dietaryFiber: Math.round(sum(calculableDishes, 'net', 'dietaryFiber')),
      netCarbs: Math.round(sum(calculableDishes, 'net', 'netCarbs')),
      sugars: Math.round(sum(calculableDishes, 'net', 'sugars')),
      protein: Math.round(sum(calculableDishes, 'net', 'protein')),
      fat: Math.round(sum(calculableDishes, 'net', 'fat')),
      sodium: Math.round(sum(calculableDishes, 'net', 'sodium'))
    };

    const savedKcal = Math.max(0, initialTotal.kcal - netTotal.kcal);
    const highSugarWarning = initialTotal.sugars >= 22 || calculableDishes.some(d => d.initial.sugars >= 15);

    return {
      dishes: dishResults,
      initial: initialTotal,
      net: netTotal,
      savedKcal,
      highSugarWarning,
      hasUnestimatedItems: unestimatedDishes.length > 0,
      unestimatedDishNames: unestimatedDishes.map(d => this.getFoodDisplayName(d.food)),
      exerciseInitial: this.calculateExerciseEquivalent(initialTotal.kcal),
      exerciseNet: this.calculateExerciseEquivalent(netTotal.kcal)
    };
  }

  /**
   * 소모 운동 환산 알고리즘 (Actionable Insight)
   * 성인 표준 체중(65kg) Compendium METs 및 횟수당 소모열량 기반
   */
  calculateExerciseEquivalent(kcal) {
    const safeKcal = Math.max(0, Number(kcal) || 0);
    return {
      runningMin: Math.max(1, Math.round(safeKcal / 11.1)),  // 러닝 (MET 9.8, ~11.1 kcal/min)
      stairsMin: Math.max(1, Math.round(safeKcal / 10.2)),   // 계단 오르기 (MET 9.0, ~10.2 kcal/min)
      cyclingMin: Math.max(1, Math.round(safeKcal / 9.1)),   // 실내 사이클 (MET 8.0, ~9.1 kcal/min)
      squatReps: Math.max(1, Math.round(safeKcal / 0.25))    // 맨몸 스쿼트 (~0.25 kcal/개)
    };
  }
  getExerciseById(exerciseId) {
    const catalog = window.EXERCISE_CATALOG || [];
    return catalog.find(e => e.id === exerciseId) || catalog[0];
  }

  /**
   * 특정 칼로리를 지정 운동(10종 카탈로그)의 횟수('개') 또는 시간('분')으로 환산
   */
  calculateExerciseConversion(kcal, exerciseId = null) {
    const ex = this.getExerciseById(exerciseId || this.getRecentExerciseId());
    const safeKcal = Math.max(0, Number(kcal) || 0);
    const amount = safeKcal <= 0 ? 0 : Math.max(1, Math.round(safeKcal / ex.kcalPerUnit));
    return {
      exercise: ex,
      amount,
      displayText: `${ex.name} ${amount.toLocaleString()}${ex.unit}`
    };
  }
  getUserProfile() { return getProfile(); }
  calculateProfileNutritionTargets(profile) {
    const t = computeNutritionTargets(profile);
    // 프로필 화면과 같은 방식: 반올림 차이(±1kcal)는 가장 많이 먹는 식사에 몰아 세 끼 합이 하루 목표와 같게 한다
    const split = {...t.mealSplit};
    const big = split[profile?.largestMeal] != null ? profile.largestMeal : 'dinner';
    split[big] += t.targetKcal - (split.breakfast + split.lunch + split.dinner);
    const {breakfast, lunch, dinner} = split;
    return {...t, mealSplit: split, mealKcal: {morning: breakfast, lunch, dinner},
      mealRatios: {morning: breakfast / t.targetKcal, lunch: lunch / t.targetKcal, dinner: dinner / t.targetKcal}};
  }
  getRecentExerciseId() {
    const key = sessionStorage.getItem('soma.food.exercise') || localStorage.getItem('baro-last-exercise');
    return window.EXERCISE_CATALOG.find(e => e.id === key)?.id || 'squat';
  }
  setRecentExerciseId(id) {
    sessionStorage.setItem('soma.food.exercise', id);
    return id;
  }
  getRecentHistory() {
    return getMealRecords().slice(0, 5).map(item => ({
      ...item, title: safeText(item.title), dateLabel: formatRelativeDateLabel(item.timestamp, item.mealPeriod),
      netKcal: item.netKcal ?? item.consumedKcal
    }));
  }
  getRateLimitStatus() {
    const s = this.quota || getServerStatus();
    const remaining = s.remainingQuota ?? 10;
    return {remaining, limit:s.maxQuota ?? 10, isExceeded:remaining <= 0};
  }
  async searchMfdsApiFoods(query, pageNo=1, numOfRows=10) {
    let matches = window.MFDS_FOOD_DB.filter(f => f.name.includes(query));
    if(getBackendMode()==='local-node') {
      try {
        const r = await fetch('/api/foods/search?q='+encodeURIComponent(query), {signal:AbortSignal.timeout(10000)});
        if (r.ok) matches = matches.concat((await r.json()).items || []);
      } catch { /* 로컬 식품 목록으로 계속 검색 */ }
    }
    const foods = [...new Map(matches.map(f=>[f.name,f])).values()].map(searchFood);
    const start = (pageNo - 1) * numOfRows;
    return {query, foods:foods.slice(start,start+numOfRows), pagination:{pageNo,numOfRows,
      totalCount:foods.length,totalPages:Math.ceil(foods.length/numOfRows),hasPrev:pageNo>1,hasNext:start+numOfRows<foods.length}};
  }
}
const safeText = s => String(s ?? '').replace(/[<>"&]/g, '').slice(0,120);
const cap = (v,min,max) => Math.min(max, Math.max(min, Number(v) || 0));
function searchFood(item) {
  const nutrientsAtBasis = {};
  for (const key of ['kcal','carbs','protein','fat','sugars','dietaryFiber','sodium','netCarbs']) {
    const value=item.per100g?.[key];
    nutrientsAtBasis[key]=value==null ? null : cap(value,0,100000);
  }
  return {id:safeText(item.id || 'food-'+Date.now()),name:safeText(item.name),category:'식품영양성분 DB',
    basis:{raw:'100g',basisAmount:100,basisUnit:'g',basisType:'per_100g',unitSupported:true},
    referenceServingG:item.standardServingG || 100, nutrientsAtBasis, nutritionCalculable:true, missingFields:[]};
}
function normalizePins(items) {
  return items.slice(0,60).map((it,i)=>{
    const known = window.MFDS_FOOD_DB.find(f=>f.id===it.foodId);
    const custom = it.customFood || it;
    const grams = cap(it.servingGrams ?? it.grams,5,2000);
    const pin = {id:'dish-'+i,foodId:known?.id || 'custom-'+i,grams,
      cookingMode:'standard',leftoverRatio:cap(it.leftoverRatio ?? it.leftoverGrams/grams,0,1),
      nodeX:cap(it.nodeX ?? (it.u!=null?it.u*100:30+40*(i%2)),3,97),
      nodeY:cap(it.nodeY ?? (it.v!=null?it.v*100:25+23*(Math.floor(i/2)%3)),3,97),
      labelX:cap(it.labelX ?? (i%2?74:26),16,84),
      labelY:cap(it.labelY ?? (13+29*(Math.floor(i/2)%3)),6,94)};
    if(it.customFood?.nutrientsAtBasis) {
      // 저장된 핀의 식약처·직접 입력 식품은 기준량·영양값을 그대로 되살린다 (per100g로 다시 만들면 열량이 0이 된다)
      pin.customFood={...it.customFood, id:safeText(it.customFood.id || pin.foodId), name:safeText(it.customFood.name || '음식 '+(i+1))};
      pin.foodId=pin.customFood.id;
      if(it.isUserAdded) pin.isUserAdded=true;
      if(it.isUserModified) pin.isUserModified=true;
    } else if(!known || it.customFood) {
      const data=searchFood({...custom, id:pin.foodId, name:custom.name || '음식 '+(i+1)});
      pin.customFood=window.nutriVisionService.buildCustomFoodFromMfdsApi(data);
    }
    return pin;
  });
  
}

/**
 * NutriVision v1.4 — Main Application Controller
 * - No Emojis: Uses only clean, meaningful Korean typography
 * - Unobstructed & Freely Movable 2D Pin Labels and Context Popovers
 */

class NutriVisionApp {
  constructor() {
    this.activeMainTab = 'meal'; // 'capture' | 'meal' | 'history' | 'mypage'
    this.activeCaptureSubTab = 'guide'; // 'guide' | 'upload' | 'samples'
    this.activeRightSubTab = 'record'; // 'record' | 'today' | 'search'

    const defaultPreset = window.MEAL_PRESETS[0];
    const initialPins = JSON.parse(JSON.stringify(defaultPreset.pins));
    this.currentMeal = {
      result_id: 'nv-init-001',
      presetId: defaultPreset.id,
      provider: 'MFDS Sample Preset',
      logmealImageId: null,
      title: defaultPreset.title,
      subtitle: defaultPreset.subtitle,
      beforeImage: defaultPreset.beforeImage,
      afterImage: defaultPreset.afterImage,
      uploadedBeforeUrl: null,
      uploadedAfterUrl: null,
      hasLeftoverPhoto: false,
      pins: initialPins,
      originalAnalysis: {
        provider: 'MFDS Sample Preset',
        logmealImageId: null,
        analyzedAt: new Date().toISOString(),
        title: defaultPreset.title,
        pins: JSON.parse(JSON.stringify(initialPins))
      },
      selectedPinId: defaultPreset.selectedPinId || defaultPreset.pins[0].id,
      showDetailedPinKcal: false,
      compressionStats: {
        originalKB: 3120,
        compressedKB: 214,
        savedPercent: 93
      }
    };

    this.pipelineState = {
      running: false,
      stage: 4,
      progress: 100,
      statusText: '4단계 완료 · 식약처 공공 DB 영양 매핑 및 운동 환산 준비됨'
    };

    const todayDate = new Date();
    this.experienceMode = 'beginner';
    this.swappingPinId = null;
    this.mealDetailExpanded = false;
    this.manualLeftoverOpen = false;
    this.selectedExerciseId = window.nutriVisionService.getRecentExerciseId();
    this.summaryExercisePickerOpen = false;
    this.profileDraft = window.nutriVisionService.getUserProfile();
    const initHour = todayDate.getHours();
    this.baMealSlot = initHour < 11 ? 'morning' : initHour < 16 ? 'lunch' : 'dinner';
    this.modalSearchState = {
      query: '',
      pageNo: 1,
      numOfRows: 10,
      loading: false,
      error: null,
      data: null,
      pendingAddFood: null,
      debounceTimer: null,
      requestSeq: 0
    };
    this.inlineSearchState = {
      query: '',
      pageNo: 1,
      loading: false,
      error: null,
      data: null,
      debounceTimer: null,
      requestSeq: 0
    };

    
  }

  init() {
    this.bindGlobalEvents();
    const params = new URLSearchParams(location.search);
    const record = getMealRecords().find(m=>m.id===params.get('record'));
    if (record) this.loadHistoryRecord(record.id);
    else if(params.has('share')) {
      try {
        const data=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(params.get('share')),c=>c.charCodeAt(0))));
        if (!Array.isArray(data.pins) || !data.pins.length) throw Error();
        this.restoreMeal(data);
      } catch { this.showToast('공유 데이터를 읽을 수 없어요. 기본 식단을 표시합니다.'); }
    }
    const t=computeNutritionTargets();
    document.getElementById('header-goal-badge').textContent=t.goalLabel+' · '+t.targetKcal.toLocaleString()+' kcal · 단백질 '+t.proteinG+'g';
    document.querySelectorAll('.food-nav a:not([data-tab="history"])').forEach(el=>el.onclick=e=>{
      if(e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      this.switchMainTab(el.dataset.tab);
    });
    this.switchMainTab(params.get('tab')==='capture'?'capture':'meal');
  }

  switchMainTab(tab) {
    if(tab==='history'||tab==='mypage') { location.href=tab==='history'?'history.html':'profile.html'; return; }
    this.activeMainTab=tab==='capture'?'capture':'meal';
    const url=new URL(location.href);
    if(this.activeMainTab==='capture')url.searchParams.set('tab','capture');
    else url.searchParams.delete('tab');
    history.replaceState(null,'',url);
    document.querySelectorAll('.nav-tab').forEach(el=>{
      if(el.dataset.tab===this.activeMainTab)el.setAttribute('aria-current','page');
      else el.removeAttribute('aria-current');
    });
    document.querySelectorAll('.view-section').forEach(el=>el.classList.toggle('active',el.id==='view-'+this.activeMainTab));
    this.renderAll();
  }

  renderAll() {
    this.renderRateLimitBadge();
    if(this.activeMainTab==='capture')this.renderCaptureView();
    else this.renderMealSplitView();
  }

  loadHistoryRecord(id) {
    const rec=getMealRecords().find(m=>m.id===id);
    if(!rec || !(rec.pins?.length || rec.items?.length)) return this.showToast('음식별 상세 정보가 없는 기록이에요.');
    this.restoreMeal(rec);
    this.editing=rec;
    this.switchMainTab('meal');
  }

  restoreMeal(data) {
    const pins=normalizePins(data.pins?.length ? data.pins : data.items);
    const preset=window.MEAL_PRESETS.find(p=>p.id===data.presetId);
    this.baMealSlot=({breakfast:'morning',lunch:'lunch',dinner:'dinner'})[data.mealSlot] ||
      ({아침:'morning',점심:'lunch',저녁:'dinner'})[data.mealPeriod] || this.baMealSlot;
    this.currentMeal={...this.currentMeal, presetId:preset?.id || null,title:safeText(data.title || '식사'),
      beforeImage:preset?.beforeImage || (allowedPhotos.has(data.imageSrc)?data.imageSrc:null),
      uploadedBeforeUrl:null,uploadedAfterUrl:null,hasLeftoverPhoto:false,pins,selectedPinId:pins[0]?.id,
      originalAnalysis:{pins:structuredClone(pins),title:safeText(data.title),provider:'기록'}};
    this.manualLeftoverOpen=pins.some(p=>p.leftoverRatio>0);
    this.mealDetailExpanded=false;
    this.activeRightSubTab='record';
  }

  async saveCurrentMealToHistory() {
    if(this.saving) return;
    const meal=this.currentMeal, totals=window.nutriVisionService.calculateMealTotals(meal.pins);
    if (!meal.pins.length) return this.showToast('음식을 먼저 추가해 주세요.');
    this.saving=true;
    const timestamp=this.editing?.timestamp || new Date().toISOString();
    const dateKey=this.editing?.dateKey || toLocalDateKey(timestamp);
    const items=totals.dishes.map((d,i)=>({
      foodItemId:d.pinId,name:d.food.name,servingGrams:d.grams,consumedGrams:d.netGrams,
      leftoverGrams:d.grams-d.netGrams,
      per100g:d.food.per100g || (d.food.basis?.basisType==='per_100g' ? d.food.nutrientsAtBasis : undefined),
      u:meal.pins[i].nodeX/100,v:meal.pins[i].nodeY/100,
      initialKcal:Math.round(d.initial.kcal),consumedKcal:Math.round(d.net.kcal)
    }));
    const slot=({morning:'breakfast', lunch:'lunch',dinner:'dinner'})[this.baMealSlot];
    const mealPeriod=({breakfast:'아침',lunch:'점심',dinner:'저녁'})[slot];
    try {
      await saveMealRecord({...this.editing, id:this.editing?.id || 'meal-'+Date.now(),timestamp,dateKey,mealPeriod,mealSlot:slot,
        title:meal.title,dateLabel:formatRelativeDateLabel(timestamp,mealPeriod),presetId:meal.presetId,items,pins:structuredClone(meal.pins),
        imageSrc:meal.presetId?(allowedPhotos.has(meal.beforeImage)?meal.beforeImage:'assets/meals/base.png'):null,
        initialKcal:totals.initial.kcal,consumedKcal:totals.net.kcal,netKcal:totals.net.kcal,savedKcal:totals.savedKcal,
        hasLeftoverAnalysis:totals.savedKcal>0 || meal.hasLeftoverPhoto,macros:totals.initial,netMacros:totals.net,
        dishSummary:totals.dishes.map(d=>d.food.name+' '+(d.leftoverPercent?d.leftoverPercent+'% 남김':'완식')).join(' · ')});
      location.assign('history.html?date='+encodeURIComponent(dateKey));
    } catch {this.showToast('저장하지 못했어요. 다시 시도해 주세요.');}
    finally {this.saving=false;}
  }

  async handleBeforePhotoUpload(file, presetId) {
    if (this.pipelineState.running) return;
    if (!file) {
      const preset=window.MEAL_PRESETS.find(p=>p.id===presetId) || window.MEAL_PRESETS[0];
      this.loadPreset(preset.id);
      return;
    }
    try {
      const image=await fileToDataUrl(file);
      const stage=document.getElementById('capture-right-stage');
      stage.innerHTML='<div class="upload-review"><img alt="선택한 식사 사진"><p role="status">사진 분석 시 1회가 차감됩니다.</p><div><button class="btn-primary-blue" id="btn-analyze">사진 분석하기</button><button class="btn-outline-dark" id="btn-manual">직접 입력하기</button></div></div>';
      stage.querySelector('img').src=image;
      const start=items=>{
        this.editing=null;
        this.restoreMeal({title:items.map(x=>x.name).slice(0,3).join(' · ') || '직접 등록한 식사',items});
        this.currentMeal.uploadedBeforeUrl=image;
        this.currentMeal.provider=items.length?'LogMeal':'직접 입력';
        this.switchMainTab('meal');
        if(!items.length)this.openFoodSearchModal();
      };
      stage.querySelector('#btn-manual').onclick=()=>start([]);
      stage.querySelector('#btn-analyze').onclick=async()=>{
        const update=(step,statusText)=>{
          this.pipelineState={running:step>0,stage:step||1,statusText};
          this.renderCapturePipelineBar();
          stage.querySelectorAll('button').forEach(btn=>btn.disabled=step>0);
          stage.querySelector('p').textContent=statusText;
        };
        try {
          update(2,'음식을 인식하고 있어요.');
          const data=await this.analyze('/api/analyze',{image});
          update(3,'음식별 중량을 확인하고 있어요.');
          const items=data.items.filter(it=>it.per100g);
          if(!items.length)throw Error('음식을 찾지 못했어요. 직접 입력해 주세요.');
          update(4,'영양성분 계산 중');
          this.pipelineState.running=false;
          start(items);
        } catch(e) {update(0,e.message);}
      };
    } catch {this.showToast('사진을 읽을 수 없어요. 다른 이미지 파일을 선택해 주세요.');}
  }

  async analyze(url,body) {
    if(getBackendMode()!=='local-node')throw Error('사진 분석 서버에 연결할 수 없어요. 직접 입력을 이용해 주세요.');
    const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
    const data=await r.json();
    window.nutriVisionService.quota={...getServerStatus(),...data};
    this.renderRateLimitBadge();
    if(!r.ok || !data.ok || !Array.isArray(data.items))throw Error(r.status===429?'사진 분석 횟수를 모두 사용했어요.':'분석하지 못했어요. 직접 입력하거나 다른 사진을 선택해 주세요.');
    return data;
  }

  async triggerLeftoverAnalysis(file) {
    if(!file || this.checkingAfter)return;
    const meal=this.currentMeal;
    this.checkingAfter=true;
    try {
      const image=await fileToDataUrl(file);
      const items=meal.pins.map(p=>({foodItemId:p.id,servingGrams:p.grams,per100g:window.nutriVisionService.resolveFoodForPin(p).per100g}));
      this.showToast('잔반 사진을 분석하고 있어요.');
      const data=await this.analyze('/api/analyze-leftovers',{leftover_image:image,items});
      if(meal!==this.currentMeal)return;
      for(const pin of meal.pins){
        const result=data.items.find(it=>it.foodItemId===pin.id);
        if(result)pin.leftoverRatio=cap(result.leftoverGrams/pin.grams,0,1);
      }
      meal.uploadedAfterUrl=image;
      meal.hasLeftoverPhoto=true;
      this.manualLeftoverOpen=false;
      this.renderMealSplitView();
      this.showLeftoverCelebration(window.nutriVisionService.calculateMealTotals(meal.pins));
    } catch(e) {this.showToast(e.message || '잔반 사진을 확인할 수 없어요.');}
    finally {this.checkingAfter=false;}
  }

  bindGlobalEvents() {
    // 키보드 좌우 화살표(← →)로 선택된 핀의 분량(g) 즉시 조절 및 Escape 닫기
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (document.querySelector('#food-search-modal.open')) return this.closeFoodSearchModal();
        if (document.querySelector('#rate-limit-modal.open')) return this.closeRateLimitModal();
        const celeb = document.getElementById('celebration-overlay');
        if (celeb && celeb.classList.contains('show')) {
          this.hideCelebrationOverlay();
          return;
        }
      }
      if (this.activeMainTab !== 'meal') return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        this.stepSelectedPinGrams(delta);
      } else if (e.key === 'Escape') {
        this.currentMeal.selectedPinId = null;
        this.renderMealSplitView();
      }
    });

    window.addEventListener('resize', () => {
      if (this.activeMainTab === 'meal') {
        this.renderPinLeaderLines();
      }
      
    });
  }

  scrollToMealLeftoverSection() {
    const box = document.getElementById('meal-leftover-box');
    if (box) {
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  loadPreset(presetId, switchToMealTab = true) {
    const preset = window.MEAL_PRESETS.find(p => p.id === presetId);
    if (!preset) return;

    const clonedPins = JSON.parse(JSON.stringify(preset.pins));
    this.editing = null;
    this.currentMeal = {
      result_id: 'nv-' + Date.now(),
      presetId: preset.id,
      provider: 'MFDS Sample Preset',
      logmealImageId: null,
      title: preset.title,
      subtitle: preset.subtitle,
      beforeImage: preset.beforeImage,
      afterImage: preset.afterImage,
      uploadedBeforeUrl: null,
      uploadedAfterUrl: null,
      hasLeftoverPhoto: false,
      pins: clonedPins,
      originalAnalysis: {
        provider: 'MFDS Sample Preset',
        logmealImageId: null,
        analyzedAt: new Date().toISOString(),
        title: preset.title,
        pins: JSON.parse(JSON.stringify(clonedPins))
      },
      selectedPinId: preset.selectedPinId || preset.pins[0]?.id,
      showDetailedPinKcal: this.currentMeal.showDetailedPinKcal,
      compressionStats: {
        originalKB: 2980,
        compressedKB: 198,
        savedPercent: 93
      }
    };

    if (switchToMealTab) {
      this.mealDetailExpanded = false;
      this.manualLeftoverOpen = false;
      this.summaryExercisePickerOpen = false;
      this.switchMainTab('meal');
    } else {
      this.manualLeftoverOpen = false;
      this.renderAll();
    }
    this.showToast(`'${preset.title}' 식단 데이터를 불러왔습니다.`);
  }

  stepSelectedPinGrams(direction, targetPinId = null) {
    const pinId = targetPinId || this.currentMeal.selectedPinId;
    const pin = this.currentMeal.pins.find(p => p.id === pinId);
    if (!pin) return;

    const food = window.nutriVisionService.resolveFoodForPin(pin);
    const step = food.stepG || 10;
    const nextG = Math.max(food.minG || 10, Math.min(food.maxG || 600, pin.grams + direction * step));
    pin.grams = nextG;
    this.currentMeal.selectedPinId = pin.id;
    this.renderMealSplitView();
  }

  setPinGrams(pinId, grams) {
    const pin = this.currentMeal.pins.find(p => p.id === pinId);
    if (!pin) return;
    pin.grams = Number(grams);
    this.renderMealSplitView();
  }

  togglePinFried(pinId) {
    const pin = this.currentMeal.pins.find(p => p.id === pinId);
    if (!pin) return;
    pin.isFriedOrStirFried = !pin.isFriedOrStirFried;
    if (pin.isFriedOrStirFried) {
      pin.cookingMode = 'oily';
      this.showToast('볶음·튀김 기름 보정(+18% kcal)이 적용되었습니다.');
    } else {
      pin.cookingMode = 'standard';
      this.showToast('표준 조리법 영양값으로 복원되었습니다.');
    }
    this.renderMealSplitView();
  }

  setPinCookingMode(pinId, modeKey) {
    const pin = this.currentMeal.pins.find(p => p.id === pinId);
    if (!pin) return;
    pin.cookingMode = modeKey;
    pin.isFriedOrStirFried = (modeKey === 'oily');
    this.renderMealSplitView();
  }

  deletePin(pinId) {
    if (this.currentMeal.pins.length <= 1) {
      this.showToast('최소 1개 이상의 음식 태그가 필요합니다.');
      return;
    }
    this.currentMeal.pins = this.currentMeal.pins.filter(p => p.id !== pinId);
    this.currentMeal.selectedPinId = this.currentMeal.pins[0]?.id || null;
    this.renderMealSplitView();
  }

  copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => this.fallbackCopyText(text));
    } else {
      this.fallbackCopyText(text);
    }
  }

  fallbackCopyText(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch (e) {}
    document.body.removeChild(ta);
  }

  /**
   * 원클릭 [카톡 요약 복사] (지침추가_1118.md VIEW 2 / VIEW 3)
   */
  copyKakaoSummary(isAfterMode = false) {
    const totals = window.nutriVisionService.calculateMealTotals(this.currentMeal.pins);
    let summaryText = '';

    if (isAfterMode) {
      const dishLines = totals.dishes
        .map(d => `- ${window.nutriVisionService.getFoodDisplayName(d.food)}: ${d.grams}g 중 ${d.netGrams}g 섭취 (${d.leftoverPercent === 0 ? '100% 완식' : d.leftoverPercent + '% 남김'})`)
        .join('\n');
      const savedRunMin = Math.max(0, totals.exerciseInitial.runningMin - totals.exerciseNet.runningMin);
      summaryText = [
        '[바로. NutriVision 식후 잔반 순섭취 리포트]',
        `식단: ${this.currentMeal.title}`,
        `열량: 초기 ${totals.initial.kcal} kcal -> 순 섭취 ${totals.net.kcal} kcal (${totals.savedKcal} kcal 절감)`,
        `순 영양소: 탄수화물 ${totals.net.carbs}g (순탄수 ${totals.net.netCarbs}g / 당류 ${totals.net.sugars}g) | 단백질 ${totals.net.protein}g | 지방 ${totals.net.fat}g`,
        `소모 운동 환산: 러닝 ${totals.exerciseNet.runningMin}분 (${savedRunMin}분 단축) / 계단 ${totals.exerciseNet.stairsMin}분 / 사이클 ${totals.exerciseNet.cyclingMin}분`,
        '음식별 잔반 내역:',
        dishLines
      ].join('\n');
    } else {
      const dishList = totals.dishes
        .map(d => `${window.nutriVisionService.getFoodDisplayName(d.food)} ${d.grams}g (${Math.round(d.initial.kcal)}kcal)`)
        .join(', ');
      const sugarNotice = totals.highSugarWarning
        ? `고당류 주의 (당류 ${totals.initial.sugars}g)`
        : `당류 적정 범위 (${totals.initial.sugars}g)`;
      summaryText = [
        '[바로. NutriVision 식단 영양 분석 요약]',
        `식단: ${this.currentMeal.title}`,
        `구성: ${dishList}`,
        `총 열량: 한 끼 약 ${totals.initial.kcal} kcal`,
        `영양소: 탄수화물 ${totals.initial.carbs}g (순탄수 ${totals.initial.netCarbs}g / 당류 ${totals.initial.sugars}g) | 단백질 ${totals.initial.protein}g | 지방 ${totals.initial.fat}g`,
        `혈당 지표: ${sugarNotice}`,
        `소모 운동 환산: 러닝 ${totals.exerciseInitial.runningMin}분 / 계단 오르기 ${totals.exerciseInitial.stairsMin}분 / 실내 사이클 ${totals.exerciseInitial.cyclingMin}분`
      ].join('\n');
    }

    this.copyTextToClipboard(summaryText);
    this.showToast('카카오톡 공유용 식단 요약 텍스트가 복사되었습니다.');
  }

  copyShareLink() {
    try {
      const payload = {
        presetId: this.currentMeal.presetId,
        title: this.currentMeal.title,
        tab: this.activeMainTab,
        pins: this.currentMeal.pins
      };
      const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
      const shareUrl = `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(b64)}`;

      this.copyTextToClipboard(shareUrl);
      this.showToast('식단 분석 공유 링크가 클립보드에 복사되었습니다.');
    } catch (e) {
      this.showToast('공유 URL이 생성되었습니다.');
    }
  }

  renderRateLimitBadge() {
    const badge = document.getElementById('header-rate-badge');
    if (!badge) return;
    const st = window.nutriVisionService.getRateLimitStatus();
    badge.classList.toggle('exceeded', st.isExceeded);
    badge.innerHTML = st.isExceeded
      ? `<span>제한 초과</span>`
      : `<span>${st.remaining}/${st.limit}</span>`;
  }

  /* ========================================================================
     SCREEN 1 & 2 렌더링 (촬영 · 업로드 & AI 파이프라인)
     ======================================================================== */
  renderCaptureView() {
    const leftContainer = document.getElementById('capture-left-card');
    const rightContainer = document.getElementById('capture-right-stage');
    if (!leftContainer || !rightContainer) return;

    leftContainer.innerHTML = `
      <div class="segmented-control">
        <button class="seg-btn ${this.activeCaptureSubTab === 'guide' ? 'active' : ''}" data-cap-tab="guide">가이드</button>
        <button class="seg-btn ${this.activeCaptureSubTab === 'upload' ? 'active' : ''}" data-cap-tab="upload">업로드</button>
        <button class="seg-btn ${this.activeCaptureSubTab === 'samples' ? 'active' : ''}" data-cap-tab="samples">샘플</button>
      </div>

      ${this.activeCaptureSubTab === 'guide' ? `
        <h1 class="card-hero-title">45° 각도로<br>찍어주세요</h1>
        <p class="card-body-desc">
          그릇과 음식이 한 화면에 들어오게 담아 주세요. 사진에서 음식별 중량과 영양성분을 추정해요.
        </p>
        <div style="display:flex; flex-direction:column; gap:8px; margin-top:4px;">
          <button class="btn-primary-blue" id="btn-open-camera-upload">
            <span>사진 선택하기</span>
          </button>
          <button class="btn-outline-dark" id="btn-quick-demo-run">
            <span>샘플로 체험하기</span>
          </button>
        </div>
      ` : this.activeCaptureSubTab === 'upload' ? `
        <h1 class="card-hero-title">사진을 올려주세요</h1>
        <p class="card-body-desc">
          사진을 고른 뒤 분석을 시작하면 분석 횟수 1회를 사용합니다.
        </p>
        <div style="display:flex; gap:10px; margin-top:4px;">
          <button class="btn-primary-blue" id="btn-open-file-picker" style="width:100%;">
            <span>파일 선택하기</span>
          </button>
        </div>
      ` : `
        <h1 class="card-hero-title">샘플 식단</h1>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${window.MEAL_PRESETS.map(p => `
            <button class="menu-item-row preset-select-item ${this.currentMeal.presetId === p.id ? 'selected' : ''}" data-preset-id="${p.id}" style="width:100%; text-align:left; cursor:pointer;">
              <span class="menu-item-main">
                <span class="menu-item-name">${p.title}</span>
                <span class="menu-item-meta">${p.badge}</span>
              </span>
              <span style="color:#3182F6; font-weight:700; font-size:13px;">→</span>
            </button>
          `).join('')}
        </div>
      `}
    `;

    if (this.activeCaptureSubTab === 'guide') {
      const previewSrc = window.NutriCardGenerator.resolveMealImageSource(this.currentMeal.beforeImage, false);
      rightContainer.innerHTML = `
        <div class="viewfinder-guide-frame" id="camera-viewfinder-box">
          <img src="${previewSrc}" alt="촬영 가이드" style="width:100%; height:100%; object-fit:cover; opacity:0.65;" />
          <div class="tray-grid-overlay">
            <div class="tray-cell">반찬</div>
            <div class="tray-cell">메인</div>
            <div class="tray-cell">사이드</div>
            <div class="tray-cell">밥</div>
            <div class="tray-cell" style="grid-column: span 2;">국 · 찌개</div>
          </div>
        </div>
      `;
    } else {
      rightContainer.innerHTML = `
        <div class="dropzone-interactive-box" id="meal-dropzone">
          <h3 style="font-size:21px; font-weight:800; color:#191F28;">
            여기에 사진을 끌어다 놓으세요
          </h3>
        </div>
      `;
    }

    leftContainer.querySelectorAll('[data-cap-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.activeCaptureSubTab = btn.dataset.capTab;
        this.renderCaptureView();
      });
    });

    leftContainer.querySelectorAll('.preset-select-item').forEach(btn => {
      btn.addEventListener('click', () => {
        this.handleBeforePhotoUpload(null, btn.dataset.presetId);
      });
    });

    const fileInput = document.getElementById('hidden-before-file-input');
    const openPicker = () => fileInput && fileInput.click();
    document.getElementById('btn-open-camera-upload')?.addEventListener('click', openPicker);
    document.getElementById('btn-open-file-picker')?.addEventListener('click', openPicker);
    document.getElementById('btn-quick-demo-run')?.addEventListener('click', () => {
      this.activeCaptureSubTab = 'samples'; this.renderCaptureView();
    });

    const dropzone = document.getElementById('meal-dropzone');
    if (dropzone) {
      dropzone.addEventListener('click', openPicker);
      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
      dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        const file = e.dataTransfer?.files?.[0];
        if (file) this.handleBeforePhotoUpload(file);
      });
    }

    this.renderCapturePipelineBar();
  }

  renderCapturePipelineBar() {
    const bar = document.getElementById('capture-pipeline-bar');
    if (!bar) return;

    const isRunning = Boolean(this.pipelineState.running);
    bar.classList.toggle('is-running', isRunning);

    const steps = [
      { id: 1, label: '압축' },
      { id: 2, label: '인식' },
      { id: 3, label: '중량' },
      { id: 4, label: '영양' }
    ];

    const fillPct = this.pipelineState.stage === 1 ? 14 : this.pipelineState.stage === 2 ? 42 : this.pipelineState.stage === 3 ? 72 : 100;

    bar.innerHTML = `
      <button class="pipeline-play-btn ${isRunning ? 'running' : ''}" id="btn-replay-pipeline" ${isRunning ? 'disabled' : ''} title="${isRunning ? '분석 진행 중' : '분석 실행'}">
        ${isRunning ? '<span class="pipeline-spinner"></span>' : '실행'}
      </button>
      <div class="pipeline-track-wrap">
        <div class="pipeline-line-bg"></div>
        <div class="pipeline-line-fill" style="width: ${fillPct}%;"></div>
        ${steps.map(s => {
          const cls = s.id < this.pipelineState.stage ? 'done' : s.id === this.pipelineState.stage ? 'active' : '';
          return `
            <div class="pipeline-step-node ${cls}">
              <div class="step-circle"></div>
              <span class="step-label">${s.label}</span>
            </div>
          `;
        }).join('')}
      </div>
      <div class="pipeline-status-text ${isRunning ? 'running' : ''}">
        ${isRunning ? '<span class="pipeline-live-dot"></span>' : ''}
        <span>${isRunning ? this.pipelineState.statusText : '준비됨'}</span>
      </div>
    `;

    if (!isRunning) {
      document.getElementById('btn-replay-pipeline')?.addEventListener('click', () => {
        this.handleBeforePhotoUpload(null, this.currentMeal.presetId);
      });
    }
  }

  /* ========================================================================
     SCREEN 3 렌더링 (식전 분석 결과 및 인터랙티브 핀 편집 대시보드)
     - 사진 영역에는 어떠한 가림막 버튼도 두지 않고 순수 핀과 팝오버만 배치
     - 핀 라벨과 팝오버 모두 마우스로 자유롭게 위치 이동(2D 드래그) 가능
     ======================================================================== */
  renderMealSplitView() {
    const stageImg = document.getElementById('meal-stage-photo');
    const pinsLayer = document.getElementById('meal-pins-layer');
    const sidePanel = document.getElementById('meal-right-dashboard');
    if (!stageImg || !pinsLayer || !sidePanel) return;

    const imgSrc = this.currentMeal.uploadedBeforeUrl ||
      window.NutriCardGenerator.resolveMealImageSource(this.currentMeal.beforeImage, false);
    if (stageImg.getAttribute('src') !== imgSrc) {
      stageImg.setAttribute('src', imgSrc);
    }

    const totals = window.nutriVisionService.calculateMealTotals(this.currentMeal.pins);

    // 1. 사진 위 인터랙티브 핀 & 원형 타겟 노드 렌더링
    pinsLayer.innerHTML = this.currentMeal.pins.map(pin => {
      const dish = totals.dishes.find(d => d.pinId === pin.id);
      const food = dish.food;
      const displayName = window.nutriVisionService.getFoodDisplayName(food);
      const isSelected = this.currentMeal.selectedPinId === pin.id;
      const fillRatio = Math.min(100, Math.max(12, Math.round((pin.grams / (food.standardServingG * 1.6)) * 100)));
      const kcalVal = Math.round(dish.initial.kcal);

      const labelTitle = this.currentMeal.showDetailedPinKcal
        ? `${displayName} · ${kcalVal} kcal`
        : `${displayName}`;

      // 사진 하단/좌우 가장자리에 위치한 핀의 팝오버가 절대 잘리거나 가려지지 않도록 방향 자동 결정
      const openUpwardClass = pin.labelY > 54 ? 'open-upward' : '';
      const horizAlignClass = pin.labelX < 22 ? 'align-left' : pin.labelX > 78 ? 'align-right' : '';

      return `
        <!-- 음식 위 원형 타겟 노드 (드래그 가능) -->
        <div class="food-node-halo ${isSelected ? 'active' : ''}"
             data-node-pin-id="${pin.id}"
             style="left: ${pin.nodeX}%; top: ${pin.nodeY}%;"
             title="드래그하여 음식 타겟 위치 이동">
          <div class="food-node-dot"></div>
        </div>

        <!-- 다크 필 라벨 & 선택 시 화이트 팝오버 (드래그하여 자유롭게 위치 이동 가능) -->
        <div class="food-pin-cluster ${isSelected ? 'active' : ''}"
             data-cluster-pin-id="${pin.id}"
             style="left: ${pin.labelX}%; top: ${pin.labelY}%;">
          <div class="food-pin-pill" data-pill-pin-id="${pin.id}" title="드래그하여 라벨 위치를 이동하거나, 좌우 버튼(← →)으로 분량을 조절하세요">
            <button class="pin-step-btn" data-step-dir="-1" data-pin-id="${pin.id}">&lt;</button>
            <span class="pin-name-text">${labelTitle}</span>
            <span class="pin-gram-text">${pin.grams}g</span>
            <button class="pin-step-btn" data-step-dir="1" data-pin-id="${pin.id}">&gt;</button>
            <div class="pin-inner-progress-track">
              <div class="pin-inner-progress-fill" style="width: ${fillRatio}%;"></div>
            </div>
          </div>

          ${isSelected ? `
            <div class="pin-context-popover ${openUpwardClass} ${horizAlignClass}" data-popover-pin-id="${pin.id}">
              <div class="popover-drag-handle">
                <span>${displayName} · ${kcalVal} kcal</span>
                <button class="popover-link-btn" data-close-popover="${pin.id}" style="color:#8B95A1;">닫기</button>
              </div>

              <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:600; color:#8B95A1;">
                <span>중량</span>
                <span style="color:#3182F6; font-weight:700;" data-slider-val-label="${pin.id}">${pin.grams}g</span>
              </div>
              <div class="popover-slider-row">
                <input type="range" class="popover-gram-slider"
                       min="${food.minG || 10}" max="${Math.max(400, food.maxG || 450)}" step="10"
                       value="${pin.grams}"
                       data-gram-slider-pin="${pin.id}" />
              </div>

              <div class="popover-chip-group">
                ${(window.STANDARD_PORTION_CHIPS || []).map(chip => `
                  <button class="mini-chip ${pin.grams === chip.grams ? 'active' : ''}"
                          data-portion-pin="${pin.id}"
                          data-portion-grams="${chip.grams}">
                    ${chip.label}
                  </button>
                `).join('')}
              </div>

              <div class="popover-actions-row">
                <button class="popover-link-btn" data-swap-pin="${pin.id}">메뉴 변경</button>
                <button class="popover-link-btn danger" data-del-pin="${pin.id}">삭제</button>
              </div>
            </div>
          ` : ''}
        </div>
      `;
    }).join('');

    this.renderPinLeaderLines();
    this.bindPinInteractions();

    // 2. 우측 영양 대시보드 패널 렌더링 및 통합 잔반 섹션 동기화
    this.renderRightSideDashboard(totals);
    this.renderBeforeAfterView();
  }

  /**
   * 분석 완료 · 잔반 통합 우측 요약 뷰 (중복 정보 제거 · 단일 뷰포트 컴팩트 구성)
   * - '전체 보기' 클릭 시 기존 상세 대시보드(메뉴 수정/추가·식약처 검색·프리셋) 표시
   */
  renderSummaryPanel(sidePanel, totals) {
    const hasLeftoverPhoto = Boolean(this.currentMeal.hasLeftoverPhoto);
    const hasSaved = totals.savedKcal > 0;
    const hasLeftover = hasLeftoverPhoto || hasSaved;
    const shown = hasLeftover ? totals.net : totals.initial;

    const carbsPct = Math.min(100, Math.max(8, Math.round((shown.carbs / 130) * 100)));
    const proteinPct = Math.min(100, Math.max(8, Math.round((shown.protein / 85) * 100)));
    const fatPct = Math.min(100, Math.max(8, Math.round((shown.fat / 60) * 100)));

    const leftoverPct = (hasLeftover && totals.initial.kcal > 0)
      ? Math.max(0, Math.min(100, Math.round((totals.savedKcal / totals.initial.kcal) * 100)))
      : 0;
    const eatenPct = Math.max(0, Math.min(100, 100 - leftoverPct));

    // 하루 칼로리 목표치 및 '가장 많이 먹는 식사' 설정 기준 끼니별 목표 열량 (퍼센트는 마이페이지에만 표시)
    const userProfile = window.nutriVisionService.getUserProfile();
    const profileTargets = window.nutriVisionService.calculateProfileNutritionTargets(userProfile);
    const dailyGoalKcal = Math.max(1000, Number(profileTargets.targetKcal) || 2000);
    const mealRatios = profileTargets.mealRatios || { morning: 0.20, lunch: 0.35, dinner: 0.45 };
    const mealSlots = [
      { id: 'morning', label: '아침', ratio: mealRatios.morning },
      { id: 'lunch',   label: '점심', ratio: mealRatios.lunch },
      { id: 'dinner',  label: '저녁', ratio: mealRatios.dinner }
    ];
    const activeSlot = mealSlots.find(s => s.id === this.baMealSlot) || mealSlots[1];
    const mealTargetKcal = profileTargets.mealKcal?.[activeSlot.id] ?? Math.round(dailyGoalKcal * activeSlot.ratio);

    const effectiveKcal = shown.kcal;
    const isOverMealTarget = effectiveKcal > mealTargetKcal;
    const excessKcal = Math.max(0, effectiveKcal - mealTargetKcal);
    const underKcal = Math.max(0, mealTargetKcal - effectiveKcal);

    let exCardHeadline = '';
    let exHeadlineClass = '';
    let exBadgeText = '';
    let exerciseTargetKcal = 0;
    let exercisePill = '';
    let nextMealTipHtml = '';

    if (!hasLeftover) {
      if (isOverMealTarget) {
        exCardHeadline = '이만큼 운동하면 초과한 칼로리를 소모할 수 있어요';
        exHeadlineClass = 'excess';
        exBadgeText = `+${excessKcal.toLocaleString()} kcal 초과`;
        exerciseTargetKcal = excessKcal;
        exercisePill = '소모';
        nextMealTipHtml = `
          <div class="ba-next-meal-tip excess" data-sum-next-tip>
            또는 다음 식사에 <strong>${excessKcal.toLocaleString()} kcal</strong> 덜 먹으면 칼로리가 초과하지 않아요
          </div>
        `;
      } else {
        exCardHeadline = '이만큼의 운동을 덜 해도 돼요';
        exHeadlineClass = 'under';
        exBadgeText = `${underKcal.toLocaleString()} kcal 여유`;
        exerciseTargetKcal = underKcal;
        exercisePill = '덜 해도 돼요';
      }
    } else {
      if (!isOverMealTarget) {
        exerciseTargetKcal = totals.savedKcal > 0 ? totals.savedKcal : underKcal;
        exCardHeadline = '이만큼의 운동을 덜 해도 돼요';
        exHeadlineClass = 'under';
        exBadgeText = totals.savedKcal > 0
          ? `${totals.savedKcal.toLocaleString()} kcal 덜 먹었어요`
          : `${underKcal.toLocaleString()} kcal 여유`;
        exercisePill = '덜 먹었어요';
        nextMealTipHtml = `
          <div class="ba-next-meal-tip bonus" data-sum-next-tip>
            다음 식사에는 <strong>${underKcal.toLocaleString()} kcal</strong> 더 먹어도 초과하지 않아요
          </div>
        `;
      } else {
        exerciseTargetKcal = excessKcal;
        exCardHeadline = '이만큼 운동하면 초과한 칼로리를 소모할 수 있어요';
        exHeadlineClass = 'excess';
        exBadgeText = `+${excessKcal.toLocaleString()} kcal 초과`;
        exercisePill = '소모';
        nextMealTipHtml = `
          <div class="ba-next-meal-tip ${totals.savedKcal > 0 ? 'bonus' : 'excess'}" data-sum-next-tip>
            ${totals.savedKcal > 0
              ? `다음 식사에 <strong>${excessKcal.toLocaleString()} kcal</strong> 덜 먹으면 초과하지 않아요`
              : `또는 다음 식사에 <strong>${excessKcal.toLocaleString()} kcal</strong> 덜 먹으면 칼로리가 초과하지 않아요`}
          </div>
        `;
      }
    }

    // 최근 운동 기준 환산 (기본: 러닝, 아이콘 클릭으로 10종 전환)
    const exConv = window.nutriVisionService.calculateExerciseConversion(exerciseTargetKcal, this.selectedExerciseId);
    const catalog = window.EXERCISE_CATALOG || [];

    // 구조가 동일하면 DOM 재생성 없이 수치·막대만 제자리 갱신 (흔들림 방지)
    const structKey = [
      hasLeftover ? 1 : 0,
      hasSaved ? 1 : 0,
      hasLeftoverPhoto ? 1 : 0,
      isOverMealTarget ? 1 : 0,
      activeSlot.id,
      this.summaryExercisePickerOpen ? 1 : 0,
      exConv.exercise.id
    ].join('|');

    const existingStack = sidePanel.querySelector('.summary-panel-stack');
    if (existingStack && existingStack.dataset.summaryKey === structKey) {
      const setText = (sel, txt) => {
        const el = existingStack.querySelector(sel);
        if (el) el.textContent = txt;
      };
      const setHtml = (sel, html) => {
        const el = existingStack.querySelector(sel);
        if (el) el.innerHTML = html;
      };
      const setWidth = (sel, pct) => {
        const el = existingStack.querySelector(sel);
        if (el) el.style.width = `${pct}%`;
      };
      setText('[data-sum-menu-count]', `메뉴 ${totals.dishes.length}`);
      setText('[data-sum-kcal]', shown.kcal.toLocaleString());
      setText('[data-sum-saved-chip]', `${totals.savedKcal.toLocaleString()} kcal 덜 먹었어요`);
      setText('[data-sum-carbs]', `${shown.carbs}`);
      setText('[data-sum-protein]', `${shown.protein}`);
      setText('[data-sum-fat]', `${shown.fat}`);
      setWidth('[data-sum-carbs-bar]', carbsPct);
      setWidth('[data-sum-protein-bar]', proteinPct);
      setWidth('[data-sum-fat-bar]', fatPct);
      setText('[data-sum-eaten-pct]', `${eatenPct}`);
      setWidth('[data-sum-eaten-bar]', eatenPct);
      setText('[data-sum-ex-text]', exerciseTargetKcal > 0 ? exConv.displayText : `${exConv.exercise.name} 0${exConv.exercise.unit}`);
      if (nextMealTipHtml) {
        const tmp = document.createElement('div');
        tmp.innerHTML = nextMealTipHtml.trim();
        const inner = tmp.firstElementChild?.innerHTML || '';
        setHtml('[data-sum-next-tip]', inner);
      }
      if (this.summaryExercisePickerOpen) {
        catalog.forEach(ex => {
          const preview = window.nutriVisionService.calculateExerciseConversion(exerciseTargetKcal, ex.id);
          setText(`[data-pick-exercise="${ex.id}"] small`, `${exerciseTargetKcal > 0 ? preview.amount.toLocaleString() : 0}${ex.unit}`);
        });
      }
      return;
    }

    const displayExerciseText = exerciseTargetKcal > 0
      ? exConv.displayText
      : `${exConv.exercise.name} 0${exConv.exercise.unit}`;

    sidePanel.innerHTML = `
      <div class="summary-panel-stack" data-summary-key="${structKey}">
        <div class="toss-hero-card">
          <div class="summary-hero-head">
            <span class="hero-eyebrow" style="margin-bottom:0;">${hasLeftover ? '실제 섭취 열량' : '100% 섭취 기준'}</span>
            <span class="summary-menu-count" data-sum-menu-count>메뉴 ${totals.dishes.length}</span>
          </div>

          <div style="display:flex; align-items:baseline; justify-content:space-between; gap:10px; flex-wrap:wrap;">
            <h1 class="hero-kcal-heading" style="margin-bottom:0;">
              <span class="kcal-num" data-sum-kcal>${shown.kcal.toLocaleString()}</span><span class="hero-kcal-unit">kcal</span>
            </h1>
            ${hasSaved ? `
              <span class="metric-chip good" data-sum-saved-chip>${totals.savedKcal.toLocaleString()} kcal 덜 먹었어요</span>
            ` : ''}
          </div>

          <div class="summary-pcf-grid">
            <div class="summary-pcf-item">
              <div class="summary-pcf-top">
                <span class="summary-pcf-label">탄수화물</span>
              </div>
              <span class="summary-pcf-val"><span data-sum-carbs>${shown.carbs}</span><small>g</small></span>
              <div class="summary-pcf-track">
                <div class="summary-pcf-fill c" data-sum-carbs-bar style="width:${carbsPct}%;"></div>
              </div>
            </div>
            <div class="summary-pcf-item">
              <div class="summary-pcf-top">
                <span class="summary-pcf-label">단백질</span>
              </div>
              <span class="summary-pcf-val"><span data-sum-protein>${shown.protein}</span><small>g</small></span>
              <div class="summary-pcf-track">
                <div class="summary-pcf-fill p" data-sum-protein-bar style="width:${proteinPct}%;"></div>
              </div>
            </div>
            <div class="summary-pcf-item">
              <div class="summary-pcf-top">
                <span class="summary-pcf-label">지방</span>
              </div>
              <span class="summary-pcf-val"><span data-sum-fat>${shown.fat}</span><small>g</small></span>
              <div class="summary-pcf-track">
                <div class="summary-pcf-fill f" data-sum-fat-bar style="width:${fatPct}%;"></div>
              </div>
            </div>
          </div>

          <div class="summary-divider"></div>

          <div class="summary-leftover-block">
            <div class="summary-leftover-head">
              <span class="summary-leftover-title">섭취량 · 남긴 양</span>
              <span class="summary-leftover-pct"><span data-sum-eaten-pct>${eatenPct}</span><small>% 섭취</small></span>
            </div>
            <div class="summary-leftover-track">
              <div class="summary-leftover-fill" data-sum-eaten-bar style="width:${eatenPct}%;"></div>
            </div>
          </div>
        </div>

        <div class="toss-card">
          <div class="ba-exercise-headline ${exHeadlineClass}">${exCardHeadline}</div>

          <div class="summary-exercise-box">
            <button class="summary-exercise-icon-btn ${this.summaryExercisePickerOpen ? 'open' : ''}"
                    id="btn-summary-exercise-icon"
                    type="button"
                    title="눌러서 운동 종류 변경 (10종)">
              ${exConv.exercise.iconSvg}
              <span class="summary-exercise-swap-dot">⇄</span>
            </button>
            <div class="summary-exercise-info">
              <div class="summary-exercise-main">
                <span data-sum-ex-text>${displayExerciseText}</span>
              </div>
              <span class="summary-exercise-basis">${exConv.exercise.basisNote}</span>
            </div>
          </div>

          ${this.summaryExercisePickerOpen ? `
            <div class="summary-exercise-picker" id="summary-exercise-picker">
              ${catalog.map(ex => {
                const preview = window.nutriVisionService.calculateExerciseConversion(exerciseTargetKcal, ex.id);
                const isActive = ex.id === exConv.exercise.id;
                return `
                  <button class="summary-ex-option ${isActive ? 'active' : ''}" type="button" data-pick-exercise="${ex.id}">
                    <span>${ex.name}</span>
                    <small>${exerciseTargetKcal > 0 ? preview.amount.toLocaleString() : 0}${ex.unit}</small>
                  </button>
                `;
              }).join('')}
            </div>
          ` : ''}

          ${nextMealTipHtml}
        </div>

        <div class="summary-bottom-actions">
          <div class="summary-cta-row">
            <button class="btn-primary-blue" id="btn-summary-save-meal" type="button">
              <span>식사 기록하기</span>
            </button>
            <button class="btn-outline-dark" id="btn-summary-view-all" type="button">
              <span>자세히 보기</span>
            </button>
          </div>
          <div class="summary-util-row">
            <button class="popover-link-btn" id="btn-summary-download-card" type="button">인증 카드 저장</button>
            <button class="popover-link-btn" id="btn-summary-copy-kakao" type="button">카톡 복사</button>
            <button class="popover-link-btn" id="btn-summary-copy-url" type="button">링크 공유</button>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-summary-exercise-icon')?.addEventListener('click', () => {
      this.summaryExercisePickerOpen = !this.summaryExercisePickerOpen;
      this.renderSummaryPanel(sidePanel, totals);
    });

    sidePanel.querySelectorAll('[data-pick-exercise]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextId = btn.dataset.pickExercise;
        this.selectedExerciseId = window.nutriVisionService.setRecentExerciseId(nextId);
        this.summaryExercisePickerOpen = false;
        this.renderSummaryPanel(sidePanel, totals);
      });
    });

    document.getElementById('btn-summary-save-meal')?.addEventListener('click', () => {
      const liveTotals = window.nutriVisionService.calculateMealTotals(this.currentMeal.pins);
      const liveHasLeftover = Boolean(this.currentMeal.hasLeftoverPhoto) || liveTotals.savedKcal > 0;
      this.saveCurrentMealToHistory(liveHasLeftover, true);
      
    });

    document.getElementById('btn-summary-view-all')?.addEventListener('click', () => {
      this.summaryExercisePickerOpen = false;
      this.mealDetailExpanded = true;
      this.renderRightSideDashboard(totals);
    });

    document.getElementById('btn-summary-download-card')?.addEventListener('click', () => {
      const liveTotals = window.nutriVisionService.calculateMealTotals(this.currentMeal.pins);
      const liveHasLeftover = Boolean(this.currentMeal.hasLeftoverPhoto) || liveTotals.savedKcal > 0;
      const beforeSrc = this.currentMeal.uploadedBeforeUrl ||
        window.NutriCardGenerator.resolveMealImageSource(this.currentMeal.beforeImage, false);
      const afterSrc = this.currentMeal.uploadedAfterUrl ||
        window.NutriCardGenerator.resolveMealImageSource(this.currentMeal.afterImage, true);
      window.NutriCardGenerator.downloadShareCard({
        mode: liveHasLeftover ? 'before-after' : 'pre',
        mealTitle: this.currentMeal.title,
        beforeImgSrc: beforeSrc,
        afterImgSrc: liveHasLeftover ? afterSrc : null,
        totals: liveTotals
      });
      this.showToast('인증 카드(PNG)가 다운로드되었습니다.');
    });

    document.getElementById('btn-summary-copy-kakao')?.addEventListener('click', () => {
      const liveTotals = window.nutriVisionService.calculateMealTotals(this.currentMeal.pins);
      const liveHasLeftover = Boolean(this.currentMeal.hasLeftoverPhoto) || liveTotals.savedKcal > 0;
      this.copyKakaoSummary(liveHasLeftover);
    });

    document.getElementById('btn-summary-copy-url')?.addEventListener('click', () => {
      this.copyShareLink();
    });
  }

  renderRightSideDashboard(totals) {
    const sidePanel = document.getElementById('meal-right-dashboard');
    if (!sidePanel) return;

    // 기본 상태: 미니멀 그라데이션 요약 카드 뷰 (전체 보기 클릭 시 기존 상세 대시보드 전체 표시)
    if (!this.mealDetailExpanded) {
      this.renderSummaryPanel(sidePanel, totals);
      return;
    }

    // 상세 대시보드 재렌더링 시 스크롤 위치 보존 (메뉴 클릭/용량 조절 시 상단 점프 방지)
    const prevPanelScroll = sidePanel.scrollTop;
    const prevMenuListScroll = sidePanel.querySelector('.menu-items-scroll')?.scrollTop || 0;

    const hasLeftover = Boolean(this.currentMeal.hasLeftoverPhoto) || totals.savedKcal > 0;
    const shown = hasLeftover ? totals.net : totals.initial;
    const shownEx = hasLeftover ? totals.exerciseNet : totals.exerciseInitial;
    const carbsPct = Math.min(100, Math.max(8, Math.round((shown.carbs / 130) * 100)));
    const proteinPct = Math.min(100, Math.max(8, Math.round((shown.protein / 85) * 100)));
    const fatPct = Math.min(100, Math.max(8, Math.round((shown.fat / 60) * 100)));
    const recentHistory = window.nutriVisionService.getRecentHistory();

    const modSummary = this.getModificationSummary();

    sidePanel.innerHTML = `
      <div class="detail-top-bar">
        <button class="btn-back-summary" id="btn-back-to-summary">← 요약</button>
        <div class="sub-tabs-row">
          <button class="sub-tab-btn ${this.activeRightSubTab === 'record' ? 'active' : ''}" data-right-tab="record">요약</button>
          <button class="sub-tab-btn ${this.activeRightSubTab === 'today' ? 'active' : ''}" data-right-tab="today">기록 ${recentHistory.length}</button>
          <button class="sub-tab-btn ${this.activeRightSubTab === 'search' ? 'active' : ''}" data-right-tab="search">식품 검색</button>
        </div>
      </div>

      ${this.activeRightSubTab === 'record' ? `
        <div class="panel-preset-toolbar">
          <button class="panel-tool-chip ${this.currentMeal.presetId === 'preset-mackerel-home' ? 'active' : ''}" data-preset-btn="preset-mackerel-home">삼겹살·김치찌개</button>
          <button class="panel-tool-chip ${this.currentMeal.presetId === 'preset-tteokbokki-bunsik' ? 'active' : ''}" data-preset-btn="preset-tteokbokki-bunsik">떡볶이</button>
          <button class="panel-tool-chip ${this.currentMeal.presetId === 'preset-diet-poke' ? 'active' : ''}" data-preset-btn="preset-diet-poke">포케</button>
          <button class="panel-tool-chip ${this.currentMeal.presetId === 'preset-jeyuk-baekban' ? 'active' : ''}" data-preset-btn="preset-jeyuk-baekban">제육 정식</button>
          <button class="panel-tool-chip" id="btn-panel-toggle-kcal">${this.currentMeal.showDetailedPinKcal ? '열량 숨김' : '열량 표시'}</button>
          <button class="panel-tool-chip accent" id="btn-panel-upload-photo">사진 분석</button>
        </div>

        <div class="toss-hero-card">
          <div class="hero-eyebrow">${hasLeftover ? '실제 섭취 열량' : '총 섭취 열량 · 100% 섭취 기준'}</div>
          <h1 class="hero-kcal-heading">
            <span class="kcal-num">${shown.kcal.toLocaleString()}</span><span class="hero-kcal-unit">kcal</span>
          </h1>
          <div class="glycemic-badges-row">
            ${hasLeftover && totals.savedKcal > 0 ? `
              <span class="metric-chip good">${totals.savedKcal.toLocaleString()} kcal 덜 먹었어요</span>
            ` : ''}
            <span class="metric-chip">순탄수 <strong>${shown.netCarbs}g</strong></span>
            <span class="metric-chip">당류 <strong>${shown.sugars}g</strong></span>
            ${totals.highSugarWarning ? `
              <span class="high-sugar-badge">고당류</span>
            ` : `
              <span class="metric-chip good">당류 적정</span>
            `}
          </div>
        </div>

        <div class="toss-card">
          <div class="macro-bars-stack">
            <div>
              <div class="macro-row-head">
                <span class="macro-label">탄수화물</span>
                <span class="macro-val">${shown.carbs}g</span>
              </div>
              <div class="macro-bar-track">
                <div class="macro-bar-fill carbs" style="width: ${carbsPct}%;"></div>
              </div>
            </div>

            <div>
              <div class="macro-row-head">
                <span class="macro-label">단백질</span>
                <span class="macro-val">${shown.protein}g</span>
              </div>
              <div class="macro-bar-track">
                <div class="macro-bar-fill protein" style="width: ${proteinPct}%;"></div>
              </div>
            </div>

            <div>
              <div class="macro-row-head">
                <span class="macro-label">지방</span>
                <span class="macro-val">${shown.fat}g</span>
              </div>
              <div class="macro-bar-track">
                <div class="macro-bar-fill fat" style="width: ${fatPct}%;"></div>
              </div>
            </div>
          </div>
        </div>

        ${totals.hasUnestimatedItems ? `
          <div class="unestimated-alert">
            단위 불명확 제외: ${totals.unestimatedDishNames.join(', ')}
          </div>
        ` : ''}

        <div class="menu-list-card">
          <div class="menu-list-header">
            <div class="menu-list-title">
              <span>메뉴 ${totals.dishes.length}</span>
              ${modSummary.isModified ? `<span class="menu-status-dot">수정됨</span>` : ''}
            </div>
            <div style="display:flex; gap:6px; align-items:center;">
              ${modSummary.isModified ? `
                <button class="mini-chip" id="btn-restore-original">복원</button>
              ` : ''}
              <button class="mini-chip active" id="btn-menu-list-add">+ 추가</button>
            </div>
          </div>
          <div class="menu-items-scroll">
            ${totals.dishes.map(d => {
              const pin = this.currentMeal.pins.find(p => p.id === d.pinId) || {};
              const dispName = window.nutriVisionService.getFoodDisplayName(d.food);
              const unitStr = (d.food.basis && d.food.basis.basisUnit === 'mL') ? 'mL' : 'g';
              const tagHtml = pin.isUserAdded
                ? `<span class="menu-status-dot">추가</span>`
                : pin.isUserModified
                  ? `<span class="menu-status-dot">수정</span>`
                  : '';
              const metaHtml = d.calculable === false
                ? `<span style="color:#F04452; font-weight:600;">계산 제외</span>`
                : `${d.grams}${unitStr} · <strong>${Math.round(hasLeftover ? d.net.kcal : d.initial.kcal)} kcal</strong>`;
              return `
                <div class="menu-item-row ${this.currentMeal.selectedPinId === d.pinId ? 'selected' : ''}">
                  <div class="menu-item-main" data-focus-pin="${d.pinId}">
                    <div class="menu-item-name">${dispName} ${tagHtml}</div>
                    <div class="menu-item-meta">${metaHtml}</div>
                  </div>
                  <button class="menu-edit-btn" data-edit-menu-pin="${d.pinId}">수정</button>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div class="exercise-insight-card">
          <div class="exercise-card-title">
            <span>운동 환산</span>
          </div>
          <div class="exercise-grid">
            <div class="exercise-item">
              <span class="ex-name">러닝</span>
              <span class="ex-time">${shownEx.runningMin}분</span>
            </div>
            <div class="exercise-item">
              <span class="ex-name">계단</span>
              <span class="ex-time">${shownEx.stairsMin}분</span>
            </div>
            <div class="exercise-item">
              <span class="ex-name">사이클</span>
              <span class="ex-time">${shownEx.cyclingMin}분</span>
            </div>
          </div>
        </div>

        <div class="cta-actions-group">
          <button class="btn-primary-blue" id="btn-record-this-meal">
            <span>식사 기록하기</span>
          </button>
          <button class="btn-outline-dark" id="btn-go-leftover-calc">
            <span>${this.manualLeftoverOpen ? '닫기' : '직접 입력하기'}</span>
          </button>
        </div>

        <div class="utility-links-row">
          <button class="popover-link-btn" id="btn-copy-kakao-pre">카톡 복사</button>
          <button class="popover-link-btn" id="btn-download-pre-card">카드 저장</button>
          <button class="popover-link-btn" id="btn-copy-share-url">링크 공유</button>
        </div>

        <p class="disclaimer-footnote">식약처 DB 기준 추정치</p>
      ` : this.activeRightSubTab === 'today' ? `
        <div class="toss-card" style="display:flex; flex-direction:column; gap:12px;">
          <h2 style="font-size:18px; font-weight:800; color:#191F28;">최근 기록</h2>
          <div style="display:flex; flex-direction:column; gap:8px;">
            ${recentHistory.map(item => `
              <div class="menu-item-row" data-load-hist-id="${item.id}" style="cursor:pointer; flex-direction:column; align-items:stretch; gap:4px; padding:12px 14px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <span style="font-size:12px; font-weight:600; color:#3182F6;">${item.dateLabel}</span>
                  <span style="font-size:14.5px; font-weight:800; color:#191F28;">
                    ${item.hasLeftoverAnalysis ? `<s style="color:#B0B8C1; font-size:12px; font-weight:600;">${item.initialKcal}</s> ${item.netKcal} kcal` : `${item.initialKcal} kcal`}
                  </span>
                </div>
                <div style="font-size:14.5px; font-weight:700; color:#191F28;">${item.title}</div>
              </div>
            `).join('')}
          </div>
          <button class="btn-outline-dark" onclick="window.app.switchMainTab('history')" style="width:100%;">
            <span>전체 기록 보기</span>
          </button>
        </div>
      ` : `
        <div class="toss-card" style="display:flex; flex-direction:column; gap:12px;">
          <h2 style="font-size:18px; font-weight:800; color:#191F28;">식약처 DB 검색</h2>
          <div style="display:flex; gap:8px;">
            <input type="text" id="inline-mfds-search" value="${this.escapeHtml(this.inlineSearchState.query)}"
                   placeholder="음식명 검색 (예: 고등어구이, 비빔밥)"
                   style="flex:1; padding:10px 13px; border-radius:11px; border:1.5px solid #E5E8EB; background:#F9FAFB; font-size:14px; outline:none;" />
            <button class="btn-primary-blue" id="btn-inline-mfds-go" style="padding:9px 15px; border-radius:11px; font-size:13.5px;">검색</button>
          </div>
          <div id="inline-mfds-status" style="font-size:12px; color:#8B95A1;"></div>
          <div id="inline-mfds-results" style="display:flex; flex-direction:column; gap:8px; max-height:400px; overflow-y:auto;"></div>
          <div id="inline-mfds-pagination" style="display:none; justify-content:space-between; align-items:center; font-size:12.5px;"></div>
        </div>
      `}
    `;

    document.getElementById('btn-back-to-summary')?.addEventListener('click', () => {
      this.mealDetailExpanded = false;
      this.summaryExercisePickerOpen = false;
      this.renderRightSideDashboard(totals);
    });

    sidePanel.querySelectorAll('[data-right-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.activeRightSubTab = btn.dataset.rightTab;
        this.renderMealSplitView();
      });
    });

    sidePanel.querySelectorAll('[data-preset-btn]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.loadPreset(btn.dataset.presetBtn, false);
      });
    });

    document.getElementById('btn-panel-add-pin')?.addEventListener('click', () => {
      this.openFoodSearchModal(null);
    });

    document.getElementById('btn-menu-list-add')?.addEventListener('click', () => {
      this.openFoodSearchModal(null);
    });

    document.getElementById('btn-restore-original')?.addEventListener('click', () => {
      this.restoreOriginalAnalysis();
    });

    sidePanel.querySelectorAll('[data-edit-menu-pin]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openFoodSearchModal(btn.dataset.editMenuPin);
      });
    });

    sidePanel.querySelectorAll('[data-focus-pin]').forEach(el => {
      el.addEventListener('click', () => {
        this.currentMeal.selectedPinId = el.dataset.focusPin;
        this.renderMealSplitView();
      });
    });

    document.getElementById('btn-panel-toggle-kcal')?.addEventListener('click', () => {
      this.currentMeal.showDetailedPinKcal = !this.currentMeal.showDetailedPinKcal;
      this.renderMealSplitView();
    });

    document.getElementById('btn-panel-upload-photo')?.addEventListener('click', () => {
      document.getElementById('hidden-before-file-input')?.click();
    });

    sidePanel.querySelectorAll('[data-load-hist-id]').forEach(card => {
      card.addEventListener('click', () => {
        this.loadHistoryRecord(card.dataset.loadHistId);
      });
    });

    document.getElementById('btn-record-this-meal')?.addEventListener('click', () => {
      this.saveCurrentMealToHistory(hasLeftover, true);
      
    });

    document.getElementById('btn-go-leftover-calc')?.addEventListener('click', () => {
      this.manualLeftoverOpen = !this.manualLeftoverOpen;
      this.renderBeforeAfterView();
      this.renderRightSideDashboard(totals);
    });

    document.getElementById('btn-copy-kakao-pre')?.addEventListener('click', () => {
      this.copyKakaoSummary(false);
    });

    document.getElementById('btn-download-pre-card')?.addEventListener('click', () => {
      const beforeSrc = this.currentMeal.uploadedBeforeUrl ||
        window.NutriCardGenerator.resolveMealImageSource(this.currentMeal.beforeImage, false);
      window.NutriCardGenerator.downloadShareCard({
        mode: 'pre',
        mealTitle: this.currentMeal.title,
        beforeImgSrc: beforeSrc,
        afterImgSrc: null,
        totals
      });
      this.showToast('식단·운동 인증 카드(PNG)가 다운로드되었습니다.');
    });

    document.getElementById('btn-copy-share-url')?.addEventListener('click', () => {
      this.copyShareLink();
    });

    const searchInput = document.getElementById('inline-mfds-search');
    if (searchInput) {
      this.renderInlineMfdsUi();
      const triggerSearch = (q, page = 1) => this.executeInlineMfdsSearch(q, page);
      document.getElementById('btn-inline-mfds-go')?.addEventListener('click', () => {
        triggerSearch(searchInput.value, 1);
      });
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          triggerSearch(searchInput.value, 1);
        }
      });
      searchInput.addEventListener('input', (e) => {
        clearTimeout(this.inlineSearchState.debounceTimer);
        const val = e.target.value;
        this.inlineSearchState.query = val;
        this.inlineSearchState.debounceTimer = setTimeout(() => {
          if (val.trim().length >= 1) triggerSearch(val, 1);
          else {
            this.inlineSearchState.data = null;
            this.inlineSearchState.error = null;
            this.renderInlineMfdsUi();
          }
        }, 380);
      });
    }

    // 보존해 둔 스크롤 위치 즉시 복원
    sidePanel.scrollTop = prevPanelScroll;
    const nextMenuList = sidePanel.querySelector('.menu-items-scroll');
    if (nextMenuList) nextMenuList.scrollTop = prevMenuListScroll;
  }

  renderPinLeaderLines() {
    const svg = document.getElementById('meal-leaders-svg');
    if (!svg) return;

    svg.innerHTML = this.currentMeal.pins.map(pin => `
      <line class="leader-line"
            x1="${pin.nodeX}%"
            y1="${pin.nodeY}%"
            x2="${pin.labelX}%"
            y2="${pin.labelY}%" />
    `).join('');
  }

  /**
   * 핀 라벨, 팝오버, 원형 노드의 2D 위치 이동 및 분량 조절 바인딩
   */
  // 사진 폭이 좁은 1280 화면에서도 팝오버가 사진 밖으로 잘리지 않도록 실제 크기를 재서 안쪽으로 민다
  fitPinPopovers() {
    const stage = document.getElementById('meal-photo-stage');
    if (!stage) return;
    const box = stage.getBoundingClientRect();
    stage.querySelectorAll('.pin-context-popover').forEach(pop => {
      pop.style.translate = '0 0';
      const r = pop.getBoundingClientRect();
      const pad = 8;
      let dx = 0, dy = 0;
      if (r.left < box.left + pad) dx = box.left + pad - r.left;
      else if (r.right > box.right - pad) dx = box.right - pad - r.right;
      if (r.top < box.top + pad) dy = box.top + pad - r.top;
      else if (r.bottom > box.bottom - pad) dy = box.bottom - pad - r.bottom;
      pop.style.translate = `${Math.round(dx)}px ${Math.round(dy)}px`;
    });
  }

  bindPinInteractions() {
    const stage = document.getElementById('meal-photo-stage');
    const pinsLayer = document.getElementById('meal-pins-layer');
    if (!stage || !pinsLayer) return;
    this.fitPinPopovers();

    // 0. 사진 빈 영역 클릭 시 열린 팝오버 닫기
    stage.onclick = (e) => {
      if (e.target === stage || e.target.id === 'meal-stage-photo' || e.target.id === 'meal-pins-layer') {
        if (this.currentMeal.selectedPinId !== null) {
          this.currentMeal.selectedPinId = null;
          this.renderMealSplitView();
        }
      }
    };

    // 1. < > 버튼 클릭 시 분량 조절
    pinsLayer.querySelectorAll('.pin-step-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const dir = Number(btn.dataset.stepDir);
        const pinId = btn.dataset.pinId;
        this.stepSelectedPinGrams(dir, pinId);
      });
    });

    // 2. 다크 필 라벨(.food-pin-pill) 및 팝오버 카드(.pin-context-popover) 2D 자유 드래그 이동
    const attachClusterDrag = (handleEl, pinId, toggleSelectOnClick) => {
      handleEl.addEventListener('mousedown', (e) => {
        // 버튼, 슬라이더, 인풋 클릭 시에는 드래그 시작 제외
        if (e.target.closest('button') || e.target.closest('input')) return;
        e.stopPropagation();

        const pin = this.currentMeal.pins.find(p => p.id === pinId);
        const clusterEl = pinsLayer.querySelector(`[data-cluster-pin-id="${pinId}"]`);
        if (!pin || !clusterEl) return;

        // 드래그 시작 즉시 최상단 레이어로 올림
        pinsLayer.querySelectorAll('.food-pin-cluster').forEach(c => c.classList.remove('active'));
        clusterEl.classList.add('active');

        const rect = stage.getBoundingClientRect();
        const startClientX = e.clientX;
        const startClientY = e.clientY;
        const startLabelX = pin.labelX;
        const startLabelY = pin.labelY;
        let hasDragged = false;

        const onMove = (moveEvent) => {
          const dxPx = moveEvent.clientX - startClientX;
          const dyPx = moveEvent.clientY - startClientY;
          if (Math.abs(dxPx) > 3 || Math.abs(dyPx) > 3) {
            hasDragged = true;
          }
          if (!hasDragged) return;

          const nextX = Math.max(8, Math.min(92, startLabelX + (dxPx / rect.width) * 100));
          const nextY = Math.max(8, Math.min(92, startLabelY + (dyPx / rect.height) * 100));
          pin.labelX = Number(nextX.toFixed(1));
          pin.labelY = Number(nextY.toFixed(1));

          // DOM 재생성 없이 즉시 좌표 반영하여 60fps 부드러운 이동 보장
          clusterEl.style.left = `${pin.labelX}%`;
          clusterEl.style.top = `${pin.labelY}%`;

          const popoverEl = clusterEl.querySelector('.pin-context-popover');
          if (popoverEl) {
            popoverEl.classList.toggle('open-upward', pin.labelY > 54);
            popoverEl.classList.toggle('align-left', pin.labelX < 22);
            popoverEl.classList.toggle('align-right', pin.labelX > 78);
            this.fitPinPopovers();
          }

          this.renderPinLeaderLines();
        };

        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);

          if (!hasDragged && toggleSelectOnClick) {
            this.currentMeal.selectedPinId = (this.currentMeal.selectedPinId === pinId) ? null : pinId;
            this.renderMealSplitView();
          } else if (hasDragged) {
            this.currentMeal.selectedPinId = pinId;
            this.renderMealSplitView();
          }
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });
    };

    pinsLayer.querySelectorAll('.food-pin-pill').forEach(pill => {
      attachClusterDrag(pill, pill.dataset.pillPinId, true);
    });

    pinsLayer.querySelectorAll('.pin-context-popover').forEach(popover => {
      attachClusterDrag(popover, popover.dataset.popoverPinId, false);
    });

    // 3. 원형 타겟 노드(.food-node-halo) 2D 드래그 이동
    pinsLayer.querySelectorAll('.food-node-halo').forEach(node => {
      node.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        const pinId = node.dataset.nodePinId;
        const pin = this.currentMeal.pins.find(p => p.id === pinId);
        if (!pin) return;
        this.currentMeal.selectedPinId = pinId;

        const rect = stage.getBoundingClientRect();
        const onMove = (moveEvent) => {
          const nx = Math.max(4, Math.min(96, ((moveEvent.clientX - rect.left) / rect.width) * 100));
          const ny = Math.max(4, Math.min(96, ((moveEvent.clientY - rect.top) / rect.height) * 100));
          pin.nodeX = Number(nx.toFixed(1));
          pin.nodeY = Number(ny.toFixed(1));
          node.style.left = `${pin.nodeX}%`;
          node.style.top = `${pin.nodeY}%`;
          this.renderPinLeaderLines();
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          this.renderMealSplitView();
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });
    });

    // 4. 팝오버 내부 컨트롤 이벤트
    pinsLayer.querySelectorAll('[data-close-popover]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.currentMeal.selectedPinId = null;
        this.renderMealSplitView();
      });
    });

    pinsLayer.querySelectorAll('[data-gram-slider-pin]').forEach(slider => {
      slider.addEventListener('input', (e) => {
        e.stopPropagation();
        const pinId = slider.dataset.gramSliderPin;
        const pin = this.currentMeal.pins.find(p => p.id === pinId);
        if (!pin) return;
        pin.grams = Number(e.target.value);

        // 슬라이더 드래그 중 DOM 파괴 없이 수치와 우측 패널만 즉시 업데이트
        const cluster = pinsLayer.querySelector(`[data-cluster-pin-id="${pinId}"]`);
        if (cluster) {
          const gramText = cluster.querySelector('.pin-gram-text');
          if (gramText) gramText.textContent = `${pin.grams}g`;
          const valLabel = cluster.querySelector(`[data-slider-val-label="${pinId}"]`);
          if (valLabel) valLabel.textContent = `${pin.grams}g`;
        }
        const totals = window.nutriVisionService.calculateMealTotals(this.currentMeal.pins);
        this.renderRightSideDashboard(totals);
      });

      slider.addEventListener('change', () => {
        this.renderMealSplitView();
      });
    });

    pinsLayer.querySelectorAll('[data-toggle-fried]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.togglePinFried(btn.dataset.toggleFried);
      });
    });

    pinsLayer.querySelectorAll('[data-portion-pin]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setPinGrams(btn.dataset.portionPin, Number(btn.dataset.portionGrams));
      });
    });

    pinsLayer.querySelectorAll('[data-cook-pin]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setPinCookingMode(btn.dataset.cookPin, btn.dataset.cookMode);
      });
    });

    pinsLayer.querySelectorAll('[data-del-pin]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deletePin(btn.dataset.delPin);
      });
    });

    pinsLayer.querySelectorAll('[data-swap-pin]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openFoodSearchModal(btn.dataset.swapPin);
      });
    });
  }

  addFoodPinToPhoto(foodId, pos = null) {
    const food = window.MFDS_FOOD_DB.find(f => f.id === foodId) || window.MFDS_FOOD_DB[0];
    const nodeX = pos ? pos.x : 48 + Math.round((Math.random() - 0.5) * 24);
    const nodeY = pos ? pos.y : 48 + Math.round((Math.random() - 0.5) * 24);
    const labelX = Math.max(18, Math.min(80, nodeX + 12));
    const labelY = Math.max(18, Math.min(82, nodeY - 14));

    const newPin = {
      id: 'pin-' + Date.now(),
      foodId: food.id,
      grams: food.standardServingG,
      cookingMode: 'standard',
      isFriedOrStirFried: false,
      nodeX,
      nodeY,
      labelX,
      labelY,
      leftoverRatio: 0,
      leftoverReason: '100% 섭취 기준'
    };

    this.currentMeal.pins.push(newPin);
    this.currentMeal.selectedPinId = newPin.id;
    this.showToast(`'${food.fullName}' 핀이 사진에 추가되었습니다.`);
    this.renderMealSplitView();
  }

  /* ========================================================================
     그릇 형태 자동 분류 및 인터랙티브 수직 조절 SVG 생성
     - rice: 원형 그릇 (밥/덮밥/포케/요거트)
     - side: 납작한 그릇 (반찬/구이/볶음/분식)
     - soup: 국 높이 (국/찌개/탕/면류)
     - drink: 컵 형태 (음료/커피/주스/우유)
     ======================================================================== */
  getDishVesselMeta(pin, food) {
    const VESSEL_CATALOG = {
      rice:  { type: 'rice',  label: '원형 그릇', yTop: 18, yBottom: 92, xMin: 33, xMax: 107 },
      side:  { type: 'side',  label: '납작한 그릇', yTop: 34, yBottom: 84, xMin: 18, xMax: 122 },
      soup:  { type: 'soup',  label: '국 높이',   yTop: 26, yBottom: 90, xMin: 28, xMax: 112 },
      drink: { type: 'drink', label: '컵',       yTop: 18, yBottom: 93, xMin: 44, xMax: 96 }
    };

    if (pin && pin.vesselTypeOverride && VESSEL_CATALOG[pin.vesselTypeOverride]) {
      return VESSEL_CATALOG[pin.vesselTypeOverride];
    }

    const displayName = window.nutriVisionService.getFoodDisplayName(food) || '';
    const rawName = (food && (food.originalName || food.name)) || '';
    const combined = `${displayName} ${rawName} ${(food && food.category) || ''}`;
    const isMl = Boolean(food && food.basis && food.basis.basisUnit === 'mL');

    if (/(음료|주스|쥬스|커피|라떼|아메리카노|콜라|사이다|우유|두유|에이드|스무디|쉐이크|요구르트|맥주|소주|와인|탄산|밀크티|녹차|홍차|아이스티|drink|juice|coffee|latte|tea|milk|soda|cola|smoothie|beer|beverage|water)/i.test(combined) || (isMl && !food.isSoup && !/(국|찌개|탕|스프|수프)/.test(combined))) {
      return VESSEL_CATALOG.drink;
    }
    if ((food && food.isSoup) || /(국|찌개|탕|전골|스프|수프|라면|우동|짬뽕|국수|냉면|칼국수|soup|stew|broth|ramen|noodle|jjigae)/i.test(combined)) {
      return VESSEL_CATALOG.soup;
    }
    if (/(밥|라이스|덮밥|비빔밥|볶음밥|김밥|주먹밥|죽|리조또|포케|샐러드|요거트|그릭|rice|bowl|poke|porridge|risotto|yogurt|oatmeal)/i.test(combined)) {
      return VESSEL_CATALOG.rice;
    }
    return VESSEL_CATALOG.side;
  }

  buildDishVesselSvg(meta, eatenPercent, clipId) {
    const pct = Math.max(0, Math.min(100, Number(eatenPercent) || 0));
    const range = meta.yBottom - meta.yTop;
    const fillH = Number(((range * pct) / 100).toFixed(1));
    const fillY = Number((meta.yBottom - fillH).toFixed(1));
    const midY = Number(((meta.yTop + meta.yBottom) / 2).toFixed(1));
    const q1Y = Number((meta.yBottom - range * 0.25).toFixed(1));
    const q3Y = Number((meta.yBottom - range * 0.75).toFixed(1));

    let clipShape = '';
    let backShell = '';
    let frontDetail = '';

    if (meta.type === 'rice') {
      clipShape = `<circle cx="70" cy="55" r="37" />`;
      backShell = `
        <circle cx="70" cy="55" r="42" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2.2" />
        <circle cx="70" cy="55" r="37" fill="#F4F7FB" stroke="#E2E8F0" stroke-width="1.2" />
      `;
      frontDetail = `
        <circle cx="70" cy="55" r="37" fill="none" stroke="rgba(148, 163, 184, 0.35)" stroke-width="1.2" />
      `;
    } else if (meta.type === 'side') {
      clipShape = `<path d="M 18 58 Q 20 82, 70 82 Q 120 82, 122 58 Q 112 34, 70 34 Q 28 34, 18 58 Z" />`;
      backShell = `
        <path d="M 18 58 Q 28 34, 70 34 Q 112 34, 122 58" fill="#F4F7FB" stroke="#E2E8F0" stroke-width="1.2" stroke-dasharray="3 3" />
        <path d="M 12 60 Q 14 86, 70 86 Q 126 86, 128 60 L 122 52 Q 70 47, 18 52 Z" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2.2" stroke-linejoin="round" />
        <line x1="46" y1="89" x2="94" y2="89" stroke="#94A3B8" stroke-width="2.4" stroke-linecap="round" />
      `;
      frontDetail = `
        <path d="M 14 59 Q 70 67, 126 59" fill="none" stroke="rgba(148, 163, 184, 0.45)" stroke-width="1.4" />
      `;
    } else if (meta.type === 'soup') {
      clipShape = `<path d="M 26 24 L 30 64 Q 34 90, 70 90 Q 106 90, 110 64 L 114 24 Z" />`;
      backShell = `
        <path d="M 24 24 L 28 64 Q 32 92, 70 92 Q 108 92, 112 64 L 116 24 Z" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2.2" stroke-linejoin="round" />
        <ellipse cx="70" cy="24" rx="46" ry="6.5" fill="#F4F7FB" stroke="#CBD5E1" stroke-width="2" />
        <line x1="48" y1="95" x2="92" y2="95" stroke="#94A3B8" stroke-width="2.4" stroke-linecap="round" />
      `;
      frontDetail = `
        <path d="M 24 24 L 28 64 Q 32 92, 70 92 Q 108 92, 112 64 L 116 24" fill="none" stroke="#CBD5E1" stroke-width="2.2" />
        <ellipse cx="70" cy="24" rx="46" ry="6.5" fill="none" stroke="#CBD5E1" stroke-width="2" />
      `;
    } else {
      // drink (컵 형태)
      clipShape = `<path d="M 42 18 L 49 91 Q 70 94.5, 91 91 L 98 18 Z" />`;
      backShell = `
        <path d="M 40 16 L 47 92 Q 70 96, 93 92 L 100 16 Z" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2.2" stroke-linejoin="round" />
        <ellipse cx="70" cy="16" rx="30" ry="4.8" fill="#F4F7FB" stroke="#CBD5E1" stroke-width="2" />
      `;
      frontDetail = `
        <line x1="50" y1="26" x2="54" y2="83" stroke="rgba(255, 255, 255, 0.65)" stroke-width="2.6" stroke-linecap="round" />
        <path d="M 40 16 L 47 92 Q 70 96, 93 92 L 100 16" fill="none" stroke="#CBD5E1" stroke-width="2.2" />
        <ellipse cx="70" cy="16" rx="30" ry="4.8" fill="none" stroke="#CBD5E1" stroke-width="2" />
      `;
    }

    const tickX = Math.min(132, meta.xMax + 9);
    const levelOpacity = pct > 0 && pct < 100 ? '1' : '0.85';

    return `
      <svg class="vessel-svg" viewBox="0 0 140 110" aria-label="${meta.label} ${pct}% 섭취">
        <defs>
          <clipPath id="${clipId}">
            ${clipShape}
          </clipPath>
        </defs>

        ${backShell}

        <!-- 먹은 양 푸른 채움 영역 (완식=100%, 미섭취=0%) -->
        <g clip-path="url(#${clipId})">
          <rect data-vessel-fill x="0" y="${fillY}" width="140" height="${pct > 0 ? fillH + 10 : 0}" fill="rgba(49, 130, 246, 0.78)" />
          <line data-vessel-surface x1="0" y1="${fillY}" x2="140" y2="${fillY}" stroke="#1B64DA" stroke-width="2" opacity="${pct > 0 ? '0.9' : '0'}" />
        </g>

        ${frontDetail}

        <!-- 우측 눈금(25% / 50% / 75%) -->
        <line x1="${tickX - 3}" y1="${q3Y}" x2="${tickX + 2}" y2="${q3Y}" stroke="#CBD5E1" stroke-width="1.3" stroke-linecap="round" />
        <line x1="${tickX - 4}" y1="${midY}" x2="${tickX + 3}" y2="${midY}" stroke="#94A3B8" stroke-width="1.5" stroke-linecap="round" />
        <line x1="${tickX - 3}" y1="${q1Y}" x2="${tickX + 2}" y2="${q1Y}" stroke="#CBD5E1" stroke-width="1.3" stroke-linecap="round" />

        <!-- 수직 드래그 기준선 & 핸들 -->
        <line data-vessel-level-line x1="${meta.xMin}" y1="${fillY}" x2="${tickX}" y2="${fillY}"
              stroke="#3182F6" stroke-width="1.6" stroke-dasharray="3 3" opacity="${levelOpacity}" />
        <circle data-vessel-handle cx="${tickX}" cy="${fillY}" r="6"
                fill="#FFFFFF" stroke="#3182F6" stroke-width="2.6" />
      </svg>
    `;
  }

  /* ========================================================================
     식사 사진 좌측 상단 끼니(아침/점심/저녁) 선택 바 & 우측 가로 배치 잔반 사진 박스
     ======================================================================== */
  renderMealSlotBar() {
    const slotBar = document.getElementById('meal-slot-bar');
    if (!slotBar) return;

    const mealSlots = [
      { id: 'morning', label: '아침' },
      { id: 'lunch',   label: '점심' },
      { id: 'dinner',  label: '저녁' }
    ];

    slotBar.innerHTML = `
      <div class="ba-slot-pills">
        ${mealSlots.map(s => `
          <button type="button" class="ba-slot-pill ${this.baMealSlot === s.id ? 'active' : ''}" data-meal-slot="${s.id}">
            ${s.label}
          </button>
        `).join('')}
      </div>
    `;

    slotBar.querySelectorAll('[data-meal-slot]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.baMealSlot = btn.dataset.mealSlot;
        this.renderMealSlotBar();
        const totals = window.nutriVisionService.calculateMealTotals(this.currentMeal.pins);
        this.renderRightSideDashboard(totals);
      });
    });
  }

  renderBeforeAfterView() {
    this.renderMealSlotBar();

    const boxEl = document.getElementById('meal-leftover-box');
    if (!boxEl) return;

    const totals = window.nutriVisionService.calculateMealTotals(this.currentMeal.pins);
    const hasLeftoverPhoto = Boolean(this.currentMeal.hasLeftoverPhoto);
    const hasSaved = totals.savedKcal > 0;
    const afterSrc = this.currentMeal.uploadedAfterUrl || null;
    const openAfterUpload = () => document.getElementById('hidden-after-file-input')?.click();

    // 1. '직접 입력하기' 활성화 상태: 잔반 박스 내부를 2열 그릇 수직 드래그 격자로 전환
    if (this.manualLeftoverOpen) {
      boxEl.className = 'meal-leftover-box manual-open';
      boxEl.innerHTML = `
        <div class="manual-leftover-stage-head">
          <div>
            <div class="manual-leftover-stage-title">직접 입력하기</div>
            <div class="manual-leftover-stage-sub">그릇을 위아래로 드래그해서 먹은 양을 조절하세요</div>
          </div>
          <div class="manual-leftover-head-btns">
            <button type="button" class="dock-change-photo-btn" id="btn-upload-after-photo">
              ${afterSrc ? '사진 변경' : '사진 추가'}
            </button>
            <button type="button" class="leftover-manual-toggle-btn open" id="btn-toggle-manual-leftover">닫기</button>
          </div>
        </div>

        <div class="leftover-vessels-grid ${totals.dishes.length === 1 ? 'single-dish' : ''}">
          ${totals.dishes.map((d, idx) => {
            const pin = this.currentMeal.pins.find(p => p.id === d.pinId);
            const meta = this.getDishVesselMeta(pin, d.food);
            const eatenPercent = Math.max(0, Math.min(100, 100 - d.leftoverPercent));
            const clipId = `vessel-clip-${idx}-${String(d.pinId).replace(/[^a-zA-Z0-9_-]/g, '')}`;
            const pctLabel = d.leftoverPercent === 0
              ? '100% 완식'
              : eatenPercent === 0
                ? '0% 섭취'
                : `${eatenPercent}% 섭취`;
            return `
              <div class="vessel-card" data-vessel-card="${d.pinId}">
                <div class="vessel-card-head">
                  <span class="vessel-dish-name" title="${this.escapeHtml(window.nutriVisionService.getFoodDisplayName(d.food))}">
                    ${this.escapeHtml(window.nutriVisionService.getFoodDisplayName(d.food))}
                  </span>
                </div>
                <div class="vessel-stage"
                     data-vessel-pin-id="${d.pinId}"
                     data-y-top="${meta.yTop}"
                     data-y-bottom="${meta.yBottom}">
                  ${this.buildDishVesselSvg(meta, eatenPercent, clipId)}
                </div>
                <div class="vessel-card-foot">
                  <span class="vessel-pct-text ${d.leftoverPercent >= 50 ? 'saved' : ''}" data-vessel-pct>${pctLabel}</span>
                  <span class="vessel-kcal-sub" data-vessel-kcal>${d.netGrams}g · ${Math.round(d.net.kcal)} kcal</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;

      document.getElementById('btn-upload-after-photo')?.addEventListener('click', openAfterUpload);
      document.getElementById('btn-toggle-manual-leftover')?.addEventListener('click', () => {
        this.manualLeftoverOpen = false;
        this.renderBeforeAfterView();
        if (this.mealDetailExpanded) {
          this.renderRightSideDashboard(window.nutriVisionService.calculateMealTotals(this.currentMeal.pins));
        }
      });

      // 그릇 위아래 수직 드래그/클릭 (60fps 제자리 갱신 + 우측 정보 창 실시간 동기화)
      boxEl.querySelectorAll('[data-vessel-pin-id]').forEach(stage => {
        const pinId = stage.dataset.vesselPinId;
        const yTop = Number(stage.dataset.yTop) || 18;
        const yBottom = Number(stage.dataset.yBottom) || 92;
        const range = yBottom - yTop;
        const cardEl = stage.closest('.vessel-card');

        const applyPointerPos = (clientX, clientY) => {
          const pin = this.currentMeal.pins.find(p => p.id === pinId);
          if (!pin) return;

          let svgY;
          const svgEl = stage.querySelector('.vessel-svg');
          if (svgEl && typeof svgEl.createSVGPoint === 'function' && typeof svgEl.getScreenCTM === 'function') {
            const ctm = svgEl.getScreenCTM();
            if (ctm) {
              const pt = svgEl.createSVGPoint();
              pt.x = clientX;
              pt.y = clientY;
              svgY = pt.matrixTransform(ctm.inverse()).y;
            }
          }
          if (!Number.isFinite(svgY)) {
            const rect = stage.getBoundingClientRect();
            if (rect.height <= 0) return;
            svgY = ((clientY - rect.top) / rect.height) * 110;
          }

          const rawRatio = (yBottom - svgY) / range;
          const eatenPercent = Math.max(0, Math.min(100, Math.round((rawRatio * 100) / 5) * 5));
          const leftoverPercent = 100 - eatenPercent;
          pin.leftoverRatio = leftoverPercent / 100.0;

          // 1. SVG 채움·수위선·핸들 제자리 갱신
          const fillH = Number(((range * eatenPercent) / 100).toFixed(1));
          const fillY = Number((yBottom - fillH).toFixed(1));
          const fillRect = stage.querySelector('[data-vessel-fill]');
          if (fillRect) {
            fillRect.setAttribute('y', String(fillY));
            fillRect.setAttribute('height', String(eatenPercent > 0 ? fillH + 10 : 0));
          }
          const surfLine = stage.querySelector('[data-vessel-surface]');
          if (surfLine) {
            surfLine.setAttribute('y1', String(fillY));
            surfLine.setAttribute('y2', String(fillY));
            surfLine.setAttribute('opacity', eatenPercent > 0 ? '0.9' : '0');
          }
          const levelLine = stage.querySelector('[data-vessel-level-line]');
          if (levelLine) {
            levelLine.setAttribute('y1', String(fillY));
            levelLine.setAttribute('y2', String(fillY));
          }
          const handle = stage.querySelector('[data-vessel-handle]');
          if (handle) {
            handle.setAttribute('cy', String(fillY));
          }

          // 2. 그릇 카드 & 우측 정보 창 수치 실시간 동기화
          const liveTotals = window.nutriVisionService.calculateMealTotals(this.currentMeal.pins);
          const liveDish = liveTotals.dishes.find(item => item.pinId === pinId);
          if (cardEl && liveDish) {
            const pctEl = cardEl.querySelector('[data-vessel-pct]');
            if (pctEl) {
              pctEl.textContent = leftoverPercent === 0
                ? '100% 완식'
                : eatenPercent === 0
                  ? '0% 섭취'
                  : `${eatenPercent}% 섭취`;
              pctEl.classList.toggle('saved', leftoverPercent >= 50);
            }
            const kcalEl = cardEl.querySelector('[data-vessel-kcal]');
            if (kcalEl) {
              kcalEl.textContent = `${liveDish.netGrams}g · ${Math.round(liveDish.net.kcal)} kcal`;
            }
          }

          const rightPanel = document.getElementById('meal-right-dashboard');
          if (rightPanel) {
            const liveLeftoverPct = liveTotals.initial.kcal > 0
              ? Math.max(0, Math.min(100, Math.round((liveTotals.savedKcal / liveTotals.initial.kcal) * 100)))
              : 0;
            const liveEatenPct = Math.max(0, Math.min(100, 100 - liveLeftoverPct));
            const setTxt = (sel, txt) => {
              const el = rightPanel.querySelector(sel);
              if (el) el.textContent = txt;
            };
            const setW = (sel, pct) => {
              const el = rightPanel.querySelector(sel);
              if (el) el.style.width = `${pct}%`;
            };
            setTxt('[data-sum-kcal]', liveTotals.net.kcal.toLocaleString());
            setTxt('[data-sum-carbs]', `${liveTotals.net.carbs}`);
            setTxt('[data-sum-protein]', `${liveTotals.net.protein}`);
            setTxt('[data-sum-fat]', `${liveTotals.net.fat}`);
            setTxt('[data-sum-eaten-pct]', `${liveEatenPct}`);
            setW('[data-sum-eaten-bar]', liveEatenPct);
            setW('[data-sum-carbs-bar]', Math.min(100, Math.max(8, Math.round((liveTotals.net.carbs / 130) * 100))));
            setW('[data-sum-protein-bar]', Math.min(100, Math.max(8, Math.round((liveTotals.net.protein / 85) * 100))));
            setW('[data-sum-fat-bar]', Math.min(100, Math.max(8, Math.round((liveTotals.net.fat / 60) * 100))));
          }
        };

        let isDragging = false;
        stage.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          isDragging = true;
          cardEl?.classList.add('dragging');
          try { stage.setPointerCapture(e.pointerId); } catch (_) {}
          applyPointerPos(e.clientX, e.clientY);
        });

        stage.addEventListener('pointermove', (e) => {
          if (!isDragging) return;
          e.preventDefault();
          applyPointerPos(e.clientX, e.clientY);
        });

        const finishDrag = (e) => {
          if (!isDragging) return;
          isDragging = false;
          cardEl?.classList.remove('dragging');
          try { stage.releasePointerCapture(e.pointerId); } catch (_) {}
          const updatedTotals = window.nutriVisionService.calculateMealTotals(this.currentMeal.pins);
          this.renderRightSideDashboard(updatedTotals);
        };
        stage.addEventListener('pointerup', finishDrag);
        stage.addEventListener('pointercancel', finishDrag);
      });
      return;
    }

    // 2. 잔반 사진이 등록된 상태: 식사 사진과 가로 나란히 잔반 사진 표시 + 변경/직접 입력 버튼
    if (afterSrc) {
      boxEl.className = 'meal-leftover-box';
      boxEl.innerHTML = `
        <div class="leftover-photo-preview-wrap" id="ba-after-placeholder-trigger" title="눌러서 잔반 사진 변경">
          <img src="${afterSrc}" alt="식후 잔반" />
          <div class="ba-photo-badge after">식후</div>
        </div>
        <div class="leftover-photo-footer">
          <div class="leftover-photo-footer-btns">
            <button type="button" class="dock-change-photo-btn" id="btn-upload-after-photo">잔반 사진 변경</button>
            <button type="button" class="leftover-manual-toggle-btn" id="btn-toggle-manual-leftover">직접 입력하기</button>
          </div>
        </div>
      `;
    } else {
      // 3. 기본 상태 (잔반 사진 미등록): '사진 추가하기' 와 '직접 입력하기' 버튼을 박스 안에 배치
      boxEl.className = 'meal-leftover-box empty-box';
      boxEl.innerHTML = `
        <div class="leftover-box-dropzone" id="ba-after-placeholder-trigger" role="button" tabindex="0">
          <div class="leftover-box-plus">+</div>
          <div class="leftover-box-title">잔반 사진</div>
          <div class="leftover-box-sub">다 먹고 사진을 찍으면 얼마나 덜 운동해도 되는지 알려 드려요</div>
        </div>
        <div class="leftover-box-actions">
          <button type="button" class="btn-primary-blue" id="btn-upload-after-photo">
            <span>사진 추가하기</span>
          </button>
          <button type="button" class="leftover-manual-toggle-btn" id="btn-toggle-manual-leftover">
            직접 입력하기
          </button>
        </div>
      `;
    }

    document.getElementById('ba-after-placeholder-trigger')?.addEventListener('click', openAfterUpload);
    document.getElementById('btn-upload-after-photo')?.addEventListener('click', openAfterUpload);
    document.getElementById('btn-toggle-manual-leftover')?.addEventListener('click', () => {
      this.manualLeftoverOpen = true;
      this.renderBeforeAfterView();
      if (this.mealDetailExpanded) {
        this.renderRightSideDashboard(window.nutriVisionService.calculateMealTotals(this.currentMeal.pins));
      }
    });
  }
  escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  formatNutrientVal(val, unit = '') {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '-';
    const rounded = Math.round(Number(val) * 10) / 10;
    return `${rounded}${unit}`;
  }

  getModificationSummary() {
    const orig = this.currentMeal?.originalAnalysis;
    if (!orig || !Array.isArray(orig.pins)) {
      return { isModified: false, modifiedCount: 0, addedCount: 0 };
    }
    const modifiedCount = this.currentMeal.pins.filter(p => p.isUserModified).length;
    const addedCount = this.currentMeal.pins.filter(p => p.isUserAdded).length;
    const deletedCount = Math.max(0, orig.pins.length - (this.currentMeal.pins.length - addedCount));
    const isModified = modifiedCount > 0 || addedCount > 0 || deletedCount > 0;
    return { isModified, modifiedCount, addedCount, deletedCount };
  }

  restoreOriginalAnalysis() {
    const orig = this.currentMeal?.originalAnalysis;
    if (!orig || !Array.isArray(orig.pins)) return;
    this.currentMeal.pins = JSON.parse(JSON.stringify(orig.pins));
    this.currentMeal.title = orig.title || this.currentMeal.title;
    this.currentMeal.selectedPinId = this.currentMeal.pins[0]?.id || null;
    this.renderMealSplitView();
    this.renderBeforeAfterView();
    this.showToast('원본 분석 결과로 복원되었습니다.');
  }

  /**
   * 메뉴 수정: 기존 추정 중량(pin.grams)을 그대로 유지한 채
   * 식약처 DB에서 선택한 식품의 기준량에 맞춰 영양성분 재계산
   */
  replacePinWithMfdsApiFood(pinId, mfdsItem) {
    const pin = this.currentMeal.pins.find(p => p.id === pinId);
    if (!pin || !mfdsItem) return;

    const customFood = window.nutriVisionService.buildCustomFoodFromMfdsApi(mfdsItem);
    const preservedGrams = pin.grams; // 기존 추정 중량 반드시 유지!

    pin.foodId = customFood.id;
    pin.customFood = customFood;
    pin.source = 'MFDS_API';
    pin.isUserModified = true;
    pin.grams = preservedGrams;
    this.currentMeal.selectedPinId = pin.id;

    if (!customFood.nutritionCalculable) {
      this.showToast(`'${customFood.name}'(으)로 교체됨 — 기준량/단위가 불명확해 자동 계산에서 제외됩니다.`);
    } else {
      const unitStr = customFood.basis?.basisUnit === 'mL' ? 'mL' : 'g';
      this.showToast(`'${customFood.name}'(으)로 교체 완료 (기존 중량 ${preservedGrams}${unitStr} 유지 · ${customFood.basis.raw} 기준 재계산)`);
    }
    this.renderMealSplitView();
    this.renderBeforeAfterView();
  }

  /**
   * 메뉴 추가: 식약처 DB에서 선택한 식품 + 사용자가 입력한 중량으로 새 핀 추가
   */
  addMfdsApiFoodPin(mfdsItem, inputGrams) {
    if (!mfdsItem) return;
    const customFood = window.nutriVisionService.buildCustomFoodFromMfdsApi(mfdsItem);
    const grams = Math.max(5, Math.round(Number(inputGrams) || customFood.standardServingG || 100));

    const count = this.currentMeal.pins.length;
    const nodeX = Math.max(15, Math.min(85, 30 + (count % 3) * 20));
    const nodeY = Math.max(18, Math.min(82, 34 + Math.floor(count / 3) * 22));
    const labelX = Math.max(16, Math.min(82, nodeX + (nodeX < 50 ? -8 : 8)));
    const labelY = Math.max(16, Math.min(84, nodeY + (count % 2 === 0 ? -15 : 15)));

    const newPin = {
      id: 'pin-mfds-' + Date.now(),
      foodId: customFood.id,
      customFood,
      grams,
      cookingMode: 'standard',
      isFriedOrStirFried: false,
      nodeX,
      nodeY,
      labelX,
      labelY,
      leftoverRatio: 0,
      leftoverReason: '식약처 DB 메뉴 추가',
      source: 'MFDS_API',
      isUserAdded: true
    };

    this.currentMeal.pins.push(newPin);
    this.currentMeal.selectedPinId = newPin.id;

    const unitStr = customFood.basis?.basisUnit === 'mL' ? 'mL' : 'g';
    if (!customFood.nutritionCalculable) {
      this.showToast(`'${customFood.name}' 추가됨 — 기준량/단위 불명확으로 총합 계산에서 제외됩니다.`);
    } else {
      this.showToast(`'${customFood.name}' (${grams}${unitStr}) 메뉴가 식단에 추가되었습니다.`);
    }
    this.renderMealSplitView();
    this.renderBeforeAfterView();
  }

  buildMfdsFoodCardHtml(f, actionLabel, dataAttrName) {
    const n = f.nutrientsAtBasis || {};
    const basisText = f.basis?.unitSupported
      ? `${f.basis.raw} 기준${f.basis.basisType === 'per_100g' || f.basis.basisType === 'per_100ml' ? '' : ' (1회 제공량)'}`
      : `기준량 불명확(${f.basis?.raw || '미기재'})`;
    const refText = f.referenceServingG ? ` · 참고중량 ${f.referenceServingG}${f.basis?.basisUnit || 'g'}` : '';
    const makerText = f.makerName ? ` · ${this.escapeHtml(f.makerName)}` : '';
    const warnBadge = !f.nutritionCalculable
      ? `<span style="font-size:10.5px; font-weight:800; color:#DC2626; background:#FEE2E2; padding:1px 6px; border-radius:5px; margin-left:4px;">계산 불가(${(f.missingFields || []).join(', ')})</span>`
      : '';

    return `
      <div style="padding:11px 13px; border-radius:12px; border:1px solid #E2E8F0; background:#FFFFFF; display:flex; justify-content:space-between; align-items:center; gap:10px; cursor:pointer;"
           ${dataAttrName}="${this.escapeHtml(f.id)}">
        <div style="min-width:0; flex:1;">
          <div style="font-size:14.5px; font-weight:800; color:#191F28; line-height:1.35;">
            ${this.escapeHtml(f.name)}
            <small style="color:#58667E; font-weight:600;">(${this.escapeHtml(f.category || f.dbGroup || '식약처')}${makerText})</small>
            ${warnBadge}
          </div>
          <div style="font-size:12px; color:#475569; margin-top:3px;">
            <strong style="color:#2E6BF0;">${this.escapeHtml(basisText)}</strong>${this.escapeHtml(refText)} ·
            열량 <strong>${this.formatNutrientVal(n.kcal, ' kcal')}</strong> ·
            탄 ${this.formatNutrientVal(n.carbs, 'g')} ·
            단 ${this.formatNutrientVal(n.protein, 'g')} ·
            지 ${this.formatNutrientVal(n.fat, 'g')}
          </div>
        </div>
        <span style="color:#2E6BF0; font-weight:800; font-size:13px; white-space:nowrap;">${actionLabel}</span>
      </div>
    `;
  }

  /* ========================================================================
     모달 관리 (Rate Limit & 식약처 Open API 실시간 검색 모달)
     ======================================================================== */
  openRateLimitModal() {
    const modal = document.getElementById('rate-limit-modal');
    if (modal) modal.classList.add('open');
  }

  closeRateLimitModal() {
    const modal = document.getElementById('rate-limit-modal');
    if (modal) modal.classList.remove('open');
  }

  openFoodSearchModal(swapPinId = null) {
    this.swappingPinId = swapPinId;
    this.modalSearchState.pendingAddFood = null;
    this.modalSearchState.error = null;
    this.modalSearchState.pageNo = 1;

    const modal = document.getElementById('food-search-modal');
    if (!modal) return;
    modal.classList.add('open');
    this.resetManualFoodForm();

    const titleEl = document.getElementById('modal-mfds-title');
    const subEl = document.getElementById('modal-mfds-subtitle');
    const input = document.getElementById('modal-mfds-query');

    let defaultQuery = '';
    if (swapPinId) {
      const targetPin = this.currentMeal.pins.find(p => p.id === swapPinId);
      const targetFood = targetPin ? window.nutriVisionService.resolveFoodForPin(targetPin) : null;
      const dispName = targetFood ? window.nutriVisionService.getFoodDisplayName(targetFood) : '선택 메뉴';
      if (titleEl) titleEl.textContent = '메뉴 수정';
      if (subEl) subEl.textContent = `${dispName} · ${targetPin?.grams || 100}g 유지`;
      defaultQuery = dispName.replace(/\s*\(.*?\)\s*/g, '').trim();
    } else {
      if (titleEl) titleEl.textContent = '메뉴 추가';
      if (subEl) subEl.textContent = '식약처 DB에서 음식을 검색하세요';
    }

    if (input) {
      input.value = defaultQuery;
      setTimeout(() => input.focus(), 80);
    }

    if (defaultQuery) {
      this.executeModalMfdsSearch(defaultQuery, 1);
    } else {
      this.modalSearchState.query = '';
      this.modalSearchState.data = null;
      this.renderModalMfdsUi();
    }
  }

  // 기존 SOMA 메뉴 창의 "목록에 없으면 직접 입력": 이름·담은 양·열량만으로 100g 기준 식품을 만든다
  submitManualFood(form) {
    const nameEl = document.getElementById('manual-food-name');
    const gramsEl = document.getElementById('manual-food-grams');
    const kcalEl = document.getElementById('manual-food-kcal');
    const errEl = document.getElementById('manual-food-error');
    if (!form || !nameEl || !gramsEl || !kcalEl) return;
    nameEl.value = nameEl.value.trim();
    const messages = {
      'manual-food-name': '음식 이름을 입력해 주세요',
      'manual-food-grams': '담은 양은 1~2,000g 사이로 입력해 주세요',
      'manual-food-kcal': '열량은 0~5,000kcal 사이로 입력해 주세요'
    };
    let firstBad = null;
    for (const el of [nameEl, gramsEl, kcalEl]) {
      const ok = el.checkValidity();
      el.setAttribute('aria-invalid', String(!ok));
      if (!ok && !firstBad) firstBad = el;
    }
    if (firstBad) {
      if (errEl) errEl.textContent = messages[firstBad.id];
      firstBad.focus();
      return;
    }
    if (errEl) errEl.textContent = '';
    const grams = Math.round(Number(gramsEl.value));
    const kcal = Number(kcalEl.value);
    const item = searchFood({
      id: 'manual-' + Date.now().toString(36),
      name: nameEl.value,
      standardServingG: grams,
      per100g: { kcal: (kcal * 100) / grams, carbs: 0, protein: 0, fat: 0 }
    });
    item.category = '직접 입력';
    const swapId = this.swappingPinId;
    this.closeFoodSearchModal();
    if (swapId) {
      this.replacePinWithMfdsApiFood(swapId, item);
      const pin = this.currentMeal.pins.find(p => p.id === swapId);
      if (pin) {
        pin.grams = grams;
        this.renderMealSplitView();
        this.renderBeforeAfterView();
      }
      this.showToast(`${item.name}(으)로 바꿨어요.`);
    } else {
      this.addMfdsApiFoodPin(item, grams);
    }
  }

  resetManualFoodForm() {
    const form = document.getElementById('manual-food-form');
    if (!form) return;
    form.reset();
    form.querySelectorAll('input').forEach(el => el.setAttribute('aria-invalid', 'false'));
    const errEl = document.getElementById('manual-food-error');
    if (errEl) errEl.textContent = '';
    const details = document.getElementById('manual-food-entry');
    if (details) details.open = false;
  }

  closeFoodSearchModal() {
    const modal = document.getElementById('food-search-modal');
    if (modal) modal.classList.remove('open');
    this.swappingPinId = null;
    this.modalSearchState.pendingAddFood = null;
    clearTimeout(this.modalSearchState.debounceTimer);
  }

  onModalFoodQueryInput(value) {
    clearTimeout(this.modalSearchState.debounceTimer);
    this.modalSearchState.query = value;
    this.modalSearchState.debounceTimer = setTimeout(() => {
      if (value.trim().length >= 1) {
        this.executeModalMfdsSearch(value, 1);
      } else {
        this.modalSearchState.data = null;
        this.modalSearchState.error = null;
        this.modalSearchState.pendingAddFood = null;
        this.renderModalMfdsUi();
      }
    }, 350);
  }

  async executeModalMfdsSearch(query, pageNo = 1) {
    const q = (query || '').trim();
    this.modalSearchState.query = q;
    this.modalSearchState.pageNo = pageNo;
    this.modalSearchState.pendingAddFood = null;

    if (!q) {
      this.modalSearchState.loading = false;
      this.modalSearchState.error = null;
      this.modalSearchState.data = null;
      this.renderModalMfdsUi();
      return;
    }

    const reqSeq = ++this.modalSearchState.requestSeq;
    this.modalSearchState.loading = true;
    this.modalSearchState.error = null;
    this.renderModalMfdsUi();

    try {
      const data = await window.nutriVisionService.searchMfdsApiFoods(q, pageNo, this.modalSearchState.numOfRows);
      if (reqSeq !== this.modalSearchState.requestSeq) return;
      this.modalSearchState.loading = false;
      this.modalSearchState.data = data;
      this.renderModalMfdsUi();
    } catch (err) {
      if (reqSeq !== this.modalSearchState.requestSeq) return;
      this.modalSearchState.loading = false;
      this.modalSearchState.error = err.message || '식약처 DB 조회 중 오류가 발생했습니다.';
      this.renderModalMfdsUi();
    }
  }

  renderModalMfdsUi() {
    const statusEl = document.getElementById('modal-mfds-status');
    const confirmEl = document.getElementById('modal-mfds-add-confirm');
    const resultsEl = document.getElementById('modal-mfds-results');
    const pagEl = document.getElementById('modal-mfds-pagination');
    if (!resultsEl) return;

    const st = this.modalSearchState;

    // 1. 추가 모드 중량 입력 확인 카드
    if (confirmEl) {
      if (!this.swappingPinId && st.pendingAddFood) {
        const f = st.pendingAddFood;
        const defaultG = f.referenceServingG || f.basis?.basisAmount || 100;
        confirmEl.style.display = 'block';
        confirmEl.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <strong style="font-size:15px; color:#191F28;">${this.escapeHtml(f.name)}</strong>
            <button id="btn-cancel-add-confirm" style="background:none; border:none; color:#8B95A1; font-size:12.5px; font-weight:600; cursor:pointer;">취소</button>
          </div>
          <div style="font-size:12px; color:#4E5968; margin-bottom:8px;">
            기준량 ${this.escapeHtml(f.basis?.raw || '미기재')}
            ${!f.nutritionCalculable ? ' · <span style="color:#F04452; font-weight:700;">단위/열량 불명확 (계산 제외)</span>' : ''}
          </div>
          <div class="popover-chip-group" style="margin-bottom:10px;">
            ${(window.STANDARD_PORTION_CHIPS || []).map(chip => `
              <button type="button" class="mini-chip ${defaultG === chip.grams ? 'active' : ''}" data-add-portion-g="${chip.grams}">
                ${chip.label}
              </button>
            `).join('')}
          </div>
          <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
            <label style="font-size:13px; font-weight:700; color:#191F28;">중량(g)</label>
            <input type="number" id="input-add-food-grams" min="10" max="2000" step="10" value="${defaultG}"
                   style="width:96px; padding:7px 10px; border-radius:9px; border:1.5px solid #3182F6; font-size:14px; font-weight:700;" />
            <div id="add-food-live-preview" style="font-size:12.5px; color:#3182F6; font-weight:700; flex:1;"></div>
            <button class="btn-primary-blue" id="btn-confirm-add-food" style="padding:8px 16px; border-radius:10px; font-size:13px;">추가</button>
          </div>
        `;

        const updatePreview = () => {
          const gInput = document.getElementById('input-add-food-grams');
          const prevEl = document.getElementById('add-food-live-preview');
          if (!gInput || !prevEl) return;
          const g = Math.max(5, Number(gInput.value) || defaultG);
          confirmEl.querySelectorAll('[data-add-portion-g]').forEach(btn => {
            btn.classList.toggle('active', Number(btn.dataset.addPortionG) === g);
          });
          if (!f.nutritionCalculable || !f.basis?.basisAmount) {
            prevEl.textContent = '기준량 불명확 · 계산 제외';
            return;
          }
          const ratio = g / Number(f.basis.basisAmount);
          const n = f.nutrientsAtBasis || {};
          const kcal = n.kcal !== null ? Math.round(n.kcal * ratio) : '-';
          const c = n.carbs !== null ? Math.round(n.carbs * ratio * 10) / 10 : '-';
          const p = n.protein !== null ? Math.round(n.protein * ratio * 10) / 10 : '-';
          const fat = n.fat !== null ? Math.round(n.fat * ratio * 10) / 10 : '-';
          prevEl.textContent = `${kcal} kcal · 탄 ${c}g · 단 ${p}g · 지 ${fat}g`;
        };
        updatePreview();
        confirmEl.querySelectorAll('[data-add-portion-g]').forEach(btn => {
          btn.addEventListener('click', () => {
            const gInput = document.getElementById('input-add-food-grams');
            if (gInput) {
              gInput.value = btn.dataset.addPortionG;
              updatePreview();
            }
          });
        });
        document.getElementById('input-add-food-grams')?.addEventListener('input', updatePreview);
        document.getElementById('btn-cancel-add-confirm')?.addEventListener('click', () => {
          this.modalSearchState.pendingAddFood = null;
          this.renderModalMfdsUi();
        });
        document.getElementById('btn-confirm-add-food')?.addEventListener('click', () => {
          const gVal = Number(document.getElementById('input-add-food-grams')?.value) || defaultG;
          this.addMfdsApiFoodPin(f, gVal);
          this.closeFoodSearchModal();
        });
      } else {
        confirmEl.style.display = 'none';
        confirmEl.innerHTML = '';
      }
    }

    // 2. 상태 표시
    if (st.loading) {
      if (statusEl) statusEl.innerHTML = `<span style="color:#2E6BF0; font-weight:700;">식약처 식품영양성분 DB 조회 중...</span>`;
      resultsEl.innerHTML = `<div style="padding:24px; text-align:center; color:#58667E; font-size:13.5px;">'${this.escapeHtml(st.query)}' 검색 결과를 불러오고 있습니다...</div>`;
      if (pagEl) pagEl.style.display = 'none';
      return;
    }

    if (st.error) {
      if (statusEl) statusEl.innerHTML = `<span style="color:#DC2626; font-weight:700;">조회 오류 (기존 분석 결과는 안전하게 유지됩니다)</span>`;
      resultsEl.innerHTML = `
        <div style="padding:16px; border-radius:12px; background:#FEF2F2; border:1px solid #FECACA; color:#991B1B; font-size:13px; line-height:1.55;">
          <strong>식약처 Open API 호출에 실패했습니다.</strong><br>
          ${this.escapeHtml(st.error)}<br>
          <span style="color:#475569;">기존 LogMeal 분석 결과는 그대로 유지됩니다. 잠시 후 다시 시도해 주세요.</span>
        </div>
      `;
      if (pagEl) pagEl.style.display = 'none';
      return;
    }

    if (!st.query) {
      if (statusEl) statusEl.textContent = '';
      resultsEl.innerHTML = `
        <div style="padding:20px; text-align:center; color:#8B95A1; font-size:13.5px; background:#F9FAFB; border-radius:14px;">
          고등어구이 · 비빔밥 · 김치찌개 · 닭가슴살
        </div>
      `;
      if (pagEl) pagEl.style.display = 'none';
      return;
    }

    const foods = st.data?.foods || [];
    const pag = st.data?.pagination || { pageNo: 1, totalCount: 0, totalPages: 0, hasPrev: false, hasNext: false };

    if (foods.length === 0) {
      if (statusEl) statusEl.textContent = `'${st.query}' 검색 결과 0건`;
      resultsEl.innerHTML = `
        <div style="padding:22px; text-align:center; color:#475569; font-size:13.5px; background:#F8FAFC; border-radius:12px; line-height:1.6;">
          <strong>'${this.escapeHtml(st.query)}'</strong>에 해당하는 식품을 식약처 DB에서 찾지 못했습니다.<br>
          더 짧은 핵심 단어(예: '구이' 제외, 대표 재료명)로 다시 검색해 보세요.
        </div>
      `;
      if (pagEl) pagEl.style.display = 'none';
      return;
    }

    if (statusEl) {
      statusEl.innerHTML = `총 <strong>${pag.totalCount.toLocaleString()}건</strong> 검색됨 (${pag.pageNo} / ${pag.totalPages} 페이지)${st.data?.cached ? ' · <span style="color:#059669;">캐시 응답</span>' : ''}`;
    }

    const actionLabel = this.swappingPinId ? '이 메뉴로 교체 →' : '선택 (중량 입력) →';
    resultsEl.innerHTML = foods.map(f => this.buildMfdsFoodCardHtml(f, actionLabel, 'data-select-mfds-id')).join('');

    resultsEl.querySelectorAll('[data-select-mfds-id]').forEach(el => {
      el.addEventListener('click', () => {
        const fid = el.dataset.selectMfdsId;
        const selected = foods.find(item => item.id === fid);
        if (!selected) return;
        if (this.swappingPinId) {
          this.replacePinWithMfdsApiFood(this.swappingPinId, selected);
          this.closeFoodSearchModal();
        } else {
          this.modalSearchState.pendingAddFood = selected;
          this.renderModalMfdsUi();
        }
      });
    });

    if (pagEl) {
      if (pag.totalPages > 1) {
        pagEl.style.display = 'flex';
        pagEl.innerHTML = `
          <button class="mini-chip" id="btn-modal-page-prev" ${!pag.hasPrev ? 'disabled style="opacity:0.4; cursor:not-allowed;"' : ''}>← 이전</button>
          <span style="font-weight:700; color:#475569;">${pag.pageNo} / ${pag.totalPages} 페이지</span>
          <button class="mini-chip" id="btn-modal-page-next" ${!pag.hasNext ? 'disabled style="opacity:0.4; cursor:not-allowed;"' : ''}>다음 →</button>
        `;
        if (pag.hasPrev) {
          document.getElementById('btn-modal-page-prev')?.addEventListener('click', () => {
            this.executeModalMfdsSearch(st.query, pag.pageNo - 1);
          });
        }
        if (pag.hasNext) {
          document.getElementById('btn-modal-page-next')?.addEventListener('click', () => {
            this.executeModalMfdsSearch(st.query, pag.pageNo + 1);
          });
        }
      } else {
        pagEl.style.display = 'none';
      }
    }
  }

  async executeInlineMfdsSearch(query, pageNo = 1) {
    const q = (query || '').trim();
    this.inlineSearchState.query = q;
    this.inlineSearchState.pageNo = pageNo;
    if (!q) {
      this.inlineSearchState.data = null;
      this.inlineSearchState.error = null;
      this.renderInlineMfdsUi();
      return;
    }

    const seq = ++this.inlineSearchState.requestSeq;
    this.inlineSearchState.loading = true;
    this.inlineSearchState.error = null;
    this.renderInlineMfdsUi();

    try {
      const data = await window.nutriVisionService.searchMfdsApiFoods(q, pageNo, 8);
      if (seq !== this.inlineSearchState.requestSeq) return;
      this.inlineSearchState.loading = false;
      this.inlineSearchState.data = data;
      this.renderInlineMfdsUi();
    } catch (err) {
      if (seq !== this.inlineSearchState.requestSeq) return;
      this.inlineSearchState.loading = false;
      this.inlineSearchState.error = err.message || '식약처 DB 검색 오류';
      this.renderInlineMfdsUi();
    }
  }

  renderInlineMfdsUi() {
    const statusEl = document.getElementById('inline-mfds-status');
    const resultsEl = document.getElementById('inline-mfds-results');
    const pagEl = document.getElementById('inline-mfds-pagination');
    if (!resultsEl) return;

    const st = this.inlineSearchState;
    if (st.loading) {
      if (statusEl) statusEl.textContent = '식약처 DB 조회 중...';
      resultsEl.innerHTML = `<div style="padding:18px; text-align:center; color:#58667E; font-size:13px;">검색 중...</div>`;
      if (pagEl) pagEl.style.display = 'none';
      return;
    }
    if (st.error) {
      if (statusEl) statusEl.innerHTML = `<span style="color:#DC2626;">오류: ${this.escapeHtml(st.error)}</span>`;
      resultsEl.innerHTML = `<div style="padding:14px; border-radius:10px; background:#FEF2F2; color:#991B1B; font-size:12.5px;">식약처 API 호출 실패 — 기존 분석 결과는 그대로 유지됩니다.</div>`;
      if (pagEl) pagEl.style.display = 'none';
      return;
    }
    if (!st.query) {
      if (statusEl) statusEl.textContent = '음식명을 입력해 식약처 공식 영양성분 DB를 검색하세요.';
      resultsEl.innerHTML = '';
      if (pagEl) pagEl.style.display = 'none';
      return;
    }
    const foods = st.data?.foods || [];
    const pag = st.data?.pagination || { pageNo: 1, totalCount: 0, totalPages: 0, hasPrev: false, hasNext: false };
    if (foods.length === 0) {
      if (statusEl) statusEl.textContent = `'${st.query}' 검색 결과가 없습니다.`;
      resultsEl.innerHTML = `<div style="padding:16px; text-align:center; color:#64748B; font-size:13px;">검색 결과가 없습니다.</div>`;
      if (pagEl) pagEl.style.display = 'none';
      return;
    }

    if (statusEl) {
      statusEl.innerHTML = `총 <strong>${pag.totalCount.toLocaleString()}건</strong> (${pag.pageNo}/${pag.totalPages}p)${st.data?.cached ? ' · 캐시' : ''}`;
    }
    resultsEl.innerHTML = foods.map(f => this.buildMfdsFoodCardHtml(f, '+ 추가', 'data-inline-mfds-id')).join('');
    resultsEl.querySelectorAll('[data-inline-mfds-id]').forEach(el => {
      el.addEventListener('click', () => {
        const selected = foods.find(item => item.id === el.dataset.inlineMfdsId);
        if (!selected) return;
        this.openFoodSearchModal(null);
        this.modalSearchState.query = st.query;
        this.modalSearchState.data = st.data;
        this.modalSearchState.pendingAddFood = selected;
        const inp = document.getElementById('modal-mfds-query');
        if (inp) inp.value = st.query;
        this.renderModalMfdsUi();
      });
    });

    if (pagEl) {
      if (pag.totalPages > 1) {
        pagEl.style.display = 'flex';
        pagEl.innerHTML = `
          <button class="mini-chip" id="btn-inline-prev" ${!pag.hasPrev ? 'disabled style="opacity:0.4;"' : ''}>← 이전</button>
          <span>${pag.pageNo} / ${pag.totalPages}</span>
          <button class="mini-chip" id="btn-inline-next" ${!pag.hasNext ? 'disabled style="opacity:0.4;"' : ''}>다음 →</button>
        `;
        if (pag.hasPrev) document.getElementById('btn-inline-prev')?.addEventListener('click', () => this.executeInlineMfdsSearch(st.query, pag.pageNo - 1));
        if (pag.hasNext) document.getElementById('btn-inline-next')?.addEventListener('click', () => this.executeInlineMfdsSearch(st.query, pag.pageNo + 1));
      } else {
        pagEl.style.display = 'none';
      }
    }
  }

  /* ========================================================================
     잔반 기록 축하 폭죽 & 중앙 메시지 오버레이
     - 남긴 양이 있는 경우: 러닝 기준 아낀 분 표시 + 폭죽
     - 다 먹은 경우(잔반 0%): 환경 기여 메시지 표시 + 폭죽
     ======================================================================== */
  showLeftoverCelebration(totals) {
    const overlay = document.getElementById('celebration-overlay');
    const card = document.getElementById('celebration-card');
    if (!overlay || !card || !totals) return;

    const initialKcal = Math.max(1, Number(totals.initial?.kcal) || 0);
    const savedKcal = Math.max(0, Number(totals.savedKcal) || 0);
    const leftoverPct = Math.round((savedKcal / initialKcal) * 100);
    const isAllEaten = savedKcal === 0 || leftoverPct === 0;
    const isLargeLeftover = leftoverPct >= 15 || savedKcal >= 100;
    const runningSavedMin = savedKcal > 0 ? Math.max(1, Math.round(savedKcal / 11.1)) : 0;

    const runningIconSvg = (window.EXERCISE_CATALOG && window.EXERCISE_CATALOG[0]?.iconSvg)
      || '<svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor"><circle cx="14.5" cy="4.2" r="2.1"/><path d="M12.3 8.1l-2.8 1.5-1.4 3.2c-.3.6 0 1.3.6 1.5.6.2 1.3 0 1.5-.6l1-2.3 1.4-.7-.9 4.1-3.1 2.5c-.5.4-.6 1.2-.2 1.7.4.5 1.2.6 1.7.2l3.6-2.9c.2-.2.4-.5.4-.8l.7-3.1 1.7 1.6-.6 3.5c-.1.7.3 1.3 1 1.4.7.1 1.3-.3 1.4-1l.8-4.4c.1-.5-.1-1-.5-1.3l-2.4-2.2.6-2.3 1.7 1.2c.4.3 1 .3 1.4-.1l1.5-1.4c.5-.4.5-1.2 0-1.6-.4-.5-1.2-.5-1.6 0l-.8.8-2.6-1.8c-.7-.5-1.6-.5-2.3-.1z"/></svg>';
    const ecoLeafSvg = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/></svg>';

    if (isAllEaten) {
      card.className = 'celebration-card theme-eco';
      card.innerHTML = `
        <div class="celebration-icon-circle">${ecoLeafSvg}</div>
        <span class="celebration-kicker">잔반 0% · 완식 완료</span>
        <h2 class="celebration-title">환경에 기여했어요!</h2>
        <span class="celebration-metric">음식물 쓰레기 0g</span>
        <p class="celebration-sub">남긴 음식 없이 깔끔하게 다 먹어서 지구를 지키는 데 한 걸음 기여했어요.</p>
        <button type="button" class="celebration-close-btn" id="btn-celebration-close">닫기</button>
        <span class="celebration-dismiss-hint">닫기 버튼이나 배경을 누르면 닫혀요</span>
      `;
    } else {
      card.className = 'celebration-card theme-running';
      card.innerHTML = `
        <div class="celebration-icon-circle">${runningIconSvg}</div>
        <span class="celebration-kicker">${leftoverPct}% 남김 · 러닝 기준 환산</span>
        <h2 class="celebration-title">러닝 ${runningSavedMin}분 아꼈어요!</h2>
        <span class="celebration-metric">${savedKcal.toLocaleString()} kcal 덜 먹었어요</span>
        <p class="celebration-sub">남긴 만큼 열량을 아껴 러닝 ${runningSavedMin}분 분량의 운동 에너지를 덜어도 돼요.</p>
        <button type="button" class="celebration-close-btn" id="btn-celebration-close">닫기</button>
        <span class="celebration-dismiss-hint">닫기 버튼이나 배경을 누르면 닫혀요</span>
      `;
    }

    document.getElementById('btn-celebration-close')?.addEventListener('click', () => {
      this.hideCelebrationOverlay();
    });

    clearTimeout(this._celebrationTimer);
    overlay.classList.add('show');

    const palette = isAllEaten
      ? ['#10B981', '#34D399', '#6EE7B7', '#38BDF8', '#FBBF24', '#FFFFFF']
      : ['#3182F6', '#60A5FA', '#34D399', '#FBBF24', '#FB7185', '#A78BFA'];
    const burstCount = isAllEaten ? 5 : (isLargeLeftover ? 6 : 4);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) this.launchCelebrationFireworks(palette, burstCount);
  }

  hideCelebrationOverlay() {
    clearTimeout(this._celebrationTimer);
    if (this._fireworksTimers) {
      this._fireworksTimers.forEach(t => clearTimeout(t));
      this._fireworksTimers = [];
    }
    if (this._fireworksRaf) {
      cancelAnimationFrame(this._fireworksRaf);
      this._fireworksRaf = null;
    }
    const overlay = document.getElementById('celebration-overlay');
    if (overlay) overlay.classList.remove('show');
    const canvas = document.getElementById('celebration-fireworks-canvas');
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  launchCelebrationFireworks(palette, burstCount = 5) {
    const canvas = document.getElementById('celebration-fireworks-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (this._fireworksRaf) cancelAnimationFrame(this._fireworksRaf);
    if (this._fireworksTimers) this._fireworksTimers.forEach(t => clearTimeout(t));
    this._fireworksTimers = [];

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const particles = [];
    const spawnBurst = (cx, cy, count = 42) => {
      const mainColor = palette[Math.floor(Math.random() * palette.length)];
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.18;
        const speed = 2.2 + Math.random() * 5.2;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 2.2 + Math.random() * 2.8,
          color: Math.random() < 0.55 ? mainColor : palette[Math.floor(Math.random() * palette.length)],
          alpha: 1,
          decay: 0.013 + Math.random() * 0.012
        });
      }
    };

    const burstPositions = [
      [width * 0.26, height * 0.30],
      [width * 0.74, height * 0.28],
      [width * 0.50, height * 0.20],
      [width * 0.22, height * 0.58],
      [width * 0.78, height * 0.56],
      [width * 0.50, height * 0.76]
    ];

    for (let b = 0; b < Math.min(burstCount, burstPositions.length); b++) {
      const [bx, by] = burstPositions[b];
      const timer = setTimeout(() => {
        spawnBurst(bx + (Math.random() - 0.5) * 50, by + (Math.random() - 0.5) * 36, 44);
      }, b * 240);
      this._fireworksTimers.push(timer);
    }

    const startAt = performance.now();
    const animate = (now) => {
      ctx.clearRect(0, 0, width, height);
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.965;
        p.vy = p.vy * 0.965 + 0.075; // 부드러운 중력
        p.alpha -= p.decay;

        if (p.alpha <= 0) {
          particles.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (particles.length > 0 || now - startAt < burstCount * 240 + 400) {
        this._fireworksRaf = requestAnimationFrame(animate);
      } else {
        this._fireworksRaf = null;
      }
    };

    this._fireworksRaf = requestAnimationFrame(animate);
  }

  showToast(msg) {
    const toast = document.getElementById('global-toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      toast.classList.remove('show');
    }, 2800);
  }
}

renderShell({activeNav:'meals',pageTitle:'식사 · SOMA.'});
await initStore();
window.nutriVisionService=new MealService();
window.app=new NutriVisionApp();
window.app.init();
