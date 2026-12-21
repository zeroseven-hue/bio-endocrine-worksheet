/**
 * 國中生物 4-2 內分泌系統 數位互動學習單
 * 主邏輯核心：雙模式、防呆驗證、人體圖互動、localStorage 暫存與 GAS 雙軌上傳
 */

// 後端 GAS Web App 接收 URL（已設定為老師專屬試算表 API）
const GAS_URL = "https://script.google.com/macros/s/AKfycby2-Pj2Nz1NFonB11rtsHXMMGU2qxLxvbjV0KCu4pi4oNXv2QLp0tK8m1XNYWvlCRJoEA/exec";

// 本地存儲鍵名
const STORAGE_KEY_INDIV = "BIO_4_2_INDIVIDUAL_DATA";
const STORAGE_KEY_GROUP = "BIO_4_2_GROUP_DATA";
const STORAGE_KEY_SUBMIT_INDIV = "BIO_4_2_SUBMITTED_INDIV";
const STORAGE_KEY_SUBMIT_GROUP = "BIO_4_2_SUBMITTED_GROUP";

// 當前狀態管理
let currentMode = "individual"; // "individual" | "group"
let currentStep = 1;
let currentGland = "A";
let autoSaveTimer = null;
let lockedClassFromUrl = "";
let isCurrentClassLocked = false;
let isCloudDraftSupported = false; // 自動偵測 GAS 是否已部署新版 Code.gs，防止舊版把暫存誤寫成 0 分
let lastCloudAutoSaveAt = 0;
let autoLoadedIdentityKey = "";
let autoLoadDraftTimer = null;

// ==================== 1. 初始化班級座號與事件掛載 ====================
document.addEventListener("DOMContentLoaded", () => {
  const urlParams = new URLSearchParams(window.location.search);
  lockedClassFromUrl = (urlParams.get("class") || urlParams.get("lockClass") || "").trim();

  // 4.5 檢查 URL 是否帶有重置指令 (?reset=1)，同時保留鎖定班級參數 (?class=...)
  if (urlParams.get('reset') === '1' || urlParams.get('fresh') === '1') {
    localStorage.removeItem(STORAGE_KEY_INDIV);
    localStorage.removeItem(STORAGE_KEY_GROUP);
    localStorage.removeItem(STORAGE_KEY_SUBMIT_INDIV);
    localStorage.removeItem(STORAGE_KEY_SUBMIT_GROUP);
    localStorage.removeItem('BIO_4_2_LAST_TIMESTAMP');
    const nextUrl = lockedClassFromUrl ? `${window.location.pathname}?class=${encodeURIComponent(lockedClassFromUrl)}` : window.location.pathname;
    window.history.replaceState({}, document.title, nextUrl);
  }

  // 4.6 🛡️ 派卷換班自動清空：若本節掃碼鎖定班級 (?class=705) 與平板殘留班級 (704) 不同，立刻自動清空上一班！
  if (lockedClassFromUrl) {
    try {
      const prevIndiv = JSON.parse(localStorage.getItem(STORAGE_KEY_INDIV) || "null");
      const prevGroup = JSON.parse(localStorage.getItem(STORAGE_KEY_GROUP) || "null");
      if (prevIndiv && prevIndiv.class && prevIndiv.class !== lockedClassFromUrl) {
        localStorage.removeItem(STORAGE_KEY_INDIV);
        localStorage.removeItem(STORAGE_KEY_SUBMIT_INDIV);
      }
      if (prevGroup && prevGroup.class && prevGroup.class !== lockedClassFromUrl) {
        localStorage.removeItem(STORAGE_KEY_GROUP);
        localStorage.removeItem(STORAGE_KEY_SUBMIT_GROUP);
      }
    } catch (e) {}
  }

  // 4.8 課堂超時 40 分鐘自動清空判定 (專為 10 分鐘推車換班設計)
  checkBioSessionTimeout();

  initDropdowns();
  shuffleWorksheetOptions(); // 🎲 選項隨機洗牌防偷瞄（在還原暫存前執行，不影響已選 value）
  bindModeSwitching();
  bindStepperEvents();
  bindHumanViewerEvents();
  bindInputListeners();
  bindCloudDraftButtons();
  loadSavedData();
  applyLockedClassFromUrl(); // 🔒 若派卷網址附帶 ?class=XXX 則強制鎖定班級
  updateStepperCheckmarks();
  updateGlandNodeStatus();
  initExitGuard();
  checkBioStudentIdentityAndStatus();

  // 查詢當前班級是否處於「🔒 下課暫停收卷」鎖定狀態，並自動偵測 GAS 是否已部署新版 Code.gs
  const initCls = document.getElementById("studentClass")?.value || lockedClassFromUrl || "701";
  checkClassLockStatus(initCls);

  // 若記憶為小組模式，自動恢復上次開啟的任務子分頁
  const savedGroupTab = localStorage.getItem("BIO_ACTIVE_GROUP_TAB");
  if (savedGroupTab) {
    const targetBtn = document.querySelector(`.group-tab-btn[data-gtab="${savedGroupTab}"]`);
    if (targetBtn) targetBtn.click();
  }
});

/** 初始化 701~710 與 01~35 純數字下拉選項 (嚴禁出現「班」與「號」字樣) */
function initDropdowns() {
  const classSelects = [document.getElementById("studentClass"), document.getElementById("groupClass")];
  classSelects.forEach(sel => {
    if (!sel) return;
    for (let c = 701; c <= 710; c++) {
      const opt = document.createElement("option");
      opt.value = String(c);
      opt.textContent = String(c); // 純數字，無「班」字
      sel.appendChild(opt);
    }
    ["7甲", "7乙", "7丙"].forEach(val => {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = val;
      sel.appendChild(opt);
    });
  });

  const studentSeat = document.getElementById("studentSeat");
  if (studentSeat) {
    for (let s = 1; s <= 35; s++) {
      const val = s < 10 ? `0${s}` : String(s);
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = val; // 純兩位數字，無「號」字
      studentSeat.appendChild(opt);
    }
  }

  // 小組組別 1~8（純數字，嚴禁「第」與「組」字樣）
  const groupNum = document.getElementById("groupNum");
  if (groupNum) {
    for (let g = 1; g <= 8; g++) {
      const opt = document.createElement("option");
      opt.value = String(g);
      opt.textContent = String(g);
      groupNum.appendChild(opt);
    }
  }

  // 初始生成小組成員座號下拉選單
  renderGroupMemberSlots(4);
}

/** 動態生成小組出席組員座號下拉 */
function renderGroupMemberSlots(count) {
  const grid = document.getElementById("memberSeatsGrid");
  if (!grid) return;
  
  // 保存舊選擇
  const oldSelections = [];
  grid.querySelectorAll("select").forEach(sel => oldSelections.push(sel.value));

  grid.innerHTML = "";
  for (let i = 1; i <= count; i++) {
    const slot = document.createElement("div");
    slot.className = "member-seat-slot";

    const tag = document.createElement("span");
    tag.className = "slot-tag";
    tag.textContent = `組員 ${i}:`;

    const sel = document.createElement("select");
    sel.className = "cyber-select member-seat-select";
    sel.id = `memberSeat_${i}`;

    const defOpt = document.createElement("option");
    defOpt.value = "";
    defOpt.textContent = "選擇座號";
    sel.appendChild(defOpt);

    for (let s = 1; s <= 35; s++) {
      const val = s < 10 ? `0${s}` : String(s);
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = val; // 純數字，無「號」字
      sel.appendChild(opt);
    }

    if (oldSelections[i - 1]) {
      sel.value = oldSelections[i - 1];
    }

    sel.addEventListener("change", () => {
      syncAssigneeDropdowns();
      triggerAutoSave();
      checkCloudGroupRosterAndWarn(false);
    });

    slot.appendChild(tag);
    slot.appendChild(sel);
    grid.appendChild(slot);
  }

  syncAssigneeDropdowns();
}

/** 同步小組出席組員座號至所有任務卡與比較表的負責人選單 */
function syncAssigneeDropdowns() {
  const members = getSelectedGroupMembers();
  const assigneeSelects = document.querySelectorAll(".gland-assignee");

  assigneeSelects.forEach(sel => {
    const curVal = sel.value;
    if (members.length === 0) {
      sel.innerHTML = '<option value="" disabled selected>⚠️ 請先於上方選好組員</option>';
    } else {
      sel.innerHTML = '<option value="" disabled selected>請認領</option>';
      members.forEach(m => {
        const opt = document.createElement("option");
        opt.value = m;
        opt.textContent = `${m} 認領`; // 無「號同學」字樣
        sel.appendChild(opt);
      });
      if (members.includes(curVal)) {
        sel.value = curVal;
      }
    }
    if (!sel.dataset.assigneeHintBound) {
      sel.dataset.assigneeHintBound = "1";
      sel.addEventListener("mousedown", () => {
        if (getSelectedGroupMembers().length === 0) {
          showToast("⚠️ 請先在最上方「組員座號設定」選好組員座號，這裡才會出現可選名單！");
          const box = document.getElementById("groupMembersContainer");
          if (box) {
            box.scrollIntoView({ behavior: "smooth", block: "center" });
            box.style.outline = "3px solid #f59e0b";
            setTimeout(() => { box.style.outline = ""; }, 2000);
          }
        }
      });
    }
  });
}

/** 取得當前到齊組員座號清單 */
function getSelectedGroupMembers() {
  const selects = document.querySelectorAll(".member-seat-select");
  const list = [];
  selects.forEach(s => {
    if (s.value && !list.includes(s.value)) {
      list.push(s.value);
    }
  });
  return list;
}

// ==================== 2. 雙模式切換與身分欄位連動 ====================
function bindModeSwitching() {
  const tabIndiv = document.getElementById("tabIndividual");
  const tabGroup = document.getElementById("tabGroup");
  const indivIdRow = document.getElementById("individualIdRow");
  const groupIdRow = document.getElementById("groupIdRow");
  const indivContainer = document.getElementById("individualModeContainer");
  const groupContainer = document.getElementById("groupModeContainer");
  const identityTitle = document.getElementById("identityTitle");

  tabIndiv.addEventListener("click", () => {
    currentMode = "individual";
    localStorage.setItem("BIO_ACTIVE_MODE", "individual");
    tabIndiv.classList.add("active");
    tabGroup.classList.remove("active");
    indivIdRow.classList.remove("hidden");
    groupIdRow.classList.add("hidden");
    indivContainer.classList.remove("hidden");
    groupContainer.classList.add("hidden");
    document.getElementById("cloudDraftBar")?.classList.remove("hidden");
    identityTitle.textContent = "個人學習單 ｜ 基本資料設定";
    showToast("已切換至【個人學習單】模式");
  });

  tabGroup.addEventListener("click", () => {
    currentMode = "group";
    localStorage.setItem("BIO_ACTIVE_MODE", "group");
    tabGroup.classList.add("active");
    tabIndiv.classList.remove("active");
    groupIdRow.classList.remove("hidden");
    indivIdRow.classList.add("hidden");
    groupContainer.classList.remove("hidden");
    indivContainer.classList.add("hidden");
    document.getElementById("cloudDraftBar")?.classList.add("hidden");
    identityTitle.textContent = "小組學習單 ｜ 彈性分組與組員設定";
    showToast("已切換至【小組學習單】模式");
    checkCloudGroupRosterAndWarn(true);
  });

  // 監聽小組班級與組別切換，即時向雲端查核名單與衝突
  document.getElementById("groupClass")?.addEventListener("change", () => checkCloudGroupRosterAndWarn(true));
  document.getElementById("groupNum")?.addEventListener("change", () => checkCloudGroupRosterAndWarn(false));

  // 記憶 F5 重新載入前的模式狀態
  const savedMode = localStorage.getItem("BIO_ACTIVE_MODE");
  if (savedMode === "group") {
    tabGroup.click();
  }

  // 小組人數下拉選單切換
  const groupSize = document.getElementById("groupSize");
  if (groupSize) {
    groupSize.addEventListener("change", (e) => {
      renderGroupMemberSlots(parseInt(e.target.value, 10));
      triggerAutoSave();
    });
  }

  // 學生姓名 2~5 字即時校驗（相容雙字單名，封殺純英數）
  const studentNameInput = document.getElementById("studentName");
  const nameFeedback = document.getElementById("nameFeedback");
  if (studentNameInput) {
    studentNameInput.addEventListener("input", (e) => {
      const val = e.target.value.trim();
      const validChineseRegex = /^[\u4e00-\u9fa5]{2,5}$/;
      const isRepeated = /(.)\1{2,}/.test(val); // 封殺 哈哈哈 等玩笑

      if (!val) {
        nameFeedback.textContent = "";
        nameFeedback.className = "valid-feedback";
      } else if (validChineseRegex.test(val) && !isRepeated) {
        nameFeedback.textContent = "✅ 姓名格式正確";
        nameFeedback.className = "valid-feedback success";
        scheduleAutoLoadCloudDraft();
      } else {
        nameFeedback.textContent = "⚠️ 請輸入 2~5 個繁體中文字（不含符號或純英數）";
        nameFeedback.className = "valid-feedback error";
      }
      triggerAutoSave();
    });
  }
}

// ==================== 3. 個人速記 Stepper 關卡切換 ====================
function bindStepperEvents() {
  const stepButtons = document.querySelectorAll(".step-btn");
  stepButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      const step = parseInt(btn.dataset.step, 10);
      goToStep(step);
    });
  });

  // 下一步 / 上一步
  document.querySelectorAll(".next-step-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const next = parseInt(btn.dataset.next, 10);
      goToStep(next);
    });
  });

  document.querySelectorAll(".prev-step-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const prev = parseInt(btn.dataset.prev, 10);
      goToStep(prev);
    });
  });

  // 素養寫作句型抽屜與字數統計
  const essayHintBtn = document.getElementById("essayHintBtn");
  const essayScaffold = document.getElementById("essayScaffold");
  const essayInput = document.getElementById("q7_literacy_essay");
  const charCount = document.getElementById("essayCharCount");

  if (essayHintBtn && essayScaffold) {
    essayHintBtn.addEventListener("click", () => {
      essayScaffold.classList.toggle("hidden");
    });
  }

  if (essayInput && charCount) {
    essayInput.addEventListener("input", (e) => {
      const len = e.target.value.trim().length;
      charCount.textContent = `已輸入 ${len} 字`;
      triggerAutoSave();
    });
  }

  // 提交按鈕監聽
  const btnSubmitIndividual = document.getElementById("btnSubmitIndividual");
  if (btnSubmitIndividual) {
    btnSubmitIndividual.addEventListener("click", handleSubmitIndividual);
  }
}

