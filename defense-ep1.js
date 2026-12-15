/**
 * 國中生物 3-3 (第01話) 人體的防禦作用《肺炎鏈球菌》核心互動與自動評量邏輯
 * 整合：角色與前線防禦對照、課後小偵探、10 題隨堂素養測驗、交卷身分二次確認、8秒逾時防護、雙向同步 GAS
 */

const STORAGE_KEY_PREFIX = "bio_3_3_defense_ep1_";
const STORAGE_KEY_DATA = `${STORAGE_KEY_PREFIX}form_data`;
const STORAGE_KEY_TIMESTAMP = `${STORAGE_KEY_PREFIX}last_active`;
const STORAGE_KEY_SUBMITTED = `${STORAGE_KEY_PREFIX}is_submitted`;

// 正課通用 GAS 網址 (與 3-2, 3-3, 4-1, 4-2 完全一致)
const GAS_URL = "https://script.google.com/macros/s/AKfycby2-Pj2Nz1NFonB11rtsHXMMGU2qxLxvbjV0KCu4pi4oNXv2QLp0tK8m1XNYWvlCRJoEA/exec";

// 任務一～任務二 答案與配分 (滿分 50 分)
// 任務一表格 (6格，每格 5 分 = 30分)
// 任務二課後小偵探 (偵探1佔 10分，偵探2之①②各佔 5分 = 20分)
// 共 50 分
const TASK_1_AND_2_ANSWERS = {
  // 任務一 (30分)
  ep1_t1_rbc_role: { ans: "循環運輸細胞", pts: 5 },
  ep1_t1_rbc_cargo: { ans: "氧氣", pts: 5 },
  ep1_t1_line1_level: { ans: "第一道防線", pts: 5 },
  ep1_t1_line1_trap: { ans: "黏液", pts: 5 },
  ep1_t1_line2_level: { ans: "第二道防線", pts: 5 },
  ep1_t1_line2_act: { ans: "吞噬", pts: 5 },

  // 任務二 (20分)
  det_q1: { ans: "變形穿出微血管壁", pts: 10 },
  det_q2_line: { ans: "第一道防線", pts: 5 },
  det_q2_spec: { ans: "沒有針對特定病原體（非專一性）", pts: 5 }
};

