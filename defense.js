/**
 * 國中生物 3-3 人體的防禦作用 核心互動與自動評量邏輯
 * 整合：三道防線接力、課後小偵探、10 題隨堂測驗、交卷身分二次確認、8秒逾時防護、雙向同步 GAS
 */

const STORAGE_KEY_PREFIX = "bio_3_3_defense_";
const STORAGE_KEY_DATA = `${STORAGE_KEY_PREFIX}form_data`;
const STORAGE_KEY_TIMESTAMP = `${STORAGE_KEY_PREFIX}last_active`;
const STORAGE_KEY_SUBMITTED = `${STORAGE_KEY_PREFIX}is_submitted`;

// 正課通用 GAS 網址 (與 3-2, 4-1, 4-2 完全一致)
const GAS_URL = "https://script.google.com/macros/s/AKfycby2-Pj2Nz1NFonB11rtsHXMMGU2qxLxvbjV0KCu4pi4oNXv2QLp0tK8m1XNYWvlCRJoEA/exec";

// 任務一～任務二 答案與配分 (滿分 50 分)
// 任務一表格 (6格，每格 5 分 = 30分)
// 任務二課後小偵探 (偵探1佔 10分，偵探2之①②各佔 5分 = 20分)
// 共 50 分
const TASK_1_AND_2_ANSWERS = {
  // 任務一表格 (30分)
  t1_line1_prop: { ans: "非專一性", pts: 5 },
  t1_line1_barrier: { ans: "黏膜", pts: 5 },
  t1_line2_prop: { ans: "非專一性", pts: 5 },
  t1_line2_action: { ans: "吞噬", pts: 5 },
  t1_line3_prop: { ans: "專一性", pts: 5 },
  t1_line3_mech: { ans: ["破壞受感染的細胞", "針對病原體產生抗體"], pts: 5 }, // 機制一與機制二可任意對調

  // 任務二課後小偵探 (20分)
  det_q1: { ans: "破壞受感染的細胞", pts: 10 },
  det_q2_speed: { ans: "變快", pts: 5 },
  det_q2_power: { ans: "更強", pts: 5 }
};

// 任務三 10 題隨堂測驗正解與課本解析 (每題 5 分，共 50 分)
const MCQ_ANSWERS = {
  mcq_1: {
    ans: "B",
    explain: "課本 p. 116 明定皮膚與消化道、呼吸道、泌尿道等表面的黏膜組成第一道防線（皮膜的阻隔），屬於非專一性防禦。"
  },
  mcq_2: {
    ans: "C",
    explain: "課本 p. 116 指出皮膜受損引發發炎反應（紅、腫、熱、痛），促使更多白血球聚集至傷口吞噬病原體，阻止擴大感染。"
  },
  mcq_3: {
    ans: "A",
    explain: "課本 p. 116 說明皮膜的阻隔、發炎反應和吞噬作用都沒有針對特定病原體，皆屬於非專一性的防禦作用。"
  },
  mcq_4: {
    ans: "B",
    explain: "課本 p. 117 第三道防線指出特殊白血球的作用包含「破壞受感染的細胞」與「針對病原體產生抗體」。"
  },
  mcq_5: {
    ans: "A",
    explain: "課本 p. 117 以「腸病毒引起的防禦作用，只能對抗腸病毒感染，卻無法對抗流行性感冒病毒所引發的感染」說明專一性。"
  },
  mcq_6: {
    ans: "C",
    explain: "課本 p. 119 知識便利貼列出疫苗成分包括：沒感染力的病原體、弱化的病原體、病原體表面特殊蛋白質（模擬表面特徵）。"
  },
  mcq_7: {
    ans: "C",
    explain: "依課本 p. 118 圖 3-20，第一次接觸病原體或施打疫苗時反應較慢且較弱；第二次接觸相同病原體時反應速度快且效果更強。"
  },
  mcq_8: {
    ans: "B",
    explain: "課本 p. 118 說明第二次感染相同病原體時，部分白血球已對此病原體留下記憶，可快速大量增生或製造抗體。"
  },
  mcq_9: {
    ans: "A",
    explain: "課本 p. 121 重點整理指出淋巴結聚集許多白血球，可過濾病原體；紅血球運輸氧氣，血漿可運輸抗體等物質。"
  },
  mcq_10: {
    ans: "C",
    explain: "第三道防線由特殊白血球針對病原體產生抗體並具專一性；疫苗是模擬病原體表面特徵引發專一性防禦並留下記憶，非直接注射抗體。"
  }
};