function goToStep(step) {
  currentStep = step;
  // 切換 Stepper 按鈕樣式
  document.querySelectorAll(".step-btn").forEach(btn => {
    btn.classList.toggle("active", parseInt(btn.dataset.step, 10) === step);
  });

  // 切換卡片顯示
  for (let s = 1; s <= 7; s++) {
    const card = document.getElementById(`stepCard${s}`);
    if (card) {
      card.classList.toggle("hidden", s !== step);
    }
  }

  // 平順滾動至卡片頂部
  const stepper = document.querySelector(".stepper-nav");
  if (stepper) {
    stepper.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  updateStepperCheckmarks();

  // ⚡ 換關自動背景雲端暫存（至少間隔 20 秒，避免過度頻繁呼叫，忘記按暫存直接滑掉頁面也能救回）
  if (currentMode === "individual") {
    saveCloudDraft(true);
  }
}

/** 檢查各關卡是否已完成作答，即時打綠勾 */
function updateStepperCheckmarks() {
  const checks = {
    1: () => !!document.getElementById("q1_height").value && !!document.getElementById("q1_hormone").value && !!document.getElementById("q1_gland").value,
    2: () => document.querySelectorAll('input[name="q2_symptom"]:checked').length > 0,
    3: () => !!document.getElementById("q3_age").value && !!document.getElementById("q3_hormone").value && document.querySelectorAll('input[name="q3_symptom"]:checked').length > 0,
    4: () => !!document.getElementById("q4_location").value && !!document.getElementById("q4_function").value,
    5: () => !!document.getElementById("q5_hormone").value && !!document.getElementById("q5_location").value && document.querySelectorAll('input[name="q5_func"]:checked').length > 0,
    6: () => !!document.getElementById("q6_abnormal_hormone").value && !!document.getElementById("q6_lower_hormone").value && !!document.getElementById("q6_lower_convert").value && !!document.getElementById("q6_raise_hormone").value && !!document.getElementById("q6_raise_convert").value && document.querySelectorAll('input[name="q6_care"]:checked').length > 0,
    7: () => !!document.getElementById("q7_hormone_change").value && document.getElementById("q7_literacy_essay").value.trim().length >= 5
  };

  let completedCount = 0;
  for (let s = 1; s <= 7; s++) {
    const btn = document.querySelector(`.step-btn[data-step="${s}"]`);
    if (btn) {
      const isDone = checks[s] ? checks[s]() : false;
      btn.classList.toggle("completed", isDone);
      if (isDone) completedCount++;
    }
  }
  updateReadyToSubmitBanner(completedCount === 7);
}

/** 🎉 全部 7 關皆已填完但尚未正式交卷時，在導航列下方顯示醒目交卷提醒條 */
function updateReadyToSubmitBanner(allDone) {
  const stepperNav = document.querySelector("#individualModeContainer .stepper-nav");
  if (!stepperNav) return;
  let banner = document.getElementById("readyToSubmitBanner");
  const alreadySubmitted = Boolean(localStorage.getItem(STORAGE_KEY_SUBMIT_INDIV));
  if (!allDone || alreadySubmitted) {
    if (banner) banner.classList.add("hidden");
    return;
  }
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "readyToSubmitBanner";
    banner.style.cssText = "margin-top:0.75rem; padding:0.75rem 1rem; background:linear-gradient(135deg,#ecfdf5,#fefce8); border:2px solid #f59e0b; border-radius:12px; color:#065f46; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.65rem; font-weight:800; font-size:0.92rem;";
    banner.innerHTML = `
      <span>🎉 全部 7 關都填完囉！目前僅為暫存，請務必點右方按鈕正式交卷，老師才看得到成績！</span>
      <span style="display:flex; flex-wrap:wrap; gap:0.5rem; align-items:center;">
        <button type="button" id="btnDirectSubmitFromBanner" style="padding:0.45rem 0.95rem; border:none; border-radius:8px; background:#059669; color:#ffffff; font-weight:800; font-size:0.88rem; cursor:pointer; white-space:nowrap;">
          ✅ 立即正式交卷
        </button>
        <button type="button" id="btnJumpToFinalSubmit" style="padding:0.45rem 0.85rem; border:1.5px solid #059669; border-radius:8px; background:#ffffff; color:#065f46; font-weight:800; font-size:0.86rem; cursor:pointer; white-space:nowrap;">
          🚀 前往第 7 關檢視
        </button>
      </span>
    `;
    stepperNav.insertAdjacentElement("afterend", banner);
    banner.querySelector("#btnDirectSubmitFromBanner").addEventListener("click", () => {
      handleSubmitIndividual();
    });
    banner.querySelector("#btnJumpToFinalSubmit").addEventListener("click", () => {
      goToStep(7);
      setTimeout(() => {
        document.getElementById("btnSubmitIndividual")?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 150);
    });
  }
  banner.classList.remove("hidden");
}

// ==================== 4. 小組統整模式：人體圖與連動任務卡 ====================
function bindHumanViewerEvents() {
  // 小組模式三大核心 Tab 頁籤切換
  const tabBtns = document.querySelectorAll(".group-tab-btn");
  tabBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const targetTab = btn.dataset.gtab;
      tabBtns.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");

      document.querySelectorAll(".group-tab-pane").forEach(pane => {
        pane.classList.add("hidden");
      });

      localStorage.setItem("BIO_ACTIVE_GROUP_TAB", targetTab);
      if (targetTab === "tabGlands") {
        document.getElementById("paneGlands").classList.remove("hidden");
      } else if (targetTab === "tabCompare") {
        document.getElementById("paneCompare").classList.remove("hidden");
      } else if (targetTab === "tabMovies") {
        document.getElementById("paneMovies").classList.remove("hidden");
      }
      saveGroupCloudDraft(true);
    });
  });

  // 課本標準解剖圖科技熱點按鈕與快捷列點擊
  const hotspots = document.querySelectorAll(".img-hotspot, .gland-quick-btn");
  hotspots.forEach(spot => {
    spot.addEventListener("click", () => {
      const gland = spot.dataset.gland;
      switchGlandTask(gland);
    });
  });

  // 兼容舊版 SVG 節點點擊
  const nodes = document.querySelectorAll(".gland-target-node");
  nodes.forEach(node => {
    node.addEventListener("click", () => {
      const gland = node.dataset.gland;
      switchGlandTask(gland);
    });
  });

  const btnSubmitGroup = document.getElementById("btnSubmitGroup");
  if (btnSubmitGroup) {
    btnSubmitGroup.addEventListener("click", handleSubmitGroup);
  }

  // 監聽小組題目欄位變動更新節點狀態
  document.querySelectorAll(".gland-answer, .gland-assignee, .table-select").forEach(el => {
    el.addEventListener("change", () => {
      updateGlandNodeStatus();
      triggerAutoSave();
    });
  });
}

function switchGlandTask(gland) {
  currentGland = gland;
  saveGroupCloudDraft(true);
  // 熱點與快捷鈕高亮切換
  document.querySelectorAll(".img-hotspot").forEach(s => {
    s.classList.toggle("active-target", s.dataset.gland === gland);
  });
  document.querySelectorAll(".gland-quick-btn").forEach(btn => {
    const isActive = btn.dataset.gland === gland;
    btn.classList.toggle("active-target", isActive);
    const isDone = btn.dataset.done === "1";
    btn.style.background = isActive ? "#0284c7" : (isDone ? "#ecfdf5" : "#ffffff");
    btn.style.color = isActive ? "#ffffff" : (isDone ? "#065f46" : "#334155");
    btn.style.borderColor = isActive ? "#0284c7" : (isDone ? "#34d399" : "#cbd5e1");
  });
  // SVG 節點高亮切換 (如存在)
  document.querySelectorAll(".gland-target-node").forEach(n => {
    n.classList.toggle("active-target", n.dataset.gland === gland);
  });

  // 卡片抽換切換
  ["A", "B", "C", "D", "E", "F"].forEach(g => {
    const card = document.getElementById(`cardGland${g}`);
    if (card) {
      card.classList.toggle("hidden", g !== gland);
    }
  });

  // 平板觸控貼心提示
  showToast(`已切換至【座標點 ${gland} 任務卡】`);
}

/** 檢查腺體 A~F 是否填寫完整，更新熱點與 SVG 光點綠色完成狀態 */
function updateGlandNodeStatus() {
  ["A", "B", "C", "D", "E", "F"].forEach(g => {
    const spot = document.getElementById(`hotspot${g}`);
    const node = document.getElementById(`node${g}`);
    const assignee = document.getElementById(`assignee${g}`);
    const name = document.getElementById(`glandName${g}`);
    const hormone = document.getElementById(`hormone${g}`);
    const disease = document.getElementById(`disease${g}`);

    const isComplete = assignee && assignee.value && name && name.value && hormone && hormone.value && disease && disease.value;
    if (spot) {
      spot.classList.toggle("completed", !!isComplete);
    }
    if (node) {
      node.classList.toggle("completed", !!isComplete);
    }
    const quickBtn = document.querySelector(`.gland-quick-btn[data-gland="${g}"]`);
    if (quickBtn) {
      quickBtn.dataset.done = isComplete ? "1" : "0";
      const isActive = quickBtn.classList.contains("active-target");
      quickBtn.style.background = isActive ? "#0284c7" : (isComplete ? "#ecfdf5" : "#ffffff");
      quickBtn.style.color = isActive ? "#ffffff" : (isComplete ? "#065f46" : "#334155");
      quickBtn.style.borderColor = isActive ? "#0284c7" : (isComplete ? "#34d399" : "#cbd5e1");
    }
  });
}

