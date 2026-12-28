(() => {
  'use strict';

  const simCanvas = document.querySelector('#simCanvas');
  const plotCanvas = document.querySelector('#plotCanvas');
  const sctx = simCanvas.getContext('2d');
  const pctx = plotCanvas.getContext('2d');
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];

  const state = {
    x: 0,
    xDot: 0,
    theta: 0.045,
    thetaDot: 0,
    integral: 0,
    mode: 'ai',
    massPole: 0.2,
    massCart: 1.0,
    length: 0.58,
    wind: 0,
    impulse: 0,
    time: 0,
    force: 0,
    gains: { kp: 42, ki: 0.8, kd: 8.6 },
    history: [],
    runningDemo: false,
    demoTimers: [],
    lastFrame: performance.now(),
    fpsFrames: 0,
    fpsStamp: performance.now()
  };

  const el = {
    angle: $('#angleValue'), position: $('#positionValue'), force: $('#forceValue'),
    statusChip: $('#statusChip'), statusText: $('#statusText'), flash: $('#disturbanceFlash'),
    kp: $('#kpValue'), ki: $('#kiValue'), kd: $('#kdValue'), kpBar: $('#kpBar'), kiBar: $('#kiBar'), kdBar: $('#kdBar'),
    gainMode: $('#gainModeLabel'), explain: $('#controllerExplain'), mass: $('#massSlider'), massValue: $('#massValue'),
    wind: $('#windSlider'), windValue: $('#windValue'), toast: $('#toast'), fps: $('#fpsLabel')
  };

  function fitCanvas(canvas, ctx) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(rect.width * dpr));
    const h = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    return rect;
  }

  function controller() {
    if (state.mode === 'off') {
      state.gains = { kp: 0, ki: 0, kd: 0 };
      return 0;
    }

    let kp = 36, ki = 0.45, kd = 7.2;
    if (state.mode === 'ai') {
      // Fixed tiny-network style gain scheduler for teaching: nonlinear features emulate an offline-trained policy.
      const a = Math.min(Math.abs(state.theta) / 0.35, 1);
      const v = Math.min(Math.abs(state.thetaDot) / 3, 1);
      const modelShift = Math.min(Math.abs(state.massPole - 0.2) / 0.3, 1);
      const h1 = Math.tanh(1.9 * a + 0.8 * v + 1.1 * modelShift - 0.35);
      const h2 = Math.tanh(0.7 * a + 1.7 * v - 0.4 * modelShift);
      kp = 39 + 14 * Math.max(0, h1) + 5 * modelShift;
      ki = 0.55 + 0.5 * Math.max(0, modelShift - a * .4);
      kd = 7.8 + 3.4 * Math.max(0, h2) + 1.6 * modelShift;
    }
    state.gains = { kp, ki, kd };
    state.integral = Math.max(-0.35, Math.min(0.35, state.integral + state.theta * (1 / 120)));
    const positionTerm = -1.1 * state.x - 1.7 * state.xDot;
    return kp * state.theta + ki * state.integral + kd * state.thetaDot + positionTerm;
  }

  function physicsStep(dt) {
    const g = 9.81;
    const mp = state.massPole;
    const mc = state.massCart;
    const total = mp + mc;
    const sin = Math.sin(state.theta);
    const cos = Math.cos(state.theta);
    let force = controller() + state.wind + state.impulse;
    force = Math.max(-45, Math.min(45, force));
    state.impulse *= 0.91;
    if (Math.abs(state.impulse) < .02) state.impulse = 0;

    const poleMassLength = mp * state.length;
    const temp = (force + poleMassLength * state.thetaDot * state.thetaDot * sin) / total;
    const thetaAcc = (g * sin - cos * temp) / (state.length * (4 / 3 - mp * cos * cos / total));
    const xAcc = temp - poleMassLength * thetaAcc * cos / total;

    state.xDot += xAcc * dt;
    state.x += state.xDot * dt;
    state.thetaDot += thetaAcc * dt;
    state.theta += state.thetaDot * dt;
    state.force = force;
    state.time += dt;

    // Soft virtual rail limits keep the classroom demo in frame.
    if (state.x > 2.35) { state.x = 2.35; state.xDot *= -.25; }
    if (state.x < -2.35) { state.x = -2.35; state.xDot *= -.25; }

    if (state.time - (state.history.at(-1)?.t ?? -1) > .04) {
      state.history.push({ t: state.time, theta: state.theta });
      while (state.history.length && state.history[0].t < state.time - 8) state.history.shift();
    }
  }

  function drawSimulation() {
    const r = fitCanvas(simCanvas, sctx);
    const w = r.width, h = r.height;
    sctx.clearRect(0, 0, w, h);
    const railY = h * .76;
    const scaleX = Math.min(w / 6.2, 150);
    const cartX = w / 2 + state.x * scaleX;
    const cartW = Math.max(72, Math.min(105, w * .12));
    const cartH = 35;
    const polePx = Math.min(165, h * .43);

    // rail
    sctx.strokeStyle = 'rgba(138,163,154,.35)'; sctx.lineWidth = 2;
    sctx.beginPath(); sctx.moveTo(35, railY + 24); sctx.lineTo(w - 35, railY + 24); sctx.stroke();
    for (let x = 45; x < w - 35; x += 32) {
      sctx.strokeStyle = 'rgba(138,163,154,.12)'; sctx.beginPath(); sctx.moveTo(x, railY + 25); sctx.lineTo(x - 8, railY + 33); sctx.stroke();
    }

    // cart shadow
    sctx.fillStyle = 'rgba(0,0,0,.35)';
    sctx.beginPath(); sctx.ellipse(cartX, railY + 29, cartW * .62, 8, 0, 0, Math.PI * 2); sctx.fill();

    // cart
    const grad = sctx.createLinearGradient(cartX - cartW / 2, 0, cartX + cartW / 2, 0);
    grad.addColorStop(0, '#55cbb9'); grad.addColorStop(1, '#b9ff5a');
    sctx.fillStyle = grad;
    roundRect(sctx, cartX - cartW / 2, railY - cartH / 2, cartW, cartH, 8); sctx.fill();
    sctx.fillStyle = '#10231e'; sctx.font = '800 10px Microsoft YaHei'; sctx.textAlign = 'center'; sctx.fillText('CART', cartX, railY + 4);
    [-1, 1].forEach(side => {
      sctx.fillStyle = '#06100d'; sctx.beginPath(); sctx.arc(cartX + side * cartW * .3, railY + cartH / 2 + 7, 10, 0, Math.PI * 2); sctx.fill();
      sctx.strokeStyle = '#59756b'; sctx.lineWidth = 3; sctx.beginPath(); sctx.arc(cartX + side * cartW * .3, railY + cartH / 2 + 7, 6, 0, Math.PI * 2); sctx.stroke();
    });

    // pendulum: theta is deviation from upright
    const pivotY = railY - cartH / 2 + 3;
    const tipX = cartX + Math.sin(state.theta) * polePx;
    const tipY = pivotY - Math.cos(state.theta) * polePx;
    sctx.strokeStyle = Math.abs(state.theta) < .087 ? '#b9ff5a' : Math.abs(state.theta) < .3 ? '#ffbd59' : '#ff6b6b';
    sctx.lineWidth = 9; sctx.lineCap = 'round'; sctx.shadowColor = sctx.strokeStyle; sctx.shadowBlur = 16;
    sctx.beginPath(); sctx.moveTo(cartX, pivotY); sctx.lineTo(tipX, tipY); sctx.stroke(); sctx.shadowBlur = 0;
    sctx.fillStyle = '#eaf5f1'; sctx.beginPath(); sctx.arc(tipX, tipY, 11 + state.massPole * 12, 0, Math.PI * 2); sctx.fill();
    sctx.fillStyle = '#07110f'; sctx.beginPath(); sctx.arc(cartX, pivotY, 6, 0, Math.PI * 2); sctx.fill();

    // upright target line
    sctx.save(); sctx.strokeStyle = 'rgba(99,230,211,.24)'; sctx.setLineDash([4, 7]); sctx.lineWidth = 1;
    sctx.beginPath(); sctx.moveTo(cartX, pivotY); sctx.lineTo(cartX, pivotY - polePx - 15); sctx.stroke(); sctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.roundRect(x, y, w, h, rr);
  }

  function drawPlot() {
    const r = fitCanvas(plotCanvas, pctx);
    const w = r.width, h = r.height;
    pctx.clearRect(0, 0, w, h);
    const top = 10, bottom = h - 15, center = (top + bottom) / 2;
    const maxDeg = 45;
    const yOf = rad => center - (rad * 180 / Math.PI) / maxDeg * (bottom - top) / 2;

    pctx.fillStyle = 'rgba(185,255,90,.045)';
    const safeTop = yOf(5 * Math.PI / 180), safeBottom = yOf(-5 * Math.PI / 180);
    pctx.fillRect(0, safeTop, w, safeBottom - safeTop);
    pctx.strokeStyle = 'rgba(185,255,90,.22)'; pctx.setLineDash([4, 6]); pctx.lineWidth = 1;
    [safeTop, safeBottom].forEach(y => { pctx.beginPath(); pctx.moveTo(0, y); pctx.lineTo(w, y); pctx.stroke(); });
    pctx.setLineDash([]);
    pctx.strokeStyle = 'rgba(138,163,154,.12)'; pctx.beginPath(); pctx.moveTo(0, center); pctx.lineTo(w, center); pctx.stroke();

    if (state.history.length > 1) {
      const start = state.time - 8;
      pctx.beginPath();
      state.history.forEach((d, i) => {
        const x = ((d.t - start) / 8) * w;
        const y = Math.max(top, Math.min(bottom, yOf(d.theta)));
        if (i === 0) pctx.moveTo(x, y); else pctx.lineTo(x, y);
      });
      const g = pctx.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#3cae9d'); g.addColorStop(1, '#8ff2e3');
      pctx.strokeStyle = g; pctx.lineWidth = 2; pctx.shadowColor = '#63e6d3'; pctx.shadowBlur = 8; pctx.stroke(); pctx.shadowBlur = 0;
    }
  }

  function updateUI() {
    const deg = state.theta * 180 / Math.PI;
    el.angle.textContent = `${deg >= 0 ? '+' : ''}${deg.toFixed(1)}°`;
    el.position.textContent = `${state.x >= 0 ? '+' : ''}${state.x.toFixed(2)} m`;
    el.force.textContent = `${state.force >= 0 ? '+' : ''}${state.force.toFixed(1)} N`;
    el.kp.textContent = state.gains.kp.toFixed(1); el.ki.textContent = state.gains.ki.toFixed(1); el.kd.textContent = state.gains.kd.toFixed(1);
    el.kpBar.style.width = `${Math.min(100, state.gains.kp / 60 * 100)}%`;
    el.kiBar.style.width = `${Math.min(100, state.gains.ki / 1.2 * 100)}%`;
    el.kdBar.style.width = `${Math.min(100, state.gains.kd / 13 * 100)}%`;

    el.statusChip.classList.remove('unstable', 'recovering');
    if (Math.abs(deg) < 5 && Math.abs(state.thetaDot) < .35) {
      el.statusText.textContent = '系统稳定';
    } else if (Math.abs(deg) < 25) {
      el.statusChip.classList.add('recovering'); el.statusText.textContent = '正在恢复';
    } else {
      el.statusChip.classList.add('unstable'); el.statusText.textContent = state.mode === 'off' ? '开环失稳' : '偏离较大';
    }
  }

  function setMode(mode, announce = true) {
    state.mode = mode;
    state.integral = 0;
    $$('.mode-tab').forEach(btn => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('active', active); btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const copy = {
      off: ['控制器关闭', '控制器没有输出，倒立摆在重力作用下自然失稳。'],
      pid: ['参数保持固定', '固定增益适合标称工况；对象质量变化后，恢复速度与超调量会改变。'],
      ai: ['动态调整中', '小型神经网络根据摆角、角速度与误差历史，实时调度 PID 增益。']
    }[mode];
    el.gainMode.textContent = copy[0]; el.explain.textContent = copy[1];
    if (announce) showToast({ off: '控制器已关闭：观察开环失稳', pid: '已切换固定 PID', ai: '已切换 AI 自整定控制' }[mode]);
  }

  function reset(quiet = false) {
    state.x = 0; state.xDot = 0; state.theta = .045; state.thetaDot = 0; state.integral = 0; state.impulse = 0;
    state.time = 0; state.history = [];
    if (!quiet) showToast('实验已重置');
  }

  function push(direction) {
    const strength = 18 * direction;
    state.impulse += strength;
    state.thetaDot -= direction * .28;
    el.flash.textContent = `${direction > 0 ? '外部扰动 +18 N →' : '← 外部扰动 −18 N'}`;
    el.flash.classList.add('show');
    setTimeout(() => el.flash.classList.remove('show'), 700);
  }

  function showToast(message) {
    el.toast.textContent = message; el.toast.classList.add('show');
    clearTimeout(showToast.timer); showToast.timer = setTimeout(() => el.toast.classList.remove('show'), 1700);
  }

  function selectStep(step) {
    $$('.stepper button').forEach(b => b.classList.toggle('active', Number(b.dataset.step) === step));
    if (step === 1) { reset(true); setMode('off'); setTimeout(() => push(1), 300); }
    if (step === 2) { reset(true); state.massPole = .2; el.mass.value = .2; syncSliders(); setMode('pid'); setTimeout(() => push(1), 300); }
    if (step === 3) { reset(true); state.massPole = .45; el.mass.value = .45; syncSliders(); setMode('pid'); setTimeout(() => push(1), 300); }
    if (step === 4) { reset(true); state.massPole = .45; el.mass.value = .45; syncSliders(); setMode('ai'); setTimeout(() => push(1), 300); }
  }

  function autoDemo() {
    if (state.runningDemo) return;
    state.runningDemo = true; $('#demoBtn').innerHTML = '<span>■</span> 演示进行中';
    state.demoTimers.forEach(clearTimeout); state.demoTimers = [];
    const sequence = [[0, 1], [2600, 2], [5200, 3], [8100, 4]];
    sequence.forEach(([delay, step]) => state.demoTimers.push(setTimeout(() => selectStep(step), delay)));
    state.demoTimers.push(setTimeout(() => {
      state.runningDemo = false; $('#demoBtn').innerHTML = '<span>▶</span> 自动演示'; showToast('演示完成：稳定性 + 适应性');
    }, 11600));
  }

  function syncSliders() {
    state.massPole = Number(el.mass.value); state.wind = Number(el.wind.value);
    el.massValue.textContent = `${state.massPole.toFixed(2)} kg`;
    el.windValue.textContent = `${state.wind > 0 ? '+' : ''}${state.wind.toFixed(state.wind % 1 ? 1 : 0)} N`;
  }

  function animate(now) {
    const rawDt = Math.min(.035, (now - state.lastFrame) / 1000 || .016);
    state.lastFrame = now;
    const substeps = 4, dt = rawDt / substeps;
    for (let i = 0; i < substeps; i++) physicsStep(dt);
    drawSimulation(); drawPlot(); updateUI();
    state.fpsFrames++;
    if (now - state.fpsStamp > 1000) {
      el.fps.textContent = `${Math.round(state.fpsFrames * 1000 / (now - state.fpsStamp))} FPS`;
      state.fpsFrames = 0; state.fpsStamp = now;
    }
    requestAnimationFrame(animate);
  }

  $$('.mode-tab').forEach(btn => btn.addEventListener('click', () => setMode(btn.dataset.mode)));
  $$('.stepper button').forEach(btn => btn.addEventListener('click', () => selectStep(Number(btn.dataset.step))));
  $('#pushLeft').addEventListener('click', () => push(-1));
  $('#pushRight').addEventListener('click', () => push(1));
  $('#resetBtn').addEventListener('click', () => reset());
  $('#demoBtn').addEventListener('click', autoDemo);
  el.mass.addEventListener('input', syncSliders); el.wind.addEventListener('input', syncSliders);
  $('#fullscreenBtn').addEventListener('click', async () => {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.(); else await document.exitFullscreen?.();
  });
  window.addEventListener('keydown', e => {
    if (['ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.key === '1') setMode('off'); if (e.key === '2') setMode('pid'); if (e.key === '3') setMode('ai');
    if (e.key === 'ArrowLeft') push(-1); if (e.key === 'ArrowRight') push(1);
    if (e.code === 'Space') reset(); if (e.key.toLowerCase() === 'a') autoDemo();
  });

  syncSliders(); setMode('ai', false); reset(true); requestAnimationFrame(animate);
})();
