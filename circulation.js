/**
 * 國中生物 3-2 人體的循環 核心邏輯
 * 嚴格遵循 bio-curriculum-regular-workflow 規範：
 * 1. 40 分鐘超時自動清理 checkBioSessionTimeout
 * 2. 701~710, 01~35 前導零鎖定
 * 3. 身分覆核門禁 checkBioStudentIdentityAndStatus
 * 4. 8 秒 Wi-Fi 降級提交與 GAS 原地覆蓋更新
 * 5. YouTube 播放器時間軸跳轉
 */

// 1. 本地存儲鍵名 (單元隔離)
const STORAGE_KEY_DATA = "BIO_3_2_CIRCULATION_DATA";
const STORAGE_KEY_SUBMITTED = "BIO_3_2_SUBMITTED_RECORD";
const STORAGE_KEY_TIMESTAMP = "BIO_3_2_LAST_TIMESTAMP";

// 2. 素養選擇題標準答案與解析 (符合南一七年級課綱)

// 任務一～六 標準答案字典 (總分 50 分)
const TASK_1_TO_6_ANSWERS = {
  // 任務一 (10格, 每格 1.5分 = 15分)
  t1_rbc_nucleus: { ans: "無", pts: 1.5 },
  t1_wbc_nucleus: { ans: "有", pts: 1.5 },
  t1_plt_nucleus: { ans: "無", pts: 1.5 },
  t1_wbc_size: { ans: "最大", pts: 1.5 },
  t1_plt_size: { ans: "最小", pts: 1.5 },
  t1_rbc_num: { ans: "最多", pts: 1.5 },
  t1_wbc_num: { ans: "最少", pts: 1.5 },
  t1_rbc_func: { ans: "攜帶氧氣", pts: 1.5 },
  t1_wbc_func: { ans: "吞噬病原體", pts: 1.5 },
  t1_plt_func: { ans: "促進血液凝固", pts: 1.5 },

  // 任務二 (2格, 每格 1.5分 = 3分)
  t2_rbc_advantage: { ans: "A", pts: 1.5 },
  t2_wbc_motion: { ans: "變形運動", pts: 1.5 },

  // 任務三 (7格, 每格 1.5分 = 10.5分)
  t3_art_dir: { ans: "離心", pts: 1.5 },
  t3_vein_dir: { ans: "回心", pts: 1.5 },
  t3_cap_wall: { ans: "最薄", pts: 1.5 },
  t3_vein_lumen: { ans: "最大", pts: 1.5 },
  t3_cap_speed: { ans: "最慢", pts: 1.5 },
  t3_vein_bp: { ans: "最低", pts: 1.5 },
  t3_vein_valve: { ans: "有", pts: 1.5 },

  // 任務四 (3格, 2格*1.5 + 1格*1.5 = 4.5分)
  t4_valve_name: { ans: "靜脈瓣膜", pts: 1.5 },
  t4_valve_func: { ans: "防止血液倒流", pts: 1.5 },
  t4_cap_exchange: { ans: "利於物質交換", pts: 1.5 },

  // 任務五 (10格, 每格 1分 = 10分)
  t5_pul_start_chamber: { ans: "右心室", pts: 1.0 },
  t5_pul_vessel: { ans: "肺動脈", pts: 1.0 },
  t5_pul_blood_type: { ans: "充氧血", pts: 1.0 },
  t5_pul_vein: { ans: "肺靜脈", pts: 1.0 },
  t5_pul_end_chamber: { ans: "左心房", pts: 1.0 },
  t5_sys_start_chamber: { ans: "左心室", pts: 1.0 },
  t5_sys_vessel: { ans: "主動脈", pts: 1.0 },
  t5_sys_blood_type: { ans: "缺氧血", pts: 1.0 },
  t5_sys_vein: { ans: "大靜脈", pts: 1.0 },
  t5_sys_end_chamber: { ans: "右心房", pts: 1.0 },

  // 任務六 (5格, 每格 1.4分 = 7分)
  t6_fluid_tissue: { ans: "組織液", pts: 1.4 },
  t6_fluid_lymph: { ans: "淋巴", pts: 1.4 },
  t6_fluid_node: { ans: "淋巴結", pts: 1.4 },
  t6_fluid_return: { ans: "大靜脈", pts: 1.4 },
  t6_node_swollen: { ans: "免疫細胞增生防禦", pts: 1.4 }
};