// ==================== 5. 輸入監聽與 localStorage 本地自動暫存 ====================
function bindInputListeners() {
  const stdClsEl = document.getElementById("studentClass");
  if (stdClsEl) {
    stdClsEl.addEventListener("change", () => {
      if (stdClsEl.value) checkClassLockStatus(stdClsEl.value);
      const savedIndiv = localStorage.getItem(STORAGE_KEY_INDIV);
      if (savedIndiv) {
        try {
          const d = JSON.parse(savedIndiv);
          if (d.class && d.class !== stdClsEl.value) {
            if (confirm("⚠️ 系統偵測到班級已切換為【" + stdClsEl.value + " 班】！\n\n是否清空上一班（" + d.class + " 班）的座號姓名與作答紀錄，開始全新作答？")) {
              startFreshBioQuiz(true);
            }
          }
        } catch(e) {}
      }
      scheduleAutoLoadCloudDraft();
    });
  }
  const stdSeatEl = document.getElementById("studentSeat");
  if (stdSeatEl) {
    stdSeatEl.addEventListener("change", () => {
      scheduleAutoLoadCloudDraft();
    });
  }
  // 所有 input / select / textarea 變更皆觸發微緩衝暫存
  document.addEventListener("input", (e) => {
    if (e.target.matches("input, select, textarea")) {
      updateStepperCheckmarks();
      updateGlandNodeStatus();
      triggerAutoSave();
    }
  });

  document.addEventListener("change", (e) => {
    if (e.target.matches("input, select, textarea")) {
      updateStepperCheckmarks();
      updateGlandNodeStatus();
      triggerAutoSave();
    }
  });

  // Modal 關閉重置
  const btnModalClose = document.getElementById("btnModalClose");
  if (btnModalClose) {
    btnModalClose.addEventListener("click", () => {
      document.getElementById("resultModal").classList.add("hidden");
      // 重置頁面回到頂端
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  const btnModalFresh = document.getElementById("btnModalFreshStudent");
  if (btnModalFresh) {
    btnModalFresh.addEventListener("click", () => {
      startFreshBioQuiz();
    });
  }

  // 頁尾快捷鈕：換下一位／換下一組同學清空平板
  const btnNextStudentInline = document.getElementById("btnNextStudentInline");
  if (btnNextStudentInline) {
    btnNextStudentInline.addEventListener("click", () => startFreshBioQuiz());
    if (localStorage.getItem(STORAGE_KEY_SUBMIT_INDIV)) {
      btnNextStudentInline.classList.remove("hidden");
    }
  }

  const btnNextGroupInline = document.getElementById("btnNextGroupInline");
  if (btnNextGroupInline) {
    btnNextGroupInline.addEventListener("click", () => startFreshBioQuiz());
    if (localStorage.getItem(STORAGE_KEY_SUBMIT_GROUP)) {
      btnNextGroupInline.classList.remove("hidden");
    }
  }
}

function triggerAutoSave() {
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => {
    saveCurrentData();
    const pill = document.getElementById("autoSaveBadge");
    if (pill) {
      pill.style.background = "#bbf7d0";
      setTimeout(() => { pill.style.background = "#d1fae5"; }, 800);
    }
  }, 400);
}

function saveCurrentData() {
  // 1. 個人資料
  const indivPayload = {
    class: document.getElementById("studentClass").value,
    seat: document.getElementById("studentSeat").value,
    name: document.getElementById("studentName").value,
    q1_height: document.getElementById("q1_height").value,
    q1_hormone: document.getElementById("q1_hormone").value,
    q1_gland: document.getElementById("q1_gland").value,
    q2_symptoms: Array.from(document.querySelectorAll('input[name="q2_symptom"]:checked')).map(cb => cb.value),
    q3_age: document.getElementById("q3_age").value,
    q3_hormone: document.getElementById("q3_hormone").value,
    q3_symptoms: Array.from(document.querySelectorAll('input[name="q3_symptom"]:checked')).map(cb => cb.value),
    q4_location: document.getElementById("q4_location").value,
    q4_function: document.getElementById("q4_function").value,
    q5_hormone: document.getElementById("q5_hormone").value,
    q5_location: document.getElementById("q5_location").value,
    q5_functions: Array.from(document.querySelectorAll('input[name="q5_func"]:checked')).map(cb => cb.value),
    q6_abnormal_hormone: document.getElementById("q6_abnormal_hormone").value,
    q6_lower_hormone: document.getElementById("q6_lower_hormone").value,
    q6_lower_convert: document.getElementById("q6_lower_convert").value,
    q6_raise_hormone: document.getElementById("q6_raise_hormone").value,
    q6_raise_convert: document.getElementById("q6_raise_convert").value,
    q6_cares: Array.from(document.querySelectorAll('input[name="q6_care"]:checked')).map(cb => cb.value),
    q7_hormone_change: document.getElementById("q7_hormone_change").value,
    q7_literacy_essay: document.getElementById("q7_literacy_essay").value
  };
  localStorage.setItem(STORAGE_KEY_INDIV, JSON.stringify(indivPayload));
  localStorage.setItem('BIO_4_2_LAST_TIMESTAMP', String(Date.now()));

  // 2. 小組資料
  const groupPayload = {
    class: document.getElementById("groupClass").value,
    groupNum: document.getElementById("groupNum").value,
    groupSize: document.getElementById("groupSize").value,
    members: getSelectedGroupMembers(),
    glands: {
      A: {
        assignee: document.getElementById("assigneeA").value,
        name: document.getElementById("glandNameA").value,
        hormone: document.getElementById("hormoneA").value,
        disease: document.getElementById("diseaseA").value
      },
      B: {
        assignee: document.getElementById("assigneeB").value,
        name: document.getElementById("glandNameB").value,
        hormone: document.getElementById("hormoneB").value,
        disease: document.getElementById("diseaseB").value
      },
      C: {
        assignee: document.getElementById("assigneeC").value,
        name: document.getElementById("glandNameC").value,
        hormone: document.getElementById("hormoneC").value,
        disease: document.getElementById("diseaseC").value
      },
      D: {
        assignee: document.getElementById("assigneeD").value,
        name: document.getElementById("glandNameD").value,
        hormone: document.getElementById("hormoneD").value,
        disease: document.getElementById("diseaseD").value
      },
      E: {
        assignee: document.getElementById("assigneeE").value,
        name: document.getElementById("glandNameE").value,
        hormone: document.getElementById("hormoneE").value,
        disease: document.getElementById("diseaseE").value
      },
      F: {
        assignee: document.getElementById("assigneeF").value,
        name: document.getElementById("glandNameF").value,
        hormone: document.getElementById("hormoneF").value,
        disease: document.getElementById("diseaseF").value
      }
    },
    compareEnzyme: {
      assignee: document.getElementById("assigneeEnzymeCompare") ? document.getElementById("assigneeEnzymeCompare").value : "",
      same: document.getElementById("comp_enz_same") ? document.getElementById("comp_enz_same").value : "",
      enz_duct: document.getElementById("comp_enz_duct") ? document.getElementById("comp_enz_duct").value : "",
      hor_duct: document.getElementById("comp_hor_duct") ? document.getElementById("comp_hor_duct").value : "",
      enz_transport: document.getElementById("comp_enz_transport") ? document.getElementById("comp_enz_transport").value : "",
      hor_transport: document.getElementById("comp_hor_transport") ? document.getElementById("comp_hor_transport").value : "",
      enz_func: document.getElementById("comp_enz_func") ? document.getElementById("comp_enz_func").value : "",
      hor_func: document.getElementById("comp_hor_func") ? document.getElementById("comp_hor_func").value : ""
    },
    compareNervous: {
      assignee: document.getElementById("assigneeCompare").value,
      trans_endo: document.getElementById("comp_trans_endo").value,
      trans_nerv: document.getElementById("comp_trans_nerv").value,
      speed_endo: document.getElementById("comp_speed_endo").value,
      speed_nerv: document.getElementById("comp_speed_nerv").value,
      scope_endo: document.getElementById("comp_scope_endo").value,
      scope_nerv: document.getElementById("comp_scope_nerv").value,
      time_endo: document.getElementById("comp_time_endo").value,
      time_nerv: document.getElementById("comp_time_nerv").value
    },
    movies: {
      m1_assignee: document.getElementById("assigneeMovie1") ? document.getElementById("assigneeMovie1").value : "",
      m1_disease: document.getElementById("m1_disease") ? document.getElementById("m1_disease").value : "",
      m1_cause: document.getElementById("m1_cause") ? document.getElementById("m1_cause").value : "",
      m1_reason: document.getElementById("m1_reason") ? document.getElementById("m1_reason").value : "",
      m2_assignee: document.getElementById("assigneeMovie2") ? document.getElementById("assigneeMovie2").value : "",
      m2_symptoms: Array.from(document.querySelectorAll('input[name="m2_sym"]:checked')).map(cb => cb.value),
      m2_diff: document.getElementById("m2_diff") ? document.getElementById("m2_diff").value : "",
      m3_assignee: document.getElementById("assigneeMovie3") ? document.getElementById("assigneeMovie3").value : "",
      m3_symptom: document.getElementById("m3_symptom") ? document.getElementById("m3_symptom").value : "",
      m3_calcium_reason: document.getElementById("m3_calcium_reason") ? document.getElementById("m3_calcium_reason").value : "",
      m4_assignee: document.getElementById("assigneeMovie4") ? document.getElementById("assigneeMovie4").value : "",
      m4_hormone: document.getElementById("m4_hormone") ? document.getElementById("m4_hormone").value : "",
      m4_location: document.getElementById("m4_location") ? document.getElementById("m4_location").value : "",
      m4_responses: Array.from(document.querySelectorAll('input[name="m4_resp"]:checked')).map(cb => cb.value),
      m5_assignee: document.getElementById("assigneeMovie5") ? document.getElementById("assigneeMovie5").value : "",
      m5_disease: document.getElementById("m5_disease") ? document.getElementById("m5_disease").value : "",
      m5_reason: document.getElementById("m5_reason") ? document.getElementById("m5_reason").value : "",
      m6_assignee: document.getElementById("assigneeMovie6") ? document.getElementById("assigneeMovie6").value : "",
      m6_reason_select: document.getElementById("m6_reason_select") ? document.getElementById("m6_reason_select").value : "",
      m6_drug: document.getElementById("m6_drug") ? document.getElementById("m6_drug").value : "",
      group_empathy_essay: document.getElementById("group_empathy_essay") ? document.getElementById("group_empathy_essay").value : ""
    }
  };
  localStorage.setItem(STORAGE_KEY_GROUP, JSON.stringify(groupPayload));
}

function loadSavedData() {
  // 還原個人資料
  const indivRaw = localStorage.getItem(STORAGE_KEY_INDIV);
  if (indivRaw) {
    try {
      const data = JSON.parse(indivRaw);
      if (data.class) document.getElementById("studentClass").value = data.class;
      if (data.seat) document.getElementById("studentSeat").value = data.seat;
      if (data.name) {
        document.getElementById("studentName").value = data.name;
        document.getElementById("studentName").dispatchEvent(new Event("input"));
      }
      if (data.q1_height) document.getElementById("q1_height").value = data.q1_height;
      if (data.q1_hormone) document.getElementById("q1_hormone").value = data.q1_hormone;
      if (data.q1_gland) document.getElementById("q1_gland").value = data.q1_gland;

      if (data.q2_symptoms) {
        document.querySelectorAll('input[name="q2_symptom"]').forEach(cb => {
          cb.checked = data.q2_symptoms.includes(cb.value);
        });
      }
      if (data.q3_age) document.getElementById("q3_age").value = data.q3_age;
      if (data.q3_hormone) document.getElementById("q3_hormone").value = data.q3_hormone;
      if (data.q3_symptoms) {
        document.querySelectorAll('input[name="q3_symptom"]').forEach(cb => {
          cb.checked = data.q3_symptoms.includes(cb.value);
        });
      }
      if (data.q4_location) document.getElementById("q4_location").value = data.q4_location;
      if (data.q4_function) document.getElementById("q4_function").value = data.q4_function;

      if (data.q5_hormone) document.getElementById("q5_hormone").value = data.q5_hormone;
      if (data.q5_location) document.getElementById("q5_location").value = data.q5_location;
      if (data.q5_functions) {
        document.querySelectorAll('input[name="q5_func"]').forEach(cb => {
          cb.checked = data.q5_functions.includes(cb.value);
        });
      }

      if (data.q6_abnormal_hormone) document.getElementById("q6_abnormal_hormone").value = data.q6_abnormal_hormone;
      if (data.q6_lower_hormone) document.getElementById("q6_lower_hormone").value = data.q6_lower_hormone;
      if (data.q6_lower_convert) document.getElementById("q6_lower_convert").value = data.q6_lower_convert;
      if (data.q6_raise_hormone) document.getElementById("q6_raise_hormone").value = data.q6_raise_hormone;
      if (data.q6_raise_convert) document.getElementById("q6_raise_convert").value = data.q6_raise_convert;
      if (data.q6_cares) {
        document.querySelectorAll('input[name="q6_care"]').forEach(cb => {
          cb.checked = data.q6_cares.includes(cb.value);
        });
      }

      if (data.q7_hormone_change) document.getElementById("q7_hormone_change").value = data.q7_hormone_change;
      if (data.q7_literacy_essay) {
        document.getElementById("q7_literacy_essay").value = data.q7_literacy_essay;
        document.getElementById("essayCharCount").textContent = `已輸入 ${data.q7_literacy_essay.length} 字`;
      }
    } catch (e) {
      console.warn("還原個人暫存失敗", e);
    }
  }

  // 還原小組資料
  const groupRaw = localStorage.getItem(STORAGE_KEY_GROUP);
  if (groupRaw) {
    try {
      const gData = JSON.parse(groupRaw);
      if (gData.class) document.getElementById("groupClass").value = gData.class;
      if (gData.groupNum) document.getElementById("groupNum").value = gData.groupNum;
      if (gData.groupSize) {
        document.getElementById("groupSize").value = gData.groupSize;
        renderGroupMemberSlots(parseInt(gData.groupSize, 10));
      }
      if (gData.members && Array.isArray(gData.members)) {
        const selects = document.querySelectorAll(".member-seat-select");
        gData.members.forEach((m, idx) => {
          if (selects[idx]) selects[idx].value = m;
        });
        syncAssigneeDropdowns();
      }

      if (gData.glands) {
        ["A", "B", "C", "D", "E", "F"].forEach(g => {
          const item = gData.glands[g];
          if (!item) return;
          if (item.assignee) document.getElementById(`assignee${g}`).value = item.assignee;
          if (item.name) document.getElementById(`glandName${g}`).value = item.name;
          if (item.hormone) document.getElementById(`hormone${g}`).value = item.hormone;
          if (item.disease) document.getElementById(`disease${g}`).value = item.disease;
        });
      }

      const c = gData.compareNervous || gData.compare;
      if (c) {
        if (c.assignee && document.getElementById("assigneeCompare")) document.getElementById("assigneeCompare").value = c.assignee;
        if (c.trans_endo && document.getElementById("comp_trans_endo")) document.getElementById("comp_trans_endo").value = c.trans_endo;
        if (c.trans_nerv && document.getElementById("comp_trans_nerv")) document.getElementById("comp_trans_nerv").value = c.trans_nerv;
        if (c.speed_endo && document.getElementById("comp_speed_endo")) document.getElementById("comp_speed_endo").value = c.speed_endo;
        if (c.speed_nerv && document.getElementById("comp_speed_nerv")) document.getElementById("comp_speed_nerv").value = c.speed_nerv;
        if (c.scope_endo && document.getElementById("comp_scope_endo")) document.getElementById("comp_scope_endo").value = c.scope_endo;
        if (c.scope_nerv && document.getElementById("comp_scope_nerv")) document.getElementById("comp_scope_nerv").value = c.scope_nerv;
        if (c.time_endo && document.getElementById("comp_time_endo")) document.getElementById("comp_time_endo").value = c.time_endo;
        if (c.time_nerv && document.getElementById("comp_time_nerv")) document.getElementById("comp_time_nerv").value = c.time_nerv;
      }

      if (gData.compareEnzyme) {
        const ce = gData.compareEnzyme;
        if (ce.assignee && document.getElementById("assigneeEnzymeCompare")) document.getElementById("assigneeEnzymeCompare").value = ce.assignee;
        if (ce.same && document.getElementById("comp_enz_same")) document.getElementById("comp_enz_same").value = ce.same;
        if (ce.enz_duct && document.getElementById("comp_enz_duct")) document.getElementById("comp_enz_duct").value = ce.enz_duct;
        if (ce.hor_duct && document.getElementById("comp_hor_duct")) document.getElementById("comp_hor_duct").value = ce.hor_duct;
        if (ce.enz_transport && document.getElementById("comp_enz_transport")) document.getElementById("comp_enz_transport").value = ce.enz_transport;
        if (ce.hor_transport && document.getElementById("comp_hor_transport")) document.getElementById("comp_hor_transport").value = ce.hor_transport;
        if (ce.enz_func && document.getElementById("comp_enz_func")) document.getElementById("comp_enz_func").value = ce.enz_func;
        if (ce.hor_func && document.getElementById("comp_hor_func")) document.getElementById("comp_hor_func").value = ce.hor_func;
      }

      if (gData.movies) {
        const m = gData.movies;
        if (m.m1_assignee && document.getElementById("assigneeMovie1")) document.getElementById("assigneeMovie1").value = m.m1_assignee;
        if (m.m1_disease && document.getElementById("m1_disease")) document.getElementById("m1_disease").value = m.m1_disease;
        if (m.m1_cause && document.getElementById("m1_cause")) document.getElementById("m1_cause").value = m.m1_cause;
        if (m.m1_reason && document.getElementById("m1_reason")) document.getElementById("m1_reason").value = m.m1_reason;

        if (m.m2_assignee && document.getElementById("assigneeMovie2")) document.getElementById("assigneeMovie2").value = m.m2_assignee;
        if (m.m2_symptoms && Array.isArray(m.m2_symptoms)) {
          document.querySelectorAll('input[name="m2_sym"]').forEach(cb => {
            cb.checked = m.m2_symptoms.includes(cb.value);
          });
        }
        if (m.m2_diff && document.getElementById("m2_diff")) document.getElementById("m2_diff").value = m.m2_diff;

        if (m.m3_assignee && document.getElementById("assigneeMovie3")) document.getElementById("assigneeMovie3").value = m.m3_assignee;
        if (m.m3_symptom && document.getElementById("m3_symptom")) document.getElementById("m3_symptom").value = m.m3_symptom;
        if (m.m3_calcium_reason && document.getElementById("m3_calcium_reason")) document.getElementById("m3_calcium_reason").value = m.m3_calcium_reason;

        if (m.m4_assignee && document.getElementById("assigneeMovie4")) document.getElementById("assigneeMovie4").value = m.m4_assignee;
        if (m.m4_hormone && document.getElementById("m4_hormone")) document.getElementById("m4_hormone").value = m.m4_hormone;
        if (m.m4_location && document.getElementById("m4_location")) document.getElementById("m4_location").value = m.m4_location;
        if (m.m4_responses && Array.isArray(m.m4_responses)) {
          document.querySelectorAll('input[name="m4_resp"]').forEach(cb => {
            cb.checked = m.m4_responses.includes(cb.value);
          });
        }

        if (m.m5_assignee && document.getElementById("assigneeMovie5")) document.getElementById("assigneeMovie5").value = m.m5_assignee;
        if (m.m5_disease && document.getElementById("m5_disease")) document.getElementById("m5_disease").value = m.m5_disease;
        if (m.m5_reason && document.getElementById("m5_reason")) document.getElementById("m5_reason").value = m.m5_reason;

        if (m.m6_assignee && document.getElementById("assigneeMovie6")) document.getElementById("assigneeMovie6").value = m.m6_assignee;
        if (m.m6_reason_select && document.getElementById("m6_reason_select")) document.getElementById("m6_reason_select").value = m.m6_reason_select;
        if (m.m6_drug && document.getElementById("m6_drug")) document.getElementById("m6_drug").value = m.m6_drug;

        if (m.group_empathy_essay && document.getElementById("group_empathy_essay")) {
          document.getElementById("group_empathy_essay").value = m.group_empathy_essay;
        }
      }
    } catch (e) {
      console.warn("還原小組暫存失敗", e);
    }
  }
}

// ==================== 6. 防手滑攔截與送出驗證 ====================
function initExitGuard() {
  window.addEventListener("beforeunload", (e) => {
    // 若填寫有進度，防止手滑滑出上一頁
    const name = document.getElementById("studentName").value;
    if (name) {
      e.preventDefault();
      e.returnValue = "學習單作答中，確定要離開嗎？進度已為您自動暫存於本機。";
    }
  });
}

/** 計算個人學習單成績與「不洩漏標準答案」之逐關診斷 */
function computeIndividualScoreAndDiagnostics() {
  let score = 0;
  const breakdownList = [];
  const stepResults = [];

  // 【影片一：巨人的眼淚】(15分)
  let s1 = 0;
  const q1Height = parseInt(document.getElementById("q1_height").value, 10);
  if (q1Height >= 230 && q1Height <= 236) { s1 += 5; breakdownList.push("Q1巨人身高正確 (+5)"); }
  if (document.getElementById("q1_hormone").value === "生長激素") { s1 += 5; breakdownList.push("Q1生長激素正確 (+5)"); }
  if (document.getElementById("q1_gland").value === "腦垂腺") { s1 += 5; breakdownList.push("Q1腦垂腺正確 (+5)"); }
  score += s1;
  stepResults.push({ step: 1, label: "影片一（巨人的眼淚）", ok: s1 === 15 });

  // 【影片二：甲狀腺機能亢進】(15分)
  let s2 = 0;
  const q2Checked = Array.from(document.querySelectorAll('input[name="q2_symptom"]:checked')).map(cb => cb.value);
  const q2Traps = ["身材矮小智力受限", "血糖過高尿液排出", "血鈣過低抽搐"];
  const hasTraps = q2Checked.some(item => q2Traps.includes(item));
  const correctCount = q2Checked.filter(item => !q2Traps.includes(item)).length;
  if (!hasTraps && correctCount >= 6) { s2 = 15; breakdownList.push("Q2甲亢特徵精準全對 (+15)"); }
  else if (!hasTraps && correctCount >= 4) { s2 = 10; breakdownList.push("Q2甲亢特徵辨識良好 (+10)"); }
  else if (!hasTraps && correctCount >= 2) { s2 = 6; breakdownList.push("Q2甲亢特徵部分正確 (+6)"); }
  else if (hasTraps) { s2 = Math.max(3, correctCount * 2 - 4); breakdownList.push("Q2勾選含誘答項，部分得分"); }
  score += s2;
  stepResults.push({ step: 2, label: "影片二（甲狀腺機能亢進）", ok: s2 === 15 });

  // 【影片三：不老女嬰】(15分)
  let s3 = 0;
  const q3Age = parseInt(document.getElementById("q3_age").value, 10);
  if (q3Age === 30) { s3 += 5; breakdownList.push("Q3當時年齡30歲正確 (+5)"); }
  else if (q3Age >= 28 && q3Age <= 32) { s3 += 3; breakdownList.push("Q3年齡相近採計 (+3)"); }
  if (document.getElementById("q3_hormone").value === "甲狀腺素") { s3 += 5; breakdownList.push("Q3缺乏甲狀腺素正確 (+5)"); }
  const q3Checked = Array.from(document.querySelectorAll('input[name="q3_symptom"]:checked')).map(cb => cb.value);
  const q3HasTraps = q3Checked.includes("骨質疏鬆") || q3Checked.includes("血糖過高");
  const q3CorrectCount = q3Checked.filter(item => ["影響生長發育", "智力發展受限", "心智年齡與行為能力受限"].includes(item)).length;
  if (!q3HasTraps && q3CorrectCount >= 2) { s3 += 5; breakdownList.push("Q3呆小症特徵精準 (+5)"); }
  score += s3;
  stepResults.push({ step: 3, label: "影片三（不老女嬰）", ok: s3 === 15 });

  // 【影片四：骨折與副甲狀腺】(15分)
  let s4 = 0;
  if (document.getElementById("q4_location").value === "包埋於甲狀腺背側") { s4 += 7; breakdownList.push("Q4副甲位置正確 (+7)"); }
  if (document.getElementById("q4_function").value === "調節血鈣與磷的濃度") { s4 += 8; breakdownList.push("Q4副甲功能正確 (+8)"); }
  score += s4;
  stepResults.push({ step: 4, label: "影片四（骨折與副甲狀腺）", ok: s4 === 15 });

  // 【影片五：超越極限？】(15分)
  let s5 = 0;
  if (document.getElementById("q5_hormone").value === "腎上腺素") { s5 += 4; breakdownList.push("Q5腎上腺素正確 (+4)"); }
  if (document.getElementById("q5_location").value === "腎臟上方") { s5 += 3; breakdownList.push("Q5腎臟上方位置正確 (+3)"); }
  const q5Checked = Array.from(document.querySelectorAll('input[name="q5_func"]:checked')).map(cb => cb.value);
  const q5HasTrap = q5Checked.includes("腸胃消化吸收加速");
  const q5CorrectList = ["心搏加快呼吸急促", "血壓上升", "腸胃蠕動減慢", "血糖升高", "提供更多氧氣與養分"];
  const q5HitCount = q5Checked.filter(k => q5CorrectList.includes(k)).length;
  if (!q5HasTrap && q5HitCount >= 4) { s5 += 8; breakdownList.push("Q5雙重應急機制精準全對 (+8)"); }
  else if (!q5HasTrap && q5HitCount >= 2) { s5 += 5; breakdownList.push("Q5應急機制部分正確 (+5)"); }
  score += s5;
  stepResults.push({ step: 5, label: "影片五（超越極限）", ok: s5 === 15 });

  // 【影片六：糖尿病原理】(15分)
  let s6 = 0;
  if (document.getElementById("q6_abnormal_hormone").value === "胰島素") { s6 += 3; }
  if (document.getElementById("q6_lower_hormone").value === "胰島素" && document.getElementById("q6_lower_convert").value === "血糖→肝糖") { s6 += 4; breakdownList.push("Q6降血糖機制正確 (+4)"); }
  if (document.getElementById("q6_raise_hormone").value === "升糖素" && document.getElementById("q6_raise_convert").value === "肝糖→血糖") { s6 += 4; breakdownList.push("Q6升血糖機制正確 (+4)"); }
  const q6Care = Array.from(document.querySelectorAll('input[name="q6_care"]:checked')).map(cb => cb.value);
  if (q6Care.includes("定時服藥/注射") && q6Care.includes("控制飲食") && q6Care.includes("規律運動") && !q6Care.includes("多吃高糖食物")) { s6 += 4; breakdownList.push("Q6照護原則全對 (+4)"); }
  score += s6;
  stepResults.push({ step: 6, label: "影片六（糖尿病原理）", ok: s6 === 15 });

  // 【影片七：蜜蜂變性人與素養探討】(10分)
  let s7 = 0;
  if (document.getElementById("q7_hormone_change").value === "雄性激素減少、雌性激素增加") { s7 += 5; breakdownList.push("Q7性激素消長正確 (+5)"); }
  const essayText = document.getElementById("q7_literacy_essay").value.trim();
  const empathyKeywords = ["尊重", "包容", "友善", "平常心", "同理", "支持", "傾聽", "陪伴", "正常", "平等"];
  const hasEmpathy = empathyKeywords.some(kw => essayText.includes(kw));
  if (essayText.length >= 10 && hasEmpathy) { s7 += 5; breakdownList.push("Q7情意素養充分展現 (+5)"); }
  else if (essayText.length >= 5) { s7 += 3; breakdownList.push("Q7素養簡答基本填寫 (+3)"); }
  score += s7;
  stepResults.push({ step: 7, label: "影片七（性別素養探討）", ok: s7 === 10 });

  score = Math.min(100, score);
  return { score, breakdownList, stepResults };
}

/** 個人模式提交與計分（支援雙軌首交鎖分、不洩漏正解、下課鎖定檢查、未寫完提醒改暫存） */
async function handleSubmitIndividual() {
  const cls = document.getElementById("studentClass").value;
  const seat = document.getElementById("studentSeat").value;
  const name = document.getElementById("studentName").value.trim();

  // 1. 身分防呆
  if (!cls || !seat || !name) {
    alert("⚠️ 請先完整填寫頂部的【班級、座號與姓名】！");
    document.getElementById("identityCard").scrollIntoView({ behavior: "smooth" });
    return;
  }

  const validChineseRegex = /^[\u4e00-\u9fa5]{2,5}$/;
  if (!validChineseRegex.test(name)) {
    alert("⚠️ 姓名請輸入 2~5 字繁體中文真實姓名（填寫錯誤將酌扣成績）！");
    return;
  }

  // 1.2 🔒 即時檢查老師是否已開啟【下課暫停收卷】
  await checkClassLockStatus(cls);
  if (isCurrentClassLocked) {
    alert(`🔒 老師目前暫停【${cls} 班】收卷（防下課偷抄鎖定中），請待上課老師開放後再提交！`);
    return;
  }

  // 1.3 ☁️ 交卷前若尚未對齊本人的雲端進度，先靜默合併一次（空白不覆蓋先前已寫關卡）
  if (autoLoadedIdentityKey !== `${cls}|${seat}|${name}`) {
    await loadCloudDraft(true);
  }

  // 1.5 🔍 雙軌防刷分提醒（首次正式成績會永久鎖定，允許訂正但不會覆蓋首交分數）
  const existingSubmission = localStorage.getItem(STORAGE_KEY_SUBMIT_INDIV);
  if (existingSubmission) {
    try {
      const prev = JSON.parse(existingSubmission);
      const prevFirst = prev.firstScore !== undefined ? prev.firstScore : prev.score;
      const confirmResubmit = confirm(
        `📝【訂正送出提醒】\n\n您已完成過首次正式交卷（首次鎖定成績：${prevFirst !== undefined ? prevFirst + ' 分' : '已鎖定'}）。\n\n✅ 系統鼓勵您訂正學習，但「首次正式成績」會永久保留不覆蓋；本次送出將另記為「訂正後成績」與重交次數供老師檢視。\n\n確定要送出本次訂正嗎？`
      );
      if (!confirmResubmit) return;
    } catch (e) {}
  }

  // 2. 未完成題目防呆檢查（若尚未寫完 7 關，提醒改用「💾 暫存進度到雲端」以免提早鎖定首交分數！）
  updateStepperCheckmarks();
  const uncompleted = [];
  for (let s = 1; s <= 7; s++) {
    const btn = document.querySelector(`.step-btn[data-step="${s}"]`);
    if (btn && !btn.classList.contains("completed")) {
      uncompleted.push(`影片 ${s}`);
    }
  }

  if (uncompleted.length > 0) {
    const confirmSubmit = confirm(
      `⚠️ 系統偵測您還有以下關卡尚未完成：\n【 ${uncompleted.join("、 ")} 】\n\n💡 若本節課還沒教完，請按「取消」並改點上方的【💾 暫存進度到雲端】，下節課換平板也能接續寫！\n⚠️ 若確定現在就要提前「正式交卷」（首次成績將立即鎖定），請按「確定」。`
    );
    if (!confirmSubmit) return;
  }

  // 3. 儲存最新本地草稿並計算分數（⚠️ 交卷前彈窗絕不提前偷露分數，防止反覆取消試分！）
  saveCurrentData();
  const { score, breakdownList, stepResults } = computeIndividualScoreAndDiagnostics();

  const doFinalSubmit = () => {
    const payload = {
      sheetId: "4-2",
      mode: "individual",
      dualTrack: true,
      class: cls,
      studentClass: cls,
      seatOrGroup: seat,
      studentSeat: seat,
      nameOrMembers: name,
      studentName: name,
      score: score,
      scoreBreakdown: breakdownList,
      essay: document.getElementById("q7_literacy_essay").value.trim(),
      detailData: JSON.parse(localStorage.getItem(STORAGE_KEY_INDIV) || "{}"),
      timestamp: new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
    };
    sendToGAS(payload, score, stepResults);
  };

  // 4. 彈出【身分再次核對】防呆確認 Modal（不洩漏分數）
  const idModal = document.getElementById("identityConfirmModal");
  if (idModal) {
    document.getElementById("confirmClassDisplay").textContent = `${cls} 班`;
    document.getElementById("confirmSeatDisplay").textContent = seat;
    document.getElementById("confirmNameDisplay").textContent = name;
    idModal.style.display = "flex";

    document.getElementById("btnConfirmModify").onclick = () => {
      idModal.style.display = "none";
      document.getElementById("identityCard").scrollIntoView({ behavior: "smooth" });
    };
    document.getElementById("btnConfirmSubmit").onclick = () => {
      idModal.style.display = "none";
      doFinalSubmit();
    };
    return;
  }

  if (!confirm(`📋【學習單送出身分核對】\n\n班級：${cls} 班\n座號：${seat} 號\n姓名：${name}\n\n⚠️ 首次正式交卷成績將永久鎖定（後續訂正將另列紀錄）。確定送出嗎？`)) {
    return;
  }
  doFinalSubmit();
}

/** 小組模式提交與防呆驗證 */
function handleSubmitGroup() {
  const cls = document.getElementById("groupClass").value;
  const groupNum = document.getElementById("groupNum").value;
  const members = getSelectedGroupMembers();

  if (!cls || !groupNum) {
    alert("⚠️ 請先選擇【班級與組別】！");
    document.getElementById("identityCard").scrollIntoView({ behavior: "smooth" });
    return;
  }

  if (members.length < 3) {
    alert("⚠️ 請至少設定 3 位出席組員的座號！");
    return;
  }

  // 關鍵防呆：驗證每位到齊組員皆至少認領並作答了 1 題
  const claimedAssignees = [];
  ["A", "B", "C", "D", "E", "F"].forEach(g => {
    const el = document.getElementById(`assignee${g}`);
    if (el && el.value && !claimedAssignees.includes(el.value)) claimedAssignees.push(el.value);
  });
  ["assigneeEnzymeCompare", "assigneeCompare", "assigneeMovie1", "assigneeMovie2", "assigneeMovie3", "assigneeMovie4", "assigneeMovie5", "assigneeMovie6"].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.value && !claimedAssignees.includes(el.value)) claimedAssignees.push(el.value);
  });

  const missingMembers = members.filter(m => !claimedAssignees.includes(m));
  // 支援多台平板分工填寫後自動合併：不再於前端硬擋未認領組員或重複彈確認！

  // 小組客觀題計分（任務一 30分 + 任務二 30分 + 任務三 40分 = 100分滿分）
  let score = 0;
  const breakdownList = [];

  // 【任務一：腺體座標地圖 (共 30 分，6 題各 5 分)】
  if (document.getElementById("glandNameA").value === "腦垂腺" && document.getElementById("hormoneA").value === "生長激素") {
    score += 5; breakdownList.push("腺體A腦垂腺正確 (+5)");
  }
  if (document.getElementById("glandNameB").value === "甲狀腺" && document.getElementById("hormoneB").value === "甲狀腺素") {
    score += 5; breakdownList.push("腺體B甲狀腺正確 (+5)");
  }
  if (document.getElementById("glandNameC").value === "副甲狀腺" && document.getElementById("hormoneC").value === "副甲狀腺素") {
    score += 5; breakdownList.push("腺體C副甲狀腺正確 (+5)");
  }
  if (document.getElementById("glandNameD").value === "腎上腺" && document.getElementById("hormoneD").value === "腎上腺素") {
    score += 5; breakdownList.push("腺體D腎上腺正確 (+5)");
  }
  if (document.getElementById("glandNameE").value === "胰島" && document.getElementById("hormoneE").value === "胰島素與升糖素") {
    score += 5; breakdownList.push("腺體E胰島正確 (+5)");
  }
  if (document.getElementById("glandNameF").value === "性腺" && document.getElementById("hormoneF").value === "雄性/雌性激素") {
    score += 5; breakdownList.push("腺體F性腺正確 (+5)");
  }

  // 【任務二：雙重生理機制比較模型 (共 30 分)】
  // 1. 酵素 vs 激素 (15分)
  if (document.getElementById("comp_enz_same") && document.getElementById("comp_enz_same").value === "生物體製造") score += 3;
  if (document.getElementById("comp_enz_duct") && document.getElementById("comp_enz_duct").value === "有導管" && document.getElementById("comp_hor_duct").value === "無導管") score += 4;
  if (document.getElementById("comp_enz_transport") && document.getElementById("comp_enz_transport").value === "導管排至體腔或體外" && document.getElementById("comp_hor_transport").value === "血液循環") score += 4;
  if (document.getElementById("comp_enz_func") && document.getElementById("comp_enz_func").value === "生物催化劑" && document.getElementById("comp_hor_func").value === "化學調節") score += 4;
  breakdownList.push("任務二酵素激素比較模型完成");

  // 2. 內分泌 vs 神經系統 (15分)
  if (document.getElementById("comp_trans_endo").value === "血液" && document.getElementById("comp_trans_nerv").value === "神經元") score += 4;
  if (document.getElementById("comp_speed_endo").value === "較慢" && document.getElementById("comp_speed_nerv").value === "迅速") score += 4;
  if (document.getElementById("comp_scope_endo").value === "廣泛" && document.getElementById("comp_scope_nerv").value === "局部") score += 4;
  if (document.getElementById("comp_time_endo").value === "持久" && document.getElementById("comp_time_nerv").value === "短暫") score += 3;
  breakdownList.push("任務二神經內分泌比較模型完成");

  // 【任務三：電影深度實測與社會同理素養 (共 40 分)】
  // M1: 侏儒症與生長激素不足 (5分)
  if (document.getElementById("m1_disease") && document.getElementById("m1_disease").value === "侏儒症" && document.getElementById("m1_cause").value === "腦垂腺生長激素不足") {
    score += 5; breakdownList.push("M1侏儒症辨析正確 (+5)");
  }
  // M1 依據簡答評分
  const m1Reason = document.getElementById("m1_reason") ? document.getElementById("m1_reason").value.trim() : "";
  if (m1Reason.includes("智力") || m1Reason.includes("心智") || m1Reason.includes("腦") || m1Reason.includes("聰明") || m1Reason.includes("正常")) {
    score += 3; breakdownList.push("M1侏儒呆小依據精準 (+3)");
  }

  // M2: 甲狀腺低下與亢進區分 (5分)
  const m2Syms = Array.from(document.querySelectorAll('input[name="m2_sym"]:checked')).map(cb => cb.value);
  const m2Traps = ["眼球凸出吃不胖", "血鈣過低抽搐"];
  const hasM2Traps = m2Syms.some(s => m2Traps.includes(s));
  if (m2Syms.includes("嗜睡疲倦") && m2Syms.includes("體重難下降") && !hasM2Traps) {
    score += 3;
  }
  if (document.getElementById("m2_diff") && document.getElementById("m2_diff").value === "亢進消瘦低下肥胖") {
    score += 2; breakdownList.push("M2甲狀腺低下亢進區分正確 (+5)");
  }

  // M3: 誤割副甲狀腺與血鈣平衡 (5分)
  if (document.getElementById("m3_symptom") && document.getElementById("m3_symptom").value === "血鈣過低抽搐痙攣") score += 2;
  const m3Reason = document.getElementById("m3_calcium_reason") ? document.getElementById("m3_calcium_reason").value.trim() : "";
  if (m3Reason.includes("鈣") || m3Reason.includes("抽搐") || m3Reason.includes("平衡") || m3Reason.includes("副甲狀腺") || m3Reason.includes("補充")) {
    score += 3; breakdownList.push("M3血鈣失衡與補鈣依據精準 (+5)");
  }

  // M4: 腎上腺應急 (5分)
  if (document.getElementById("m4_hormone") && document.getElementById("m4_hormone").value === "腎上腺素" && document.getElementById("m4_location").value === "腎臟上方") {
    score += 3;
  }
  const m4Resps = Array.from(document.querySelectorAll('input[name="m4_resp"]:checked')).map(cb => cb.value);
  if (m4Resps.includes("心搏加快呼吸急促") && m4Resps.includes("腸胃蠕動減慢") && !m4Resps.includes("胃液大量分泌幫助消化")) {
    score += 2; breakdownList.push("M4腎上腺緊急反應全對 (+5)");
  }

  // M5: 循利寧與糖尿病末梢循環 (5分)
  if (document.getElementById("m5_disease") && document.getElementById("m5_disease").value === "糖尿病") score += 2;
  const m5Reason = document.getElementById("m5_reason") ? document.getElementById("m5_reason").value.trim() : "";
  if (m5Reason.includes("感覺") || m5Reason.includes("麻") || m5Reason.includes("燙") || m5Reason.includes("知覺") || m5Reason.includes("循環") || m5Reason.includes("神經")) {
    score += 3; breakdownList.push("M5糖尿病末梢病變判斷正確 (+5)");
  }

  // M6: 帶針筒上學與胰島素 (4分)
  if (document.getElementById("m6_reason_select") && document.getElementById("m6_reason_select").value === "第一型糖尿病需補充胰島素" && document.getElementById("m6_drug").value === "胰島素") {
    score += 4; breakdownList.push("M6胰島素治療正確 (+4)");
  }

  // M7: 情意素養宣言 (8分)
  const groupEmpathy = document.getElementById("group_empathy_essay") ? document.getElementById("group_empathy_essay").value.trim() : "";
  const empathyWords = ["陪伴", "尊重", "包容", "勇敢", "支持", "幫助", "同理", "不要嘲笑", "不排斥", "愛心", "關懷"];
  const hasGroupEmpathy = empathyWords.some(w => groupEmpathy.includes(w));
  if (groupEmpathy.length >= 20 && hasGroupEmpathy) {
    score += 8; breakdownList.push("M7小組情意素養宣言深刻真誠 (+8)");
  } else if (groupEmpathy.length >= 8) {
    score += 5; breakdownList.push("M7情意素養基本填寫 (+5)");
  }

  score = Math.min(100, score);

  // 🔍 檢查 4-2 小組 15 項任務缺漏清單（供送出前提醒與送出後畫面顯示）
  saveCurrentData();
  const groupDetailObj = JSON.parse(localStorage.getItem(STORAGE_KEY_GROUP) || "{}");
  const missingTasks42 = [];
  const glandsObj = groupDetailObj.glands || {};
  ["A", "B", "C", "D", "E", "F"].forEach(g => {
    const item = glandsObj[g] || {};
    const hasName = String(item.name || "").trim() !== "";
    const hasHormone = String(item.hormone || "").trim() !== "";
    if (!hasName && !hasHormone) missingTasks42.push(`任務一-腺體${g}(未填)`);
    else if (!hasName || !hasHormone) missingTasks42.push(`任務一-腺體${g}(有漏格)`);
    else if (!String(item.assignee || "").trim()) missingTasks42.push(`任務一-腺體${g}(未選認領組員)`);
  });
  const enzObj = groupDetailObj.compareEnzyme || {};
  const enzFields = ["same", "enz_duct", "hor_duct", "enz_transport", "hor_transport", "enz_func", "hor_func"];
  const enzFilled = enzFields.filter(f => String(enzObj[f] || "").trim() !== "").length;
  if (enzFilled === 0) missingTasks42.push("任務二-酵素vs激素表(未填)");
  else if (enzFilled < enzFields.length) missingTasks42.push("任務二-酵素vs激素表(有漏格)");
  else if (!String(enzObj.assignee || "").trim()) missingTasks42.push("任務二-酵素vs激素表(未選認領組員)");

  const cmpObj = groupDetailObj.compareNervous || groupDetailObj.compare || {};
  const cmpFields = ["trans_endo", "trans_nerv", "speed_endo", "speed_nerv", "scope_endo", "scope_nerv", "time_endo", "time_nerv"];
  const cmpFilled = cmpFields.filter(f => String(cmpObj[f] || "").trim() !== "").length;
  if (cmpFilled === 0) missingTasks42.push("任務二-內分泌vs神經表(未填)");
  else if (cmpFilled < cmpFields.length) missingTasks42.push("任務二-內分泌vs神經表(有漏格)");
  else if (!String(cmpObj.assignee || "").trim()) missingTasks42.push("任務二-內分泌vs神經表(未選認領組員)");

  const moviesObj = groupDetailObj.movies || {};
  [
    { label: "任務三-M1侏儒症", fields: ["m1_disease", "m1_cause", "m1_reason"], assignee: "m1_assignee" },
    { label: "任務三-M2甲狀腺", fields: ["m2_symptoms", "m2_diff"], assignee: "m2_assignee" },
    { label: "任務三-M3副甲狀腺", fields: ["m3_symptom", "m3_calcium_reason"], assignee: "m3_assignee" },
    { label: "任務三-M4腎上腺", fields: ["m4_hormone", "m4_location", "m4_responses"], assignee: "m4_assignee" },
    { label: "任務三-M5糖尿病", fields: ["m5_disease", "m5_reason"], assignee: "m5_assignee" },
    { label: "任務三-M6胰島素", fields: ["m6_reason_select", "m6_drug"], assignee: "m6_assignee" }
  ].forEach(m => {
    const filled = m.fields.filter(f => {
      const v = moviesObj[f];
      return Array.isArray(v) ? v.length > 0 : String(v || "").trim() !== "";
    }).length;
    if (filled === 0) missingTasks42.push(`${m.label}(未填)`);
    else if (filled < m.fields.length) missingTasks42.push(`${m.label}(有漏格)`);
    else if (!String(moviesObj[m.assignee] || "").trim()) missingTasks42.push(`${m.label}(未選認領組員)`);
  });
  if (!groupEmpathy) missingTasks42.push("任務三-M7小組宣言(未填)");

  // 檢查本台平板是否至少填寫了 1 項任務，且本台有作答的任務皆已選好認領組員（除 M7 宣言外）
  const localTaskChecks = [
    { label: "任務一-腺體A", filled: Boolean(glandsObj.A?.name || glandsObj.A?.hormone || glandsObj.A?.disease), assignee: glandsObj.A?.assignee },
    { label: "任務一-腺體B", filled: Boolean(glandsObj.B?.name || glandsObj.B?.hormone || glandsObj.B?.disease), assignee: glandsObj.B?.assignee },
    { label: "任務一-腺體C", filled: Boolean(glandsObj.C?.name || glandsObj.C?.hormone || glandsObj.C?.disease), assignee: glandsObj.C?.assignee },
    { label: "任務一-腺體D", filled: Boolean(glandsObj.D?.name || glandsObj.D?.hormone || glandsObj.D?.disease), assignee: glandsObj.D?.assignee },
    { label: "任務一-腺體E", filled: Boolean(glandsObj.E?.name || glandsObj.E?.hormone || glandsObj.E?.disease), assignee: glandsObj.E?.assignee },
    { label: "任務一-腺體F", filled: Boolean(glandsObj.F?.name || glandsObj.F?.hormone || glandsObj.F?.disease), assignee: glandsObj.F?.assignee },
    { label: "任務二-酵素vs激素表", filled: enzFilled > 0, assignee: enzObj.assignee },
    { label: "任務二-內分泌vs神經表", filled: cmpFilled > 0, assignee: cmpObj.assignee },
    { label: "任務三-M1侏儒症", filled: Boolean(moviesObj.m1_disease || moviesObj.m1_cause || moviesObj.m1_reason), assignee: moviesObj.m1_assignee },
    { label: "任務三-M2甲狀腺", filled: Boolean((moviesObj.m2_symptoms || []).length || moviesObj.m2_diff), assignee: moviesObj.m2_assignee },
    { label: "任務三-M3副甲狀腺", filled: Boolean(moviesObj.m3_symptom || moviesObj.m3_calcium_reason), assignee: moviesObj.m3_assignee },
    { label: "任務三-M4腎上腺", filled: Boolean(moviesObj.m4_hormone || moviesObj.m4_location || (moviesObj.m4_responses || []).length), assignee: moviesObj.m4_assignee },
    { label: "任務三-M5糖尿病", filled: Boolean(moviesObj.m5_disease || moviesObj.m5_reason), assignee: moviesObj.m5_assignee },
    { label: "任務三-M6胰島素", filled: Boolean(moviesObj.m6_reason_select || moviesObj.m6_drug), assignee: moviesObj.m6_assignee }
  ];
  const anyFilledCount = localTaskChecks.filter(t => t.filled).length + (groupEmpathy ? 1 : 0);
  if (anyFilledCount === 0) {
    alert("⚠️ 本台平板尚未填寫任何小組任務，請先完成至少一項再送出喔！");
    return;
  }
  const filledNoAssignee = localTaskChecks.filter(t => t.filled && !members.includes(t.assignee)).map(t => t.label);
  if (filledNoAssignee.length > 0) {
    alert(`⚠️ 本台已作答的以下任務尚未選擇「認領組員座號」：\n\n• ${filledNoAssignee.join("\n• ")}\n\n請先選好認領組員，系統才能合併計算各組員分工喔！`);
    return;
  }

  groupDetailObj.complete = missingTasks42.length === 0 && missingMembers.length === 0;
  groupDetailObj.missingTasks = missingTasks42;
  groupDetailObj.unclaimedMembers = missingMembers;

  const doFinalGroupSubmit42 = () => {
    const payload = {
      sheetId: "4-2",
      mode: "group",
      class: cls,
      studentClass: cls,
      seatOrGroup: groupNum,
      studentSeat: groupNum,
      nameOrMembers: members.join(", "),
      studentName: members.join("、"),
      score: score,
      scoreBreakdown: breakdownList,
      essay: groupEmpathy || "小組統整模型完成",
      detailData: groupDetailObj,
      timestamp: new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
    };
    sendToGAS(payload, score, null, { missingTasks: missingTasks42, unclaimedMembers: missingMembers, complete: groupDetailObj.complete });
  };

  openGroupIdentityConfirmModal42(cls, groupNum, members, missingTasks42, missingMembers, doFinalGroupSubmit42);
}

