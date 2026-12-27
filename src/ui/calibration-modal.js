/**
 * 1-Minute Speed Calibration Mini-Player Modal
 */

import { calculateOrp, computeWordDelayMs } from '../core/rsvp-engine.js';

const CALIBRATION_SAMPLE_WORDS = (
  'Hızlı okuma, göz kaslarının satırlar üzerinde gereksiz sıçramalar yapmasını azaltarak kelimeleri doğrudan odak noktasında yakalama tekniğidir. ' +
  'Beynimiz aslında tek tek harflerden ziyade kelime kalıplarını bütüncül olarak çok daha yüksek bir hızda işleyebilir. ' +
  'Buradaki temel hedef yalnızca hızlanmak değil, ritmik duraklamalar eşliğinde anlamayı ve odaklanmayı aynı anda güçlendirmektir.'
).split(/\s+/);

export function createCalibrationModal({ elements, state, onApplyWpm, onShowToast }) {
  const calState = {
    isPlaying: false,
    index: 0,
    wpm: 450,
    timerId: null
  };

  function renderCalibrationWord() {
    const word = CALIBRATION_SAMPLE_WORDS[calState.index % CALIBRATION_SAMPLE_WORDS.length];
    const { left, center, right } = calculateOrp(word);
    elements.calOrpLeft.textContent = left;
    elements.calOrpCenter.textContent = center;
    elements.calOrpRight.textContent = right;
  }

  function updateCalibrationWpm(val) {
    calState.wpm = Math.max(150, Math.min(950, val));
    elements.calWpmSlider.value = calState.wpm;
    elements.calWpmLabel.textContent = `${calState.wpm} WPM`;
  }

  function stopCalibrationPlayback() {
    calState.isPlaying = false;
    if (calState.timerId) {
      clearTimeout(calState.timerId);
      calState.timerId = null;
    }
    elements.btnCalToggle.textContent = 'Testi Başlat';
  }

  function stepCalibrationLoop() {
    if (!calState.isPlaying) return;
    renderCalibrationWord();
    const delay = computeWordDelayMs({
      word: CALIBRATION_SAMPLE_WORDS[calState.index],
      index: calState.index,
      totalWords: CALIBRATION_SAMPLE_WORDS.length,
      wpm: calState.wpm,
      playBurstWordCount: 25,
      chapters: [],
      isQuote: false,
      settings: { rampUp: false, dynamicLength: true, punctuationPause: true }
    });
    calState.timerId = setTimeout(() => {
      if (!calState.isPlaying) return;
      calState.index = (calState.index + 1) % CALIBRATION_SAMPLE_WORDS.length;
      stepCalibrationLoop();
    }, delay);
  }

  function initCalibrationListeners() {
    if (elements.btnOpenCalibration) {
      elements.btnOpenCalibration.addEventListener('click', () => {
        calState.index = 0;
        updateCalibrationWpm(state.wpm);
        renderCalibrationWord();
        stopCalibrationPlayback();
        elements.calibrationModal.classList.remove('hidden');
      });
    }
    if (elements.btnCloseCalibration) {
      elements.btnCloseCalibration.addEventListener('click', () => {
        stopCalibrationPlayback();
        elements.calibrationModal.classList.add('hidden');
      });
    }
    if (elements.calWpmSlider) {
      elements.calWpmSlider.addEventListener('input', (e) => updateCalibrationWpm(parseInt(e.target.value, 10)));
    }
    if (elements.btnCalSlower) {
      elements.btnCalSlower.addEventListener('click', () => updateCalibrationWpm(calState.wpm - 50));
    }
    if (elements.btnCalFaster) {
      elements.btnCalFaster.addEventListener('click', () => updateCalibrationWpm(calState.wpm + 50));
    }
    if (elements.btnCalToggle) {
      elements.btnCalToggle.addEventListener('click', () => {
        if (calState.isPlaying) {
          stopCalibrationPlayback();
        } else {
          calState.isPlaying = true;
          elements.btnCalToggle.textContent = 'Durdur';
          stepCalibrationLoop();
        }
      });
    }
    if (elements.btnCalApply) {
      elements.btnCalApply.addEventListener('click', () => {
        stopCalibrationPlayback();
        onApplyWpm(calState.wpm);
        elements.calibrationModal.classList.add('hidden');
        onShowToast(`Okuma hızı ${calState.wpm} WPM olarak ayarlandı.`, '⚡', 2500);
      });
    }
  }

  return { initCalibrationListeners, stopCalibrationPlayback };
}