const MCQ_ANSWERS = {
  mcq_1: { ans: "B", explain: "成熟紅血球無細胞核，外形呈雙凹圓盤狀，富含血紅素負責攜氧。" },
  mcq_2: { ans: "C", explain: "白血球具細胞核，能產生變形運動穿出微血管管壁進行吞噬防禦。" },
  mcq_3: { ans: "D", explain: "血小板不具血紅素，主要負責促進血液凝固與止血。" },
  mcq_4: { ans: "B", explain: "白血球體積最大、有細胞核、可變形運動防禦疾病。" },
  mcq_5: { ans: "B", explain: "微血管僅單層細胞厚、血流最慢，最有利於進行物質交換。" },
  mcq_6: { ans: "A", explain: "心房與心室之間有瓣膜，可防止心室血液逆流回心房。微血管無瓣膜。" },
  mcq_7: { ans: "A", explain: "血管承受血壓大小順序為：動脈 ＞ 微血管 ＞ 靜脈。" },
  mcq_8: { ans: "B", explain: "口訣「靜房，心動出室」！全身缺氧血回右心房 ➔ 右心室 ➔ 肺動脈前往肺部。" },
  mcq_9: { ans: "C", explain: "體循環中，組織微血管送出氧氣給細胞，鮮紅充氧血轉變成暗紅缺氧血。" },
  mcq_10: { ans: "B", explain: "血漿滲出微血管成組織液，組織液滲入淋巴管成為淋巴，經淋巴結過濾後匯入靜脈。" }
};

// 3. YouTube 播放器秒速跳轉
function seekVideoTo(seconds) {
  const iframe = document.getElementById('ytPlayer');
  if (iframe) {
    // 透過 postMessage 或更新 src 讓 YouTube 跳轉
    iframe.contentWindow.postMessage(JSON.stringify({
      event: 'command',
      func: 'seekTo',
      args: [seconds, true]
    }), '*');
  }
}

// 4. 生命週期啟動
document.addEventListener("DOMContentLoaded", () => {
  // ① 檢查 URL 重置指令 (?reset=1 或 ?fresh=1) 與派卷鎖班 (?class=704)
  const urlParams = new URLSearchParams(window.location.search);
  const lockedCls = (urlParams.get('class') || urlParams.get('lockClass') || '').trim();
  if (urlParams.get('reset') === '1' || urlParams.get('fresh') === '1') {
    startFreshQuiz(true);
    const keepUrl = lockedCls ? `${window.location.pathname}?class=${encodeURIComponent(lockedCls)}` : window.location.pathname;
    window.history.replaceState({}, document.title, keepUrl);
  }

  // ①.5 🛡️ 派卷換班自動清空：掃碼新班級 (?class=705) 與平板殘留班級不同時，立即清空上一班！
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

  // ② 40 分鐘超時自動清理
  checkBioSessionTimeout();

  // ③ 初始化純數字班級 (701~710 + 7甲/7乙/7丙) 與 前導零座號 (01~35)
  initClassSeatDropdowns();

  // ④ 綁定事件與載入暫存
  bindEventListeners();
  loadSavedData();

  // ④.5 若派卷網址鎖定班級 (?class=XXX)，強制鎖定班級選單防選錯班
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

  // ⑤ 身分覆核門禁檢查
  checkStudentIdentityAndStatus();

  // ⑥ 若已交卷則顯示頁尾「換下一位同學」快捷按鈕
  if (localStorage.getItem(STORAGE_KEY_SUBMITTED)) {
    const inlineBtn = document.getElementById("btnNextStudentInline");
    if (inlineBtn) inlineBtn.classList.remove("hidden");
  }
});

// 初始化班級座號
function initClassSeatDropdowns() {
  const classSelect = document.getElementById("studentClass");
  const seatSelect = document.getElementById("studentSeat");

  if (classSelect && classSelect.options.length <= 1) {
    for (let c = 701; c <= 710; c++) {
      const opt = document.createElement("option");
      opt.value = c.toString();
      opt.textContent = `${c} 班`;
      classSelect.appendChild(opt);
    }
    ["7甲", "7乙", "7丙"].forEach(val => {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = `${val} 班`;
      classSelect.appendChild(opt);
    });
  }

  if (seatSelect && seatSelect.options.length <= 1) {
    for (let s = 1; s <= 35; s++) {
      const seatStr = s < 10 ? `0${s}` : `${s}`;
      const opt = document.createElement("option");
      opt.value = seatStr;
      opt.textContent = `${seatStr} 號`;
      seatSelect.appendChild(opt);
    }
  }
}

