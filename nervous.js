/**
 * 國中生物 4-1 神經系統 ✕ 交通安全 數位互動學習單
 * 主邏輯核心：雙模式、防呆驗證、中樞解剖互動、localStorage 暫存與 GAS 雙軌上傳
 */

// 後端 GAS Web App 接收 URL（已設定為老師專屬試算表 API）
const GAS_URL = "https://script.google.com/macros/s/AKfycby2-Pj2Nz1NFonB11rtsHXMMGU2qxLxvbjV0KCu4pi4oNXv2QLp0tK8m1XNYWvlCRJoEA/exec";

// 本地存儲鍵名
const STORAGE_KEY_INDIV = "BIO_4_1_INDIVIDUAL_DATA";
const STORAGE_KEY_GROUP = "BIO_4_1_GROUP_DATA";
const STORAGE_KEY_SUBMIT_INDIV = "BIO_4_1_SUBMITTED_INDIV";
const STORAGE_KEY_SUBMIT_GROUP = "BIO_4_1_SUBMITTED_GROUP";

// 當前狀態管理
let currentMode = "individual"; // "individual" | "group"
let currentStep = 1;
let currentCenter = "A";
let autoSaveTimer = null;
let isUploading = false;
let isResetting = false;
let resultMode = null;
let lockedClassFromUrl = "";
let isCurrentClassLocked = false;
let isCloudDraftSupported = false;
let lastCloudAutoSaveAt = 0;
let autoLoadedIdentityKey = "";
let autoLoadDraftTimer = null;
const DEFAULT_RULER_VALUES_4_1 = ["0.32", "0.27", "0.23", "0.20", "0.18"];

// ==================== 1. 初始化班級座號與事件掛載 ====================
document.addEventListener("DOMContentLoaded", () => {
  // 4.5 檢查 URL 是否帶有重置指令 (?reset=1 或 ?fresh=1) 與派卷鎖班 (?class=704)
  const urlParams = new URLSearchParams(window.location.search);
  lockedClassFromUrl = (urlParams.get('class') || urlParams.get('lockClass') || '').trim();
  if (urlParams.get('reset') === '1' || urlParams.get('fresh') === '1') {
    clearWorksheetDraft("individual");
    clearWorksheetDraft("group");
    localStorage.removeItem('BIO_4_1_LAST_TIMESTAMP');
    const keepUrl = lockedClassFromUrl ? `${window.location.pathname}?class=${encodeURIComponent(lockedClassFromUrl)}` : window.location.pathname;
    window.history.replaceState({}, document.title, keepUrl);
  }

  // 4.6 🛡️ 派卷換班自動清空：若本節掃碼鎖定班級 (?class=705) 與平板殘留班級 (704) 不同，立刻自動清空上一班！
  if (lockedClassFromUrl) {
    try {
      const prevIndiv = JSON.parse(localStorage.getItem(STORAGE_KEY_INDIV) || "null");
      const prevGroup = JSON.parse(localStorage.getItem(STORAGE_KEY_GROUP) || "null");
      if (prevIndiv && prevIndiv.class && prevIndiv.class !== lockedClassFromUrl) {
        clearWorksheetDraft("individual");
      }
      if (prevGroup && prevGroup.class && prevGroup.class !== lockedClassFromUrl) {
        clearWorksheetDraft("group");
      }
    } catch (e) {}
  }

  // 4.8 課堂超時 40 分鐘自動清空判定 (專為 10 分鐘推車換班設計)
  checkBioSessionTimeout();

  initDropdowns();
  shuffleWorksheetOptions(); // 🎲 選項隨機洗牌防偷瞄（還原暫存前執行，不影響已選 value）
  bindModeSwitching();
  bindStepperEvents();
  bindHumanViewerEvents();
  bindInputListeners();
  bindCloudDraftButtons();
  initReactionChart();
  loadSavedData();
  applyLockedClassFromUrl();

  const initCls = document.getElementById("studentClass")?.value || lockedClassFromUrl || "701";
  checkClassLockStatus(initCls);
  renderReactionChart();
  updateStepperCheckmarks();
  updateCenterNodeStatus();
  initExitGuard();
  checkBioStudentIdentityAndStatus();

  // 若記憶為小組模式，自動恢復上次開啟的任務子分頁
  const savedGroupTab = localStorage.getItem("BIO_ACTIVE_GROUP_TAB_4_1");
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

  renderGroupMemberSlots(4);
}

/** 動態渲染組員座號下拉格數（純數字 01~35） */
function renderGroupMemberSlots(count) {
  const grid = document.getElementById("membersGrid");
  if (!grid) return;
  const oldSelections = Array.from(document.querySelectorAll(".member-seat-select")).map(s => s.value);
  grid.innerHTML = "";

  for (let i = 1; i <= count; i++) {
    const slot = document.createElement("div");
    slot.className = "member-slot";

    const tag = document.createElement("span");
    tag.className = "member-tag";
    tag.textContent = `組員 ${i}:`;

    const sel = document.createElement("select");
    sel.className = "cyber-select member-seat-select";
    sel.dataset.index = i;

    const defOpt = document.createElement("option");
    defOpt.value = "";
    defOpt.disabled = true;
    defOpt.selected = true;
    defOpt.textContent = "選座號";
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
  const assigneeSelects = document.querySelectorAll(".center-assignee");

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
          const box = document.getElementById("groupMembersSlot");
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
  const groupMembersSlot = document.getElementById("groupMembersSlot");

  tabIndiv.addEventListener("click", () => {
    flushAutoSave();
    currentMode = "individual";
    localStorage.setItem("BIO_ACTIVE_MODE_4_1", "individual");
    tabIndiv.classList.add("active");
    tabGroup.classList.remove("active");
    indivIdRow.classList.remove("hidden");
    groupIdRow.classList.add("hidden");
    groupMembersSlot.classList.add("hidden");
    indivContainer.classList.remove("hidden");
    groupContainer.classList.add("hidden");
    document.getElementById("cloudDraftBar")?.classList.remove("hidden");
    identityTitle.textContent = "個人學習單 ｜ 基本資料設定";
    showToast("已切換至【個人學習單】模式");
  });

  tabGroup.addEventListener("click", () => {
    flushAutoSave();
    currentMode = "group";
    localStorage.setItem("BIO_ACTIVE_MODE_4_1", "group");
    tabGroup.classList.add("active");
    tabIndiv.classList.remove("active");
    groupIdRow.classList.remove("hidden");
    groupMembersSlot.classList.remove("hidden");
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
  const savedMode = localStorage.getItem("BIO_ACTIVE_MODE_4_1");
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

  // 學生姓名 2～5 字即時校驗（相容雙字單名，封殺純英數）
  const studentNameInput = document.getElementById("studentName");
  const nameFeedback = document.getElementById("nameFeedback");
  if (studentNameInput) {
    studentNameInput.addEventListener("input", (e) => {
      const val = e.target.value.trim();
      const validChineseRegex = /^[\u4e00-\u9fa5]{2,5}$/;

      if (!val) {
        nameFeedback.textContent = "";
        nameFeedback.className = "input-feedback";
        return;
      }
      if (validChineseRegex.test(val)) {
        nameFeedback.textContent = "✓ 姓名格式正確";
        nameFeedback.className = "input-feedback valid";
        scheduleAutoLoadCloudDraft();
      } else {
        nameFeedback.textContent = "⚠️ 請填寫 2～5 字中文真實姓名，嚴禁英數或暱稱";
        nameFeedback.className = "input-feedback error";
      }
    });
  }
}

// ==================== 3. 個人學習單 Stepper 關卡切換 ====================
function bindStepperEvents() {
  const stepBtns = document.querySelectorAll(".step-btn");
  const cards = document.querySelectorAll(".question-card");

  stepBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const step = parseInt(btn.dataset.step, 10);
      goToStep(step);
    });
  });

  // 下一步按鈕
  document.querySelectorAll(".next-step-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const next = parseInt(btn.dataset.next, 10);
      goToStep(next);
    });
  });

  // 上一步按鈕
  document.querySelectorAll(".prev-step-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const prev = parseInt(btn.dataset.prev, 10);
      goToStep(prev);
    });
  });

  // 句型提示抽屜開關
  const essayHintBtn = document.getElementById("essayHintBtn");
  const essayScaffold = document.getElementById("essayScaffold");
  if (essayHintBtn && essayScaffold) {
    essayHintBtn.addEventListener("click", () => {
      essayScaffold.classList.toggle("hidden");
    });
  }

  // 素養簡答字數即時計算
  const essayInput = document.getElementById("q5_pedestrian_essay");
  const essayCharCount = document.getElementById("essayCharCount");
  if (essayInput && essayCharCount) {
    essayInput.addEventListener("input", () => {
      const len = essayInput.value.trim().length;
      essayCharCount.textContent = `已輸入 ${len} 字`;
    });
  }

  // 個人提交按鈕
  const btnSubmitIndividual = document.getElementById("btnSubmitIndividual");
  if (btnSubmitIndividual) {
    btnSubmitIndividual.addEventListener("click", handleSubmitIndividual);
  }
}

