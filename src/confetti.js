/**
 * 純前端單檔離線抽獎 Web 應用 - 煙火級立體紙花與光塵粒子引擎 (Confetti)
 * 技術特性:
 * - 雙側禮炮 + 中央爆裂 + 擴散衝擊波光環 (Shockwave Ring)
 * - 支援 3D 金幣、金屬飄帶、星芒輝光與煙火拖尾粒子 (Additive Blending)
 */

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ConfettiEngine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var COLORS = ['#FF4D4F', '#FFA940', '#FFEC3D', '#73D13D', '#36CFC9', '#4096FF', '#9254DE', '#F759AB', '#FDE047'];

  function ConfettiEngine(canvasElement) {
    this.canvas = canvasElement || null;
    this.ctx = canvasElement && canvasElement.getContext ? canvasElement.getContext('2d') : null;
    this.particles = [];
    this.rings = [];
    this.animationId = null;
    this.isActive = false;
  }

  ConfettiEngine.prototype.setCanvas = function (canvas) {
    this.stop();
    this.canvas = canvas;
    this.ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  };

  ConfettiEngine.prototype._spawnBurst = function (ox, oy, num, minAngle, maxAngle, minSpd, maxSpd, upBias) {
    for (var i = 0; i < num; i++) {
      var angle = minAngle + Math.random() * (maxAngle - minAngle);
      var speed = minSpd + Math.random() * (maxSpd - minSpd);
      var r = Math.random();
      var pType = r < 0.28 ? 'coin' : (r < 0.54 ? 'star' : (r < 0.78 ? 'ribbon' : 'spark'));

      this.particles.push({
        type: pType,
        x: ox + (Math.random() - 0.5) * 40,
        y: oy + (Math.random() - 0.5) * 40,
        px: ox,
        py: oy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (upBias || 0),
        size: pType === 'coin' ? (8 + Math.random() * 6) : (pType === 'spark' ? (2.5 + Math.random() * 2.5) : (6 + Math.random() * 8)),
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        rotation: Math.random() * 360,
        rotationSpeed: (Math.random() - 0.5) * 14,
        rot3D: Math.random() * Math.PI * 2,
        rot3DSpeed: 0.12 + Math.random() * 0.2,
        phase: Math.random() * Math.PI * 2,
        alpha: 1,
        decay: pType === 'spark' ? (0.014 + Math.random() * 0.012) : (0.0055 + Math.random() * 0.0065)
      });
    }
  };

  ConfettiEngine.prototype.fire = function (count) {
    if (!this.canvas || !this.ctx) return;
    this.stop();

    var num = count || 140;
    var w = this.canvas.width || 1280;
    var h = this.canvas.height || 720;
    this.particles = [];
    this.rings = [
      { x: w * 0.5, y: h * 0.42, r: 16, maxR: Math.max(w, h) * 0.48, alpha: 0.85, color: '#fde047' },
      { x: w * 0.5, y: h * 0.42, r: 6, maxR: Math.max(w, h) * 0.32, alpha: 0.65, color: '#ffffff' }
    ];

    if (num >= 90) {
      var sideCount = Math.floor(num * 0.28);
      var centerCount = num - sideCount * 2;
      this._spawnBurst(w * 0.5, h * 0.42, centerCount, 0, Math.PI * 2, 7, 20, 6);
      this._spawnBurst(w * 0.08, h * 0.92, sideCount, -Math.PI * 0.46, -Math.PI * 0.15, 14, 26, 2);
      this._spawnBurst(w * 0.92, h * 0.92, sideCount, -Math.PI * 0.85, -Math.PI * 0.54, 14, 26, 2);
    } else {
      this._spawnBurst(w * 0.5, h * 0.42, num, 0, Math.PI * 2, 7, 19, 6.5);
    }

    this.isActive = true;
    var self = this;

    function loop() {
      if (!self.isActive) return;
      self._update();
      self._render();
      if (self.particles.length > 0 || self.rings.length > 0) {
        self.animationId = requestAnimationFrame(loop);
      } else {
        self.stop();
      }
    }

    this.animationId = requestAnimationFrame(loop);
  };

  ConfettiEngine.prototype._update = function () {
    var gravity = 0.36;
    var drag = 0.984;
    var maxH = this.canvas ? this.canvas.height + 80 : 1000;

    for (var r = this.rings.length - 1; r >= 0; r--) {
      var rg = this.rings[r];
      rg.r += (rg.maxR - rg.r) * 0.11 + 4;
      rg.alpha *= 0.91;
      if (rg.alpha < 0.02 || rg.r >= rg.maxR) this.rings.splice(r, 1);
    }

    for (var i = this.particles.length - 1; i >= 0; i--) {
      var p = this.particles[i];
      p.px = p.x;
      p.py = p.y;
      p.x += p.vx;
      p.y += p.vy;
      if (p.type === 'ribbon') {
        p.x += Math.sin(p.phase + p.rot3D) * 0.9;
      }
      p.vy += p.type === 'spark' ? gravity * 0.72 : gravity;
      p.vx *= drag;
      p.vy *= drag;
      p.rotation += p.rotationSpeed;
      p.rot3D += p.rot3DSpeed;
      p.alpha -= p.decay;

      if (p.alpha <= 0 || p.y > maxH) {
        this.particles.splice(i, 1);
      }
    }
  };

  ConfettiEngine.prototype._render = function () {
    if (!this.ctx || !this.canvas) return;
    var ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // 衝擊波光環 (Additive)
    if (this.rings.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (var r = 0; r < this.rings.length; r++) {
        var rg = this.rings[r];
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
        ctx.strokeStyle = rg.color;
        ctx.globalAlpha = rg.alpha;
        ctx.lineWidth = Math.max(1.5, 8 * rg.alpha);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (var i = 0; i < this.particles.length; i++) {
      var p = this.particles[i];
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);

      if (p.type === 'spark') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.px, p.py);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.7, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.translate(p.x, p.y);
        if (p.type === 'coin') {
          ctx.scale(Math.cos(p.rot3D), 1);
          var rad = p.size;
          ctx.beginPath();
          ctx.arc(0, 0, rad, 0, Math.PI * 2);
          ctx.fillStyle = Math.cos(p.rot3D) > 0 ? '#facc15' : '#ca8a04';
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = '#fef9c3';
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, 0, rad * 0.6, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255,255,255,0.65)';
          ctx.stroke();
        } else if (p.type === 'star') {
          ctx.globalCompositeOperation = 'lighter';
          ctx.rotate((p.rotation * Math.PI) / 180);
          var s = p.size * 1.25;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(0, -s);
          ctx.lineTo(s * 0.24, -s * 0.24);
          ctx.lineTo(s, 0);
          ctx.lineTo(s * 0.24, s * 0.24);
          ctx.lineTo(0, s);
          ctx.lineTo(-s * 0.24, s * 0.24);
          ctx.lineTo(-s, 0);
          ctx.lineTo(-s * 0.24, -s * 0.24);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.beginPath();
          ctx.arc(0, 0, s * 0.22, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.rotate((p.rotation * Math.PI) / 180);
          ctx.scale(1, Math.cos(p.rot3D) * 0.85 + 0.15);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size * 0.65, -p.size * 0.32, p.size * 1.3, p.size * 0.64);
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.fillRect(-p.size * 0.65, -p.size * 0.32, p.size * 1.3, p.size * 0.18);
        }
      }
      ctx.restore();
    }
  };

  ConfettiEngine.prototype.stop = function () {
    this.isActive = false;
    if (this.animationId) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.animationId);
      }
      this.animationId = null;
    }
    this.particles = [];
    this.rings = [];
    if (this.ctx && this.canvas) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  };

  return ConfettiEngine;
});