// DOM 初始化
document.addEventListener("DOMContentLoaded", () => {
  // 1. 支援派卷大廳 ?reset=1 與派卷鎖班 ?class=704
  const urlParams = new URLSearchParams(window.location.search);
  const lockedCls = (urlParams.get("class") || urlParams.get("lockClass") || "").trim();
  if (urlParams.get("reset") === "1") {
    localStorage.removeItem(STORAGE_KEY_DATA);
    localStorage.removeItem(STORAGE_KEY_TIMESTAMP);
    localStorage.removeItem(STORAGE_KEY_SUBMITTED);
    if (window.history && window.history.replaceState) {
      const keepUrl = lockedCls ? `${window.location.pathname}?class=${encodeURIComponent(lockedCls)}` : window.location.pathname;
      window.history.replaceState({}, document.title, keepUrl);
    }
  }

  // 1.5 🛡️ 派卷換班自動清空：掃碼新班級 (?class=705) 與平板殘留班級不同時，立即清空上一班！
  if (lockedCls) {
    try {
      const prev = JSON.parse(localStorage.getItem(STORAGE_KEY_DATA) || "null");
      if (prev && prev.sClass && prev.sClass !== lockedCls) {
        localStorage.removeItem(STORAGE_KEY_DATA);
        localStorage.removeItem(STORAGE_KEY_TIMESTAMP);
        localStorage.removeItem(STORAGE_KEY_SUBMITTED);
      }
    } catch (e) {}
  }

  // 2. 平板車四重防護：超過 40 分鐘（換班上課）自動清空前一位作答紀錄
  checkBioSessionTimeout();

  initDropdowns();
  bindStepperEvents();
  bindFormEvents();
  restoreFormData();

  // 2.5 若派卷網址鎖定班級 (?class=XXX)，強制鎖定班級選單防選錯班
  if (lockedCls) {
    const clsSel = document.getElementById("studentClass");
    if (clsSel && Array.from(clsSel.options).some(o => o.value === lockedCls)) {
      clsSel.value = lockedCls;
      clsSel.disabled = true;
      clsSel.style.background = "#f3e8ff";
      clsSel.style.color = "#5b21b6";
      clsSel.style.fontWeight = "800";
      clsSel.style.cursor = "not-allowed";
      const lbl = document.querySelector('label[for="studentClass"]');
      if (lbl && !lbl.querySelector('.locked-cls-tag')) {
        lbl.insertAdjacentHTML("beforeend", ` <span class="locked-cls-tag" style="background:#f3e8ff;color:#6d28d9;border:1px solid #c4b5fd;padding:1px 6px;border-radius:999px;font-size:0.75rem;font-weight:800;">🔒 本節鎖定 ${lockedCls}</span>`);
      }
    }
  }

  // 3. 偵測平板殘留前一位同學資料時，彈出【身分覆核門禁】確認或一鍵清空
  checkStudentIdentityAndStatus();

  // 若先前已交卷，顯示下方「換下一位同學」快捷按鈕
  const submittedRecord = localStorage.getItem(STORAGE_KEY_SUBMITTED);
  if (submittedRecord) {
    const inlineBtn = document.getElementById("btnNextStudentInline");
    if (inlineBtn) inlineBtn.classList.remove("hidden");
    try {
      const rec = JSON.parse(submittedRecord);
      showToast(`歡迎回來！您先前已完成交卷（總分：${rec.score} 分）`);
    } catch(e) {}
  }
});

// 40 分鐘跨節超時自動清空（平板車防護）
function checkBioSessionTimeout() {
  const lastTime = localStorage.getItem(STORAGE_KEY_TIMESTAMP);
  if (lastTime) {
    const elapsed = Date.now() - parseInt(lastTime, 10);
    if (elapsed > 40 * 60 * 1000) {
      localStorage.removeItem(STORAGE_KEY_DATA);
      localStorage.removeItem(STORAGE_KEY_TIMESTAMP);
      localStorage.removeItem(STORAGE_KEY_SUBMITTED);
    }
  }
}