function goToStep(step) {
  currentStep = step;
  document.querySelectorAll(".step-btn").forEach(btn => {
    btn.classList.toggle("active", parseInt(btn.dataset.step, 10) === step);
  });
  document.querySelectorAll(".question-card").forEach(card => {
    card.classList.toggle("hidden", card.id !== `stepCard${step}`);
  });

  // 平滑滾動到卡片頂部
  const targetCard = document.getElementById(`stepCard${step}`);
  if (targetCard) {
    targetCard.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  updateStepperCheckmarks();

  // ⚡ 換關自動背景雲端暫存（至少間隔 20 秒，避免班級塞車，忘記按暫存直接滑掉頁面也能救回）
  if (currentMode === "individual") {
    saveCloudDraft(true);
  }
}

/** 檢查各關卡是否已完成作答，即時打綠勾 */
function updateStepperCheckmarks() {
  const checks = {
    1: () => !!document.getElementById("q1_receptor").value && !!document.getElementById("q1_center").value && !!document.getElementById("q1_effector").value,
    2: () => !!document.getElementById("q2_brain_class").value && !!document.getElementById("q2_brain_func").value && !!document.getElementById("q2_nerve_class").value && !!document.getElementById("q2_nerve_func").value && document.querySelectorAll('input[name="q2_neu"]:checked').length > 0,
    3: () => !!document.getElementById("p_receptor").value && !!document.getElementById("p_sensory").value && !!document.getElementById("p_brain").value && !!document.getElementById("p_spine").value && !!document.getElementById("p_motor").value && !!document.getElementById("q3_not_answer").value,
    4: () => !!document.getElementById("q4_reaction_def").value && !!document.getElementById("q4_diff_variation").value && !!document.getElementById("q4_time_compare").value && document.querySelectorAll('input[name="q4_rs"]:checked').length > 0,
    5: () => !!document.getElementById("q5_bio_factor").value && !!document.getElementById("q5_phy_factor").value && !!document.getElementById("q5_distracted_result").value && document.getElementById("q5_pedestrian_essay").value.trim().length >= 5
  };

  let completedCount = 0;
  for (let s = 1; s <= 5; s++) {
    const btn = document.querySelector(`.step-btn[data-step="${s}"]`);
    if (btn) {
      const isDone = checks[s] ? checks[s]() : false;
      btn.classList.toggle("completed", isDone);
      if (isDone) completedCount++;
    }
  }
  updateReadyToSubmitBanner(completedCount === 5);
}

/** 🎉 全部 5 關皆已填完但尚未正式交卷時，在導航列下方顯示醒目交卷提醒條 */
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
      <span>🎉 全部 5 關都填完囉！目前僅為暫存，請務必點右方按鈕正式交卷，老師才看得到成績！</span>
      <span style="display:flex; flex-wrap:wrap; gap:0.5rem; align-items:center;">
        <button type="button" id="btnDirectSubmitFromBanner" style="padding:0.45rem 0.95rem; border:none; border-radius:8px; background:#059669; color:#ffffff; font-weight:800; font-size:0.88rem; cursor:pointer; white-space:nowrap;">
          ✅ 立即正式交卷
        </button>
        <button type="button" id="btnJumpToFinalSubmit" style="padding:0.45rem 0.85rem; border:1.5px solid #059669; border-radius:8px; background:#ffffff; color:#065f46; font-weight:800; font-size:0.86rem; cursor:pointer; white-space:nowrap;">
          🚀 前往第 5 關檢視
        </button>
      </span>
    `;
    stepperNav.insertAdjacentElement("afterend", banner);
    banner.querySelector("#btnDirectSubmitFromBanner").addEventListener("click", () => {
      handleSubmitIndividual();
    });
    banner.querySelector("#btnJumpToFinalSubmit").addEventListener("click", () => {
      goToStep(5);
      setTimeout(() => {
        document.getElementById("btnSubmitIndividual")?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 150);
    });
  }
  banner.classList.remove("hidden");
}

// ==================== 4. 小組模式：神經中樞解剖圖與任務卡 ====================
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

      localStorage.setItem("BIO_ACTIVE_GROUP_TAB_4_1", targetTab);
      if (targetTab === "tabBrain") {
        document.getElementById("paneBrain").classList.remove("hidden");
      } else if (targetTab === "tabPathways") {
        document.getElementById("panePathways").classList.remove("hidden");
      } else if (targetTab === "tabTraffic") {
        document.getElementById("paneTraffic").classList.remove("hidden");
      }
      saveGroupCloudDraft(true);
    });
  });

  // 神經中樞解剖圖科技熱點點擊
  const hotspots = document.querySelectorAll(".img-hotspot");
  hotspots.forEach(spot => {
    spot.addEventListener("click", () => {
      const center = spot.dataset.center;
      switchCenterTask(center);
    });
  });

  const btnSubmitGroup = document.getElementById("btnSubmitGroup");
  if (btnSubmitGroup) {
    btnSubmitGroup.addEventListener("click", handleSubmitGroup);
  }
}

function switchCenterTask(center) {
  currentCenter = center;
  saveGroupCloudDraft(true);
  // 熱點高亮切換
  document.querySelectorAll(".img-hotspot").forEach(s => {
    s.classList.toggle("active-target", s.dataset.center === center);
  });

  // 卡片抽換切換
  ["A", "B", "C", "D"].forEach(c => {
    const card = document.getElementById(`cardCenter${c}`);
    if (card) {
      card.classList.toggle("hidden", c !== center);
    }
  });

  // 平板觸控貼心提示
  showToast(`已切換至【座標點 ${center} 中樞任務卡】`);
}

/** 檢查中樞 A~D 是否填寫完整，更新熱點綠色完成狀態 */
function updateCenterNodeStatus() {
  ["A", "B", "C", "D"].forEach(c => {
    const spot = document.getElementById(`hotspot${c}`);
    const assignee = document.getElementById(`assigneeCenter${c}`);
    const name = document.getElementById(`nameCenter${c}`);
    const func = document.getElementById(`funcCenter${c}`);
    const cs = document.getElementById(`caseCenter${c}`);

    const isComplete = assignee && assignee.value && name && name.value && func && func.value && cs && cs.value;
    if (spot) {
      spot.classList.toggle("completed", !!isComplete);
    }
  });
}

// ==================== 5. 輸入監聽與 localStorage 本地自動暫存 ====================
function bindInputListeners() {
  // 換班防呆提醒（個人／小組皆支援）
  const stdClsEl = document.getElementById("studentClass");
  if (stdClsEl) {
    stdClsEl.addEventListener("change", () => {
      if (stdClsEl.value) checkClassLockStatus(stdClsEl.value);
      const savedIndiv = localStorage.getItem(STORAGE_KEY_INDIV);
      if (savedIndiv) {
        try {
          const d = JSON.parse(savedIndiv);
          const newCls = stdClsEl.value;
          if (d.class && newCls && d.class !== newCls && (d.seat || d.name)) {
            if (confirm(`⚠️ 系統偵測到班級已切換為【${newCls} 班】！\n\n是否清空上一班（${d.class} 班）的座號姓名與作答紀錄，開始全新作答？`)) {
              startFreshBioQuiz("individual", true);
            }
          }
        } catch (e) {}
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
      updateCenterNodeStatus();
      triggerAutoSave();
    }
  });

  document.addEventListener("change", (e) => {
    if (e.target.matches("input, select, textarea")) {
      updateStepperCheckmarks();
      updateCenterNodeStatus();
      triggerAutoSave();
    }
  });

  // Modal 關閉重置
  const btnModalClose = document.getElementById("btnModalClose");
  if (btnModalClose) {
    btnModalClose.addEventListener("click", () => {
      document.getElementById("resultModal").classList.add("hidden");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  const btnModalFresh = document.getElementById("btnModalFreshStudent");
  if (btnModalFresh) {
    btnModalFresh.addEventListener("click", () => {
      startFreshBioQuiz(resultMode);
    });
  }

  // 頁尾快捷鈕：換下一位／換下一組同學清空平板
  const btnNextStudentInline = document.getElementById("btnNextStudentInline");
  if (btnNextStudentInline) {
    btnNextStudentInline.addEventListener("click", () => startFreshBioQuiz("individual"));
    if (localStorage.getItem(STORAGE_KEY_SUBMIT_INDIV)) {
      btnNextStudentInline.classList.remove("hidden");
    }
  }

  const btnNextGroupInline = document.getElementById("btnNextGroupInline");
  if (btnNextGroupInline) {
    btnNextGroupInline.addEventListener("click", () => startFreshBioQuiz("group"));
    if (localStorage.getItem(STORAGE_KEY_SUBMIT_GROUP)) {
      btnNextGroupInline.classList.remove("hidden");
    }
  }
}

function triggerAutoSave() {
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => {
    flushAutoSave();
    const pill = document.getElementById("autoSaveBadge");
    if (pill) {
      pill.style.background = "#bbf7d0";
      setTimeout(() => { pill.style.background = "#d1fae5"; }, 800);
    }
  }, 400);
}

function flushAutoSave() {
  if (autoSaveTimer === null) return;
  clearTimeout(autoSaveTimer);
  autoSaveTimer = null;
  if (currentMode === "individual") saveIndividualDraft();
  else saveGroupDraft();
}

function saveIndividualDraft() {
  const indivPayload = {
    class: document.getElementById("studentClass").value,
    seat: document.getElementById("studentSeat").value,
    name: document.getElementById("studentName").value,
    q1_receptor: document.getElementById("q1_receptor").value,
    q1_center: document.getElementById("q1_center").value,
    q1_effector: document.getElementById("q1_effector").value,
    q2_brain_class: document.getElementById("q2_brain_class").value,
    q2_brain_func: document.getElementById("q2_brain_func").value,
    q2_nerve_class: document.getElementById("q2_nerve_class").value,
    q2_nerve_func: document.getElementById("q2_nerve_func").value,
    q2_neu: Array.from(document.querySelectorAll('input[name="q2_neu"]:checked')).map(cb => cb.value),
    p_receptor: document.getElementById("p_receptor").value,
    p_sensory: document.getElementById("p_sensory").value,
    p_brain: document.getElementById("p_brain").value,
    p_spine: document.getElementById("p_spine").value,
    p_motor: document.getElementById("p_motor").value,
    q3_not_answer: document.getElementById("q3_not_answer").value,
    q4_reaction_def: document.getElementById("q4_reaction_def").value,
    q4_diff_variation: document.getElementById("q4_diff_variation").value,
    q4_time_compare: document.getElementById("q4_time_compare").value,
    rulerValues: [1, 2, 3, 4, 5].map(index => document.getElementById("rulerVal" + index).value),
    q4_rs: Array.from(document.querySelectorAll('input[name="q4_rs"]:checked')).map(cb => cb.value),
    q5_bio_factor: document.getElementById("q5_bio_factor").value,
    q5_phy_factor: document.getElementById("q5_phy_factor").value,
    q5_distracted_result: document.getElementById("q5_distracted_result").value,
    q5_pedestrian_essay: document.getElementById("q5_pedestrian_essay").value
  };
  localStorage.setItem(STORAGE_KEY_INDIV, JSON.stringify(indivPayload));
  localStorage.setItem(STORAGE_KEY_INDIV + "_UPDATED_AT", String(Date.now()));
  return indivPayload;
}

function saveGroupDraft() {
  const groupPayload = {
    class: document.getElementById("groupClass").value,
    groupNum: document.getElementById("groupNum").value,
    groupSize: document.getElementById("groupSize").value,
    members: getSelectedGroupMembers(),
    centers: {
      A: {
        assignee: document.getElementById("assigneeCenterA").value,
        name: document.getElementById("nameCenterA").value,
        func: document.getElementById("funcCenterA").value,
        case: document.getElementById("caseCenterA").value
      },
      B: {
        assignee: document.getElementById("assigneeCenterB").value,
        name: document.getElementById("nameCenterB").value,
        func: document.getElementById("funcCenterB").value,
        case: document.getElementById("caseCenterB").value
      },
      C: {
        assignee: document.getElementById("assigneeCenterC").value,
        name: document.getElementById("nameCenterC").value,
        func: document.getElementById("funcCenterC").value,
        case: document.getElementById("caseCenterC").value
      },
      D: {
        assignee: document.getElementById("assigneeCenterD").value,
        name: document.getElementById("nameCenterD").value,
        func: document.getElementById("funcCenterD").value,
        case: document.getElementById("caseCenterD").value
      }
    },
    compare1: {
      assignee: document.getElementById("assigneeCompare1").value,
      con_center: document.getElementById("comp_con_center").value,
      ref_center: document.getElementById("comp_ref_center").value,
      con_path: document.getElementById("comp_con_path").value,
      ref_path: document.getElementById("comp_ref_path").value,
      con_time: document.getElementById("comp_con_time").value,
      ref_time: document.getElementById("comp_ref_time").value,
      con_sign: document.getElementById("comp_con_sign").value,
      ref_sign: document.getElementById("comp_ref_sign").value
    },
    compare2: {
      assignee: document.getElementById("assigneeCompare2").value,
      pull_center: document.getElementById("seq_pull_center").value,
      pull_order: document.getElementById("seq_pull_order").value,
      pain_center: document.getElementById("seq_pain_center").value,
      pain_order: document.getElementById("seq_pain_order").value
    },
    traffic: {
      t1_assignee: document.getElementById("assigneeTraffic1") ? document.getElementById("assigneeTraffic1").value : "",
      t1_dist_calc: document.getElementById("t1_dist_calc") ? document.getElementById("t1_dist_calc").value : "",
      t1_dist_reason: document.getElementById("t1_dist_reason") ? document.getElementById("t1_dist_reason").value : "",
      t2_assignee: document.getElementById("assigneeTraffic2") ? document.getElementById("assigneeTraffic2").value : "",
      t2_alcohol: Array.from(document.querySelectorAll('input[name="t2_alc"]:checked')).map(cb => cb.value),
      group_traffic_essay: document.getElementById("group_traffic_essay") ? document.getElementById("group_traffic_essay").value : ""
    }
  };
  localStorage.setItem(STORAGE_KEY_GROUP, JSON.stringify(groupPayload));
  localStorage.setItem(STORAGE_KEY_GROUP + "_UPDATED_AT", String(Date.now()));
  return groupPayload;
}

function loadSavedData() {
  // 載入個人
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
      [
        "q1_receptor", "q1_center", "q1_effector",
        "q2_brain_class", "q2_brain_func", "q2_nerve_class", "q2_nerve_func",
        "p_receptor", "p_sensory", "p_brain", "p_spine", "p_motor", "q3_not_answer",
        "q4_reaction_def", "q4_diff_variation", "q4_time_compare",
        "q5_bio_factor", "q5_phy_factor", "q5_distracted_result"
      ].forEach(id => {
        if (data[id] && document.getElementById(id)) {
          document.getElementById(id).value = data[id];
        }
      });
      if (data.q2_neu) {
        document.querySelectorAll('input[name="q2_neu"]').forEach(cb => {
          cb.checked = data.q2_neu.includes(cb.value);
        });
      }
      if (Array.isArray(data.rulerValues)) {
        data.rulerValues.slice(0, 5).forEach((value, index) => {
          document.getElementById("rulerVal" + (index + 1)).value = value;
        });
      }
      if (data.q4_rs) {
        document.querySelectorAll('input[name="q4_rs"]').forEach(cb => {
          cb.checked = data.q4_rs.includes(cb.value);
        });
      }
      if (data.q5_pedestrian_essay) {
        document.getElementById("q5_pedestrian_essay").value = data.q5_pedestrian_essay;
        document.getElementById("essayCharCount").textContent = `已輸入 ${data.q5_pedestrian_essay.length} 字`;
      }
    } catch (e) {
      console.warn("載入個人暫存失敗:", e);
    }
  }

  // 載入小組
  const groupRaw = localStorage.getItem(STORAGE_KEY_GROUP);
  if (groupRaw) {
    try {
      const gdata = JSON.parse(groupRaw);
      if (gdata.class) document.getElementById("groupClass").value = gdata.class;
      if (gdata.groupNum) document.getElementById("groupNum").value = gdata.groupNum;
      if (gdata.groupSize) {
        document.getElementById("groupSize").value = gdata.groupSize;
        renderGroupMemberSlots(parseInt(gdata.groupSize, 10));
      }
      if (gdata.members && Array.isArray(gdata.members)) {
        const selects = document.querySelectorAll(".member-seat-select");
        gdata.members.forEach((m, idx) => {
          if (selects[idx]) selects[idx].value = m;
        });
        syncAssigneeDropdowns();
      }
      if (gdata.centers) {
        ["A", "B", "C", "D"].forEach(c => {
          const item = gdata.centers[c];
          if (item) {
            if (item.assignee && document.getElementById(`assigneeCenter${c}`)) document.getElementById(`assigneeCenter${c}`).value = item.assignee;
            if (item.name && document.getElementById(`nameCenter${c}`)) document.getElementById(`nameCenter${c}`).value = item.name;
            if (item.func && document.getElementById(`funcCenter${c}`)) document.getElementById(`funcCenter${c}`).value = item.func;
            if (item.case && document.getElementById(`caseCenter${c}`)) document.getElementById(`caseCenter${c}`).value = item.case;
          }
        });
      }
      if (gdata.compare1) {
        const c1 = gdata.compare1;
        if (c1.assignee && document.getElementById("assigneeCompare1")) document.getElementById("assigneeCompare1").value = c1.assignee;
        if (c1.con_center) document.getElementById("comp_con_center").value = c1.con_center;
        if (c1.ref_center) document.getElementById("comp_ref_center").value = c1.ref_center;
        if (c1.con_path) document.getElementById("comp_con_path").value = c1.con_path;
        if (c1.ref_path) document.getElementById("comp_ref_path").value = c1.ref_path;
        if (c1.con_time) document.getElementById("comp_con_time").value = c1.con_time;
        if (c1.ref_time) document.getElementById("comp_ref_time").value = c1.ref_time;
        if (c1.con_sign) document.getElementById("comp_con_sign").value = c1.con_sign;
        if (c1.ref_sign) document.getElementById("comp_ref_sign").value = c1.ref_sign;
      }
      if (gdata.compare2) {
        const c2 = gdata.compare2;
        if (c2.assignee && document.getElementById("assigneeCompare2")) document.getElementById("assigneeCompare2").value = c2.assignee;
        if (c2.pull_center) document.getElementById("seq_pull_center").value = c2.pull_center;
        if (c2.pull_order) document.getElementById("seq_pull_order").value = c2.pull_order;
        if (c2.pain_center) document.getElementById("seq_pain_center").value = c2.pain_center;
        if (c2.pain_order) document.getElementById("seq_pain_order").value = c2.pain_order;
      }
      if (gdata.traffic) {
        const t = gdata.traffic;
        if (t.t1_assignee && document.getElementById("assigneeTraffic1")) document.getElementById("assigneeTraffic1").value = t.t1_assignee;
        if (t.t1_dist_calc && document.getElementById("t1_dist_calc")) document.getElementById("t1_dist_calc").value = t.t1_dist_calc;
        if (t.t1_dist_reason && document.getElementById("t1_dist_reason")) document.getElementById("t1_dist_reason").value = t.t1_dist_reason;
        if (t.t2_assignee && document.getElementById("assigneeTraffic2")) document.getElementById("assigneeTraffic2").value = t.t2_assignee;
        if (t.t2_alcohol && Array.isArray(t.t2_alcohol)) {
          document.querySelectorAll('input[name="t2_alc"]').forEach(cb => {
            cb.checked = t.t2_alcohol.includes(cb.value);
          });
        }
        if (t.group_traffic_essay && document.getElementById("group_traffic_essay")) {
          document.getElementById("group_traffic_essay").value = t.group_traffic_essay;
        }
      }
    } catch (e) {
      console.warn("載入小組暫存失敗:", e);
    }
  }
}

/** 計算 4-1 個人學習單成績與「不洩漏標準答案」之逐關診斷 */
function computeIndividualScoreAndDiagnostics() {
  let score = 0;
  const breakdownList = [];
  const stepResults = [];

  // 【關卡 1：安全車距的秘密】(20分)
  let s1 = 0;
  if (document.getElementById("q1_receptor").value === "眼睛") { s1 += 6; breakdownList.push("Q1受器辨識正確 (+6)"); }
  if (document.getElementById("q1_center").value === "大腦") { s1 += 7; breakdownList.push("Q1大腦中樞判斷正確 (+7)"); }
  if (document.getElementById("q1_effector").value === "腳部肌肉") { s1 += 7; breakdownList.push("Q1動器踩煞車正確 (+7)"); }
  score += s1;
  stepResults.push({ step: 1, label: "關卡 1（安全車距的秘密）", ok: s1 === 20 });

  // 【關卡 2：神經系統的組成】(20分)
  let s2 = 0;
  if (document.getElementById("q2_brain_class").value === "中樞神經系統" && document.getElementById("q2_brain_func").value === "指揮中心整合發布命令") {
    s2 += 6; breakdownList.push("Q2腦脊髓中樞正確 (+6)");
  }
  if (document.getElementById("q2_nerve_class").value === "周圍神經系統" && document.getElementById("q2_nerve_func").value === "傳遞訊息往返中樞與身體各部") {
    s2 += 6; breakdownList.push("Q2腦脊神經周圍正確 (+6)");
  }
  const q2Neu = Array.from(document.querySelectorAll('input[name="q2_neu"]:checked')).map(cb => cb.value);
  const q2Traps = ["骨質晶體", "無核紅血球"];
  const hasNeuTraps = q2Neu.some(item => q2Traps.includes(item));
  if (q2Neu.includes("神經細胞") && q2Neu.includes("細胞體與突起") && q2Neu.includes("傳遞電訊號") && !hasNeuTraps) {
    s2 += 8; breakdownList.push("Q2神經元特徵全對 (+8)");
  } else if (!hasNeuTraps && q2Neu.length >= 2) {
    s2 += 4; breakdownList.push("Q2神經元部分正確 (+4)");
  }
  score += s2;
  stepResults.push({ step: 2, label: "關卡 2（中樞與周圍神經）", ok: s2 === 20 });

  // 【關卡 3：意識行為傳導路徑】(20分)
  let s3 = 0;
  if (
    document.getElementById("p_receptor").value === "耳內聽覺受器" &&
    document.getElementById("p_sensory").value === "感覺神經元" &&
    document.getElementById("p_brain").value === "大腦" &&
    document.getElementById("p_spine").value === "脊髓" &&
    document.getElementById("p_motor").value === "運動神經元"
  ) {
    s3 += 12; breakdownList.push("Q3接電話完整路徑全對 (+12)");
  } else {
    let hit = 0;
    if (document.getElementById("p_receptor").value === "耳內聽覺受器") hit++;
    if (document.getElementById("p_sensory").value === "感覺神經元") hit++;
    if (document.getElementById("p_brain").value === "大腦") hit++;
    if (document.getElementById("p_spine").value === "脊髓") hit++;
    if (document.getElementById("p_motor").value === "運動神經元") hit++;
    if (hit >= 3) { s3 += hit * 2; breakdownList.push(`Q3接電話路徑部分正確 (+${hit*2})`); }
  }
  if (document.getElementById("q3_not_answer").value === "訊號止於大腦無下傳手部與脊髓") {
    s3 += 8; breakdownList.push("Q3不接電話路徑分析精準 (+8)");
  }
  score += s3;
  stepResults.push({ step: 3, label: "關卡 3（意識與反射路徑）", ok: s3 === 20 });

  // 【關卡 4：反應時間的測定】(20分)
  let s4 = 0;
  if (document.getElementById("q4_reaction_def").value === "刺激經神經傳遞至動器表現反應時間") {
    s4 += 5; breakdownList.push("Q4反應時間定義正確 (+5)");
  }
  if (document.getElementById("q4_diff_variation").value === "接尺反應" && document.getElementById("q4_time_compare").value === "大於") {
    s4 += 7; breakdownList.push("Q4接尺波動大且時間大於反射 (+7)");
  }
  const q4Rs = Array.from(document.querySelectorAll('input[name="q4_rs"]:checked')).map(cb => cb.value);
  if (q4Rs.includes("接尺屬意識大腦具學習經驗記憶") && q4Rs.includes("瞳孔反射中樞為腦幹不具意志學習") && q4Rs.includes("反射路徑極短穩定爭取生機") && !q4Rs.includes("接尺神經傳導速度慢百倍")) {
    s4 += 8; breakdownList.push("Q4圖表學習推理全對 (+8)");
  } else if (!q4Rs.includes("接尺神經傳導速度慢百倍") && q4Rs.length >= 2) {
    s4 += 4; breakdownList.push("Q4圖表推理部分正確 (+4)");
  }
  score += s4;
  stepResults.push({ step: 4, label: "關卡 4（反應時間測定）", ok: s4 === 20 });

  // 【關卡 5：交通安全跨領域素養】(20分)
  let s5 = 0;
  if (document.getElementById("q5_bio_factor").value === "預留神經傳導與反應時間距離" && document.getElementById("q5_phy_factor").value === "高速動能與煞車滑行距離") {
    s5 += 8; breakdownList.push("Q5車距物理與生物雙因素全對 (+8)");
  }
  if (document.getElementById("q5_distracted_result").value === "反應距離大幅拉長延誤煞車釀嚴重追撞") {
    s5 += 6; breakdownList.push("Q5分心反應距離倍增判斷正確 (+6)");
  }
  const pedestrianEssay = document.getElementById("q5_pedestrian_essay").value.trim();
  const pedestrianKeywords = ["受器", "專注", "眼睛", "耳朵", "大腦", "判斷", "手機", "意識", "轉頭", "觀察", "安全", "反應時間"];
  const hasKeywords = pedestrianKeywords.some(kw => pedestrianEssay.includes(kw));
  if (pedestrianEssay.length >= 25 && hasKeywords) {
    s5 += 6; breakdownList.push("Q5行人防禦神經機制簡答深刻 (+6)");
  } else if (pedestrianEssay.length >= 10) {
    s5 += 4; breakdownList.push("Q5行人簡答基本填寫 (+4)");
  }
  score += s5;
  stepResults.push({ step: 5, label: "關卡 5（交通安全素養）", ok: s5 === 20 });

  score = Math.min(100, score);
  return { score, breakdownList, stepResults, pedestrianEssay };
}

// ==================== 6. 客觀評分引擎與作答提交驗證 ====================
async function handleSubmitIndividual() {
  if (isUploading) return;
  const cls = document.getElementById("studentClass").value;
  const seat = document.getElementById("studentSeat").value;
  const name = document.getElementById("studentName").value.trim();

  if (!cls || !seat) {
    alert("⚠️ 請先在上方基本資料卡中選擇【班級】與【座號】！");
    document.getElementById("identityCard").scrollIntoView({ behavior: "smooth" });
    return;
  }

  const validChineseRegex = /^[\u4e00-\u9fa5]{2,5}$/;
  if (!validChineseRegex.test(name)) {
    alert("⚠️ 請填寫中文真實【姓名】（2~5 字，填寫錯誤將酌扣成績）！");
    document.getElementById("studentName").focus();
    return;
  }

  // 🔒 即時檢查老師是否已開啟【下課暫停收卷】
  await checkClassLockStatus(cls);
  if (isCurrentClassLocked) {
    alert(`🔒 老師目前暫停【${cls} 班】收卷（防下課偷抄鎖定中），請待上課老師開放後再提交！`);
    return;
  }

  // ☁️ 交卷前若尚未對齊本人的雲端進度，先靜默合併一次（空白不覆蓋先前已寫關卡）
  if (autoLoadedIdentityKey !== `${cls}|${seat}|${name}`) {
    await loadCloudDraft(true);
  }

  // 未完成關卡防呆提醒（引導改按「💾 暫存進度到雲端」，避免提早鎖定首交分數）
  updateStepperCheckmarks();
  const uncompleted = [];
  for (let s = 1; s <= 5; s++) {
    const btn = document.querySelector(`.step-btn[data-step="${s}"]`);
    if (btn && !btn.classList.contains("completed")) {
      uncompleted.push(`關卡 ${s}`);
    }
  }
  if (uncompleted.length > 0) {
    const confirmEarly = confirm(
      `⚠️ 系統偵測您還有以下關卡尚未完成：\n【 ${uncompleted.join("、 ")} 】\n\n💡 若本節課還沒教完，請按「取消」並改點上方的【💾 暫存進度到雲端】，下節課換平板也能接續寫！\n⚠️ 若確定現在就要提前「正式交卷」（首次成績將立即鎖定），請按「確定」。`
    );
    if (!confirmEarly) return;
  }

  // 🛡️ 彈出身分再次確認 Modal（絕不提前洩漏分數）
  const modal = document.getElementById("identityConfirmModal");
  if (modal) {
    document.getElementById("confirmClassDisplay").textContent = cls + " 班";
    document.getElementById("confirmSeatDisplay").textContent = seat;
    document.getElementById("confirmNameDisplay").textContent = name;
    modal.style.display = "flex";

    document.getElementById("btnConfirmModify").onclick = () => {
      modal.style.display = "none";
      document.getElementById("identityCard").scrollIntoView({ behavior: "smooth" });
      document.getElementById("studentClass").focus();
    };

    document.getElementById("btnConfirmSubmit").onclick = () => {
      modal.style.display = "none";
      executeFinalSubmitIndividual(cls, seat, name);
    };
    return;
  }

  executeFinalSubmitIndividual(cls, seat, name);
}

function executeFinalSubmitIndividual(cls, seat, name) {
  if (isUploading) return;
  // 雙軌防刷分提醒
  const existingSubmission = localStorage.getItem(STORAGE_KEY_SUBMIT_INDIV);
  if (existingSubmission) {
    try {
      const prev = JSON.parse(existingSubmission);
      const prevFirst = prev.firstScore !== undefined ? prev.firstScore : prev.score;
      const confirmOverwrite = confirm(
        `📝【訂正送出提醒】\n\n您已完成過首次正式交卷（首次鎖定成績：${prevFirst !== undefined ? prevFirst + ' 分' : '已鎖定'}）。\n\n✅ 系統鼓勵您訂正學習，但「首次正式成績」會永久保留不覆蓋；本次送出將另記為「訂正後成績」與重交次數供老師檢視。\n\n確定要送出本次訂正嗎？`
      );
      if (!confirmOverwrite) return;
    } catch (e) {}
  }

  const { score, breakdownList, stepResults, pedestrianEssay } = computeIndividualScoreAndDiagnostics();

  // 打包 Payload 送出（啟用雙軌首交鎖分 dualTrack: true）
  const payload = {
    sheetId: "4-1",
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
    essay: pedestrianEssay,
    detailData: saveIndividualDraft(),
    timestamp: new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
  };

  sendToGAS(payload, score, stepResults);
}

/** 🔍 送出前檢查本台平板的小組 9 項任務缺漏與認領組員狀態 */
function inspectLocalNervousGroupMissing(detail, members) {
  const d = detail || {};
  const centers = d.centers || {};
  const compare1 = d.compare1 || {};
  const compare2 = d.compare2 || {};
  const traffic = d.traffic || {};
  const memberSet = new Set(members || []);
  const claimedSeats = new Set();

  const specs = [
    { id: "A", label: "任務一-中樞A", src: centers.A || {}, fields: ["name", "func", "case"], assigneeKey: "assignee" },
    { id: "B", label: "任務一-中樞B", src: centers.B || {}, fields: ["name", "func", "case"], assigneeKey: "assignee" },
    { id: "C", label: "任務一-中樞C", src: centers.C || {}, fields: ["name", "func", "case"], assigneeKey: "assignee" },
    { id: "D", label: "任務一-中樞D", src: centers.D || {}, fields: ["name", "func", "case"], assigneeKey: "assignee" },
    { id: "比較表一", label: "任務二-比較表一", src: compare1, fields: ["con_center", "ref_center", "con_path", "ref_path", "con_time", "ref_time", "con_sign", "ref_sign"], assigneeKey: "assignee" },
    { id: "比較表二", label: "任務二-比較表二", src: compare2, fields: ["pull_center", "pull_order", "pain_center", "pain_order"], assigneeKey: "assignee" },
    { id: "安全車距", label: "任務三-安全車距", src: traffic, fields: ["t1_dist_calc", "t1_dist_reason"], assigneeKey: "t1_assignee" },
    { id: "酒駕分析", label: "任務三-酒駕分析", src: traffic, fields: ["t2_alcohol"], assigneeKey: "t2_assignee" },
    { id: "行動承諾", label: "任務三-行動承諾", src: traffic, fields: ["group_traffic_essay"], assigneeKey: null }
  ];

  const missingTasks = [];
  const filledWithoutAssignee = [];
  let filledAnyCount = 0;

  specs.forEach(sp => {
    const filledFields = sp.fields.filter(f => {
      const v = sp.src[f];
      return Array.isArray(v) ? v.length > 0 : String(v || "").trim() !== "";
    });
    const seat = sp.assigneeKey ? String(sp.src[sp.assigneeKey] || "").trim() : "";
    const validSeat = seat && memberSet.has(seat);
    if (validSeat) claimedSeats.add(seat);

    if (filledFields.length > 0) {
      filledAnyCount++;
      if (sp.assigneeKey && !validSeat) {
        filledWithoutAssignee.push(sp.label);
      }
    }

    if (filledFields.length === 0) {
      missingTasks.push(`${sp.label}(未填)`);
    } else if (filledFields.length < sp.fields.length) {
      missingTasks.push(`${sp.label}(有漏格)`);
    } else if (sp.assigneeKey && !validSeat) {
      missingTasks.push(`${sp.label}(未選認領組員)`);
    }
  });

  const unclaimedMembers = (members || []).filter(m => !claimedSeats.has(m));
  return {
    filledAnyCount,
    filledWithoutAssignee,
    missingTasks,
    unclaimedMembers,
    complete: missingTasks.length === 0 && unclaimedMembers.length === 0
  };
}

/** 小組模式提交與防呆驗證（含送出前缺漏項目逐條提醒） */
function handleSubmitGroup() {
  if (isUploading) return;
  const cls = document.getElementById("groupClass").value;
  const groupNum = document.getElementById("groupNum").value;
  const members = getSelectedGroupMembers();

  if (!cls || !groupNum) {
    alert("⚠️ 請先選擇【班級與組別】！");
    document.getElementById("identityCard").scrollIntoView({ behavior: "smooth" });
    return;
  }

  const groupSize = Number(document.getElementById("groupSize").value);
  if (members.length !== groupSize) {
    alert(`⚠️ 請填齊 ${groupSize} 位出席組員的座號。每位組員的座號都必須不同。`);
    document.getElementById("groupMembersSlot").scrollIntoView({ behavior: "smooth" });
    return;
  }

  const detailData = saveGroupDraft();
  const check = inspectLocalNervousGroupMissing(detailData, members);

  if (check.filledAnyCount === 0) {
    alert("⚠️ 您目前尚未填寫任何小組任務，請先完成至少一項任務再送出！");
    return;
  }

  if (check.filledWithoutAssignee.length > 0) {
    alert(
      `⚠️ 以下已填寫的任務尚未選擇「認領組員座號」：\n\n• ${check.filledWithoutAssignee.join("\n• ")}\n\n請先為這些任務選好認領的組員座號，系統才能正確記錄個人分工並計分喔！`
    );
    return;
  }

  // 📋 送出前彈出高對比「班級與第幾組」＋缺漏逐條再確認視窗（防手滑選錯組別佔走別組名額）
  const doFinalGroupSubmit = () => {
    const payload = {
      sheetId: "4-1",
      mode: "group",
      class: cls,
      studentClass: cls,
      seatOrGroup: groupNum,
      studentGroup: groupNum,
      nameOrMembers: members.join(", "),
      groupMembers: members.join(", "),
      score: 0,
      scoreBreakdown: [],
      essay: document.getElementById("group_traffic_essay").value.trim(),
      detailData: detailData,
      timestamp: new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
    };
    sendToGAS(payload, null);
  };

  openGroupIdentityConfirmModal(cls, groupNum, members, check, doFinalGroupSubmit);
}

/** 🧩 高對比小組送出前確認視窗（確認班級、第幾組、出席組員與缺漏明細） */
function openGroupIdentityConfirmModal(cls, groupNum, members, check, onConfirmed) {
  const modal = document.getElementById("groupIdentityConfirmModal");
  if (!modal) {
    if (confirm(`請確認：${cls} 班 第 ${groupNum} 組（組員：${members.join("、")}），確定送出嗎？`)) onConfirmed();
    return;
  }
  document.getElementById("confirmGroupClassDisplay").textContent = cls;
  document.getElementById("confirmGroupNumDisplay").textContent = groupNum;
  document.getElementById("confirmGroupMembersDisplay").textContent = members.join("、") + " 號";

  const box = document.getElementById("confirmGroupCheckBox");
  if (check.complete) {
    box.innerHTML = `<div style="padding:10px 12px; background:#ecfdf5; border:1.5px solid #86efac; border-radius:10px; color:#065f46; font-weight:700;">🌟 本台平板已填齊全部 9 項小組任務且全員皆有認領！</div>`;
  } else {
    box.innerHTML = `
      <div style="padding:10px 12px; background:#fffbeb; border:1.5px solid #f59e0b; border-radius:10px; color:#92400e;">
        <div style="font-weight:800; margin-bottom:4px;">⚠️ 本台平板目前尚有缺漏（共 ${check.missingTasks.length} 項）：</div>
        ${check.missingTasks.length ? `<div style="margin-bottom:4px;">• ${check.missingTasks.join("<br>• ")}</div>` : ""}
        ${check.unclaimedMembers.length ? `<div style="font-weight:800;">👤 本台尚未認領組員：${check.unclaimedMembers.join("、")} 號</div>` : ""}
        <div style="margin-top:6px; font-size:0.82rem; color:#78350f;">
          💡 若缺題是由「同組他台平板」負責，可直接按確認送出（系統會自動合併並回報全組缺漏）；若全組共用同一台平板，建議先回去補齊！
        </div>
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

// ==================== 6.5 🌐 跨平板即時雲端小組名單偵測（自動帶入組員＋偵測是否已在別組） ====================
let cloudRosterCache = { cls: "", fetchedAt: 0, groups: [] };

async function fetchCloudGroupRoster(cls, forceRefresh = false) {
  if (!cls || !GAS_URL || GAS_URL === "YOUR_GAS_EXEC_URL") return [];
  const now = Date.now();
  if (!forceRefresh && cloudRosterCache.cls === cls && now - cloudRosterCache.fetchedAt < 6000) {
    return cloudRosterCache.groups;
  }
  try {
    const res = await fetch(`${GAS_URL}?action=getGroupRoster&sheetId=4-1&studentClass=${encodeURIComponent(cls)}`);
    const data = await res.json();
    if (data && data.status === "success" && Array.isArray(data.groups)) {
      cloudRosterCache = { cls, fetchedAt: Date.now(), groups: data.groups };
      return data.groups;
    }
  } catch (e) {}
  return cloudRosterCache.cls === cls ? cloudRosterCache.groups : [];
}

function applyCloudGroupToForm(targetGroupNum, membersList) {
  const gNumEl = document.getElementById("groupNum");
  const gSizeEl = document.getElementById("groupSize");
  if (gNumEl && targetGroupNum) gNumEl.value = String(targetGroupNum);
  const validCount = Math.min(6, Math.max(3, membersList.length));
  const curSelects = document.querySelectorAll(".member-seat-select");
  if (gSizeEl) gSizeEl.value = String(validCount);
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

  const groups = await fetchCloudGroupRoster(cls, forceRefresh);
  if (!groups || groups.length === 0) {
    banner.classList.add("hidden");
    return;
  }

  // 1. 優先偵測：本台輸入的組員座號，是否「已經登記在同班另一組」？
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
          <div>該組已登記組員：<b>${(g.members || []).join("、")} 號</b>（目前已完成 ${g.completedTasks ?? 0}/${g.totalTasks ?? 9} 項${g.missingTasks && g.missingTasks.length ? `｜尚缺：${g.missingTasks.slice(0, 3).join("、")}` : "｜已全齊"}）</div>
          <div style="margin-top:8px; display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
            <button type="button" onclick="applyCloudGroupToForm('${g.groupNum}', ${memJson})" style="padding:6px 12px; border:none; border-radius:8px; background:#d97706; color:#fff; font-weight:800; cursor:pointer;">
              🔄 我就是第 ${g.groupNum} 組（一鍵切換並帶入全組座號）
            </button>
            <span style="font-size:0.82rem;">若先前不小心選錯成第 ${g.groupNum} 組，請通知老師從儀表板一鍵搬移或刪除！</span>
          </div>
        `;
        return;
      }
    }
  }

  // 2. 偵測目前選中的組別是否已有雲端紀錄
  if (selectedGroup) {
    const existing = groups.find(g => String(g.groupNum) === String(selectedGroup));
    if (existing) {
      const existingMems = Array.isArray(existing.members) ? existing.members.filter(Boolean) : [];
      if (existingMems.length < 3) {
        banner.classList.add("hidden");
        return;
      }
      // 情況 2A：本台尚未填任何組員座號 -> 自動從雲端帶入全組座號，免重打！
      if (selectedMembers.length === 0) {
        applyCloudGroupToForm(existing.groupNum, existingMems);
        return;
      }
      // 情況 2B：本台選的組員與雲端該組組員「完全對齊」 -> 顯示即時進度與尚缺清單
      const sameSorted = JSON.stringify([...selectedMembers].sort()) === JSON.stringify([...existingMems].sort());
      if (sameSorted) {
        banner.classList.remove("hidden");
        banner.style.background = existing.complete ? "#ecfdf5" : "#eff6ff";
        banner.style.border = existing.complete ? "1.5px solid #4ade80" : "1.5px solid #93c5fd";
        banner.style.color = existing.complete ? "#065f46" : "#1e40af";
        banner.innerHTML = existing.complete
          ? `✅ <strong>已同步雲端【${cls} 班 第 ${existing.groupNum} 組】</strong>（組員：${existingMems.join("、")} 號）：全部 9 項任務已全數完成（得分 ${existing.score ?? 0} 分）！`
          : `✅ <strong>已同步雲端【${cls} 班 第 ${existing.groupNum} 組】</strong>（組員：${existingMems.join("、")} 號｜已完成 ${existing.completedTasks ?? 0}/9 項）：<br>
             ${(existing.missingTasks || []).length ? `📌 <strong>全組目前還缺：</strong>${existing.missingTasks.join("、")}` : ""}
             ${(existing.unclaimedMembers || []).length ? `<br>👤 <strong>尚未認領題目的組員：</strong>${existing.unclaimedMembers.join("、")} 號` : ""}`;
        return;
      }
      // 情況 2B-2：學生選到一半（已選座號都在該組名單內）-> 友善一鍵補齊，不亮紅燈嚇人！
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
            <button type="button" onclick="applyCloudGroupToForm('${selectedGroup}', ${memJsonSub})" style="padding:6px 12px; border:none; border-radius:8px; background:#2563eb; color:#fff; font-weight:800; cursor:pointer;">
              📥 一鍵補齊全組座號（${existingMems.join("、")} 號）
            </button>
          </div>
        `;
        return;
      }
      // 情況 2C：本台組員與雲端已登記該組的組員「不同」 -> 立刻亮紅字警告，防誤佔／互相卡住！
      banner.classList.remove("hidden");
      banner.style.background = "#fef2f2";
      banner.style.border = "2px solid #ef4444";
      banner.style.color = "#991b1b";
      const memJson2 = JSON.stringify(existingMems).replace(/"/g, "&quot;");
      banner.innerHTML = `
        <div style="font-weight:900; margin-bottom:4px;">🚫 衝突警示：${cls} 班 第 ${selectedGroup} 組目前已由【${existingMems.join("、")} 號】登記！</div>
        <div>• 如果您就是這組的成員（剛剛少選或選錯組員座號），請點下方按鈕自動對齊名單；<br>• 如果那是<strong>別組同學誤選了您們的組號</strong>，請立刻通知老師從儀表板點開「第 ${selectedGroup} 組」一鍵搬移或刪除！</div>
        <div style="margin-top:8px;">
          <button type="button" onclick="applyCloudGroupToForm('${selectedGroup}', ${memJson2})" style="padding:6px 12px; border:none; border-radius:8px; background:#dc2626; color:#fff; font-weight:800; cursor:pointer;">
            📥 我是同組成員，自動套用雲端名單（${existingMems.join("、")} 號）
          </button>
        </div>
      `;
      return;
    }
  }

  banner.classList.add("hidden");
}