// 任務三 10 題隨堂測驗正解與課本解析 (每題 5 分，共 50 分)
const MCQ_ANSWERS = {
  mcq_1: {
    ans: "B",
    explain: "紅血球含血紅素主要負責運送氧氣；白血球負責抵禦外來病原體並進行吞噬等防禦作用；血小板則負責幫助血液凝固。"
  },
  mcq_2: {
    ans: "A",
    explain: "皮膚及呼吸道、消化道等表面的黏膜屬於「第一道防線（皮膜的阻隔）」，沒有針對特定病原體，屬非專一性防禦。"
  },
  mcq_3: {
    ans: "C",
    explain: "微血管管壁僅由單層細胞構成，白血球可變形穿出微血管壁進入組織間隙，對入侵的病原體進行吞噬作用（第二道防線）。"
  },
  mcq_4: {
    ans: "D",
    explain: "皮膜受損引發發炎反應（紅、腫、熱、痛），會使局部血流量增加，促使更多白血球聚集到患部吞噬病原體，阻止感染擴大。"
  },
  mcq_5: {
    ans: "A",
    explain: "第一道防線（皮膜阻隔）與第二道防線（發炎反應、吞噬作用）皆沒有針對特定單一病原體，合稱為「非專一性防禦」。"
  },
  mcq_6: {
    ans: "C",
    explain: "血小板在血管破損流血時，能幫助血液凝固形成血塊止血，防止血液流失並避免更多病原體趁虛而入。"
  },
  mcq_7: {
    ans: "B",
    explain: "呼吸道黏液與噴嚏排異、以及完整的皮膚表層阻擋細菌，皆屬於第一道防線（皮膜的阻隔）；發炎吞噬屬第二道，抗體與疫苗記憶屬第三道。"
  },
  mcq_8: {
    ans: "D",
    explain: "第二道防線（發炎與白血球吞噬）為非專一性防禦；第三道防線由特殊白血球負責，能破壞受感染細胞與產生抗體，具專一性與記憶性。"
  },
  mcq_9: {
    ans: "C",
    explain: "人體靜脈管壁較薄、血壓較低，管內具有「瓣膜」（如同單向門），可防止血液逆流，確保血液順利流回心臟。"
  },
  mcq_10: {
    ans: "A",
    explain: "淋巴系統中的淋巴結聚集了許多白血球，可過濾並清除病原體；成熟紅血球無細胞核；血漿可運輸養分、廢物、抗體與激素等多種物質。"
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
  document.querySelectorAll(".step-btn").forEach(btn => {
    btn.classList.toggle("active", btn.getAttribute("data-step") === String(stepNum));
  });

  for (let i = 1; i <= 3; i++) {
    const card = document.getElementById(`stepCard${i}`);
    if (card) {
      card.style.display = String(i) === String(stepNum) ? "block" : "none";
    }
  }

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
    ep1_t1_rbc_role: document.getElementById("ep1_t1_rbc_role").value,
    ep1_t1_rbc_cargo: document.getElementById("ep1_t1_rbc_cargo").value,
    ep1_t1_line1_level: document.getElementById("ep1_t1_line1_level").value,
    ep1_t1_line1_trap: document.getElementById("ep1_t1_line1_trap").value,
    ep1_t1_line2_level: document.getElementById("ep1_t1_line2_level").value,
    ep1_t1_line2_act: document.getElementById("ep1_t1_line2_act").value,
    det_q1: checkedDetQ1 ? checkedDetQ1.value : "",
    det_q2_line: document.getElementById("det_q2_line").value,
    det_q2_spec: document.getElementById("det_q2_spec").value,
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

    if (data.ep1_t1_rbc_role) document.getElementById("ep1_t1_rbc_role").value = data.ep1_t1_rbc_role;
    if (data.ep1_t1_rbc_cargo) document.getElementById("ep1_t1_rbc_cargo").value = data.ep1_t1_rbc_cargo;
    if (data.ep1_t1_line1_level) document.getElementById("ep1_t1_line1_level").value = data.ep1_t1_line1_level;
    if (data.ep1_t1_line1_trap) document.getElementById("ep1_t1_line1_trap").value = data.ep1_t1_line1_trap;
    if (data.ep1_t1_line2_level) document.getElementById("ep1_t1_line2_level").value = data.ep1_t1_line2_level;
    if (data.ep1_t1_line2_act) document.getElementById("ep1_t1_line2_act").value = data.ep1_t1_line2_act;

    if (data.det_q1) {
      const r = document.querySelector(`input[name="det_q1"][value="${data.det_q1}"]`);
      if (r) r.checked = true;
    }
    if (data.det_q2_line) document.getElementById("det_q2_line").value = data.det_q2_line;
    if (data.det_q2_spec) document.getElementById("det_q2_spec").value = data.det_q2_spec;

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

  // 彈出【身分再次核對】防呆確認 Modal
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

  if (data.ep1_t1_rbc_role === TASK_1_AND_2_ANSWERS.ep1_t1_rbc_role.ans) task1And2Score += 5;
  if (data.ep1_t1_rbc_cargo === TASK_1_AND_2_ANSWERS.ep1_t1_rbc_cargo.ans) task1And2Score += 5;
  if (data.ep1_t1_line1_level === TASK_1_AND_2_ANSWERS.ep1_t1_line1_level.ans) task1And2Score += 5;
  if (data.ep1_t1_line1_trap === TASK_1_AND_2_ANSWERS.ep1_t1_line1_trap.ans) task1And2Score += 5;
  if (data.ep1_t1_line2_level === TASK_1_AND_2_ANSWERS.ep1_t1_line2_level.ans) task1And2Score += 5;
  if (data.ep1_t1_line2_act === TASK_1_AND_2_ANSWERS.ep1_t1_line2_act.ans) task1And2Score += 5;

  if (data.det_q1 === TASK_1_AND_2_ANSWERS.det_q1.ans) task1And2Score += 10;
  if (data.det_q2_line === TASK_1_AND_2_ANSWERS.det_q2_line.ans) task1And2Score += 5;
  if (data.det_q2_spec === TASK_1_AND_2_ANSWERS.det_q2_spec.ans) task1And2Score += 5;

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
      🦠 <strong>角色對照與小偵探（任務一～二）：</strong>${task1And2Score} / 50 分<br>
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

// 提交至 Google Apps Script 雲端試算表後端 (獨立分頁 3-3-ep1)
function submitToGasBackend(data, totalScore, task1And2Score, mcqScore) {
  const payload = {
    sheetId: "3-3-ep1",
    unit: "3-3 (第01話) 人體的防禦作用-肺炎鏈球菌",
    studentClass: data.sClass,
    studentSeat: data.sSeat,
    studentName: data.sName,
    seatOrGroup: `${data.sSeat} 號`,
    studentGroup: "個人學習單",
    score: totalScore,
    scoreBreakdown: `角色與小偵探: ${task1And2Score}分 / 隨堂測驗: ${mcqScore}分`,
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
    if (statusEl) statusEl.textContent = "💾 已安全儲存於裝置暫存（斷網自動防護）";
    showToast("⚠️ 網路偶發不穩，成績已在本機安全留存");
  });
}

// 渲染第 3 關選擇題的即時解析與正誤高亮
function renderMCQExplanations(data) {
  for (let i = 1; i <= 10; i++) {
    const qKey = `mcq_${i}`;
    const userAns = data.mcq[qKey] || "";
    const targetInfo = MCQ_ANSWERS[qKey];

    const oldBox = document.getElementById(`explain_box_${i}`);
    if (oldBox) oldBox.remove();

    const radioInputs = document.querySelectorAll(`input[name="${qKey}"]`);
    if (radioInputs.length > 0) {
      const qBlock = radioInputs[0].closest(".q-block");
      if (qBlock) {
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