/** 🧩 4-2 高對比小組送出前確認視窗（確認班級、第幾組、組員與缺漏明細） */
function openGroupIdentityConfirmModal42(cls, groupNum, members, missingTasks, unclaimedMembers, onConfirmed) {
  const modal = document.getElementById("groupIdentityConfirmModal");
  const missingList = Array.isArray(missingTasks) ? missingTasks : [];
  const unclaimedList = Array.isArray(unclaimedMembers) ? unclaimedMembers : [];
  if (!modal) {
    if (confirm(`請確認：${cls} 班 第 ${groupNum} 組（組員：${members.join("、")}），確定送出嗎？`)) onConfirmed();
    return;
  }
  document.getElementById("confirmGroupClassDisplay").textContent = cls;
  document.getElementById("confirmGroupNumDisplay").textContent = groupNum;
  document.getElementById("confirmGroupMembersDisplay").textContent = members.join("、") + " 號";

  const box = document.getElementById("confirmGroupCheckBox");
  if (missingList.length === 0 && unclaimedList.length === 0) {
    box.innerHTML = `<div style="padding:10px 12px; background:#ecfdf5; border:1.5px solid #86efac; border-radius:10px; color:#065f46; font-weight:700;">🌟 本組全部 15 項任務皆已填寫完整且全員皆有認領！</div>`;
  } else {
    box.innerHTML = `
      <div style="padding:10px 12px; background:#fffbeb; border:1.5px solid #f59e0b; border-radius:10px; color:#92400e;">
        ${unclaimedList.length ? `<div style="font-weight:800; margin-bottom:4px; color:#b45309;">👤 尚未認領題目的組員：${unclaimedList.join("、")} 號</div>` : ""}
        ${missingList.length ? `<div style="font-weight:800; margin-bottom:4px;">⚠️ 目前尚有以下 ${missingList.length} 個部分未完成：</div><div>• ${missingList.join("<br>• ")}</div>` : ""}
        <div style="margin-top:6px; font-size:0.8rem; color:#78350f;">💡 支援多台平板分著寫再合併！若缺漏的題目是由同組其他平板負責填寫，可直接按右邊確認送出，系統會自動合併全組答案並重算總分！</div>
      </div>
    `;
  }

  const btnSubmit = document.getElementById("btnGroupConfirmSubmit");
  btnSubmit.textContent = `✅ 確認是第 ${groupNum} 組，正式送出`;
  modal.style.display = "flex";

  document.getElementById("btnGroupConfirmModify").onclick = () => {
    modal.style.display = "none";
    document.getElementById("identityCard")?.scrollIntoView({ behavior: "smooth" });
  };
  btnSubmit.onclick = () => {
    modal.style.display = "none";
    onConfirmed();
  };
}