// ==================== 7. 後端 GAS 傳送（支援雙軌首交鎖分、下課鎖定與不露正解診斷） ====================
async function sendToGAS(payload, score, stepResults) {
  if (isUploading) return;
  isUploading = true;
  resultMode = payload.mode;
  const isIndividual = payload.mode === "individual";
  const submitButton = document.getElementById(isIndividual ? "btnConfirmSubmit" : "btnSubmitGroup");
  const modalButtons = [document.getElementById("btnModalClose"), document.getElementById("btnModalFreshStudent")];
  const buttons = [submitButton, ...modalButtons].filter(Boolean);
  buttons.forEach(button => { button.disabled = true; });

  const status = document.getElementById("scoreStatus");
  const details = document.getElementById("resultDetailsBox");
  const identity = `${payload.class} 班 ${payload.seatOrGroup} ｜ ${payload.nameOrMembers}`;
  const uploading = "⏳ 成績上傳中，請勿關閉視窗...";
  const submitLabel = submitButton && (submitButton.querySelector(".btn-text") || submitButton);
  const originalLabel = submitLabel?.textContent;
  if (submitLabel) submitLabel.textContent = uploading;
  document.getElementById("scoreVal").textContent = score ?? "—";
  status.textContent = uploading;

  // 🙈 防抄襲診斷：只提示哪幾關有錯、絕不印出標準答案文字
  let diagHtml = "";
  if (isIndividual && Array.isArray(stepResults) && stepResults.length > 0) {
    const wrongSteps = stepResults.filter(r => !r.ok);
    if (wrongSteps.length === 0) {
      diagHtml = `<div style="margin-top:8px; padding:8px 10px; background:#ecfdf5; border:1px solid #a7f3d0; border-radius:8px; color:#065f46; font-weight:700;">🌟 太棒了！全部 5 個關卡皆已達標！</div>`;
    } else {
      diagHtml = `
        <div style="margin-top:8px; padding:8px 10px; background:#fffbeb; border:1px solid #fde68a; border-radius:8px; color:#92400e; font-size:0.88rem; line-height:1.55;">
          <strong>🔎 自主訂正方向提示（不直接顯示答案，請回頭再思考）：</strong><br>
          ${wrongSteps.map(w => `• ${w.label} 尚有錯誤或漏勾`).join("<br>")}
        </div>
      `;
    }
  }

  details.innerHTML = `
    <div><strong>作答模式：</strong>${isIndividual ? "個人學習單" : "小組學習單"} ｜ ${identity}</div>
    ${diagHtml}
    <div id="gasReceiptLine" style="margin-top:8px; color:#7c3aed;">正在建立加密通道送出作答數據...</div>
  `;
  document.getElementById("resultModal").classList.remove("hidden");
  const inlineShortcut = document.getElementById(isIndividual ? "btnNextStudentInline" : "btnNextGroupInline");
  if (inlineShortcut) inlineShortcut.classList.remove("hidden");

  const controller = new AbortController();
  const timeout = isIndividual ? setTimeout(() => controller.abort(), 25000) : null;
  try {
    if (!isIndividual) {
      const submit = async () => {
        const request = new AbortController();
        const requestTimeout = setTimeout(() => request.abort(), 25000);
        try {
          const response = await fetch(GAS_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify(payload),
            signal: request.signal
          });
          if (!response.ok) throw new Error("上傳連線失敗");
          return await response.json();
        } finally {
          clearTimeout(requestTimeout);
        }
      };
      let result = await submit();
      while (result.status === "conflict") {
        if (!confirm("本組已提交 " + result.tasks.join("、") + "。確定更新這些任務嗎？")) {
          status.textContent = "已取消更新，這次答案仍在本機暫存。";
          return;
        }
        payload.confirmedRevision = result.revision;
        result = await submit();
      }
      if (result.status === "member_in_other_group") {
        status.textContent = "⚠️ 偵測到組員已在同班其他組別，本次未送出！";
        const line = document.getElementById("gasReceiptLine");
        if (line) {
          line.innerHTML = `<div style="padding:10px 12px; background:#fef2f2; border:1.5px solid #ef4444; border-radius:8px; color:#991b1b; font-weight:700; white-space:pre-line; line-height:1.6;">${result.message}</div>`;
        }
        checkCloudGroupRosterAndWarn(true);
        return;
      }
      if (result.status === "error" || result.verifiedInSheet === false) {
        document.getElementById("scoreVal").textContent = "❌";
        status.textContent = "⚠️ 雲端回讀驗證失敗！尚未入帳，請立刻再按一次送出！";
        const line = document.getElementById("gasReceiptLine");
        if (line) {
          line.innerHTML = `<div style="padding:10px 12px; background:#fef2f2; border:2px solid #ef4444; border-radius:8px; color:#991b1b; font-weight:800; white-space:pre-line; line-height:1.6;">${result.message || "雲端試算表未能確認寫入成功，請重新送出或截圖通知老師手動補登！"}</div>`;
        }
        return;
      }
      if (result.status !== "success") {
        status.textContent = result.message || "未能儲存，請向老師確認。";
        const line = document.getElementById("gasReceiptLine");
        if (line && result.message) {
          line.innerHTML = `<div style="padding:10px 12px; background:#fef2f2; border:1.5px solid #ef4444; border-radius:8px; color:#991b1b; font-weight:700; white-space:pre-line; line-height:1.6;">${result.message}</div>`;
        }
        checkCloudGroupRosterAndWarn(true);
        return;
      }
      checkCloudGroupRosterAndWarn(true);
      document.getElementById("scoreVal").textContent = (result.recordedScore !== null && result.recordedScore !== undefined) ? result.recordedScore : "—";
      const line = document.getElementById("gasReceiptLine");
      const verifiedBadgeHtml = result.verifiedInSheet === true
        ? `<div style="margin-bottom:6px; padding:6px 10px; background:#dcfce7; border:1px solid #4ade80; border-radius:8px; color:#166534; font-weight:800; font-size:0.84rem;">☁️ 雲端試算表回讀驗證已入帳｜回執：${result.receiptId || "OK"}｜已存 ${result.verifiedTaskCount ?? "?"}/${result.totalTaskCount ?? 9} 項</div>`
        : "";
      if (result.complete) {
        status.textContent = "🎉 小組 9 項任務全數完成！本組得分已登錄。";
        if (line) {
          line.innerHTML = `${verifiedBadgeHtml}<div style="padding:8px 10px; background:#ecfdf5; border:1px solid #a7f3d0; border-radius:8px; color:#065f46; font-weight:700;">✅ 本組已全員認領並完成全部 9 項任務！${result.breakdown && result.breakdown.length ? '<br>' + result.breakdown.join("、") : ''}</div>`;
        }
      } else {
        const missTasks = Array.isArray(result.missingTasks) ? result.missingTasks : [];
        const missMembers = Array.isArray(result.unclaimedMembers) ? result.unclaimedMembers : [];
        status.textContent = `⚠️ 本組答案已存檔（目前得分 ${result.recordedScore ?? 0} 分），但尚有缺漏未全齊！`;
        if (line) {
          line.innerHTML = `${verifiedBadgeHtml}
            <div style="padding:10px 12px; background:#fffbeb; border:1.5px solid #f59e0b; border-radius:8px; color:#92400e; font-weight:700; line-height:1.6;">
              ⚠️ <strong>請補齊以下缺漏後再按一次「送出本次小組作答」（同組他台平板亦可補交）：</strong><br>
              ${missTasks.length ? `• <strong>尚缺任務：</strong>${missTasks.join("、")}<br>` : ""}
              ${missMembers.length ? `• <strong>尚未認領任何題目的組員座號：</strong>${missMembers.join("、")} 號<br>` : ""}
              ${(!missTasks.length && !missMembers.length) ? "• 請檢查是否尚有未填寫之欄位" : ""}
            </div>
          `;
        }
      }
      localStorage.setItem(STORAGE_KEY_SUBMIT_GROUP, JSON.stringify({ timestamp: payload.timestamp, score: result.recordedScore, target: identity }));
      return;
    }
    const response = await fetch(GAS_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    if (!response.ok) throw new Error("上傳連線失敗");
    const result = await response.json();
    const line = document.getElementById("gasReceiptLine");

    if (result.status === "locked") {
      isCurrentClassLocked = true;
      updateClassLockBanner(payload.class);
      document.getElementById("scoreVal").textContent = "🔒";
      status.textContent = "🔒 目前非開放交卷時段，未計入送出！";
      if (line) {
        line.innerHTML = `<div style="padding:8px; background:#fef2f2; border:1px solid #fca5a5; border-radius:8px; color:#991b1b; font-weight:800;">${result.message || "老師目前已暫停收卷，請待上課開放後再送出！"}</div>`;
      }
      return;
    }

    if (result.status !== "success") {
      status.textContent = result.message || "未能儲存，請向老師確認。";
      return;
    }

    const lockedFirst = typeof result.firstScore === "number" ? result.firstScore : (result.recordedScore ?? score);
    const latestMergedScore = typeof result.latestScore === "number" ? result.latestScore : (result.recordedScore ?? score);
    document.getElementById("scoreVal").textContent = latestMergedScore;
    if (result.mergedFromCloud && result.mergedAnswers) {
      try {
        const curLocal = JSON.parse(localStorage.getItem(STORAGE_KEY_INDIV) || "{}");
        const mergedRes = mergeIndividualDraftObjects(result.mergedAnswers, curLocal);
        mergedRes.merged.class = payload.class;
        mergedRes.merged.seat = payload.seatOrGroup;
        mergedRes.merged.name = payload.nameOrMembers;
        localStorage.setItem(STORAGE_KEY_INDIV, JSON.stringify(mergedRes.merged));
        loadSavedData();
        applyLockedClassFromUrl();
        updateStepperCheckmarks();
      } catch (e) {}
    }
    const mergeBadgeHtml = result.mergedFromCloud
      ? `<div style="margin-bottom:6px; padding:7px 10px; background:#ecfdf5; border:1px solid #6ee7b7; border-radius:8px; color:#065f46; font-weight:700; font-size:0.86rem;">☁️ 系統已自動合併您先前寫過的關卡（補回 ${result.preservedCount || 0} 個欄位），已依完整作答重新計分！</div>`
      : "";
    localStorage.setItem(STORAGE_KEY_SUBMIT_INDIV, JSON.stringify({
      timestamp: payload.timestamp,
      score: latestMergedScore,
      firstScore: lockedFirst,
      submitCount: result.submitCount || 1,
      target: `${payload.class}班 ${payload.seatOrGroup}`
    }));
    updateReadyToSubmitBanner(false);

    if (result.isRevision) {
      status.textContent = `📝 訂正已登錄！（首次成績鎖定 ${result.firstScore} 分）`;
      if (line) {
        line.innerHTML = `${mergeBadgeHtml}
          <div style="padding:8px 10px; background:#eff6ff; border:1px solid #bfdbfe; border-radius:8px; color:#1e40af; font-weight:700; line-height:1.5;">
            🔒 <strong>首次正式成績（已鎖定不覆蓋）：</strong>${result.firstScore} 分<br>
            ✏️ <strong>本次訂正成績（第 ${result.submitCount} 次）：</strong>${result.latestScore} 分（已同步給老師檢視）
          </div>
        `;
      }
    } else {
      status.textContent = `🎉 首次正式交卷成功！成績（${lockedFirst} 分）已登錄鎖定`;
      if (line) {
        line.innerHTML = `${mergeBadgeHtml}<div style="color:#059669; font-weight:700;"><strong>雲端回執：</strong>${result.message || "成績上傳成功"} (${new Date().toLocaleTimeString()})</div>`;
      }
    }
  } catch {
    status.textContent = "⚠️ 無法確認上傳結果。請保留此畫面，向老師核對分數後再決定是否重送。";
  } finally {
    clearTimeout(timeout);
    isUploading = false;
    buttons.forEach(button => { button.disabled = false; });
    if (submitLabel) submitLabel.textContent = originalLabel;
  }
}

