/**
 * 純前端單檔離線抽獎 Web 應用 - 劇院級程序化音效與配樂引擎 (AudioSynthesizer)
 * 技術特性:
 * - 100% 原生 Web Audio API 即時合成，零外部音訊檔案依賴
 * - 內建母帶壓縮器 (DynamicsCompressor) 與程序化大廳卷積混響 (Convolution Reverb)
 * - 動態多軌編曲機 (Lookahead BGM Sequencer)：待機 / 搖獎 / 懸疑 / 揭曉 / 謝幕無縫切換
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AudioSynthesizer = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function AudioSynthesizer() {
    this.ctx = null;
    this.enabled = true;
    this._initialized = false;
    this._master = null;
    this._dry = null;
    this._wet = null;
    this._noiseBuf = null;
    this._bgmTimer = null;
    this._bgmPhase = 'OFF';
    this._bgmStep = 0;
    this._nextNoteTime = 0;
  }

  AudioSynthesizer.prototype.init = function () {
    if (this._initialized && this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(function () {});
      }
      return;
    }

    try {
      var AudioCtxClass =
        (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) ||
        (typeof globalThis !== 'undefined' && (globalThis.AudioContext || globalThis.webkitAudioContext));
      if (!AudioCtxClass) return;

      this.ctx = new AudioCtxClass();
      this._initialized = true;

      // 母帶壓縮與防爆音匯流排
      var comp = this.ctx.createDynamicsCompressor ? this.ctx.createDynamicsCompressor() : null;
      this._master = this.ctx.createGain();
      this._master.gain.value = this.enabled ? 0.85 : 0;

      this._dry = this.ctx.createGain();
      this._dry.gain.value = 0.88;

      this._wet = this.ctx.createGain();
      this._wet.gain.value = 0.34;

      if (comp) {
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 4;
        comp.attack.value = 0.005;
        comp.release.value = 0.18;
        this._dry.connect(comp);
        this._wet.connect(comp);
        comp.connect(this._master);
      } else {
        this._dry.connect(this._master);
        this._wet.connect(this._master);
      }
      this._master.connect(this.ctx.destination);

      // 程序化大廳卷積混響 (1.6s 立體聲脈衝響應)
      if (this.ctx.createConvolver && this.ctx.createBuffer) {
        var sr = this.ctx.sampleRate || 44100;
        var len = Math.floor(sr * 1.6);
        var ir = this.ctx.createBuffer(2, len, sr);
        for (var ch = 0; ch < 2; ch++) {
          var data = ir.getChannelData(ch);
          for (var i = 0; i < len; i++) {
            var decay = Math.pow(1 - i / len, 2.8);
            data[i] = (Math.random() * 2 - 1) * decay * 0.45;
          }
        }
        var conv = this.ctx.createConvolver();
        conv.buffer = ir;
        var revFilter = this.ctx.createBiquadFilter ? this.ctx.createBiquadFilter() : null;
        if (revFilter) {
          revFilter.type = 'lowpass';
          revFilter.frequency.value = 3400;
          conv.connect(revFilter);
          revFilter.connect(this._wet);
        } else {
          conv.connect(this._wet);
        }
        this._reverbIn = conv;
      } else {
        this._reverbIn = this._wet;
      }

      // 共用白噪音緩衝區 (用於鼓組、氣流與掃頻)
      if (this.ctx.createBuffer) {
        var nLen = Math.floor((this.ctx.sampleRate || 44100) * 1.0);
        var nBuf = this.ctx.createBuffer(1, nLen, this.ctx.sampleRate || 44100);
        var nData = nBuf.getChannelData(0);
        for (var j = 0; j < nLen; j++) nData[j] = Math.random() * 2 - 1;
        this._noiseBuf = nBuf;
      }
    } catch (e) {
      this.enabled = false;
    }
  };

  AudioSynthesizer.prototype.setEnabled = function (flag) {
    this.enabled = !!flag;
    if (this._master && this.ctx) {
      try {
        this._master.gain.setTargetAtTime(this.enabled ? 0.85 : 0, this.ctx.currentTime, 0.03);
      } catch (e) {
        this._master.gain.value = this.enabled ? 0.85 : 0;
      }
    }
    if (!this.enabled) {
      this.stopBgm();
    }
  };

  AudioSynthesizer.prototype._route = function (node, wetAmt, panVal) {
    if (!this.ctx) return;
    var out = node;
    if (typeof panVal === 'number' && this.ctx.createStereoPanner) {
      var panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, panVal));
      node.connect(panner);
      out = panner;
    }
    if (this._dry) {
      out.connect(this._dry);
      if (wetAmt > 0 && this._reverbIn) {
        var send = this.ctx.createGain();
        send.gain.value = wetAmt;
        out.connect(send);
        send.connect(this._reverbIn);
      }
    } else {
      out.connect(this.ctx.destination);
    }
  };

  AudioSynthesizer.prototype._tone = function (freq, startTime, dur, type, vol, wet, pan, freqEnd) {
    if (!this.ctx || !this.enabled) return;
    var osc = this.ctx.createOscillator();
    var gain = this.ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(Math.max(20, freq), startTime);
    if (freqEnd && freqEnd > 20) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, startTime + dur);
    }
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(vol || 0.2, startTime + Math.min(0.025, dur * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    osc.connect(gain);
    this._route(gain, wet || 0.2, pan || 0);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  };

  AudioSynthesizer.prototype._noiseBurst = function (startTime, dur, filterType, freqStart, freqEnd, vol, wet, pan) {
    if (!this.ctx || !this._noiseBuf || !this.enabled) return;
    var src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    var filter = this.ctx.createBiquadFilter();
    filter.type = filterType || 'bandpass';
    filter.frequency.setValueAtTime(freqStart, startTime);
    if (freqEnd && freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), startTime + dur);
    }
    filter.Q.value = 1.6;
    var gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(vol || 0.15, startTime + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    src.connect(filter);
    filter.connect(gain);
    this._route(gain, wet || 0.15, pan || 0);
    src.start(startTime);
    src.stop(startTime + dur + 0.02);
  };

  /**
   * 播放指針撥動「清脆機械刻度聲」 (Tick Sound)
   */
  AudioSynthesizer.prototype.playTick = function (pan) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      var now = this.ctx.currentTime;
      var jitter = 0.96 + Math.random() * 0.08;
      this._tone(820 * jitter, now, 0.032, 'triangle', 0.22, 0.12, pan || 0, 180);
      this._tone(1640 * jitter, now, 0.014, 'sine', 0.09, 0.08, pan || 0, 620);
    } catch (e) {}
  };

  /**
   * 播放機械翻牌聲 (Split-Flap Click)
   */
  AudioSynthesizer.prototype.playFlap = function () {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      var now = this.ctx.currentTime;
      this._tone(480, now, 0.022, 'square', 0.14, 0.12, 0, 110);
      this._noiseBurst(now, 0.018, 'highpass', 2200, 1200, 0.12, 0.1, 0);
    } catch (e) {}
  };

  /**
   * 播放彩蛋噴出與破殼「啵」聲 (Egg Pop)
   */
  AudioSynthesizer.prototype.playPop = function () {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      var now = this.ctx.currentTime;
      this._tone(260, now, 0.075, 'sine', 0.32, 0.28, 0, 880);
      this._tone(1320, now + 0.03, 0.09, 'triangle', 0.14, 0.35, 0, 1760);
    } catch (e) {}
  };

  /**
   * 播放星際躍遷穿梭音效 (Hyperspace Sweep)
   */
  AudioSynthesizer.prototype.playWarp = function () {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      var now = this.ctx.currentTime;
      this._tone(140, now, 0.28, 'sawtooth', 0.11, 0.4, -0.35, 920);
      this._tone(143, now, 0.28, 'sawtooth', 0.11, 0.4, 0.35, 935);
      this._noiseBurst(now, 0.26, 'bandpass', 400, 3600, 0.14, 0.45, 0);
    } catch (e) {}
  };

  /**
   * 播放舞台轉場結晶音效
   */
  AudioSynthesizer.prototype.playTransition = function () {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      var now = this.ctx.currentTime;
      this._tone(587.33, now, 0.18, 'sine', 0.12, 0.45, -0.25, 880);
      this._tone(880, now + 0.05, 0.24, 'triangle', 0.1, 0.5, 0.25, 1174.66);
    } catch (e) {}
  };

  /**
   * 播放中獎「劇院級銅管與鐘琴慶祝和弦」 (Celebration Fanfare)
   */
  AudioSynthesizer.prototype.playFanfare = function () {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      var now = this.ctx.currentTime;
      // 定音鼓重擊 (Timpani Sub-Boom)
      this._tone(110, now, 0.42, 'sine', 0.38, 0.35, 0, 52);
      this._noiseBurst(now, 0.08, 'lowpass', 500, 180, 0.22, 0.25, 0);

      // 銅管琶音與齊奏 (C5 -> E5 -> G5 -> C6 + E6)
      var notes = [
        [523.25, 0.00, 0.14, 'triangle', 0.22, -0.3],
        [659.25, 0.09, 0.14, 'triangle', 0.22, 0.3],
        [783.99, 0.18, 0.18, 'sawtooth', 0.16, -0.2],
        [1046.50, 0.28, 0.65, 'triangle', 0.28, 0],
        [1046.50, 0.28, 0.65, 'sawtooth', 0.12, 0.25],
        [1318.51, 0.28, 0.72, 'sine', 0.24, -0.25],
        [1567.98, 0.34, 0.75, 'sine', 0.16, 0.4],
        [2093.00, 0.40, 0.85, 'sine', 0.12, 0]
      ];
      for (var i = 0; i < notes.length; i++) {
        var n = notes[i];
        this._tone(n[0], now + n[1], n[2], n[3], n[4], 0.48, n[5]);
      }
    } catch (e) {}
  };

  /**
   * 播放全開模式盛大慶典音效 (Play Batch Celebration)
   */
  AudioSynthesizer.prototype.playBatchCelebration = function () {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      var now = this.ctx.currentTime;
      this._tone(98, now, 0.5, 'sine', 0.4, 0.4, 0, 48);
      this._noiseBurst(now, 0.12, 'lowpass', 600, 160, 0.24, 0.3, 0);
      var notes = [
        [440.00, 0.00, 0.14, 'triangle', 0.22, -0.4],
        [554.37, 0.07, 0.16, 'triangle', 0.22, 0.4],
        [659.25, 0.14, 0.18, 'sawtooth', 0.15, -0.2],
        [880.00, 0.22, 0.55, 'triangle', 0.28, 0],
        [1108.73, 0.28, 0.68, 'sine', 0.24, -0.3],
        [1318.51, 0.30, 0.75, 'sine', 0.22, 0.3],
        [1760.00, 0.38, 0.90, 'sine', 0.15, -0.5],
        [2217.46, 0.46, 0.95, 'sine', 0.12, 0.5]
      ];
      for (var i = 0; i < notes.length; i++) {
        var n = notes[i];
        this._tone(n[0], now + n[1], n[2], n[3], n[4], 0.52, n[5]);
      }
    } catch (e) {}
  };

  /**
   * 播放抽獎圓滿結束「交響謝幕九和弦」 (Grand Finale Warm Chime)
   */
  AudioSynthesizer.prototype.playFinale = function () {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    try {
      var now = this.ctx.currentTime;
      this._tone(130.81, now, 2.4, 'sine', 0.24, 0.5, 0);
      var chords = [
        [261.63, 0.00, 2.4, 'triangle', 0.20, -0.4],
        [329.63, 0.14, 2.5, 'sine', 0.18, 0.4],
        [392.00, 0.28, 2.6, 'sine', 0.18, -0.25],
        [493.88, 0.42, 2.7, 'sine', 0.16, 0.25],
        [523.25, 0.56, 2.9, 'triangle', 0.20, 0],
        [587.33, 0.70, 2.9, 'sine', 0.15, -0.35],
        [659.25, 0.84, 3.0, 'sine', 0.15, 0.35],
        [783.99, 0.98, 3.2, 'sine', 0.15, -0.2],
        [1046.50, 1.12, 3.4, 'sine', 0.17, 0.2]
      ];
      for (var i = 0; i < chords.length; i++) {
        var c = chords[i];
        this._tone(c[0], now + c[1], c[2], c[3], c[4], 0.65, c[5]);
      }
    } catch (e) {}
  };

  // --- 動態多軌背景配樂編曲機 (Adaptive BGM Sequencer) ---
  var PROG_STAGE = [
    [130.81, [261.63, 329.63, 392.00, 493.88, 587.33]], // Cmaj9
    [110.00, [220.00, 261.63, 329.63, 392.00, 493.88]], // Am9
    [87.31,  [174.61, 220.00, 261.63, 329.63, 392.00]], // Fmaj9
    [98.00,  [196.00, 246.94, 293.66, 329.63, 440.00]]  // G6
  ];

  AudioSynthesizer.prototype.startBgm = function (phase) {
    if (!this.enabled) return;
    this.init();
    if (!this.ctx) return;
    this._bgmPhase = phase || 'STAGE';
    if (this._bgmTimer) return;
    this._bgmStep = 0;
    this._nextNoteTime = this.ctx.currentTime + 0.05;
    var self = this;
    this._bgmTimer = setInterval(function () {
      self._scheduleBgm();
    }, 60);
  };

  AudioSynthesizer.prototype.setBgmPhase = function (phase) {
    this._bgmPhase = phase || 'STAGE';
    if (this.enabled && !this._bgmTimer && phase !== 'OFF') {
      this.startBgm(phase);
    }
  };

  AudioSynthesizer.prototype.stopBgm = function () {
    if (this._bgmTimer) {
      clearInterval(this._bgmTimer);
      this._bgmTimer = null;
    }
    this._bgmPhase = 'OFF';
  };

  AudioSynthesizer.prototype._scheduleBgm = function () {
    if (!this.ctx || !this.enabled || this._bgmPhase === 'OFF') return;
    if (this.ctx.state === 'suspended') return;
    var stepDur = this._bgmPhase === 'SPINNING' || this._bgmPhase === 'TENSION' ? 0.145 : 0.28;
    while (this._nextNoteTime < this.ctx.currentTime + 0.18) {
      this._playBgmStep(this._bgmStep, this._nextNoteTime, stepDur);
      this._nextNoteTime += stepDur;
      this._bgmStep = (this._bgmStep + 1) % 32;
    }
  };

  AudioSynthesizer.prototype._playBgmStep = function (step, t, dur) {
    var chordIdx = Math.floor(step / 8) % PROG_STAGE.length;
    var chord = PROG_STAGE[chordIdx];
    var notes = chord[1];
    var phase = this._bgmPhase;

    if (phase === 'STAGE' || phase === 'FINALE') {
      // 每小節開頭鋪底溫暖 Pad 和弦與低音
      if (step % 8 === 0) {
        this._tone(chord[0], t, dur * 7.5, 'sine', 0.08, 0.35, 0);
        for (var i = 0; i < 3; i++) {
          this._tone(notes[i], t, dur * 7.5, 'triangle', 0.032, 0.6, (i - 1) * 0.35);
        }
      }
      // 結晶感輕柔琶音
      if (step % 2 === 0) {
        var arpNote = notes[(step / 2) % notes.length] * 2;
        this._tone(arpNote, t, dur * 1.6, 'sine', 0.028, 0.55, ((step % 4) - 1.5) * 0.3);
      }
    } else if (phase === 'SPINNING' || phase === 'TENSION') {
      // 動感低音律動
      var bassMult = (step % 2 === 0) ? 1 : 2;
      this._tone(chord[0] * bassMult, t, dur * 0.85, 'triangle', 0.09, 0.15, 0);
      // 緊張感高頻 Hi-Hat / 軍鼓滾奏
      if (phase === 'TENSION' || step % 2 === 1) {
        this._noiseBurst(t, 0.035, 'highpass', phase === 'TENSION' ? 4200 : 6000, 8000, phase === 'TENSION' ? 0.065 : 0.035, 0.2, ((step % 2) * 2 - 1) * 0.25);
      }
      // 懸疑上行音階
      var riseNote = notes[step % notes.length] * (phase === 'TENSION' ? 2 : 1);
      this._tone(riseNote, t, dur * 0.75, 'sawtooth', 0.03, 0.35, ((step % 4) - 1.5) * 0.35);
    } else if (phase === 'REVEAL') {
      if (step % 8 === 0) {
        this._tone(chord[0], t, dur * 7.0, 'sine', 0.09, 0.35, 0);
      }
      if (step % 2 === 0) {
        this._tone(notes[step % notes.length] * 2, t, dur * 1.4, 'triangle', 0.045, 0.5, ((step % 4) - 1.5) * 0.3);
      }
    }
  };

  AudioSynthesizer.prototype.close = function () {
    this.stopBgm();
    if (this.ctx && typeof this.ctx.close === 'function') {
      try {
        this.ctx.close();
      } catch (e) {}
    }
    this.ctx = null;
    this._initialized = false;
  };

  return AudioSynthesizer;
});