// ==================== 6.5 🌐 跨平板即時雲端小組名單偵測（4-2 自動帶入組員＋偵測是否已在別組） ====================
let cloudRosterCache42 = { cls: "", fetchedAt: 0, groups: [] };

async function fetchCloudGroupRoster42(cls, forceRefresh = false) {
  if (!cls || !GAS_URL || GAS_URL === "YOUR_GAS_EXEC_URL") return [];
  const now = Date.now();
  if (!forceRefresh && cloudRosterCache42.cls === cls && now - cloudRosterCache42.fetchedAt < 6000) {
    return cloudRosterCache42.groups;
  }
  try {
    const res = await fetch(`${GAS_URL}?action=getGroupRoster&sheetId=4-2&studentClass=${encodeURIComponent(cls)}`);
    const data = await res.json();
    if (data && data.status === "success" && Array.isArray(data.groups)) {
      cloudRosterCache42 = { cls, fetchedAt: Date.now(), groups: data.groups };
      return data.groups;
    }
  } catch (e) {}
  return cloudRosterCache42.cls === cls ? cloudRosterCache42.groups : [];
}

function applyCloudGroupToForm42(targetGroupNum, membersList) {
  const gNumEl = document.getElementById("groupNum");
  const gSizeEl = document.getElementById("groupSize");
  if (gNumEl && targetGroupNum) gNumEl.value = String(targetGroupNum);
  const validCount = Math.min(6, Math.max(3, membersList.length));
  const curSelects = document.querySelectorAll(".member-seat-select");
  if (gSizeEl) gSizeEl.value = String(validCount);
  // 若格子數量相同，直接就地更新 .value，絕不銷毀重建下拉選單干擾學生點選
  if (curSelects.length !== validCount) {
    renderGroupMemberSlots(validCount);
  }
  const selects = document.querySelectorAll(".member-seat-select");
  membersList.forEach((m, idx) => {
    if (selects[idx]) selects[idx].value = m;
  });
  syncAssigneeDropdowns();
  triggerAutoSave();
  showToast(`✅ 已切換至第 ${targetGroupNum} 組並自動帶入全組座號！`);
  checkCloudGroupRosterAndWarn(false);
}