// 身分覆核門禁 Modal（防止上一位忘記清空導致下一位誤蓋成績）
function checkStudentIdentityAndStatus() {
  const savedDataRaw = localStorage.getItem(STORAGE_KEY_DATA);
  if (!savedDataRaw) return;
  try {
    const data = JSON.parse(savedDataRaw);
    if (data.sClass && data.sSeat && data.sName) {
      const modal = document.getElementById("identityVerifyModal");
      const nameSpan = document.getElementById("savedClassSeatName");
      if (modal && nameSpan) {
        nameSpan.textContent = `${data.sClass} 班 ${data.sSeat} 號 ${data.sName}`;
        modal.classList.remove("hidden");
      }
    }
  } catch (e) {}
}

// 一鍵乾淨重置（確認清除並換下一位同學作答）
function startFreshQuiz(isNewStudent) {
  localStorage.removeItem(STORAGE_KEY_DATA);
  localStorage.removeItem(STORAGE_KEY_TIMESTAMP);
  localStorage.removeItem(STORAGE_KEY_SUBMITTED);

  document.querySelectorAll("input").forEach(i => {
    if (i.type === "radio" || i.type === "checkbox") i.checked = false;
    else i.value = "";
  });

  document.querySelectorAll("select").forEach(s => {
    s.selectedIndex = 0;
  });

  document.querySelectorAll(".choice-opt-label").forEach(l => {
    l.classList.remove("is-selected", "is-correct-target", "is-wrong-target");
  });

  document.querySelectorAll(".explain-card").forEach(el => el.remove());

  const inlineBtn = document.getElementById("btnNextStudentInline");
  if (inlineBtn) inlineBtn.classList.add("hidden");

  switchToStep("1");
  window.scrollTo({ top: 0, behavior: "smooth" });

  if (isNewStudent) {
    showToast("✅ 已清空平板作答資料，請下一位同學填寫！");
  }
}

// 初始化班級座號下拉選單
function initDropdowns() {
  const classSelect = document.getElementById("studentClass");
  const seatSelect = document.getElementById("studentSeat");

  // 701 - 710 班、7甲、7乙、7丙
  for (let i = 1; i <= 10; i++) {
    const opt = document.createElement("option");
    const val = `7${i < 10 ? '0' + i : i}`;
    opt.value = val;
    opt.textContent = `${val} 班`;
    classSelect.appendChild(opt);
  }
  ["7甲", "7乙", "7丙"].forEach(val => {
    const opt = document.createElement("option");
    opt.value = val;
    opt.textContent = `${val} 班`;
    classSelect.appendChild(opt);
  });

  // 01 - 35 號 (嚴格鎖定前導零)
  for (let i = 1; i <= 35; i++) {
    const opt = document.createElement("option");
    const val = i < 10 ? `0${i}` : `${i}`;
    opt.value = val;
    opt.textContent = `${val} 號`;
    seatSelect.appendChild(opt);
  }
}

// 綁定 Stepper 關卡切換
function bindStepperEvents() {
  const stepBtns = document.querySelectorAll(".step-btn");
  stepBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const step = btn.getAttribute("data-step");
      switchToStep(step);
    });
  });
}