// 40 分鐘超時檢測
function checkBioSessionTimeout() {
  const lastTime = localStorage.getItem(STORAGE_KEY_TIMESTAMP);
  if (lastTime) {
    const elapsed = Date.now() - parseInt(lastTime, 10);
    // 超過 40 分鐘 (2,400,000 毫秒)
    if (elapsed > 40 * 60 * 1000) {
      console.warn("偵測到上一班填寫已超過 40 分鐘，啟動平板車防呆自動清空！");
      startFreshQuiz(false);
    }
  }
}

// 綁定輸入與導航事件
function bindEventListeners() {
  // 導覽按鈕切換卡片
  const stepBtns = document.querySelectorAll(".step-btn");
  stepBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const step = btn.getAttribute("data-step");
      switchToStep(step);
    });
  });

  // 下一步 / 上一步
  document.querySelectorAll(".next-step-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const next = btn.getAttribute("data-next");
      switchToStep(next);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  document.querySelectorAll(".prev-step-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const prev = btn.getAttribute("data-prev");
      switchToStep(prev);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  // 換班防呆提醒：必須在 saveFormData() 覆寫暫存前偵測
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

  // 表單輸入自動暫存 (防丟失)
  const formInputs = document.querySelectorAll("input, select");
  formInputs.forEach(input => {
    input.addEventListener("change", () => {
      saveFormData();
      updateStepCheckmarks();
    });
    input.addEventListener("input", () => {
      saveFormData();
    });
  });

  // 交卷按鈕
  const submitBtn = document.getElementById("btnSubmitAll");
  if (submitBtn) {
    submitBtn.addEventListener("click", handleSubmit);
  }

  // 成果卡按鈕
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

  // 身分門禁 Modal 按鈕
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

// 切換關卡
function switchToStep(step) {
  document.querySelectorAll(".step-btn").forEach(b => {
    if (b.getAttribute("data-step") === step) {
      b.classList.add("active");
    } else {
      b.classList.remove("active");
    }
  });

  document.querySelectorAll(".question-card").forEach(c => {
    c.classList.add("hidden");
  });

  const targetCard = document.getElementById(`stepCard${step}`);
  if (targetCard) {
    targetCard.classList.remove("hidden");
  }
}

// 收集所有表單數據
function getFormData() {
  const data = {
    sClass: document.getElementById("studentClass")?.value || "",
    sSeat: document.getElementById("studentSeat")?.value || "",
    sName: document.getElementById("studentName")?.value.trim() || "",
    
    // 任務一
    t1_rbc_nucleus: document.getElementById("t1_rbc_nucleus")?.value || "",
    t1_wbc_nucleus: document.getElementById("t1_wbc_nucleus")?.value || "",
    t1_plt_nucleus: document.getElementById("t1_plt_nucleus")?.value || "",
    t1_wbc_size: document.getElementById("t1_wbc_size")?.value || "",
    t1_plt_size: document.getElementById("t1_plt_size")?.value || "",
    t1_rbc_num: document.getElementById("t1_rbc_num")?.value || "",
    t1_wbc_num: document.getElementById("t1_wbc_num")?.value || "",
    t1_rbc_func: document.getElementById("t1_rbc_func")?.value || "",
    t1_wbc_func: document.getElementById("t1_wbc_func")?.value || "",
    t1_plt_func: document.getElementById("t1_plt_func")?.value || "",

    // 任務二
    t2_rbc_advantage: document.getElementById("t2_rbc_advantage")?.value || "",
    t2_wbc_motion: document.getElementById("t2_wbc_motion")?.value || "",

    // 任務三
    t3_art_dir: document.getElementById("t3_art_dir")?.value || "",
    t3_vein_dir: document.getElementById("t3_vein_dir")?.value || "",
    t3_cap_wall: document.getElementById("t3_cap_wall")?.value || "",
    t3_vein_lumen: document.getElementById("t3_vein_lumen")?.value || "",
    t3_cap_speed: document.getElementById("t3_cap_speed")?.value || "",
    t3_vein_bp: document.getElementById("t3_vein_bp")?.value || "",
    t3_vein_valve: document.getElementById("t3_vein_valve")?.value || "",

    // 任務四
    t4_valve_name: document.getElementById("t4_valve_name")?.value || "",
    t4_valve_func: document.getElementById("t4_valve_func")?.value || "",
    t4_cap_exchange: document.getElementById("t4_cap_exchange")?.value || "",

    // 任務五
    t5_pul_start_chamber: document.getElementById("t5_pul_start_chamber")?.value || "",
    t5_pul_vessel: document.getElementById("t5_pul_vessel")?.value || "",
    t5_pul_blood_type: document.getElementById("t5_pul_blood_type")?.value || "",
    t5_pul_vein: document.getElementById("t5_pul_vein")?.value || "",
    t5_pul_end_chamber: document.getElementById("t5_pul_end_chamber")?.value || "",
    t5_sys_start_chamber: document.getElementById("t5_sys_start_chamber")?.value || "",
    t5_sys_vessel: document.getElementById("t5_sys_vessel")?.value || "",
    t5_sys_blood_type: document.getElementById("t5_sys_blood_type")?.value || "",
    t5_sys_vein: document.getElementById("t5_sys_vein")?.value || "",
    t5_sys_end_chamber: document.getElementById("t5_sys_end_chamber")?.value || "",

    // 任務六
    t6_fluid_tissue: document.getElementById("t6_fluid_tissue")?.value || "",
    t6_fluid_lymph: document.getElementById("t6_fluid_lymph")?.value || "",
    t6_fluid_node: document.getElementById("t6_fluid_node")?.value || "",
    t6_fluid_return: document.getElementById("t6_fluid_return")?.value || "",
    t6_node_swollen: document.getElementById("t6_node_swollen")?.value || "",

    // 任務七 (選擇題)
    mcq: {}
  };

  for (let i = 1; i <= 10; i++) {
    const checked = document.querySelector(`input[name="mcq_${i}"]:checked`);
    data.mcq[`mcq_${i}`] = checked ? checked.value : "";
  }

  return data;
}

// 自動儲存至 localStorage
function saveFormData() {
  const data = getFormData();
  localStorage.setItem(STORAGE_KEY_DATA, JSON.stringify(data));
  localStorage.setItem(STORAGE_KEY_TIMESTAMP, Date.now().toString());

  const badge = document.getElementById("autoSaveBadge");
  if (badge) {
    badge.innerHTML = `<span class="save-icon">💾</span> ${new Date().toLocaleTimeString('zh-TW', {hour12:false})} 已自動暫存`;
  }
}

// 載入已存資料
function loadSavedData() {
  const raw = localStorage.getItem(STORAGE_KEY_DATA);
  if (!raw) return;
  try {
    const data = JSON.parse(raw);
    
    // 身分欄位
    if (data.sClass) document.getElementById("studentClass").value = data.sClass;
    if (data.sSeat) document.getElementById("studentSeat").value = data.sSeat;
    if (data.sName) document.getElementById("studentName").value = data.sName;

    // 所有 select
    Object.keys(data).forEach(k => {
      if (k !== 'mcq' && k !== 'sClass' && k !== 'sSeat' && k !== 'sName') {
        const el = document.getElementById(k);
        if (el && data[k]) {
          el.value = data[k];
        }
      }
    });

    // 選擇題 radio
    if (data.mcq) {
      Object.keys(data.mcq).forEach(qKey => {
        const val = data.mcq[qKey];
        if (val) {
          const radio = document.querySelector(`input[name="${qKey}"][value="${val}"]`);
          if (radio) radio.checked = true;
        }
      });
    }

    updateStepCheckmarks();
  } catch (e) {
    console.error("載入暫存失敗", e);
  }
}

// 更新導覽勾選標記
function updateStepCheckmarks() {
  const data = getFormData();
  // 檢查各關卡是否有填寫
  // 任務一
  const t1Filled = data.t1_rbc_nucleus && data.t1_wbc_nucleus && data.t1_plt_nucleus;
  toggleCheckMark(1, t1Filled);

  // 任務二
  const t2Filled = data.t2_rbc_advantage && data.t2_wbc_motion;
  toggleCheckMark(2, t2Filled);

  // 任務三
  const t3Filled = data.t3_art_dir && data.t3_cap_wall && data.t3_vein_valve;
  toggleCheckMark(3, t3Filled);

  // 任務四
  const t4Filled = data.t4_valve_name && data.t4_cap_exchange;
  toggleCheckMark(4, t4Filled);

  // 任務五
  const t5Filled = data.t5_pul_start_chamber && data.t5_sys_start_chamber;
  toggleCheckMark(5, t5Filled);

  // 任務六
  const t6Filled = data.t6_fluid_tissue && data.t6_fluid_lymph;
  toggleCheckMark(6, t6Filled);

  // 任務七
  let mcqCount = 0;
  for (let i = 1; i <= 10; i++) {
    if (data.mcq[`mcq_${i}`]) mcqCount++;
  }
  toggleCheckMark(7, mcqCount === 10);
}

function toggleCheckMark(step, completed) {
  const btn = document.querySelector(`.step-btn[data-step="${step}"]`);
  if (btn) {
    if (completed) {
      btn.classList.add("completed");
    } else {
      btn.classList.remove("completed");
    }
  }
}

// 身分覆核門禁 Modal
function checkStudentIdentityAndStatus() {
  const savedDataRaw = localStorage.getItem(STORAGE_KEY_DATA);
  const submittedRaw = localStorage.getItem(STORAGE_KEY_SUBMITTED);

  if (savedDataRaw) {
    try {
      const data = JSON.parse(savedDataRaw);
      if (data.sClass && data.sSeat && data.sName) {
        const modal = document.getElementById("identityVerifyModal");
        const nameSpan = document.getElementById("savedClassSeatName");
        nameSpan.textContent = `${data.sClass} 班 ${data.sSeat} 號 ${data.sName}`;
        modal.classList.remove("hidden");
      }
    } catch (e) {}
  }
}

// 一鍵乾淨重置 (換下一位同學作答)
function startFreshQuiz(isNewStudent) {
  localStorage.removeItem(STORAGE_KEY_DATA);
  localStorage.removeItem(STORAGE_KEY_TIMESTAMP);
  localStorage.removeItem(STORAGE_KEY_SUBMITTED);

  const inputs = document.querySelectorAll("input");
  inputs.forEach(i => {
    if (i.type === 'radio' || i.type === 'checkbox') i.checked = false;
    else i.value = "";
  });

  const selects = document.querySelectorAll("select");
  selects.forEach(s => s.selectedIndex = 0);

  document.querySelectorAll(".step-btn").forEach(b => b.classList.remove("completed"));
  switchToStep("1");

  if (isNewStudent) {
    console.log("已乾淨重置學習單，歡迎新同學！");
  }
}

// 交卷計算分數 (含身分再次確認防呆)
function handleSubmit() {
  const data = getFormData();

  // 身分驗證防呆
  if (!data.sClass) {
    alert("⚠️ 請先選擇【班級】！");
    switchToStep("1");
    document.getElementById("studentClass").focus();
    return;
  }
  if (!data.sSeat) {
    alert("⚠️ 請先選擇【座號】！");
    switchToStep("1");
    document.getElementById("studentSeat").focus();
    return;
  }
  if (!data.sName || data.sName.length < 2) {
    alert("⚠️ 請填寫中文真實【姓名】（2~5 字，嚴禁暱稱，填寫不實或錯誤將扣總成績）！");
    switchToStep("1");
    document.getElementById("studentName").focus();
    return;
  }

  // 🛡️ 彈出身分再次確認 Modal
  const modal = document.getElementById("identityConfirmModal");
  if (modal) {
    document.getElementById("confirmClassDisplay").textContent = data.sClass + " 班";
    document.getElementById("confirmSeatDisplay").textContent = data.sSeat;
    document.getElementById("confirmNameDisplay").textContent = data.sName;
    modal.style.display = "flex";

    document.getElementById("btnConfirmModify").onclick = () => {
      modal.style.display = "none";
      switchToStep("1");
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

function executeFinalSubmit(data) {
  // 1. 計算任務一～任務六 基礎歷程分 (滿分 50 分)
  let task1To6Score = 0;
  let task1To6Filled = 0;
  Object.keys(TASK_1_TO_6_ANSWERS).forEach(key => {
    const userVal = data[key];
    const target = TASK_1_TO_6_ANSWERS[key];
    if (userVal) task1To6Filled++;
    if (userVal === target.ans) {
      task1To6Score += target.pts;
    }
  });
  task1To6Score = Math.round(task1To6Score * 10) / 10; // 保留一位小數

  // 2. 計算任務七 素養檢核測驗 (10題每題加重為5分，滿分 50 分)
  let mcqScore = 0;
  let correctCount = 0;
  for (let i = 1; i <= 10; i++) {
    const userAns = data.mcq[`mcq_${i}`];
    const target = MCQ_ANSWERS[`mcq_${i}`].ans;
    if (userAns === target) {
      mcqScore += 5;
      correctCount++;
    }
  }

  // 3. 全卷總成績 (滿分 100 分)
  const totalScore = Math.round(task1To6Score + mcqScore);

  // 渲染第 7 關素養選擇題之答案與解析
  renderMCQExplanations(data);

  // 成果卡顯示完整雙重評分
  document.getElementById("resStudentInfo").textContent = `${data.sClass} 班 ${data.sSeat} 號 ${data.sName} 同學`;
  document.getElementById("resScore").textContent = totalScore;
  document.getElementById("resDetail").innerHTML = `
    <div style="line-height:1.6; margin-top:4px;">
      ✨ <strong>基礎歷程表現（任務一～六）：</strong>${task1To6Score} / 50 分<br>
      🎯 <strong>核心素養檢核（任務七選擇）：</strong>${mcqScore} / 50 分（答對 ${correctCount} 題）
    </div>
  `;
  document.getElementById("resultModal").classList.remove("hidden");

  // 標記已交卷，並顯示頁尾「換下一位同學」快捷按鈕
  localStorage.setItem(STORAGE_KEY_SUBMITTED, JSON.stringify({
    score: totalScore,
    timestamp: Date.now()
  }));
  localStorage.setItem(STORAGE_KEY_TIMESTAMP, Date.now().toString());
  const inlineBtn = document.getElementById("btnNextStudentInline");
  if (inlineBtn) inlineBtn.classList.remove("hidden");

  // 背景自動提交後端 GAS (8 秒 Wi-Fi 降級防禦)
  submitToGasBackend(data, totalScore, task1To6Score, mcqScore);
}

// 雲端 GAS 提交 (支援原地覆蓋與斷網保護)
function submitToGasBackend(data, totalScore, task1To6Score, mcqScore) {
  // 正課通用 GAS 網址 (與 4-1, 4-2 共用後端 API)
  const GAS_URL = "https://script.google.com/macros/s/AKfycby2-Pj2Nz1NFonB11rtsHXMMGU2qxLxvbjV0KCu4pi4oNXv2QLp0tK8m1XNYWvlCRJoEA/exec";

  const payload = {
    sheetId: "3-2",
    unit: "3-2 人體的循環",
    studentClass: data.sClass,
    studentSeat: data.sSeat,
    studentName: data.sName,
    seatOrGroup: data.sSeat + " 號",
    studentGroup: "個人學習單",
    score: totalScore,
    scoreBreakdown: `任務一~六: ${task1To6Score}分 / 選擇: ${mcqScore}分`,
    answers: {
      totalScore: totalScore,
      task1To6Score: task1To6Score,
      mcqScore: mcqScore,
      formData: data
    },
    details: JSON.stringify({
      totalScore: totalScore,
      task1To6Score: task1To6Score,
      mcqScore: mcqScore,
      formData: data
    }),
    timestamp: new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' })
  };

  // 8 秒逾時防護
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
    console.log("成績已順利提交至教師雲端儀表板！");
  }).catch(err => {
    clearTimeout(timeoutId);
    console.warn("因校園 Wi-Fi 斷網或後端尚未部署，已安全留存於本機暫存中（不卡死交卷）", err);
  });
}


// 渲染選擇題即時解答與詳細解析
function renderMCQExplanations(data) {
  for (let i = 1; i <= 10; i++) {
    const qKey = `mcq_${i}`;
    const userAns = data.mcq[qKey] || "";
    const targetInfo = MCQ_ANSWERS[qKey];
    const isCorrect = userAns === targetInfo.ans;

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
            } else if (input.checked && !isCorrect) {
              parentLabel.classList.add("is-wrong-target");
            }
          }
        });

        // 插入解析區塊
        const explainDiv = document.createElement("div");
        explainDiv.id = `explain_box_${i}`;
        explainDiv.className = `explain-box ${isCorrect ? "correct" : "wrong"}`;
        explainDiv.innerHTML = `
          <div>
            <span class="badge-res">${isCorrect ? "✔ 答對 (+5分)" : "✖ 答錯"}</span>
            <strong>正確答案：(${targetInfo.ans})</strong>
            ${!isCorrect ? `（您的作答：${userAns ? '(' + userAns + ')' : '未作答'}）` : ''}
          </div>
          <div style="margin-top:4px;">
            💡 <strong>課堂解析：</strong>${targetInfo.explain}
          </div>
        `;
        qBlock.appendChild(explainDiv);
      }
    }
  }
}