async function checkCloudGroupRosterAndWarn(forceRefresh = false) {
  const banner = document.getElementById("groupCloudRosterBanner");
  if (!banner || currentMode !== "group") return;
  const cls = document.getElementById("groupClass")?.value || "";
  const selectedGroup = document.getElementById("groupNum")?.value || "";
  const selectedMembers = getSelectedGroupMembers();

  if (!cls) {
    banner.classList.add("hidden");
    return;
  }

  const groups = await fetchCloudGroupRoster42(cls, forceRefresh);
  if (!groups || groups.length === 0) {
    banner.classList.add("hidden");
    return;
  }

  if (selectedMembers.length > 0) {
    for (const g of groups) {
      if (selectedGroup && String(g.groupNum) === String(selectedGroup)) continue;
      const overlap = selectedMembers.filter(m => (g.members || []).includes(m));
      if (overlap.length > 0) {
        banner.classList.remove("hidden");
        banner.style.background = "#fffbeb";
        banner.style.border = "2px solid #f59e0b";
        banner.style.color = "#92400e";
        const memJson = JSON.stringify(g.members || []).replace(/"/g, "&quot;");
        banner.innerHTML = `
          <div style="font-weight:900; margin-bottom:4px;">⚠️ 雲端提醒：座號【${overlap.join("、")} 號】目前已經登記在【${cls} 班 第 ${g.groupNum} 組】！</div>
          <div>該組已登記組員：<b>${(g.members || []).join("、")} 號</b>（已完成 ${g.completedTasks ?? 0}/${g.totalTasks ?? 15} 項）</div>
          <div style="margin-top:8px; display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <button type="button" onclick="applyCloudGroupToForm42('${g.groupNum}', ${memJson})" style="padding:6px 12px; border:none; border-radius:8px; background:#d97706; color:#fff; font-weight:800; cursor:pointer;">
              🔄 我就是第 ${g.groupNum} 組（一鍵切換並帶入全組座號）
            </button>
            <span style="font-size:0.82rem;">若先前選錯成第 ${g.groupNum} 組，請通知老師從儀表板一鍵搬移或刪除！</span>
          </div>
        `;
        return;
      }
    }
  }

  if (selectedGroup) {
    const existing = groups.find(g => String(g.groupNum) === String(selectedGroup));
    if (existing) {
      const existingMems = Array.isArray(existing.members) ? existing.members.filter(Boolean) : [];
      if (existingMems.length < 3) {
        banner.classList.add("hidden");
        return;
      }
      if (selectedMembers.length === 0) {
        applyCloudGroupToForm42(existing.groupNum, existingMems);
        return;
      }
      const sameSorted = JSON.stringify([...selectedMembers].sort()) === JSON.stringify([...existingMems].sort());
      if (sameSorted) {
        banner.classList.remove("hidden");
        banner.style.background = existing.complete ? "#ecfdf5" : "#eff6ff";
        banner.style.border = existing.complete ? "1.5px solid #4ade80" : "1.5px solid #93c5fd";
        banner.style.color = existing.complete ? "#065f46" : "#1e40af";
        banner.innerHTML = existing.complete
          ? `✅ <strong>已同步雲端【${cls} 班 第 ${existing.groupNum} 組】</strong>（組員：${existingMems.join("、")} 號）：全部 15 項任務已全數完成（得分 ${existing.score ?? 0} 分）！`
          : `✅ <strong>已同步雲端【${cls} 班 第 ${existing.groupNum} 組】</strong>（組員：${existingMems.join("、")} 號｜已完成 ${existing.completedTasks ?? 0}/15 項）：<br>
             ${(existing.missingTasks || []).length ? `📌 <strong>目前尚缺：</strong>${existing.missingTasks.slice(0, 5).join("、")}` : ""}`;
        return;
      }
      // 友善子集辨識：學生正在選同組名單選到一半（已選座號都在該組名單內），提供一鍵補齊而不是亮紅燈！
      const isSubset = selectedMembers.every(m => existingMems.includes(m));
      if (isSubset && selectedMembers.length < existingMems.length) {
        banner.classList.remove("hidden");
        banner.style.background = "#eff6ff";
        banner.style.border = "1.5px solid #60a5fa";
        banner.style.color = "#1e40af";
        const memJsonSub = JSON.stringify(existingMems).replace(/"/g, "&quot;");
        banner.innerHTML = `
          <div style="font-weight:800;">💡 已辨識您是【${cls} 班 第 ${selectedGroup} 組】組員！可一鍵補齊全組座號：</div>
          <div style="margin-top:6px;">
            <button type="button" onclick="applyCloudGroupToForm42('${selectedGroup}', ${memJsonSub})" style="padding:6px 12px; border:none; border-radius:8px; background:#2563eb; color:#fff; font-weight:800; cursor:pointer;">
              📥 一鍵補齊全組座號（${existingMems.join("、")} 號）
            </button>
          </div>
        `;
        return;
      }
      banner.classList.remove("hidden");
      banner.style.background = "#fef2f2";
      banner.style.border = "2px solid #ef4444";
      banner.style.color = "#991b1b";
      const memJson2 = JSON.stringify(existingMems).replace(/"/g, "&quot;");
      banner.innerHTML = `
        <div style="font-weight:900; margin-bottom:4px;">🚫 衝突警示：${cls} 班 第 ${selectedGroup} 組目前已由【${existingMems.join("、")} 號】登記！</div>
        <div>• 如果您就是這組成員，請點下方按鈕自動對齊名單；<br>• 如果那是<strong>別組誤選了您們的組號</strong>，請立刻通知老師從儀表板點開「第 ${selectedGroup} 組」一鍵搬移或刪除！</div>
        <div style="margin-top:8px;">
          <button type="button" onclick="applyCloudGroupToForm42('${selectedGroup}', ${memJson2})" style="padding:6px 12px; border:none; border-radius:8px; background:#dc2626; color:#fff; font-weight:800; cursor:pointer;">
            📥 我是同組成員，自動套用雲端名單（${existingMems.join("、")} 號）
          </button>
        </div>
      `;
      return;
    }
  }

  banner.classList.add("hidden");
}

// ==================== 7. 後端 GAS 傳送 ＋ 8 秒降級 ＋ 雙軌防洗分與不露正解診斷 ====================
function sendToGAS(payload, score, stepResults, groupCheck) {
  const modal = document.getElementById("resultModal");
  const scoreVal = document.getElementById("scoreVal");
  const scoreStatus = document.getElementById("scoreStatus");
  const detailsBox = document.getElementById("resultDetailsBox");

  scoreVal.textContent = score;
  modal.classList.remove("hidden");
  const inlineShortcut = document.getElementById(payload.mode === "individual" ? "btnNextStudentInline" : "btnNextGroupInline");
  if (inlineShortcut) inlineShortcut.classList.remove("hidden");

  // 🙈 防抄襲診斷：只提示哪幾關有錯、絕不印出標準答案文字；小組模式額外顯示缺漏項目
  let diagHtml = "";
  if (payload.mode === "group" && groupCheck) {
    const missTasksRes = Array.isArray(groupCheck.missingTasks) ? groupCheck.missingTasks : [];
    const unclaimedRes = Array.isArray(groupCheck.unclaimedMembers) ? groupCheck.unclaimedMembers : [];
    if (groupCheck.complete) {
      diagHtml = `<div style="margin-top:8px; padding:8px 10px; background:#ecfdf5; border:1px solid #a7f3d0; border-radius:8px; color:#065f46; font-weight:700;">🌟 太棒了！小組全部 15 項任務皆已填寫完整且全員皆已認領！</div>`;
    } else if (missTasksRes.length > 0 || unclaimedRes.length > 0) {
      diagHtml = `
        <div style="margin-top:8px; padding:10px 12px; background:#fffbeb; border:1.5px solid #f59e0b; border-radius:8px; color:#92400e; font-size:0.88rem; line-height:1.55;">
          ${unclaimedRes.length ? `<strong>👤 尚未認領題目的組員：</strong>${unclaimedRes.join("、")} 號<br>` : ""}
          ${missTasksRes.length ? `<strong>⚠️ 本組目前尚缺以下 ${missTasksRes.length} 項（補齊後可再次送出更新）：</strong><br>${missTasksRes.map(t => `• ${t}`).join("<br>")}` : ""}
        </div>
      `;
    }
  } else if (Array.isArray(stepResults) && stepResults.length > 0) {
    const wrongSteps = stepResults.filter(r => !r.ok);
    if (wrongSteps.length === 0) {
      diagHtml = `<div style="margin-top:8px; padding:8px 10px; background:#ecfdf5; border:1px solid #a7f3d0; border-radius:8px; color:#065f46; font-weight:700;">🌟 太棒了！全部 7 個影片關卡皆已達標！</div>`;
    } else {
      diagHtml = `
        <div style="margin-top:8px; padding:8px 10px; background:#fffbeb; border:1px solid #fde68a; border-radius:8px; color:#92400e; font-size:0.88rem; line-height:1.55;">
          <strong>🔎 自主訂正方向提示（不直接顯示答案，請回頭看影片思考）：</strong><br>
          ${wrongSteps.map(w => `• ${w.label} 尚有錯誤或漏勾`).join("<br>")}
        </div>
      `;
    }
  }

  scoreStatus.textContent = "📡 正在向課堂伺服器同步成績，請稍候...";
  detailsBox.innerHTML = `
    <div><strong>作答模式：</strong>${payload.mode === "individual" ? "個人學習單" : "小組學習單"}</div>
    <div><strong>身分：</strong>${payload.class} 班 ${payload.seatOrGroup} ｜ ${payload.nameOrMembers}</div>
    ${diagHtml}
    <div id="gasReceiptLine" style="margin-top:8px; color:#7c3aed;">正在建立加密通道送出作答數據...</div>
  `;

  let isHandled = false;
  const timeoutId = setTimeout(() => {
    if (!isHandled) {
      scoreStatus.textContent = "⏳ 網路較慢，仍在背景為您同步成績（請勿關閉視窗）...";
      const line = document.getElementById("gasReceiptLine");
      if (line) {
        line.innerHTML = `
          <div style="padding:8px; background:#fef3c7; border-radius:6px; color:#92400e;">
            <strong>網路較慢提醒：</strong>系統仍在背景上傳成績 (${score}分)，請稍候幾秒鐘；若畫面一直未更新，可向老師出示本畫面核對！
          </div>
        `;
      }
    }
  }, 15000);

  if (!GAS_URL || GAS_URL === "YOUR_GAS_EXEC_URL") {
    setTimeout(() => {
      clearTimeout(timeoutId);
      isHandled = true;
      scoreStatus.textContent = "✅ 本地批改完成（尚未配置 GAS_URL）";
    }, 800);
    return;
  }

  fetch(GAS_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload)
  })
    .then(res => res.json())
    .then(data => {
      clearTimeout(timeoutId);
      isHandled = true;
      const line = document.getElementById("gasReceiptLine");

      // 🔄 同組多平板寫到同一題且內容不同 → 衝突確認是否更新該題
      if (data && data.status === "conflict") {
        const okOverwrite = confirm("本組在雲端已提交【" + (data.tasks || []).join("、") + "】。\n\n確定要用本台平板的內容更新這些任務嗎？（其他題目會完整保留不會被蓋掉）");
        if (!okOverwrite) {
          scoreStatus.textContent = "已取消更新，這次答案仍留在本機暫存。";
          if (line) line.innerHTML = `<div style="padding:8px 10px; background:#fef3c7; border-radius:8px; color:#92400e; font-weight:700;">已取消覆蓋雲端既有任務，其他內容不受影響。</div>`;
          return;
        }
        payload.confirmedRevision = data.revision;
        sendToGAS(payload, score, stepResults, groupCheck);
        return;
      }

      // 🚫 組別衝突、組員已在其他組別或回讀驗證失敗（未覆蓋、未計入）
      if (data && (data.status === "error" || data.verifiedInSheet === false)) {
        scoreVal.textContent = "❌";
        scoreStatus.textContent = "⚠️ 雲端回讀驗證失敗！尚未入帳，請立刻再按一次送出！";
        if (line) {
          line.innerHTML = `<div style="padding:10px 12px; background:#fef2f2; border:2px solid #ef4444; border-radius:8px; color:#991b1b; font-weight:800; white-space:pre-line; line-height:1.6;">${data.message || "雲端試算表未能確認寫入成功，請重新送出或截圖通知老師手動補登！"}</div>`;
        }
        return;
      }

      if (data && (data.status === "member_in_other_group" || data.status === "warning")) {
        scoreVal.textContent = "⚠️";
        scoreStatus.textContent = "⚠️ 偵測到組別衝突，本次尚未送出！";
        if (line) {
          line.innerHTML = `<div style="padding:10px 12px; background:#fef2f2; border:1.5px solid #ef4444; border-radius:8px; color:#991b1b; font-weight:700; white-space:pre-line; line-height:1.6;">${data.message || "請確認組別與組員後再試。"}</div>`;
        }
        checkCloudGroupRosterAndWarn(true);
        return;
      }

      // 🔒 老師已鎖定收卷（下課防偷抄）
      if (data && data.status === "locked") {
        isCurrentClassLocked = true;
        updateClassLockBanner(payload.class);
        scoreVal.textContent = "🔒";
        scoreStatus.textContent = "🔒 目前非開放交卷時段，未計入送出！";
        if (line) {
          line.innerHTML = `<div style="padding:8px; background:#fef2f2; border:1px solid #fca5a5; border-radius:8px; color:#991b1b; font-weight:800;">${data.message || "老師目前已暫停收卷，請待上課開放後再送出！"}</div>`;
        }
        return;
      }

      // 紀錄本機送出快照（保留首交鎖定分數或全組合併總分）
      const finalScoreShown = (data && typeof data.recordedScore === "number") ? data.recordedScore : score;
      const latestMergedScore = (data && typeof data.latestScore === "number") ? data.latestScore : finalScoreShown;
      const lockedFirst = (data && typeof data.firstScore === "number") ? data.firstScore : finalScoreShown;
      if (payload.mode === "individual") {
        scoreVal.textContent = latestMergedScore;
        if (data && data.mergedFromCloud && data.mergedAnswers) {
          try {
            const curLocal = JSON.parse(localStorage.getItem(STORAGE_KEY_INDIV) || "{}");
            const mergedRes = mergeIndividualDraftObjects(data.mergedAnswers, curLocal);
            mergedRes.merged.class = payload.class;
            mergedRes.merged.seat = payload.seatOrGroup;
            mergedRes.merged.name = payload.nameOrMembers;
            localStorage.setItem(STORAGE_KEY_INDIV, JSON.stringify(mergedRes.merged));
            loadSavedData();
            applyLockedClassFromUrl();
            updateStepperCheckmarks();
          } catch (e) {}
        }
      }
      const mergeBadgeHtml = (payload.mode === "individual" && data && data.mergedFromCloud)
        ? `<div style="margin-bottom:6px; padding:7px 10px; background:#ecfdf5; border:1px solid #6ee7b7; border-radius:8px; color:#065f46; font-weight:700; font-size:0.86rem;">☁️ 系統已自動合併您先前寫過的關卡（補回 ${data.preservedCount || 0} 個欄位），已依完整作答重新計分！</div>`
        : "";
      try {
        const key = payload.mode === "individual" ? STORAGE_KEY_SUBMIT_INDIV : STORAGE_KEY_SUBMIT_GROUP;
        localStorage.setItem(key, JSON.stringify({
          timestamp: payload.timestamp,
          score: latestMergedScore,
          firstScore: lockedFirst,
          submitCount: (data && data.submitCount) || 1,
          target: `${payload.class}班 ${payload.seatOrGroup}`
        }));
        if (payload.mode === "individual") updateReadyToSubmitBanner(false);
      } catch (e) {}

      if (payload.mode === "group") {
        scoreVal.textContent = finalScoreShown;
        checkCloudGroupRosterAndWarn(true);
        const verifiedBadgeHtml = (data && data.verifiedInSheet === true)
          ? `<div style="margin-bottom:6px; padding:6px 10px; background:#dcfce7; border:1px solid #4ade80; border-radius:8px; color:#166534; font-weight:800; font-size:0.84rem;">☁️ 雲端試算表回讀驗證已入帳｜回執：${data.receiptId || "OK"}｜已存 ${data.verifiedTaskCount ?? "?"}/${data.totalTaskCount ?? 15} 項</div>`
          : "";
        if (data && data.complete) {
          scoreStatus.textContent = `🎉 全組 15 項任務已合併全齊！目前得分 ${finalScoreShown} 分`;
          if (line) {
            line.innerHTML = `${verifiedBadgeHtml}<div style="padding:10px 12px; background:#ecfdf5; border:1.5px solid #86efac; border-radius:8px; color:#065f46; font-weight:700; line-height:1.55;">✅ 本組已全員認領並完成全部 15 項任務！${Array.isArray(data.breakdown) && data.breakdown.length ? '<br>' + data.breakdown.join('、') : ''}</div>`;
          }
        } else {
          const mTasks = Array.isArray(data && data.missingTasks) ? data.missingTasks : [];
          const mUnclaimed = Array.isArray(data && data.unclaimedMembers) ? data.unclaimedMembers : [];
          scoreStatus.textContent = `✅ 已自動合併全組答案（目前實得 ${finalScoreShown} 分），尚有缺漏待補齊`;
          if (line) {
            line.innerHTML = `${verifiedBadgeHtml}
              <div style="padding:10px 12px; background:#fffbeb; border:1.5px solid #f59e0b; border-radius:8px; color:#92400e; font-weight:700; line-height:1.6;">
                ${mUnclaimed.length ? `• <strong>全組尚未認領任何題目的組員：</strong>${mUnclaimed.join("、")} 號<br>` : ""}
                ${mTasks.length ? `• <strong>全組目前尚缺（共 ${mTasks.length} 項）：</strong>${mTasks.join("、")}<br>` : ""}
                💡 同組他台平板補完後直接按送出即可自動合併更新分數！
              </div>
            `;
          }
        }
        return;
      }

      if (data && data.isRevision) {
        scoreStatus.textContent = `📝 訂正已登錄！（首次成績鎖定 ${data.firstScore} 分）`;
        if (line) {
          line.innerHTML = `${mergeBadgeHtml}
            <div style="padding:8px 10px; background:#eff6ff; border:1px solid #bfdbfe; border-radius:8px; color:#1e40af; font-weight:700; line-height:1.5;">
              🔒 <strong>首次正式成績（已鎖定不覆蓋）：</strong>${data.firstScore} 分<br>
              ✏️ <strong>本次訂正成績（第 ${data.submitCount} 次）：</strong>${data.latestScore} 分（已同步給老師檢視）
            </div>
          `;
        }
      } else {
        scoreStatus.textContent = "🎉 首次正式交卷成功！成績已登錄鎖定";
        if (line) {
          line.innerHTML = `${mergeBadgeHtml}<div style="color:#059669; font-weight:700;"><strong>雲端回執：</strong>${(data && data.message) || "成績上傳成功"} (${new Date().toLocaleTimeString()})</div>`;
        }
      }
    })
    .catch(err => {
      clearTimeout(timeoutId);
      if (isHandled) return;
      isHandled = true;
      console.warn("GAS 送出略過或離線", err);
      scoreStatus.textContent = "⚠️ 網路不穩，已為您保留本機紀錄";
    });
}

/** 提示小泡泡 */
function showToast(msg) {
  const toast = document.getElementById("cyberToast");
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add("show");
  setTimeout(() => {
    toast.classList.remove("show");
  }, 2200);
}

// ==================== 8. 跑班推車防呆核心函式 (超時/門禁/換人清空) ====================
function checkBioSessionTimeout() {
  const lastTimeRaw = localStorage.getItem('BIO_4_2_LAST_TIMESTAMP');
  if (!lastTimeRaw) return;
  const lastTime = parseInt(lastTimeRaw, 10);
  const diffMinutes = (Date.now() - lastTime) / (1000 * 60);
  if (diffMinutes > 40) {
    console.log('[Bio Session Guard] 距離上次填寫超過 40 分鐘，自動清空上一班暫存');
    localStorage.removeItem(STORAGE_KEY_INDIV);
    localStorage.removeItem(STORAGE_KEY_GROUP);
    localStorage.removeItem(STORAGE_KEY_SUBMIT_INDIV);
    localStorage.removeItem(STORAGE_KEY_SUBMIT_GROUP);
    localStorage.removeItem('BIO_4_2_LAST_TIMESTAMP');
  }
}

function checkBioStudentIdentityAndStatus() {
  const indivRaw = localStorage.getItem(STORAGE_KEY_INDIV);
  const submittedRaw = localStorage.getItem(STORAGE_KEY_SUBMIT_INDIV);
  const groupRaw = localStorage.getItem(STORAGE_KEY_GROUP);
  const groupSubRaw = localStorage.getItem(STORAGE_KEY_SUBMIT_GROUP);

  if (submittedRaw) {
    try {
      const sub = JSON.parse(submittedRaw);
      showBioIdentityModal(sub.target || '先前同學', true, false);
      return;
    } catch(e) {}
  }

  if (indivRaw) {
    try {
      const d = JSON.parse(indivRaw);
      if (d.class && d.seat && d.name) {
        showBioIdentityModal(d.class + ' 班 ' + d.seat + ' 號 ' + d.name, false, false);
        return;
      }
    } catch(e) {}
  }

  // 🧩 同步偵測小組模式殘留舊資料，避免上一班／上一組答案干擾
  if (groupSubRaw) {
    try {
      const sub = JSON.parse(groupSubRaw);
      showBioIdentityModal(`【小組】${sub.target || '先前小組'}`, true, true);
      return;
    } catch(e) {}
  }

  if (groupRaw) {
    try {
      const gd = JSON.parse(groupRaw);
      if (gd.class && gd.groupNum) {
        const mStr = Array.isArray(gd.members) && gd.members.length ? `（組員：${gd.members.join('、')}）` : '';
        showBioIdentityModal(`【小組】${gd.class} 班 第 ${gd.groupNum} 組 ${mStr}`.trim(), false, true);
      }
    } catch(e) {}
  }
}

function showBioIdentityModal(studentDesc, isSubmitted, isGroup = false) {
  let modal = document.getElementById('bioIdentityModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'bioIdentityModal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,0.85);backdrop-filter:blur(6px);z-index:9999;display:flex;align-items:center;justify-content:center;padding:1.2rem;';
    document.body.appendChild(modal);
  }

  modal.innerHTML = `
    <div style="background:#fff;border-radius:24px;max-width:500px;width:100%;padding:2rem;text-align:center;box-shadow:0 25px 50px -12px rgba(0,0,0,0.3);border-top:6px solid #0284c7;">
      <div style="font-size:3rem;margin-bottom:0.4rem;">👋</div>
      <h2 style="font-size:1.4rem;font-weight:900;color:#0f172a;margin-bottom:0.3rem;">請確認作答身分</h2>
      <p style="color:#64748b;font-size:0.95rem;margin-bottom:1.2rem;">${isGroup ? '本平板留存上一組的小組作答紀錄：' : '本平板留存上一位同學的作答紀錄：'}</p>
      
      <div style="background:#f0f9ff;border:2px dashed #38bdf8;border-radius:14px;padding:1.1rem;margin-bottom:1.5rem;">
        <span style="font-size:1.25rem;font-weight:900;color:#0369a1;">${studentDesc}</span>
        <div style="font-size:0.85rem;color:#0284c7;margin-top:0.3rem;">
          ${isSubmitted ? (isGroup ? '✅ 該組已成功完成交卷' : '✅ 該生已成功完成交卷') : (isGroup ? '📝 該組尚有填寫中之草稿' : '📝 該生尚有填寫中之草稿')}
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:0.75rem;">
        <button type="button" onclick="document.getElementById('bioIdentityModal').remove()" style="padding:0.85rem;background:#0284c7;color:#fff;font-weight:800;border:none;border-radius:12px;font-size:1rem;cursor:pointer;">
          ${isGroup ? '🙋‍♂️ 我們就是這一組（繼續作答/檢視）' : '🙋‍♂️ 我就是該位同學（繼續作答/檢視）'}
        </button>
        <button type="button" onclick="startFreshBioQuiz(true)" style="padding:0.85rem;background:#fee2e2;color:#dc2626;font-weight:800;border:1.5px solid #fca5a5;border-radius:12px;font-size:0.95rem;cursor:pointer;">
          ${isGroup ? '🔄 不是本組（一鍵清空上一組，開始全新作答）' : '🔄 不是我，我是新同學（清空上一位，開始全新作答）'}
        </button>
      </div>
    </div>
  `;
}