function switchToStep(stepNum) {
  // 更新按鈕樣式
  document.querySelectorAll(".step-btn").forEach(btn => {
    btn.classList.toggle("active", btn.getAttribute("data-step") === String(stepNum));
  });

  // 切換卡片顯示
  for (let i = 1; i <= 3; i++) {
    const card = document.getElementById(`stepCard${i}`);
    if (card) {
      card.style.display = String(i) === String(stepNum) ? "block" : "none";
    }
  }

  // 自動平滑滾動到卡片頂部
  const targetCard = document.getElementById(`stepCard${stepNum}`);
  if (targetCard) {
    targetCard.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

// YouTube 秒數跳轉
function seekVideoTo(seconds) {
  const iframe = document.getElementById("ytPlayer");
  if (!iframe) return;
  iframe.contentWindow.postMessage(JSON.stringify({
    event: "command",
    func: "seekTo",
    args: [seconds, true]
  }), "*");
  iframe.contentWindow.postMessage(JSON.stringify({
    event: "command",
    func: "playVideo",
    args: []
  }), "*");
}

// 綁定表單變更自動暫存（含換班防呆提醒）
function bindFormEvents() {
  // 換班提醒：必須在 saveFormData() 覆寫暫存前偵測
  const classEl = document.getElementById("studentClass");
  if (classEl) {
    classEl.addEventListener("change", () => {
      const raw = localStorage.getItem(STORAGE_KEY_DATA);
      if (!raw) return;
      try {
        const d = JSON.parse(raw);
        const newCls = classEl.value;
        if (d.sClass && newCls && d.sClass !== newCls && (d.sSeat || d.sName)) {
          if (confirm(`⚠️ 系統偵測到班級已切換為【${newCls} 班】！\n\n是否清空上一班（${d.sClass} 班）的座號姓名與作答紀錄，開始全新作答？`)) {
            startFreshQuiz(true);
            classEl.value = newCls;
          }
        }
      } catch (e) {}
    });
  }

  const inputs = document.querySelectorAll("select, input");
  inputs.forEach(input => {
    input.addEventListener("change", () => {
      saveFormData();
      updateChoiceLabelStyles();
    });
    if (input.type === "text") {
      input.addEventListener("input", saveFormData);
    }
  });

  // 交卷按鈕
  const submitBtn = document.getElementById("btnSubmitAll");
  if (submitBtn) {
    submitBtn.addEventListener("click", handleSubmit);
  }

  // 成果卡按鈕：關閉檢視解析 / 換下一位同學清空平板
  const btnCloseResult = document.getElementById("btnCloseResult");
  if (btnCloseResult) {
    btnCloseResult.addEventListener("click", () => {
      document.getElementById("resultModal").classList.add("hidden");
    });
  }

  const handleNextStudentReset = () => {
    if (confirm("確認完成並換下一位同學？\n\n點擊「確定」將清空本平板的所有填答與姓名資料，讓下一位同學全新作答！")) {
      startFreshQuiz(true);
      location.reload();
    }
  };

  const btnNextStudentReset = document.getElementById("btnNextStudentReset");
  if (btnNextStudentReset) {
    btnNextStudentReset.addEventListener("click", handleNextStudentReset);
  }

  const btnNextStudentInline = document.getElementById("btnNextStudentInline");
  if (btnNextStudentInline) {
    btnNextStudentInline.addEventListener("click", handleNextStudentReset);
  }

  // 身分覆核門禁按鈕
  const btnContinueDraft = document.getElementById("btnContinueDraft");
  if (btnContinueDraft) {
    btnContinueDraft.addEventListener("click", () => {
      document.getElementById("identityVerifyModal").classList.add("hidden");
    });
  }

  const btnResetForNewStudent = document.getElementById("btnResetForNewStudent");
  if (btnResetForNewStudent) {
    btnResetForNewStudent.addEventListener("click", () => {
      startFreshQuiz(true);
      document.getElementById("identityVerifyModal").classList.add("hidden");
    });
  }
}

// 選項樣式動態更新 (選中高亮)
function updateChoiceLabelStyles() {
  document.querySelectorAll(".choice-opt-label").forEach(label => {
    const radio = label.querySelector('input[type="radio"]');
    if (radio && radio.checked) {
      label.classList.add("is-selected");
    } else {
      label.classList.remove("is-selected");
    }
  });
}

// 蒐集表單資料
function getFormData() {
  const mcq = {};
  for (let i = 1; i <= 10; i++) {
    const checked = document.querySelector(`input[name="mcq_${i}"]:checked`);
    mcq[`mcq_${i}`] = checked ? checked.value : "";
  }

  const checkedDetQ1 = document.querySelector('input[name="det_q1"]:checked');

  return {
    sClass: document.getElementById("studentClass").value,
    sSeat: document.getElementById("studentSeat").value,
    sName: document.getElementById("studentName").value.trim(),
    t1_line1_prop: document.getElementById("t1_line1_prop").value,
    t1_line1_barrier: document.getElementById("t1_line1_barrier").value,
    t1_line2_prop: document.getElementById("t1_line2_prop").value,
    t1_line2_action: document.getElementById("t1_line2_action").value,
    t1_line3_prop: document.getElementById("t1_line3_prop").value,
    t1_line3_mech1: document.getElementById("t1_line3_mech1").value,
    t1_line3_mech2: document.getElementById("t1_line3_mech2").value,
    det_q1: checkedDetQ1 ? checkedDetQ1.value : "",
    det_q2_speed: document.getElementById("det_q2_speed").value,
    det_q2_power: document.getElementById("det_q2_power").value,
    mcq: mcq
  };
}

// 本地暫存
function saveFormData() {
  const data = getFormData();
  localStorage.setItem(STORAGE_KEY_DATA, JSON.stringify(data));
  localStorage.setItem(STORAGE_KEY_TIMESTAMP, Date.now().toString());
  const badge = document.getElementById("autoSaveBadge");
  if (badge) {
    badge.innerHTML = `<span class="save-icon">💾</span> 本地已自動暫存`;
    badge.style.opacity = "1";
  }
}

// 還原暫存
function restoreFormData() {
  const raw = localStorage.getItem(STORAGE_KEY_DATA);
  if (!raw) return;
  try {
    const data = JSON.parse(raw);
    if (data.sClass) document.getElementById("studentClass").value = data.sClass;
    if (data.sSeat) document.getElementById("studentSeat").value = data.sSeat;
    if (data.sName) document.getElementById("studentName").value = data.sName;

    if (data.t1_line1_prop) document.getElementById("t1_line1_prop").value = data.t1_line1_prop;
    if (data.t1_line1_barrier) document.getElementById("t1_line1_barrier").value = data.t1_line1_barrier;
    if (data.t1_line2_prop) document.getElementById("t1_line2_prop").value = data.t1_line2_prop;
    if (data.t1_line2_action) document.getElementById("t1_line2_action").value = data.t1_line2_action;
    if (data.t1_line3_prop) document.getElementById("t1_line3_prop").value = data.t1_line3_prop;
    if (data.t1_line3_mech1) document.getElementById("t1_line3_mech1").value = data.t1_line3_mech1;
    if (data.t1_line3_mech2) document.getElementById("t1_line3_mech2").value = data.t1_line3_mech2;

    if (data.det_q1) {
      const r = document.querySelector(`input[name="det_q1"][value="${data.det_q1}"]`);
      if (r) r.checked = true;
    }
    if (data.det_q2_speed) document.getElementById("det_q2_speed").value = data.det_q2_speed;
    if (data.det_q2_power) document.getElementById("det_q2_power").value = data.det_q2_power;

    if (data.mcq) {
      Object.keys(data.mcq).forEach(qKey => {
        const val = data.mcq[qKey];
        if (val) {
          const r = document.querySelector(`input[name="${qKey}"][value="${val}"]`);
          if (r) r.checked = true;
        }
      });
    }

    updateChoiceLabelStyles();
  } catch(e) {}
}

// 交卷前防呆驗證與彈窗再次確認
function handleSubmit() {
  const data = getFormData();

  // 1. 身分防呆
  if (!data.sClass) {
    alert("⚠️ 請先在上方選擇【班級】！");
    document.getElementById("identityCard").scrollIntoView({ behavior: "smooth" });
    document.getElementById("studentClass").focus();
    return;
  }
  if (!data.sSeat) {
    alert("⚠️ 請先在上方選擇【座號】！");
    document.getElementById("identityCard").scrollIntoView({ behavior: "smooth" });
    document.getElementById("studentSeat").focus();
    return;
  }
  const validChineseRegex = /^[\u4e00-\u9fa5]{2,5}$/;
  if (!validChineseRegex.test(data.sName)) {
    alert("⚠️ 請填寫中文真實【姓名】（2~5 字，填寫錯誤將酌扣成績）！");
    document.getElementById("identityCard").scrollIntoView({ behavior: "smooth" });
    document.getElementById("studentName").focus();
    return;
  }

  // 2. 彈出【身分再次核對】防呆確認 Modal
  const modal = document.getElementById("identityConfirmModal");
  if (modal) {
    document.getElementById("confirmClassDisplay").textContent = `${data.sClass} 班`;
    document.getElementById("confirmSeatDisplay").textContent = data.sSeat;
    document.getElementById("confirmNameDisplay").textContent = data.sName;
    modal.style.display = "flex";

    document.getElementById("btnConfirmModify").onclick = () => {
      modal.style.display = "none";
      document.getElementById("identityCard").scrollIntoView({ behavior: "smooth" });
      document.getElementById("studentClass").focus();
    };

    document.getElementById("btnConfirmSubmit").onclick = () => {
      modal.style.display = "none";
      executeFinalSubmit(data);
    };
    return;
  }

  executeFinalSubmit(data);
}

// 執行正式計分與繳交
function executeFinalSubmit(data) {
  // 1. 計算任務一～任務二 基礎歷程分 (滿分 50 分)
  let task1And2Score = 0;

  // 任務一表格 (6格)
  if (data.t1_line1_prop === TASK_1_AND_2_ANSWERS.t1_line1_prop.ans) task1And2Score += 5;
  if (data.t1_line1_barrier === TASK_1_AND_2_ANSWERS.t1_line1_barrier.ans) task1And2Score += 5;
  if (data.t1_line2_prop === TASK_1_AND_2_ANSWERS.t1_line2_prop.ans) task1And2Score += 5;
  if (data.t1_line2_action === TASK_1_AND_2_ANSWERS.t1_line2_action.ans) task1And2Score += 5;
  if (data.t1_line3_prop === TASK_1_AND_2_ANSWERS.t1_line3_prop.ans) task1And2Score += 5;

  // 機制一與機制二可任意對調
  const mechUser = [data.t1_line3_mech1, data.t1_line3_mech2];
  const targetMechs = TASK_1_AND_2_ANSWERS.t1_line3_mech.ans;
  if (mechUser.includes(targetMechs[0]) && mechUser.includes(targetMechs[1])) {
    task1And2Score += 5;
  } else if (mechUser.includes(targetMechs[0]) || mechUser.includes(targetMechs[1])) {
    task1And2Score += 2.5;
  }

  // 任務二課後小偵探 (20分)
  if (data.det_q1 === TASK_1_AND_2_ANSWERS.det_q1.ans) task1And2Score += 10;
  if (data.det_q2_speed === TASK_1_AND_2_ANSWERS.det_q2_speed.ans) task1And2Score += 5;
  if (data.det_q2_power === TASK_1_AND_2_ANSWERS.det_q2_power.ans) task1And2Score += 5;

  task1And2Score = Math.round(task1And2Score * 10) / 10;

  // 2. 計算任務三 隨堂測驗 (10題每題5分，滿分 50 分)
  let mcqScore = 0;
  let correctCount = 0;
  for (let i = 1; i <= 10; i++) {
    const qKey = `mcq_${i}`;
    const userVal = data.mcq[qKey];
    if (userVal === MCQ_ANSWERS[qKey].ans) {
      mcqScore += 5;
      correctCount++;
    }
  }

  // 3. 全卷總成績 (滿分 100 分)
  const totalScore = Math.round(task1And2Score + mcqScore);

  // 渲染選擇題課本解析
  renderMCQExplanations(data);

  // 顯示成果卡
  document.getElementById("resStudentInfo").textContent = `${data.sClass} 班 ${data.sSeat} 號 ${data.sName} 同學`;
  document.getElementById("resScore").textContent = totalScore;
  document.getElementById("resDetail").innerHTML = `
    <div style="line-height:1.6; margin-top:4px;">
      🛡️ <strong>三道防線與小偵探（任務一～二）：</strong>${task1And2Score} / 50 分<br>
      🎯 <strong>核心素養檢核（任務三選擇）：</strong>${mcqScore} / 50 分（答對 ${correctCount} / 10 題）
    </div>
  `;
  document.getElementById("resultModal").classList.remove("hidden");

  // 本地標記已繳交，並開啟下方「換下一位同學」快捷鈕
  localStorage.setItem(STORAGE_KEY_SUBMITTED, JSON.stringify({
    score: totalScore,
    timestamp: Date.now()
  }));
  localStorage.setItem(STORAGE_KEY_TIMESTAMP, Date.now().toString());
  const inlineBtn = document.getElementById("btnNextStudentInline");
  if (inlineBtn) inlineBtn.classList.remove("hidden");

  // 自動平滑滾動切換至任務三展示解析
  switchToStep("3");

  // 背景提交雲端 GAS (8 秒逾時降級防護)
  submitToGasBackend(data, totalScore, task1And2Score, mcqScore);
}

// 提交至 Google Apps Script 雲端試算表後端
function submitToGasBackend(data, totalScore, task1And2Score, mcqScore) {
  const payload = {
    sheetId: "3-3",
    unit: "3-3 人體的防禦作用",
    studentClass: data.sClass,
    studentSeat: data.sSeat,
    studentName: data.sName,
    seatOrGroup: `${data.sSeat} 號`,
    studentGroup: "個人學習單",
    score: totalScore,
    scoreBreakdown: `防線與小偵探: ${task1And2Score}分 / 隨堂測驗: ${mcqScore}分`,
    answers: {
      totalScore: totalScore,
      task1And2Score: task1And2Score,
      mcqScore: mcqScore,
      formData: data
    },
    details: JSON.stringify({
      totalScore: totalScore,
      task1And2Score: task1And2Score,
      mcqScore: mcqScore,
      formData: data
    }),
    timestamp: new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
  };

  const statusEl = document.getElementById("resStatus");
  if (statusEl) statusEl.textContent = "⏳ 正在建立加密通道送出至教師儀表板...";

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);

  fetch(GAS_URL, {
    method: "POST",
    mode: "no-cors",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload),
    signal: controller.signal
  }).then(() => {
    clearTimeout(timeoutId);
    if (statusEl) statusEl.textContent = "✅ 成績已成功登錄至教師雲端試算表！";
    showToast("🎉 成績已順利上傳至教師儀表板！");
  }).catch(err => {
    clearTimeout(timeoutId);
    if (statusEl) statusEl.textContent = "💾 已安全儲存於平板暫存（斷網自動防護）";
    showToast("⚠️ 網路偶發不穩，成績已在本機安全留存");
  });
}