// ==================== 8. 防呆與離頁守護機制 ====================
function initExitGuard() {
  window.addEventListener("pagehide", flushAutoSave);
  window.addEventListener("beforeunload", (event) => {
    if (isResetting) return;
    flushAutoSave();
    const isIndividual = currentMode === "individual";
    const draft = localStorage.getItem(isIndividual ? STORAGE_KEY_INDIV : STORAGE_KEY_GROUP);
    const submitted = localStorage.getItem(isIndividual ? STORAGE_KEY_SUBMIT_INDIV : STORAGE_KEY_SUBMIT_GROUP);
    if (isUploading || (draft && !submitted)) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
}

function showToast(msg) {
  const toast = document.getElementById("cyberToast");
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add("show");
  setTimeout(() => {
    toast.classList.remove("show");
  }, 2200);
}


// ==================== 9. 接尺 vs 瞳孔反應時間圖表動態渲染 ====================
function initReactionChart() {
  const inputs = [
    document.getElementById("rulerVal1"),
    document.getElementById("rulerVal2"),
    document.getElementById("rulerVal3"),
    document.getElementById("rulerVal4"),
    document.getElementById("rulerVal5")
  ];

  inputs.forEach((input) => {
    if (input) {
      input.addEventListener("input", renderReactionChart);
      input.addEventListener("change", renderReactionChart);
    }
  });

  document.getElementById("restoreRulerExample").addEventListener("click", () => {
    inputs.forEach(input => { input.value = input.defaultValue; });
    renderReactionChart();
    triggerAutoSave();
  });

  renderReactionChart();
}

function renderReactionChart() {
  const r1 = parseFloat(document.getElementById("rulerVal1")?.value) || 0.32;
  const r2 = parseFloat(document.getElementById("rulerVal2")?.value) || 0.27;
  const r3 = parseFloat(document.getElementById("rulerVal3")?.value) || 0.23;
  const r4 = parseFloat(document.getElementById("rulerVal4")?.value) || 0.20;
  const r5 = parseFloat(document.getElementById("rulerVal5")?.value) || 0.18;

  const rulerData = [r1, r2, r3, r4, r5];
  // 人工設定的教學比較線，非實驗量測
  const pupilData = [0.08, 0.08, 0.08, 0.08, 0.08];

  const xCoords = [100, 195, 290, 385, 480];
  // Y 軸 0.00s 處在 y=195, 0.50s 處在 y=35（每 0.1s 佔 32px）
  const getY = (val) => {
    const clamped = Math.max(0, Math.min(0.50, val));
    return 195 - (clamped / 0.50) * 160;
  };

  // 1. 構建接尺折線與漸層區域
  let lineD = "";
  let areaD = `M ${xCoords[0]} 195 `;
  rulerData.forEach((val, idx) => {
    const x = xCoords[idx];
    const y = getY(val);
    if (idx === 0) {
      lineD += `M ${x} ${y} `;
    } else {
      lineD += `L ${x} ${y} `;
    }
    areaD += `L ${x} ${y} `;
  });
  areaD += `L ${xCoords[xCoords.length - 1]} 195 Z`;

  const rulerLine = document.getElementById("chartRulerLine");
  const rulerArea = document.getElementById("chartRulerArea");
  if (rulerLine) rulerLine.setAttribute("d", lineD);
  if (rulerArea) rulerArea.setAttribute("d", areaD);

  // 2. 構建瞳孔反射水平線 (恆定 0.08s)
  let pupilD = "";
  pupilData.forEach((val, idx) => {
    const x = xCoords[idx];
    const y = getY(val);
    if (idx === 0) {
      pupilD += `M ${x} ${y} `;
    } else {
      pupilD += `L ${x} ${y} `;
    }
  });
  const pupilLine = document.getElementById("chartPupilLine");
  if (pupilLine) pupilLine.setAttribute("d", pupilD);

  // 3. 渲染圓點與數值標籤
  const rulerDotsG = document.getElementById("chartRulerDots");
  const pupilDotsG = document.getElementById("chartPupilDots");

  if (rulerDotsG) {
    let dotsHtml = "";
    rulerData.forEach((val, idx) => {
      const x = xCoords[idx];
      const y = getY(val);
      dotsHtml += `
        <circle cx="${x}" cy="${y}" r="5" fill="#7c3aed" stroke="#ffffff" stroke-width="2"/>
        <text x="${x}" y="${y - 9}" font-size="10" font-weight="700" fill="#6d28d9" text-anchor="middle">${val.toFixed(2)}s</text>
      `;
    });
    rulerDotsG.innerHTML = dotsHtml;
  }

  if (pupilDotsG) {
    let dotsHtml = "";
    pupilData.forEach((val, idx) => {
      const x = xCoords[idx];
      const y = getY(val);
      dotsHtml += `
        <circle cx="${x}" cy="${y}" r="4" fill="#ea580c" stroke="#ffffff" stroke-width="1.5"/>
        <text x="${x}" y="${y + 16}" font-size="9" font-weight="700" fill="#c2410c" text-anchor="middle">${val.toFixed(2)}s</text>
      `;
    });
    pupilDotsG.innerHTML = dotsHtml;
  }
}

// ==================== 10. 跑班推車防呆核心函式 (超時/門禁/換人清空) ====================
function clearWorksheetDraft(mode) {
  const isIndividual = mode === "individual";
  const draftKey = isIndividual ? STORAGE_KEY_INDIV : STORAGE_KEY_GROUP;
  localStorage.removeItem(draftKey);
  localStorage.removeItem(draftKey + "_UPDATED_AT");
  localStorage.removeItem(isIndividual ? STORAGE_KEY_SUBMIT_INDIV : STORAGE_KEY_SUBMIT_GROUP);
  if (!isIndividual) localStorage.removeItem("BIO_ACTIVE_GROUP_TAB_4_1");
}

function checkBioSessionTimeout() {
  const legacyTime = localStorage.getItem("BIO_4_1_LAST_TIMESTAMP");
  for (const [mode, draftKey] of [["individual", STORAGE_KEY_INDIV], ["group", STORAGE_KEY_GROUP]]) {
    const lastTime = Number(localStorage.getItem(draftKey + "_UPDATED_AT") || legacyTime);
    if (lastTime && Date.now() - lastTime > 40 * 60 * 1000) clearWorksheetDraft(mode);
  }
}

function checkBioStudentIdentityAndStatus() {
  if (currentMode === "group") {
    const groupSubRaw = localStorage.getItem(STORAGE_KEY_SUBMIT_GROUP);
    if (groupSubRaw) {
      try {
        const sub = JSON.parse(groupSubRaw);
        showBioIdentityModal(sub.target || '先前小組', true, "group");
        return;
      } catch(e) {}
    }
    const groupRaw = localStorage.getItem(STORAGE_KEY_GROUP);
    if (groupRaw) {
      try {
        const gd = JSON.parse(groupRaw);
        if (gd.class && gd.groupNum) {
          const mStr = Array.isArray(gd.members) && gd.members.length ? `（組員：${gd.members.join('、')}）` : '';
          showBioIdentityModal(`${gd.class} 班 第 ${gd.groupNum} 組 ${mStr}`.trim(), false, "group");
        }
      } catch(e) {}
    }
    return;
  }

  const indivRaw = localStorage.getItem(STORAGE_KEY_INDIV);
  const submittedRaw = localStorage.getItem(STORAGE_KEY_SUBMIT_INDIV);
  
  if (submittedRaw) {
    try {
      const sub = JSON.parse(submittedRaw);
      showBioIdentityModal(sub.target || '先前同學', true, "individual");
      return;
    } catch(e) {}
  }

  if (indivRaw) {
    try {
      const d = JSON.parse(indivRaw);
      if (d.class && d.seat && d.name) {
        showBioIdentityModal(d.class + ' 班 ' + d.seat + ' 號 ' + d.name, false, "individual");
        return;
      }
    } catch(e) {}
  }

  // 若個人區無資料但小組區留存舊資料，同樣提醒確認清空避免干擾
  const groupSubRaw = localStorage.getItem(STORAGE_KEY_SUBMIT_GROUP);
  const groupRaw = localStorage.getItem(STORAGE_KEY_GROUP);
  if (groupSubRaw) {
    try {
      const sub = JSON.parse(groupSubRaw);
      showBioIdentityModal(`【小組】${sub.target || '先前小組'}`, true, "group");
      return;
    } catch(e) {}
  }
  if (groupRaw) {
    try {
      const gd = JSON.parse(groupRaw);
      if (gd.class && gd.groupNum) {
        showBioIdentityModal(`【小組】${gd.class} 班 第 ${gd.groupNum} 組`, false, "group");
      }
    } catch(e) {}
  }
}

function showBioIdentityModal(studentDesc, isSubmitted, targetMode = "individual") {
  const isGroup = targetMode === "group";
  let modal = document.getElementById('bioIdentityModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'bioIdentityModal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,0.85);backdrop-filter:blur(6px);z-index:9999;display:flex;align-items:center;justify-content:center;padding:1.2rem;';
    document.body.appendChild(modal);
  }

  modal.innerHTML = `
    <div style="background:#fff;border-radius:24px;max-width:500px;width:100%;padding:2rem;text-align:center;box-shadow:0 25px 50px -12px rgba(0,0,0,0.3);border-top:6px solid #7c3aed;">
      <div style="font-size:3rem;margin-bottom:0.4rem;">👋</div>
      <h2 style="font-size:1.4rem;font-weight:900;color:#0f172a;margin-bottom:0.3rem;">請確認作答身分</h2>
      <p style="color:#64748b;font-size:0.95rem;margin-bottom:1.2rem;">${isGroup ? '本平板留存上一組的小組作答紀錄：' : '本平板留存上一位同學的作答紀錄：'}</p>
      
      <div style="background:#f5f3ff;border:2px dashed #c4b5fd;border-radius:14px;padding:1.1rem;margin-bottom:1.5rem;">
        <span style="font-size:1.25rem;font-weight:900;color:#6d28d9;" id="bioPreviousStudent"></span>
        <div style="font-size:0.85rem;color:#7c3aed;margin-top:0.3rem;">
          ${isSubmitted ? (isGroup ? '📡 該組已送出小組作答' : '📡 該生已送出交卷請求') : (isGroup ? '📝 該組尚有填寫中之草稿' : '📝 該生尚有填寫中之草稿')}
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:0.75rem;">
        <button type="button" onclick="document.getElementById('bioIdentityModal').remove()" style="padding:0.85rem;background:#7c3aed;color:#fff;font-weight:800;border:none;border-radius:12px;font-size:1rem;cursor:pointer;">
          ${isGroup ? '🙋‍♂️ 我們就是這一組（繼續作答/檢視）' : '🙋‍♂️ 我就是該位同學（繼續作答/檢視）'}
        </button>
        <button type="button" id="btnIdentityFresh" style="padding:0.85rem;background:#fee2e2;color:#dc2626;font-weight:800;border:1.5px solid #fca5a5;border-radius:12px;font-size:0.95rem;cursor:pointer;">
          ${isGroup ? '🔄 不是本組（一鍵清空上一組，開始全新作答）' : '🔄 不是我，我是新同學（清空上一位，開始全新作答）'}
        </button>
      </div>
    </div>
  `;
  modal.querySelector("#bioPreviousStudent").textContent = studentDesc;
  modal.querySelector("#btnIdentityFresh").onclick = () => startFreshBioQuiz(targetMode, true);
}

function startFreshBioQuiz(mode, skipConfirm = false) {
  if (isUploading || !mode) return;
  if (!skipConfirm && !confirm("開始全新作答？這將清除本次作答模式的本地暫存資料。")) return;
  isResetting = true;
  if (currentMode !== mode) flushAutoSave();
  clearTimeout(autoSaveTimer);
  autoSaveTimer = null;
  clearWorksheetDraft(mode);
  localStorage.setItem("BIO_ACTIVE_MODE_4_1", mode);
  if (lockedClassFromUrl) {
    window.location.href = `${window.location.pathname}?class=${encodeURIComponent(lockedClassFromUrl)}`;
  } else {
    location.reload();
  }
}

// ==================== 11. 派卷鎖班、選項隨機洗牌、跨節雲端暫存/載入、下課鎖定檢查 ====================

function applyLockedClassFromUrl() {
  if (!lockedClassFromUrl) return;
  [document.getElementById("studentClass"), document.getElementById("groupClass")].forEach(clsSel => {
    if (clsSel && Array.from(clsSel.options).some(o => o.value === lockedClassFromUrl)) {
      clsSel.value = lockedClassFromUrl;
      clsSel.disabled = true;
      clsSel.style.background = "#f3e8ff";
      clsSel.style.color = "#5b21b6";
      clsSel.style.fontWeight = "800";
      clsSel.style.cursor = "not-allowed";
    }
  });
  const badge = document.getElementById("lockedClassBadge");
  if (badge) {
    badge.textContent = `🔒 本節鎖定 ${lockedClassFromUrl}`;
    badge.classList.remove("hidden");
  }
}

/** 🎲 選項隨機洗牌（防止偷瞄隔壁螢幕位置照抄，在載入暫存前執行故不影響還原） */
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

  document.querySelectorAll("#individualModeContainer .checkbox-grid, #individualModeContainer .radio-group").forEach(group => {
    shuffleChildren(group, el => el.tagName === "LABEL");
  });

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

/** 🔒 查詢當前班級是否處於「下課暫停收卷」鎖定狀態（同時偵測新版 Code.gs） */
async function checkClassLockStatus(cls) {
  if (!cls || !GAS_URL || GAS_URL === "YOUR_GAS_EXEC_URL") return;
  try {
    const res = await fetch(`${GAS_URL}?action=getClassLock&sheetId=4-1&studentClass=${encodeURIComponent(cls)}`);
    const data = await res.json();
    if (data && data.status === "success" && typeof data.isLocked === "boolean") {
      isCloudDraftSupported = true;
      isCurrentClassLocked = data.isLocked;
      updateClassLockBanner(cls);
    } else {
      isCloudDraftSupported = false;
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

function isIndividualFieldNonEmpty(val, key) {
  if (Array.isArray(val)) {
    if (key === "rulerValues") {
      if (val.length !== 5) return false;
      return JSON.stringify(val.map(v => String(v).trim())) !== JSON.stringify(DEFAULT_RULER_VALUES_4_1);
    }
    return val.length > 0;
  }
  return val !== null && val !== undefined && String(val).trim() !== "";
}

function countIndividualAnsweredFields(obj) {
  if (!obj || typeof obj !== "object") return 0;
  return Object.keys(obj).filter(k => k !== "class" && k !== "seat" && k !== "name" && isIndividualFieldNonEmpty(obj[k], k)).length;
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
    if (k === "rulerValues") {
      if (Array.isArray(local[k]) && local[k].length > 0) {
        const localCustom = isIndividualFieldNonEmpty(local[k], k);
        const cloudCustom = isIndividualFieldNonEmpty(merged[k], k);
        if (localCustom || !cloudCustom) {
          merged[k] = local[k].slice();
        } else {
          restoredKeys.push(k);
        }
      }
      return;
    }
    const localFilled = isIndividualFieldNonEmpty(local[k], k);
    const cloudFilled = isIndividualFieldNonEmpty(merged[k], k);
    if (localFilled) {
      merged[k] = Array.isArray(local[k]) ? local[k].slice() : local[k];
    } else if (cloudFilled) {
      restoredKeys.push(k);
    } else if (!(k in merged)) {
      merged[k] = local[k];
    }
  });
  Object.keys(base).forEach(k => {
    if (k !== "class" && k !== "seat" && k !== "name" && isIndividualFieldNonEmpty(base[k], k) && !isIndividualFieldNonEmpty(local[k], k) && !restoredKeys.includes(k)) {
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
    const key = `${cls}|${seat}|${name}`;
    if (key === autoLoadedIdentityKey) return;
    loadCloudDraft(true);
  }, 650);
}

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

  const draftPayload = saveIndividualDraft();
  const answeredCount = countIndividualAnsweredFields(draftPayload);
  if (isSilent && answeredCount === 0) return;

  if (isSilent && Date.now() - lastCloudAutoSaveAt < 20000) return;

  if (!isCloudDraftSupported) {
    await checkClassLockStatus(cls);
    if (!isCloudDraftSupported) {
      if (!isSilent) alert("💾 已先安全暫存於本機平板！");
      return;
    }
  }

  lastCloudAutoSaveAt = Date.now();
  updateStepperCheckmarks();

  let completedCount = 0;
  for (let s = 1; s <= 5; s++) {
    const btn = document.querySelector(`.step-btn[data-step="${s}"]`);
    if (btn && btn.classList.contains("completed")) completedCount++;
  }
  const { score } = computeIndividualScoreAndDiagnostics();
  const statusEl = document.getElementById("cloudDraftStatus");
  const btnSave = document.getElementById("btnSaveCloudDraft");

  if (!isSilent && btnSave) btnSave.disabled = true;
  if (statusEl) statusEl.textContent = "⏳ 正在同步進度至雲端...";

  try {
    const res = await fetch(GAS_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "saveDraft",
        sheetId: "4-1",
        studentClass: cls,
        studentSeat: seat,
        studentName: name,
        progressCount: completedCount,
        previewScore: score,
        draftData: draftPayload,
        timestamp: new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
      })
    });
    const data = await res.json();
    if (data && data.status === "locked") {
      isCurrentClassLocked = true;
      updateClassLockBanner(cls);
      if (statusEl) statusEl.textContent = "🔒 老師目前暫停收卷，暫存未寫入雲端";
      if (!isSilent) alert(data.message || "老師目前已暫停收卷！");
    } else {
      let finalProg = completedCount;
      let mergedBack = false;
      if (data && data.draftData && typeof data.draftData === "object") {
        const mergeCheck = mergeIndividualDraftObjects(data.draftData, draftPayload);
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
        if (finalProg < 5) {
          statusEl.textContent = `☁️ 階段已暫存（完成 ${finalProg}/5 關｜目前階段得分 ${syncedScore} 分 · 待下節補寫剩餘 ${5 - finalProg} 關後將自動合併加總計算最終總分 · ${t}）`;
        } else {
          statusEl.textContent = `☁️ 已雲端備份（完成 5/5 關｜預估 ${syncedScore} 分 · 請點「正式交卷」入帳 · ${t}）`;
        }
      }
      if (mergedBack) {
        showToast(`☁️ 已自動合併前面答案！（目前 ${finalProg}/5 關 · 階段得分 ${syncedScore} 分）`);
      } else if (!isSilent) {
        if (finalProg < 5) {
          alert(`☁️ 第一部分階段進度已安全存到雲端！\n\n• 已完成關數：${finalProg} / 5 關\n• 目前階段得分：${syncedScore} 分（僅含目前已填寫部分）\n\n✅ 下節課只要補寫剩餘 ${5 - finalProg} 關並按下「正式交卷」，先前寫過的答案不會消失，系統會自動合併兩部分加總計算最終總分！`);
        } else {
          showToast(`☁️ 全部 5 關已存到雲端（預估 ${syncedScore} 分），請按「正式交卷」入帳！`);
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
    const url = `${GAS_URL}?action=getDraft&sheetId=4-1&studentClass=${encodeURIComponent(cls)}&studentSeat=${encodeURIComponent(seat)}&studentName=${encodeURIComponent(name)}`;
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
        ? `☁️ 已自動找回上節課進度（已完成 ${data.draft.progressCount || 0}/5 關），前面的作答都在喔！`
        : `✅ 已找回上節課雲端暫存進度（已完成 ${data.draft.progressCount || 0}/5 關）！請繼續作答。`;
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
      saveIndividualDraft();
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
      localStorage.setItem('BIO_4_1_LAST_TIMESTAMP', Date.now().toString());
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

// ==================== 10. ☁️ 小組背景自動雲端暫存＋跨平板非破壞合併（4-1 v6.16） ====================
let lastGroupDraftSyncAt41 = 0;
let lastGroupDraftAutoLoadedKey41 = "";
let isGroupDraftSyncing41 = false;

function countLocalNervousGroupFilled(d) {
  if (!d || typeof d !== "object") return 0;
  let count = 0;
  const centers = d.centers || {};
  ["A", "B", "C", "D"].forEach(c => {
    const item = centers[c] || {};
    if (String(item.name || "").trim() || String(item.func || "").trim() || String(item.case || "").trim()) count++;
  });
  if (Object.keys(d.compare1 || {}).some(k => k !== "assignee" && String((d.compare1 || {})[k] || "").trim())) count++;
  if (Object.keys(d.compare2 || {}).some(k => k !== "assignee" && String((d.compare2 || {})[k] || "").trim())) count++;
  if (Object.keys(d.traffic || {}).some(k => k !== "t1_assignee" && k !== "t2_assignee" && String((d.traffic || {})[k] || "").trim())) count++;
  return count;
}

function mergeNervousGroupLocalObjects(cloudObj, localObj) {
  const c = (cloudObj && typeof cloudObj === "object") ? cloudObj : {};
  const l = (localObj && typeof localObj === "object") ? localObj : {};
  const out = JSON.parse(JSON.stringify(Object.keys(c).length ? c : l));
  out.centers = out.centers || {};
  out.compare1 = out.compare1 || {};
  out.compare2 = out.compare2 || {};
  out.traffic = out.traffic || {};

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
  ["A", "B", "C", "D"].forEach(cKey => {
    out.centers[cKey] = out.centers[cKey] || {};
    mergeSection(out.centers[cKey], (l.centers || {})[cKey]);
  });
  mergeSection(out.compare1, l.compare1);
  mergeSection(out.compare2, l.compare2);
  mergeSection(out.traffic, l.traffic);
  if (l.class) out.class = l.class;
  if (l.groupNum) out.groupNum = l.groupNum;
  if (l.groupSize) out.groupSize = l.groupSize;
  if (Array.isArray(l.members) && l.members.length >= 3) out.members = l.members;
  return out;
}

async function saveGroupCloudDraft(isSilent = false) {
  if (currentMode !== "group" || isGroupDraftSyncing41) return;
  if (!GAS_URL || GAS_URL === "YOUR_GAS_EXEC_URL") return;
  const cls = document.getElementById("groupClass")?.value || "";
  const groupNum = document.getElementById("groupNum")?.value || "";
  const members = getSelectedGroupMembers();
  const statusEl = document.getElementById("groupCloudDraftStatus");

  if (!cls || !groupNum || members.length < 3) {
    if (!isSilent) alert("⚠️ 請先選好【班級、組別與至少 3 位組員座號】，再暫存小組進度！");
    return;
  }
  if (isSilent && Date.now() - lastGroupDraftSyncAt41 < 20000) return;

  const localGroupObj = saveGroupDraft() || {};
  const filledCount = countLocalNervousGroupFilled(localGroupObj);
  if (isSilent && filledCount === 0) return;

  const btnSave = document.getElementById("btnSaveGroupCloudDraft");
  if (!isSilent && btnSave) btnSave.disabled = true;
  if (statusEl && !isSilent) statusEl.textContent = "⏳ 正在暫存小組進度到雲端...";

  isGroupDraftSyncing41 = true;
  try {
    const res = await fetch(GAS_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "saveGroupDraft",
        sheetId: "4-1",
        studentClass: cls,
        groupNum: groupNum,
        members: members,
        detailData: localGroupObj,
        timestamp: new Date().toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
      })
    });
    const data = await res.json();
    lastGroupDraftSyncAt41 = Date.now();
    if (data && data.status === "success") {
      if (data.draftData) {
        const merged = mergeNervousGroupLocalObjects(data.draftData, localGroupObj);
        localStorage.setItem(STORAGE_KEY_GROUP, JSON.stringify(merged));
      }
      const hhmm = new Date().toLocaleTimeString("zh-TW", { hour12: false, hour: "2-digit", minute: "2-digit" });
      const msg = `✅ 已於 ${hhmm} 雲端暫存第 ${groupNum} 組（已填 ${data.completedTasks ?? 0}/${data.totalTasks ?? 9} 項 · 預估 ${data.previewScore ?? 0} 分）`;
      if (statusEl) statusEl.textContent = msg;
      if (!isSilent) showToast(msg);
    } else if (data && data.status === "locked") {
      if (statusEl) statusEl.textContent = data.message || "🔒 目前為下課鎖定時段";
      if (!isSilent) alert(data.message);
    }
  } catch (err) {
    if (!isSilent && statusEl) statusEl.textContent = "⚠️ 小組雲端暫存失敗，資料仍安全保留於本機";
  } finally {
    isGroupDraftSyncing41 = false;
    if (!isSilent && btnSave) btnSave.disabled = false;
  }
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
    const res = await fetch(`${GAS_URL}?action=getGroupDraft&sheetId=4-1&studentClass=${encodeURIComponent(cls)}&groupNum=${encodeURIComponent(groupNum)}`);
    const data = await res.json();
    if (data && data.status === "success" && data.hasDraft && data.draft && data.draft.draftData) {
      const localObj = saveGroupDraft() || {};
      const merged = mergeNervousGroupLocalObjects(data.draft.draftData, localObj);
      merged.class = cls;
      merged.groupNum = groupNum;
      localStorage.setItem(STORAGE_KEY_GROUP, JSON.stringify(merged));
      loadSavedData();
      updateCenterNodeStatus();
      const msg = `☁️ 已同步第 ${groupNum} 組雲端暫存（${data.draft.completedTasks ?? 0}/${data.draft.totalTasks ?? 9} 項 · 預估 ${data.draft.previewScore ?? 0} 分）`;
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