function startFreshBioQuiz(skipConfirm) {
  if (skipConfirm || confirm("確定要開始全新作答嗎？\n\n（這將清空此平板畫面上留存的上一位座號與答案，前一位同學已送出的成績不受影響）")) {
    localStorage.removeItem(STORAGE_KEY_INDIV);
    localStorage.removeItem(STORAGE_KEY_GROUP);
    localStorage.removeItem(STORAGE_KEY_SUBMIT_INDIV);
    localStorage.removeItem(STORAGE_KEY_SUBMIT_GROUP);
    localStorage.removeItem('BIO_4_2_LAST_TIMESTAMP');
    if (lockedClassFromUrl) {
      window.location.href = `${window.location.pathname}?class=${encodeURIComponent(lockedClassFromUrl)}`;
    } else {
      location.reload();
    }
  }
}

// ==================== 9. 派卷鎖班、選項隨機洗牌、跨節雲端暫存/載入、下課鎖定檢查 ====================

/** 🔒 若老師透過派卷 QR Code 鎖定班級 (?class=704)，自動選取並鎖定班級選單 */
function applyLockedClassFromUrl() {
  if (!lockedClassFromUrl) return;
  const targets = [document.getElementById("studentClass"), document.getElementById("groupClass")];
  targets.forEach(sel => {
    if (!sel) return;
    const hasOpt = Array.from(sel.options).some(o => o.value === lockedClassFromUrl);
    if (hasOpt) {
      sel.value = lockedClassFromUrl;
      sel.disabled = true;
      sel.style.background = "#f3e8ff";
      sel.style.color = "#5b21b6";
      sel.style.fontWeight = "800";
      sel.style.cursor = "not-allowed";
    }
  });
  const badge = document.getElementById("lockedClassBadge");
  if (badge) {
    badge.textContent = `🔒 本節鎖定 ${lockedClassFromUrl}`;
    badge.classList.remove("hidden");
  }
}

/** 🎲 選項隨機洗牌（防止偷瞄隔壁螢幕位置照抄，載入草稿前執行故不影響還原） */
function shuffleWorksheetOptions() {
  const shuffleChildren = (parent, filterFn) => {
    if (!parent) return;
    const items = Array.from(parent.children).filter(filterFn);
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    items.forEach(el => parent.appendChild(el));
  };

  // 洗牌多選題與單選題群組（個人學習單內）
  document.querySelectorAll("#individualModeContainer .checkbox-grid, #individualModeContainer .radio-group").forEach(group => {
    shuffleChildren(group, el => el.tagName === "LABEL");
  });

  // 洗牌個人學習單內的下拉題目選項（保留第 0 項 placeholder）
  const skipIds = new Set(["studentClass", "studentSeat", "groupClass", "groupNum", "groupSize"]);
  document.querySelectorAll("#individualModeContainer select").forEach(sel => {
    if (skipIds.has(sel.id)) return;
    const opts = Array.from(sel.options);
    if (opts.length <= 2) return;
    const first = opts[0];
    const rest = opts.slice(1);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    sel.innerHTML = "";
    sel.appendChild(first);
    rest.forEach(o => sel.appendChild(o));
  });
}

/** 🔒 查詢當前班級是否處於「下課暫停收卷」鎖定狀態（同時偵測新版 Code.gs 是否已部署） */
async function checkClassLockStatus(cls) {
  if (!cls || !GAS_URL || GAS_URL === "YOUR_GAS_EXEC_URL") return;
  try {
    const res = await fetch(`${GAS_URL}?action=getClassLock&sheetId=4-2&studentClass=${encodeURIComponent(cls)}`);
    const data = await res.json();
    if (data && data.status === "success" && typeof data.isLocked === "boolean") {
      isCloudDraftSupported = true;
      isCurrentClassLocked = data.isLocked;
      updateClassLockBanner(cls);
    } else {
      isCloudDraftSupported = false;
      const statusEl = document.getElementById("cloudDraftStatus");
      if (statusEl) statusEl.textContent = "💾 目前僅啟用本機自動暫存（待老師更新部署 Code.gs 後即開啟雲端跨平板續寫）";
    }
  } catch (e) {}
}

function updateClassLockBanner(cls) {
  const banner = document.getElementById("classLockBanner");
  if (!banner) return;
  if (isCurrentClassLocked) {
    banner.textContent = `🔒 老師目前暫停【${cls || "本班"} 班】收卷（下課防偷抄鎖定中），請待上課老師開放後再暫存或正式交卷！`;
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
  }
}

/** ☁️ 綁定「載入上節課進度」與「暫存進度到雲端」按鈕，以及非破壞合併工具 */
function bindCloudDraftButtons() {
  const btnSave = document.getElementById("btnSaveCloudDraft");
  const btnLoad = document.getElementById("btnLoadCloudDraft");
  if (btnSave) btnSave.addEventListener("click", () => saveCloudDraft(false));
  if (btnLoad) btnLoad.addEventListener("click", () => loadCloudDraft(false));
  const btnSaveG = document.getElementById("btnSaveGroupCloudDraft");
  const btnLoadG = document.getElementById("btnLoadGroupCloudDraft");
  if (btnSaveG) btnSaveG.addEventListener("click", () => saveGroupCloudDraft(false));
  if (btnLoadG) btnLoadG.addEventListener("click", () => loadGroupCloudDraft(false));
}

function isIndividualFieldNonEmpty(val) {
  if (Array.isArray(val)) return val.length > 0;
  return val !== null && val !== undefined && String(val).trim() !== "";
}

function countIndividualAnsweredFields(obj) {
  if (!obj || typeof obj !== "object") return 0;
  return Object.keys(obj).filter(k => k !== "class" && k !== "seat" && k !== "name" && isIndividualFieldNonEmpty(obj[k])).length;
}

function mergeIndividualDraftObjects(cloudObj, localObj) {
  const merged = {};
  const restoredKeys = [];
  const base = (cloudObj && typeof cloudObj === "object") ? cloudObj : {};
  const local = (localObj && typeof localObj === "object") ? localObj : {};

  Object.keys(base).forEach(k => {
    merged[k] = Array.isArray(base[k]) ? base[k].slice() : base[k];
  });
  Object.keys(local).forEach(k => {
    if (k === "class" || k === "seat" || k === "name") {
      if (String(local[k] || "").trim() !== "") merged[k] = local[k];
      return;
    }
    const localFilled = isIndividualFieldNonEmpty(local[k]);
    const cloudFilled = isIndividualFieldNonEmpty(merged[k]);
    if (localFilled) {
      merged[k] = Array.isArray(local[k]) ? local[k].slice() : local[k];
    } else if (cloudFilled) {
      restoredKeys.push(k);
    } else if (!(k in merged)) {
      merged[k] = local[k];
    }
  });
  // 若 cloud 有 local 完全沒有的欄位也算補回
  Object.keys(base).forEach(k => {
    if (k !== "class" && k !== "seat" && k !== "name" && isIndividualFieldNonEmpty(base[k]) && !isIndividualFieldNonEmpty(local[k]) && !restoredKeys.includes(k)) {
      restoredKeys.push(k);
    }
  });
  return { merged, restoredCount: restoredKeys.length };
}

function scheduleAutoLoadCloudDraft() {
  clearTimeout(autoLoadDraftTimer);
  autoLoadDraftTimer = setTimeout(() => {
    if (currentMode !== "individual") return;
    const cls = document.getElementById("studentClass")?.value || "";
    const seat = document.getElementById("studentSeat")?.value || "";
    const name = document.getElementById("studentName")?.value.trim() || "";
    if (!cls || !seat || !/^[\u4e00-\u9fa5]{2,5}$/.test(name)) return;
    if (/(.)\1{2,}/.test(name)) return;
    const key = `${cls}|${seat}|${name}`;
    if (key === autoLoadedIdentityKey) return;
    loadCloudDraft(true);
  }, 650);
}