// 渲染第 3 關選擇題的即時解析與正誤高亮
function renderMCQExplanations(data) {
  for (let i = 1; i <= 10; i++) {
    const qKey = `mcq_${i}`;
    const userAns = data.mcq[qKey] || "";
    const targetInfo = MCQ_ANSWERS[qKey];

    // 清除舊解析
    const oldBox = document.getElementById(`explain_box_${i}`);
    if (oldBox) oldBox.remove();

    // 尋找題目外層容器
    const radioInputs = document.querySelectorAll(`input[name="${qKey}"]`);
    if (radioInputs.length > 0) {
      const qBlock = radioInputs[0].closest(".q-block");
      if (qBlock) {
        // 標記選項顏色
        radioInputs.forEach(input => {
          const parentLabel = input.closest(".choice-opt-label");
          if (parentLabel) {
            parentLabel.classList.remove("is-correct-target", "is-wrong-target");
            if (input.value === targetInfo.ans) {
              parentLabel.classList.add("is-correct-target");
            } else if (input.checked && input.value !== targetInfo.ans) {
              parentLabel.classList.add("is-wrong-target");
            }
          }
        });

        // 插入詳解卡片
        const isCorrect = userAns === targetInfo.ans;
        const explainCard = document.createElement("div");
        explainCard.id = `explain_box_${i}`;
        explainCard.className = "explain-card";
        explainCard.innerHTML = `
          <div>
            ${isCorrect ? '<span style="color:#10b981; font-weight:800;">✔ 答對 (+5分)</span>' : `<span style="color:#ef4444; font-weight:800;">✘ 答錯（您的選擇：${userAns || '未作答'}，正解：${targetInfo.ans}）</span>`}
          </div>
          <div style="margin-top:4px;">
            <strong>📖 課本觀念解析：</strong>${targetInfo.explain}
          </div>
        `;
        qBlock.appendChild(explainCard);
      }
    }
  }
}

// Toast 輕提示
function showToast(msg) {
  const toast = document.getElementById("cyberToast");
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add("show");
  setTimeout(() => {
    toast.classList.remove("show");
  }, 3500);
}