/** 💾 暫存進度到雲端（支援手動點擊 & 換關背景靜默自動備份，並執行前後端非破壞合併） */
async function saveCloudDraft(isSilent) {
  const cls = document.getElementById("studentClass")?.value || "";
  const seat = document.getElementById("studentSeat")?.value || "";
  const name = document.getElementById("studentName")?.value.trim() || "";
  const validName = /^[\u4e00-\u9fa5]{2,5}$/.test(name);

  if (!cls || !seat || !validName) {
    if (!isSilent) {
      alert("⚠️ 請先填好上方的【班級、座號與中文真實姓名】，才能暫存到雲端喔！");
      document.getElementById("identityCard").scrollIntoView({ behavior: "smooth" });
    }
    return;
  }

  saveCurrentData();
  const localDraft = JSON.parse(localStorage.getItem(STORAGE_KEY_INDIV) || "{}");
  const answeredCount = countIndividualAnsweredFields(localDraft);

  // 🛡️ 靜默自動存檔防護：若新平板上還一題都沒填，絕不送出空白草稿去干擾雲端！
  if (isSilent && answeredCount === 0) return;

  if (isSilent && Date.now() - lastCloudAutoSaveAt < 20000) return;

  // 🛡️ 安全防護：若偵測到 GAS 仍是舊版 Code.gs，絕不送出 saveDraft POST（避免舊版後端誤寫成 0 分覆蓋正式成績！）
  if (!isCloudDraftSupported) {
    await checkClassLockStatus(cls);
    if (!isCloudDraftSupported) {
      if (!isSilent) {
        alert("💾 已先為您安全暫存於本機平板！\n\n（提醒：老師尚未更新部署新版 Google Apps Script，故目前暫停雲端草稿寫入，避免影響正式成績。）");
      }
      return;
    }
  }

  lastCloudAutoSaveAt = Date.now();

  updateStepperCheckmarks();
  let completedCount = 0;
  for (let s = 1; s <= 7; s++) {
    const btn = document.querySelector(`.step-btn[data-step="${s}"]`);
    if (btn && btn.classList.contains("completed")) completedCount++;
  }
  const { score } = computeIndividualScoreAndDiagnostics();
  const statusEl = document.getElementById("cloudDraftStatus");
  const btnSave = document.getElementById("btnSaveCloudDraft");

  if (!isSilent && btnSave) btnSave.disabled = true;
  if (statusEl) statusEl.textContent = "⏳ 正在同步進度至雲端...";

  try {
    const payload = {
      action: "saveDraft",
      sheetId: "4-2",
      studentClass: cls,
      studentSeat: seat,
      studentName: name,
      progressCount: completedCount,
      previewScore: score,
      draftData: localDraft,
      timestamp: new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
    };
    const res = await fetch(GAS_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (data && data.status === "locked") {
      isCurrentClassLocked = true;
      updateClassLockBanner(cls);
      if (statusEl) statusEl.textContent = "🔒 老師目前暫停收卷，暫存未寫入雲端";
      if (!isSilent) alert(data.message || "老師目前已暫停收卷！");
    } else {
      // 🔄 若雲端回傳非破壞合併後的完整草稿（保留了本平板缺少的先前關卡），立即補回本機畫面！
      let finalProg = completedCount;
      let mergedBack = false;
      if (data && data.draftData && typeof data.draftData === "object") {
        const mergeCheck = mergeIndividualDraftObjects(data.draftData, localDraft);
        if (mergeCheck.restoredCount > 0) {
          mergeCheck.merged.class = cls;
          mergeCheck.merged.seat = seat;
          mergeCheck.merged.name = name;
          localStorage.setItem(STORAGE_KEY_INDIV, JSON.stringify(mergeCheck.merged));
          loadSavedData();
          applyLockedClassFromUrl();
          updateStepperCheckmarks();
          mergedBack = true;
          autoLoadedIdentityKey = `${cls}|${seat}|${name}`;
        }
      }
      if (data && typeof data.progressCount === "number") finalProg = data.progressCount;
      const syncedScore = (data && typeof data.previewScore === "number") ? data.previewScore : score;
      const t = new Date().toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      if (statusEl) {
        if (finalProg < 7) {
          statusEl.textContent = `☁️ 階段已暫存（完成 ${finalProg}/7 關｜目前階段得分 ${syncedScore} 分 · 待下節補寫剩餘 ${7 - finalProg} 關後將自動合併加總計算最終總分 · ${t}）`;
        } else {
          statusEl.textContent = `☁️ 已雲端備份（完成 7/7 關｜預估 ${syncedScore} 分 · 請點「正式交卷」入帳 · ${t}）`;
        }
      }
      if (mergedBack) {
        showToast(`☁️ 已自動合併前面答案！（目前 ${finalProg}/7 關 · 階段得分 ${syncedScore} 分）`);
      } else if (!isSilent) {
        if (finalProg < 7) {
          alert(`☁️ 第一部分階段進度已安全存到雲端！\n\n• 已完成關數：${finalProg} / 7 關\n• 目前階段得分：${syncedScore} 分（僅含目前已填寫部分）\n\n✅ 下節課只要補寫剩餘 ${7 - finalProg} 關並按下「正式交卷」，先前寫過的答案不會消失，系統會自動合併兩部分加總計算最終總分！`);
        } else {
          showToast(`☁️ 全部 7 關已存到雲端（預估 ${syncedScore} 分），請按「正式交卷」入帳！`);
        }
      }
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = "💾 雲端暫時離線，已安全留存於本機暫存";
    if (!isSilent) showToast("⚠️ 網路不穩，目前先為您保存在這台平板本機中");
  } finally {
    if (!isSilent && btnSave) btnSave.disabled = false;
  }
}

/** ☁️ 跨平板載入上節課雲端進度（支援手動按鈕 & 填妥身分後靜默自動找回合併） */
async function loadCloudDraft(isAuto = false) {
  const cls = document.getElementById("studentClass")?.value || "";
  const seat = document.getElementById("studentSeat")?.value || "";
  const name = document.getElementById("studentName")?.value.trim() || "";
  const validName = /^[\u4e00-\u9fa5]{2,5}$/.test(name);

  if (!cls || !seat || !validName) {
    if (!isAuto) {
      alert("⚠️ 請先選好您的【班級、座號】並輸入【真實姓名】，系統才能從雲端找回您上節課的進度！");
      document.getElementById("identityCard").scrollIntoView({ behavior: "smooth" });
    }
    return;
  }

  autoLoadedIdentityKey = `${cls}|${seat}|${name}`;

  const btnLoad = document.getElementById("btnLoadCloudDraft");
  const statusEl = document.getElementById("cloudDraftStatus");
  if (!isAuto && btnLoad) btnLoad.disabled = true;
  if (!isAuto && statusEl) statusEl.textContent = "🔎 正在向雲端查詢您的上節課進度...";

  try {
    const url = `${GAS_URL}?action=getDraft&sheetId=4-2&studentClass=${encodeURIComponent(cls)}&studentSeat=${encodeURIComponent(seat)}&studentName=${encodeURIComponent(name)}`;
    const res = await fetch(url);
    const data = await res.json();

    if (data && typeof data.isLocked === "boolean") {
      isCloudDraftSupported = true;
      isCurrentClassLocked = data.isLocked;
      updateClassLockBanner(cls);
    }

    let restoredObj = null;
    let noticeMsg = "";

    if (data && data.hasDraft && data.draft && data.draft.draftData) {
      restoredObj = data.draft.draftData;
      noticeMsg = isAuto
        ? `☁️ 已自動找回上節課進度（已完成 ${data.draft.progressCount || 0}/7 關），前面的作答都在喔！`
        : `✅ 已找回上節課雲端暫存進度（已完成 ${data.draft.progressCount || 0}/7 關）！請繼續作答。`;
    } else if (data && data.alreadySubmitted && data.submitted && data.submitted.answers) {
      restoredObj = data.submitted.answers;
      noticeMsg = `📝 已載入您先前交卷的作答內容（首次鎖定成績：${data.submitted.firstScore} 分，可於本畫面檢視或訂正）。`;
      localStorage.setItem(STORAGE_KEY_SUBMIT_INDIV, JSON.stringify({
        timestamp: data.submitted.timestamp,
        score: data.submitted.latestScore,
        firstScore: data.submitted.firstScore,
        submitCount: data.submitted.submitCount,
        target: `${cls}班 ${seat}`
      }));
      document.getElementById("btnNextStudentInline")?.classList.remove("hidden");
    }

    if (restoredObj) {
      // 🔄 非破壞合併：僅在目前本機也屬於同一位學生（或尚未填寫姓名）時保留新填的題目
      saveCurrentData();
      let sameIdentityLocal = {};
      try {
        const curLocal = JSON.parse(localStorage.getItem(STORAGE_KEY_INDIV) || "{}");
        const localName = String(curLocal.name || "").trim();
        const localCls = String(curLocal.class || "").trim();
        if ((!localName || localName === name) && (!localCls || localCls === cls)) {
          sameIdentityLocal = curLocal;
        }
      } catch (e) {}

      const mergedRes = mergeIndividualDraftObjects(restoredObj, sameIdentityLocal);
      const finalObj = mergedRes.merged;
      finalObj.class = cls;
      finalObj.seat = seat;
      finalObj.name = name;
      localStorage.setItem(STORAGE_KEY_INDIV, JSON.stringify(finalObj));
      localStorage.setItem('BIO_4_2_LAST_TIMESTAMP', Date.now().toString());
      loadSavedData();
      applyLockedClassFromUrl();
      updateStepperCheckmarks();
      if (statusEl) statusEl.textContent = noticeMsg;
      showToast(noticeMsg);
    } else if (!isAuto) {
      const noMsg = `ℹ️ 雲端目前查無【${cls} 班 ${seat} 號 ${name}】的上節課暫存，請直接從第 1 關開始作答！`;
      if (statusEl) statusEl.textContent = noMsg;
      alert(noMsg);
    }
  } catch (err) {
    if (!isAuto) {
      if (statusEl) statusEl.textContent = "⚠️ 雲端載入失敗，請確認網路連線後再試";
      alert("⚠️ 無法連線到雲端試算表，請確認網路連線後再試一次！");
    }
  } finally {
    if (!isAuto && btnLoad) btnLoad.disabled = false;
  }
}

// ==================== 10. ☁️ 小組背景自動雲端暫存＋跨平板非破壞合併（4-2 v6.16） ====================
let lastGroupDraftSyncAt42 = 0;
let lastGroupDraftAutoLoadedKey42 = "";
let isGroupDraftSyncing42 = false;

function countLocalEndocrineGroupFilled(d) {
  if (!d || typeof d !== "object") return 0;
  let count = 0;
  const glands = d.glands || {};
  ["A", "B", "C", "D", "E", "F"].forEach(g => {
    const item = glands[g] || {};
    if (String(item.name || "").trim() || String(item.hormone || "").trim() || String(item.disease || "").trim()) count++;
  });
  const enz = d.compareEnzyme || {};
  if (["same", "enz_duct", "hor_duct", "enz_transport", "hor_transport", "enz_func", "hor_func"].some(k => String(enz[k] || "").trim())) count++;
  const cmp = d.compareNervous || d.compare || {};
  if (["trans_endo", "trans_nerv", "speed_endo", "speed_nerv", "scope_endo", "scope_nerv", "time_endo", "time_nerv"].some(k => String(cmp[k] || "").trim())) count++;
  const mv = d.movies || {};
  if (["m1_disease", "m1_cause", "m1_reason", "m2_diff", "m3_symptom", "m3_calcium_reason", "m4_hormone", "m4_location", "m5_disease", "m5_reason", "m6_reason_select", "m6_drug", "group_empathy_essay"].some(k => String(mv[k] || "").trim())) count++;
  if ((Array.isArray(mv.m2_symptoms) && mv.m2_symptoms.length > 0) || (Array.isArray(mv.m4_responses) && mv.m4_responses.length > 0)) count++;
  return count;
}

function mergeEndocrineGroupLocalObjects(cloudObj, localObj) {
  const c = (cloudObj && typeof cloudObj === "object") ? cloudObj : {};
  const l = (localObj && typeof localObj === "object") ? localObj : {};
  const out = JSON.parse(JSON.stringify(Object.keys(c).length ? c : l));
  out.glands = out.glands || {};
  out.compareEnzyme = out.compareEnzyme || {};
  out.compareNervous = out.compareNervous || {};
  out.movies = out.movies || {};

  function mergeSection(dst, src) {
    Object.keys(src || {}).forEach(k => {
      const v = src[k];
      if (Array.isArray(v)) {
        if (v.length > 0) dst[k] = v;
      } else if (v !== null && v !== undefined && String(v).trim() !== "") {
        dst[k] = v;
      }
    });
  }
  ["A", "B", "C", "D", "E", "F"].forEach(g => {
    out.glands[g] = out.glands[g] || {};
    mergeSection(out.glands[g], (l.glands || {})[g]);
  });
  mergeSection(out.compareEnzyme, l.compareEnzyme);
  mergeSection(out.compareNervous, l.compareNervous || l.compare);
  mergeSection(out.movies, l.movies);
  if (l.class) out.class = l.class;
  if (l.groupNum) out.groupNum = l.groupNum;
  if (l.groupSize) out.groupSize = l.groupSize;
  if (Array.isArray(l.members) && l.members.length >= 3) out.members = l.members;
  return out;
}

async function saveGroupCloudDraft(isSilent = false) {
  if (currentMode !== "group" || isGroupDraftSyncing42) return;
  if (!GAS_URL || GAS_URL === "YOUR_GAS_EXEC_URL") return;
  const cls = document.getElementById("groupClass")?.value || "";
  const groupNum = document.getElementById("groupNum")?.value || "";
  const members = getSelectedGroupMembers();
  const statusEl = document.getElementById("groupCloudDraftStatus");

  if (!cls || !groupNum || members.length < 3) {
    if (!isSilent) alert("⚠️ 請先選好【班級、組別與至少 3 位組員座號】，再暫存小組進度！");
    return;
  }
  if (isSilent && Date.now() - lastGroupDraftSyncAt42 < 20000) return;

  saveCurrentData();
  let localGroupObj = {};
  try { localGroupObj = JSON.parse(localStorage.getItem(STORAGE_KEY_GROUP) || "{}"); } catch (e) {}
  const filledCount = countLocalEndocrineGroupFilled(localGroupObj);
  if (isSilent && filledCount === 0) return;

  const btnSave = document.getElementById("btnSaveGroupCloudDraft");
  if (!isSilent && btnSave) btnSave.disabled = true;
  if (statusEl && !isSilent) statusEl.textContent = "⏳ 正在暫存小組進度到雲端...";

  isGroupDraftSyncing42 = true;
  try {
    const res = await fetch(GAS_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "saveGroupDraft",
        sheetId: "4-2",
        studentClass: cls,
        groupNum: groupNum,
        members: members,
        detailData: localGroupObj,
        timestamp: new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
      })
    });
    const data = await res.json();
    lastGroupDraftSyncAt42 = Date.now();
    if (data && data.status === "success") {
      if (data.draftData) {
        const merged = mergeEndocrineGroupLocalObjects(data.draftData, localGroupObj);
        localStorage.setItem(STORAGE_KEY_GROUP, JSON.stringify(merged));
      }
      const hhmm = new Date().toLocaleTimeString("zh-TW", { hour12: false, hour: "2-digit", minute: "2-digit" });
      const msg = `✅ 已於 ${hhmm} 雲端暫存第 ${groupNum} 組（已填 ${data.completedTasks ?? 0}/${data.totalTasks ?? 15} 項 · 預估 ${data.previewScore ?? 0} 分）`;
      if (statusEl) statusEl.textContent = msg;
      if (!isSilent) showToast(msg);
    } else if (data && data.status === "locked") {
      if (statusEl) statusEl.textContent = data.message || "🔒 目前為下課鎖定時段";
      if (!isSilent) alert(data.message);
    }
  } catch (err) {
    if (!isSilent && statusEl) statusEl.textContent = "⚠️ 小組雲端暫存失敗，資料仍安全保留於本機";
  } finally {
    isGroupDraftSyncing42 = false;
    if (!isSilent && btnSave) btnSave.disabled = false;
  }
}

function applyGroupOnlyData42(gData) {
  if (!gData || typeof gData !== "object") return;
  if (gData.class) document.getElementById("groupClass").value = gData.class;
  if (gData.groupNum) document.getElementById("groupNum").value = gData.groupNum;
  const targetSize = parseInt(gData.groupSize || (Array.isArray(gData.members) && gData.members.length >= 3 ? gData.members.length : 4), 10);
  const gSizeEl = document.getElementById("groupSize");
  if (gSizeEl && targetSize >= 3 && targetSize <= 6) gSizeEl.value = String(targetSize);
  const curSels = document.querySelectorAll(".member-seat-select");
  if (curSels.length !== targetSize && targetSize >= 3 && targetSize <= 6) {
    renderGroupMemberSlots(targetSize);
  }
  if (Array.isArray(gData.members) && gData.members.length > 0) {
    const selects = document.querySelectorAll(".member-seat-select");
    gData.members.forEach((m, idx) => { if (selects[idx]) selects[idx].value = m; });
    syncAssigneeDropdowns();
  }
  if (gData.glands) {
    ["A", "B", "C", "D", "E", "F"].forEach(g => {
      const item = gData.glands[g];
      if (!item) return;
      if (item.assignee && document.getElementById(`assignee${g}`)) document.getElementById(`assignee${g}`).value = item.assignee;
      if (item.name && document.getElementById(`glandName${g}`)) document.getElementById(`glandName${g}`).value = item.name;
      if (item.hormone && document.getElementById(`hormone${g}`)) document.getElementById(`hormone${g}`).value = item.hormone;
      if (item.disease && document.getElementById(`disease${g}`)) document.getElementById(`disease${g}`).value = item.disease;
    });
  }
  const c = gData.compareNervous || gData.compare;
  if (c) {
    [["assignee","assigneeCompare"],["trans_endo","comp_trans_endo"],["trans_nerv","comp_trans_nerv"],["speed_endo","comp_speed_endo"],["speed_nerv","comp_speed_nerv"],["scope_endo","comp_scope_endo"],["scope_nerv","comp_scope_nerv"],["time_endo","comp_time_endo"],["time_nerv","comp_time_nerv"]].forEach(([k,id]) => {
      if (c[k] && document.getElementById(id)) document.getElementById(id).value = c[k];
    });
  }
  const ce = gData.compareEnzyme;
  if (ce) {
    [["assignee","assigneeEnzymeCompare"],["same","comp_enz_same"],["enz_duct","comp_enz_duct"],["hor_duct","comp_hor_duct"],["enz_transport","comp_enz_transport"],["hor_transport","comp_hor_transport"],["enz_func","comp_enz_func"],["hor_func","comp_hor_func"]].forEach(([k,id]) => {
      if (ce[k] && document.getElementById(id)) document.getElementById(id).value = ce[k];
    });
  }
  const m = gData.movies;
  if (m) {
    [["m1_assignee","assigneeMovie1"],["m1_disease","m1_disease"],["m1_cause","m1_cause"],["m1_reason","m1_reason"],["m2_assignee","assigneeMovie2"],["m2_diff","m2_diff"],["m3_assignee","assigneeMovie3"],["m3_symptom","m3_symptom"],["m3_calcium_reason","m3_calcium_reason"],["m4_assignee","assigneeMovie4"],["m4_hormone","m4_hormone"],["m4_location","m4_location"],["m5_assignee","assigneeMovie5"],["m5_disease","m5_disease"],["m5_reason","m5_reason"],["m6_assignee","assigneeMovie6"],["m6_reason_select","m6_reason_select"],["m6_drug","m6_drug"],["group_empathy_essay","group_empathy_essay"]].forEach(([k,id]) => {
      if (m[k] && document.getElementById(id)) document.getElementById(id).value = m[k];
    });
    if (Array.isArray(m.m2_symptoms)) document.querySelectorAll('input[name="m2_sym"]').forEach(cb => { cb.checked = m.m2_symptoms.includes(cb.value); });
    if (Array.isArray(m.m4_responses)) document.querySelectorAll('input[name="m4_resp"]').forEach(cb => { cb.checked = m.m4_responses.includes(cb.value); });
  }
  updateGlandNodeStatus();
}

async function loadGroupCloudDraft(isAuto = false) {
  if (currentMode !== "group" || !GAS_URL || GAS_URL === "YOUR_GAS_EXEC_URL") return;
  if (isAuto) return; // v6.17: 停用背景自動拉回暫存覆寫本機表單，徹底防範多平板編輯時下拉選單跳掉或互相干擾
  const cls = document.getElementById("groupClass")?.value || "";
  const groupNum = document.getElementById("groupNum")?.value || "";
  const statusEl = document.getElementById("groupCloudDraftStatus");
  if (!cls || !groupNum) {
    alert("⚠️ 請先選擇【班級與組別】！");
    return;
  }
  const btnLoad = document.getElementById("btnLoadGroupCloudDraft");
  if (btnLoad) btnLoad.disabled = true;
  if (statusEl) statusEl.textContent = "⏳ 正在讀取小組雲端暫存...";
  try {
    const res = await fetch(`${GAS_URL}?action=getGroupDraft&sheetId=4-2&studentClass=${encodeURIComponent(cls)}&groupNum=${encodeURIComponent(groupNum)}`);
    const data = await res.json();
    if (data && data.status === "success" && data.hasDraft && data.draft && data.draft.draftData) {
      saveCurrentData();
      let localObj = {};
      try { localObj = JSON.parse(localStorage.getItem(STORAGE_KEY_GROUP) || "{}"); } catch (e) {}
      const merged = mergeEndocrineGroupLocalObjects(data.draft.draftData, localObj);
      merged.class = cls;
      merged.groupNum = groupNum;
      localStorage.setItem(STORAGE_KEY_GROUP, JSON.stringify(merged));
      applyGroupOnlyData42(merged);
      const msg = `☁️ 已同步第 ${groupNum} 組雲端暫存（${data.draft.completedTasks ?? 0}/${data.draft.totalTasks ?? 15} 項 · 預估 ${data.draft.previewScore ?? 0} 分）`;
      if (statusEl) statusEl.textContent = msg;
      showToast(msg);
    } else {
      const noMsg = `ℹ️ 雲端目前查無【${cls} 班 第 ${groupNum} 組】的暫存進度。`;
      if (statusEl) statusEl.textContent = noMsg;
      alert(noMsg);
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = "⚠️ 無法讀取小組雲端暫存，請確認網路連線";
  } finally {
    if (btnLoad) btnLoad.disabled = false;
  }
}
